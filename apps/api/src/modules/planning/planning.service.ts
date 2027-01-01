import type { Request } from 'express';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import {
  JOB_STATES,
  MAX_ROUTE_STAGES,
  STAGE_TYPES,
  defaultRejectionReason,
  nameRoute,
  type HoldReason,
  type PartCategory,
  type PlanningBoard,
  type StageActionInput,
  type StageLimitsInput,
  type StageStatus,
  type StageType,
  type WorkOrderCreateInput,
  type WorkOrderDetail,
  type WorkOrderListQuery,
  type WorkOrderStage,
  type WorkOrderUpdateInput,
} from '@akshar/shared';
import { db, withTransaction, type Tx } from '../../database/db.js';
import {
  activityLogs,
  admins,
  materialIssues,
  salesOrderLines,
  salesOrders,
  stageLimits,
  workOrders,
  workOrderStages,
} from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { paginationMeta } from '../../utils/response.js';
import { natural, ranked, sortOrder, fieldError, shopToday } from '../../utils/query.js';
import { orderChannels } from '../chat/chat.records.js';
import { assertLineOpen, syncWorkOrderDispatch } from '../sales/sales.service.js';
import { findStandings } from './work-order.query.js';

type StageRow = typeof workOrderStages.$inferSelect;
type WorkOrderRow = typeof workOrders.$inferSelect;

function toStage(r: StageRow): WorkOrderStage {
  const { cycleTimeSec, receivedQty, totalTimeMin } = r;
  const efficiency =
    cycleTimeSec && receivedQty && totalTimeMin ? (cycleTimeSec * receivedQty * 100) / (totalTimeMin * 60) : null;
  return {
    id: r.id,
    sequence: r.sequence,
    type: r.type as StageType,
    name: r.name,
    status: r.status as StageStatus,
    machineNo: r.machineNo,
    operatorName: r.operatorName,
    vendorName: r.vendorName,
    cycleTimeSec,
    startedOn: r.startedOn,
    completedOn: r.completedOn,
    receivedQty,
    rejectedQty: r.rejectedQty,
    rejections: r.rejections,
    totalTimeMin,
    efficiency: efficiency === null ? null : Math.round(efficiency * 100) / 100,
    note: r.note,
    holdReason: r.holdReason as HoldReason | null,
    holdNote: r.holdNote,
    heldOn: r.heldOn,
  };
}

async function stagesOf(workOrderId: string, executor: typeof db | Tx = db): Promise<StageRow[]> {
  return executor
    .select()
    .from(workOrderStages)
    .where(eq(workOrderStages.workOrderId, workOrderId))
    .orderBy(asc(workOrderStages.sequence));
}

/** Locks the card so two people recording progress at once cannot both advance it. */
async function lockWorkOrder(id: string, tx: Tx): Promise<WorkOrderRow> {
  const [row] = await tx.select().from(workOrders).where(eq(workOrders.id, id)).for('update');
  if (!row) throw errors.notFound('Work order');
  if (row.cancelledAt) throw errors.conflict('This work order is cancelled');
  return row;
}

const ISSUED_FIELDS = ['materialDescription', 'batchNo', 'heatNo', 'issuedKg', 'issuedNos'] as const;

const liveIssues = (workOrderId: string, executor: typeof db | Tx = db) =>
  executor
    .select({
      id: materialIssues.id,
      issueNo: materialIssues.issueNo,
      issuedOn: materialIssues.issuedOn,
      kind: materialIssues.kind,
    })
    .from(materialIssues)
    .where(and(eq(materialIssues.workOrderId, workOrderId), isNull(materialIssues.cancelledAt)))
    .orderBy(asc(materialIssues.issuedOn), asc(materialIssues.createdAt));

/** Puts operations that were missed into the route. What is finished or under way stays as it is. */
async function addStages(
  tx: Tx,
  wo: WorkOrderRow,
  added: WorkOrderUpdateInput['newStages'],
  req: Request,
): Promise<void> {
  const route: Array<StageRow | { type: StageType; name: string }> = await stagesOf(wo.id, tx);
  if (route.length + added.length > MAX_ROUTE_STAGES) {
    throw fieldError('newStages', `A route can have up to ${MAX_ROUTE_STAGES} processes`);
  }
  const names: string[] = [];
  for (const { type, before } of added) {
    const at = route.findIndex((s) => 'id' in s && s.id === before);
    const next = route[at] as StageRow | undefined;
    if (!next) throw errors.conflict('This work order was changed by someone else. Reload it and try again.');
    if (next.status === 'done' || next.startedOn) {
      throw fieldError('newStages', `${next.name} has already started, so a process cannot be added before it`);
    }
    // Stages already on the printed card keep their names, so a new one takes the next free number.
    const same = route.filter((s) => s.type === type).length;
    let name = nameRoute(Array<StageType>(same + 1).fill(type))[same]!.name;
    for (let n = same + 2; route.some((s) => s.name === name); n++) {
      name = nameRoute(Array<StageType>(n).fill(type))[n - 1]!.name;
    }
    route.splice(at, 0, { type, name });
    names.push(name);
  }
  // From the end, so that no two stages share a place on the way.
  for (let i = route.length - 1; i >= 0; i--) {
    const s = route[i]!;
    if ('id' in s && s.sequence !== i + 1) {
      await tx
        .update(workOrderStages)
        .set({ sequence: i + 1 })
        .where(eq(workOrderStages.id, s.id));
    }
  }
  await tx
    .insert(workOrderStages)
    .values(route.flatMap((s, i) => ('id' in s ? [] : [{ ...s, workOrderId: wo.id, sequence: i + 1 }])));
  for (const stage of names) {
    await logActivity(
      tx,
      {
        actorId: req.auth!.adminId,
        action: 'work_order.stage_added',
        entityType: 'work_order',
        entityId: wo.id,
        metadata: { woNo: wo.woNo, stage },
      },
      req,
    );
  }
}

const SORT = {
  wo: natural(sql`j.wo_no`),
  part: natural(sql`j.part_name`),
  qty: sql`j.job_qty`,
  stage: natural(sql`case when j.state <> 'cancelled' and j.stage_id is not null then j.stage_name end`),
  days: sql`case when j.state <> 'cancelled' and j.stage_id is not null then j.days end`,
  status: ranked(sql`j.state`, JOB_STATES),
  progress: sql`j.stages_done::float8 / nullif(j.stages_total, 0)`,
  delivery: sql`j.delivery_date`,
};

export const planningService = {
  async board(): Promise<PlanningBoard> {
    const [{ items: jobs }, limits, asOf] = await Promise.all([
      findStandings({
        where: sql`j.state not in ('completed', 'cancelled')`,
        // Worst first: furthest past its limit, then the nearest delivery date.
        orderBy: sql`(j.state = 'stuck') desc, (j.state = 'on_hold') desc, (j.days - j.allowed_days) desc, j.delivery_date asc nulls last, j.wo_no`,
      }),
      db.select().from(stageLimits),
      shopToday(),
    ]);
    const allowed = new Map(limits.map((l) => [l.stageType, l.allowedDays]));
    const count = (test: (j: (typeof jobs)[number]) => boolean) => jobs.filter(test).length;
    return {
      asOf,
      summary: {
        open: jobs.length,
        stuck: count((j) => j.state === 'stuck'),
        onHold: count((j) => j.state === 'on_hold'),
        running: count((j) => j.state === 'running'),
        waiting: count((j) => j.state === 'waiting'),
        overdue: count((j) => j.isOverdue),
      },
      stages: STAGE_TYPES.map((type) => {
        const here = jobs.filter((j) => j.current?.type === type);
        return {
          type,
          allowedDays: allowed.get(type) ?? 0,
          jobs: here.length,
          stuck: here.filter((j) => j.state === 'stuck').length,
          onHold: here.filter((j) => j.state === 'on_hold').length,
          pieces: here.reduce((n, j) => n + (j.current?.qty ?? 0), 0),
          oldestDays: here.reduce((n, j) => Math.max(n, j.current?.days ?? 0), 0),
        };
      }),
      jobs,
    };
  },

  async setLimits(input: StageLimitsInput, req: Request): Promise<void> {
    await withTransaction(async (tx) => {
      for (const { stageType, allowedDays } of input.limits) {
        await tx
          .insert(stageLimits)
          .values({ stageType, allowedDays })
          .onConflictDoUpdate({ target: stageLimits.stageType, set: { allowedDays, updatedAt: new Date() } });
      }
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: 'planning.limits_updated',
          entityType: 'stage_limits',
          metadata: Object.fromEntries(input.limits.map((l) => [l.stageType, l.allowedDays])),
        },
        req,
      );
    });
  },

  async list(q: WorkOrderListQuery) {
    const where = [sql`true`];
    if (q.search) {
      const term = `%${q.search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      where.push(
        sql`(j.wo_no ilike ${term} or j.part_name ilike ${term} or j.customer_code ilike ${term} or j.po_no ilike ${term})`,
      );
    }
    if (q.state === 'open') where.push(sql`j.state not in ('completed', 'cancelled')`);
    else if (q.state) where.push(sql`j.state = ${q.state}`);
    if (q.stage) where.push(sql`j.stage_type = ${q.stage} and j.state <> 'cancelled'`);
    const { items, total } = await findStandings({
      where: sql.join(where, sql` and `),
      orderBy: sortOrder(q, SORT, sql`j.created_at desc, j.wo_no desc`),
      limit: q.pageSize,
      offset: (q.page - 1) * q.pageSize,
    });
    return { items, meta: paginationMeta(q.page, q.pageSize, total) };
  },

  async get(id: string): Promise<WorkOrderDetail> {
    const [standing] = (await findStandings({ where: sql`j.id = ${id}`, orderBy: sql`j.id` })).items;
    if (!standing) throw errors.notFound('Work order');
    const [[head], stages, history, issues] = await Promise.all([
      db
        .select({ wo: workOrders, createdBy: admins.fullName, orderId: salesOrders.id, orderNo: salesOrders.orderNo })
        .from(workOrders)
        .leftJoin(admins, eq(admins.id, workOrders.createdBy))
        .leftJoin(salesOrderLines, eq(salesOrderLines.id, workOrders.salesOrderLineId))
        .leftJoin(salesOrders, eq(salesOrders.id, salesOrderLines.orderId))
        .where(eq(workOrders.id, id)),
      stagesOf(id),
      db
        .select({
          id: activityLogs.id,
          action: activityLogs.action,
          actorName: admins.fullName,
          metadata: activityLogs.metadata,
          createdAt: activityLogs.createdAt,
        })
        .from(activityLogs)
        .leftJoin(admins, eq(admins.id, activityLogs.actorId))
        .where(and(eq(activityLogs.entityType, 'work_order'), eq(activityLogs.entityId, id)))
        .orderBy(desc(activityLogs.createdAt))
        .limit(50),
      liveIssues(id),
    ]);
    const wo = head!.wo;
    return {
      ...standing,
      category: wo.category as PartCategory,
      salesOrder: head!.orderId ? { id: head!.orderId, orderNo: head!.orderNo! } : null,
      poDate: wo.poDate,
      cardDate: wo.cardDate,
      partCode: wo.partCode,
      customerPartCode: wo.customerPartCode,
      drawingNo: wo.drawingNo,
      drawingRev: wo.drawingRev,
      rmSize: wo.rmSize,
      rawWeight: wo.rawWeight,
      finishWeight: wo.finishWeight,
      materialDescription: wo.materialDescription,
      batchNo: wo.batchNo,
      heatNo: wo.heatNo,
      issuedKg: wo.issuedKg,
      issuedNos: wo.issuedNos,
      materialIssues: issues,
      marking: wo.marking,
      remarks: wo.remarks,
      createdBy: head!.createdBy,
      createdAt: wo.createdAt.toISOString(),
      stages: stages.map(toStage),
      history: history.map((h) => ({
        ...h,
        metadata: h.metadata as Record<string, unknown> | null,
        createdAt: h.createdAt.toISOString(),
      })),
    };
  },

  async create(input: WorkOrderCreateInput, req: Request): Promise<WorkOrderDetail> {
    const { route, ...header } = input;
    if (header.cardDate > (await shopToday())) throw fieldError('cardDate', 'Route card date cannot be in the future');
    const id = await withTransaction(async (tx) => {
      if (header.salesOrderLineId) await assertLineOpen(header.salesOrderLineId, tx);
      const [wo] = await tx
        .insert(workOrders)
        .values({ ...header, createdBy: req.auth!.adminId })
        .returning({ id: workOrders.id });
      await tx
        .insert(workOrderStages)
        .values(nameRoute(route).map((s, i) => ({ workOrderId: wo!.id, sequence: i + 1, type: s.type, name: s.name })));
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: 'work_order.created',
          entityType: 'work_order',
          entityId: wo!.id,
          metadata: { woNo: header.woNo },
        },
        req,
      );
      await orderChannels.create(tx, 'work_order', wo!.id, header.woNo, req.auth!.adminId);
      return wo!.id;
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Work order ${header.woNo} already exists`);
      throw err;
    });
    await orderChannels.announce('work_order', id);
    return this.get(id);
  },

  async update(id: string, { newStages, ...input }: WorkOrderUpdateInput, req: Request): Promise<WorkOrderDetail> {
    if (input.cardDate > (await shopToday())) throw fieldError('cardDate', 'Route card date cannot be in the future');
    await withTransaction(async (tx) => {
      const before = await lockWorkOrder(id, tx);
      if (newStages.length) await addStages(tx, before, newStages, req);
      // Material issued from stock is worked out from the issues, so the form cannot overwrite it.
      if ((await liveIssues(id, tx)).length) for (const k of ISSUED_FIELDS) delete (input as Partial<typeof input>)[k];
      const changed = Object.entries(input)
        .filter(([k, v]) => (before[k as keyof WorkOrderRow] ?? null) !== (v ?? null))
        .map(([k]) => k);
      if (!changed.length) return;
      await tx
        .update(workOrders)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(workOrders.id, id));
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: 'work_order.updated',
          entityType: 'work_order',
          entityId: id,
          metadata: { woNo: input.woNo, changed },
        },
        req,
      );
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Work order ${input.woNo} already exists`);
      throw err;
    });
    return this.get(id);
  },

  async cancel(id: string, req: Request): Promise<WorkOrderDetail> {
    await withTransaction(async (tx) => {
      const wo = await lockWorkOrder(id, tx);
      const stages = await stagesOf(id, tx);
      if (stages.every((s) => s.status === 'done'))
        throw errors.conflict('A dispatched work order cannot be cancelled');
      await tx.update(workOrders).set({ cancelledAt: new Date(), updatedAt: new Date() }).where(eq(workOrders.id, id));
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: 'work_order.cancelled',
          entityType: 'work_order',
          entityId: id,
          metadata: { woNo: wo.woNo },
        },
        req,
      );
    });
    return this.get(id);
  },

  /** Moves a job along its route. Stages run strictly in order, so only the current one can be worked on. */
  async act(id: string, stageId: string, input: StageActionInput, req: Request): Promise<WorkOrderDetail> {
    await withTransaction(async (tx) => {
      const wo = await lockWorkOrder(id, tx);
      const stages = await stagesOf(id, tx);
      const index = stages.findIndex((s) => s.id === stageId);
      const stage = stages[index];
      if (!stage) throw errors.notFound('Stage');
      const currentIndex = stages.findIndex((s) => s.status !== 'done');
      const today = await shopToday(tx);
      const prev = stages[index - 1];

      if (input.action === 'reopen') {
        const next = stages[index + 1];
        if (stage.status !== 'done') throw errors.conflict(`${stage.name} is not complete`);
        if (next && next.status !== 'pending') {
          throw errors.conflict(`${next.name} has already started, so ${stage.name} cannot be reopened`);
        }
      } else if (index !== currentIndex) {
        throw errors.conflict(
          stage.status === 'done'
            ? `${stage.name} is already complete`
            : `Complete ${stages[currentIndex]!.name} first`,
        );
      }

      const checkStart = (startedOn: string) => {
        if (startedOn > today) throw fieldError('startedOn', 'Start date cannot be in the future');
        if (prev?.completedOn && startedOn < prev.completedOn) {
          throw fieldError('startedOn', `Start date is before ${prev.name} finished (${prev.completedOn})`);
        }
      };

      let patch: Partial<typeof workOrderStages.$inferInsert>;
      switch (input.action) {
        case 'start': {
          if (stage.status !== 'pending') throw errors.conflict(`${stage.name} has already started`);
          checkStart(input.startedOn);
          const { action: _action, ...fields } = input;
          patch = { ...fields, status: 'in_progress' };
          break;
        }
        case 'edit': {
          if (!stage.startedOn) throw errors.conflict(`${stage.name} has not started yet`);
          checkStart(input.startedOn);
          const { action: _action, ...fields } = input;
          patch = fields;
          break;
        }
        case 'complete': {
          if (stage.status === 'on_hold') throw errors.conflict(`${stage.name} is on hold. Resume it first.`);
          const { action: _action, ...fields } = input;
          if (input.completedOn > today) throw fieldError('completedOn', 'Completion date cannot be in the future');
          // Entries are often made after the fact, so a stage can be started and completed in one step.
          const startedOn = input.startedOn ?? stage.startedOn ?? input.completedOn;
          checkStart(startedOn);
          if (input.completedOn < startedOn)
            throw fieldError('completedOn', 'Completion date is before the start date');
          const available = prev ? (prev.receivedQty ?? 0) - (prev.rejectedQty ?? 0) : null;
          if (available !== null && input.receivedQty > available) {
            throw fieldError('receivedQty', `Only ${available} good pieces came from ${prev!.name}`);
          }
          const split = Object.fromEntries(Object.entries(input.rejections ?? {}).filter(([, n]) => n));
          const rejections = !input.rejectedQty
            ? null
            : Object.keys(split).length
              ? split
              : { [defaultRejectionReason(stage.type)]: input.rejectedQty };
          patch = { ...fields, rejections, startedOn, status: 'done' };
          if (stage.type === 'dispatch') {
            await syncWorkOrderDispatch(tx, wo, {
              dispatchedOn: input.completedOn,
              qty: input.receivedQty - input.rejectedQty,
              createdBy: req.auth!.adminId,
            });
          }
          break;
        }
        case 'hold':
          if (stage.status === 'on_hold') throw errors.conflict(`${stage.name} is already on hold`);
          patch = { status: 'on_hold', holdReason: input.reason, holdNote: input.note ?? null, heldOn: today };
          break;
        case 'resume':
          if (stage.status !== 'on_hold') throw errors.conflict(`${stage.name} is not on hold`);
          patch = {
            status: stage.startedOn ? 'in_progress' : 'pending',
            holdReason: null,
            holdNote: null,
            heldOn: null,
          };
          break;
        case 'reopen':
          patch = { status: 'in_progress', completedOn: null };
          if (stage.type === 'dispatch') await syncWorkOrderDispatch(tx, wo, null);
          break;
      }

      await tx
        .update(workOrderStages)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(workOrderStages.id, stageId));
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: `work_order.stage_${input.action}`,
          entityType: 'work_order',
          entityId: id,
          metadata: {
            woNo: wo.woNo,
            stage: stage.name,
            ...(input.action === 'hold' ? { reason: input.reason, note: input.note ?? null } : {}),
            ...(input.action === 'complete' ? { received: input.receivedQty, rejected: input.rejectedQty } : {}),
          },
        },
        req,
      );
    });
    return this.get(id);
  },
};
