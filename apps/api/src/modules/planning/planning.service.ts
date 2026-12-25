import type { Request } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import {
  STAGE_TYPES,
  nameRoute,
  type HoldReason,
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
import { activityLogs, admins, stageLimits, workOrders, workOrderStages } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { paginationMeta } from '../../utils/response.js';
import { SHOP_TODAY, findStandings } from './work-order.query.js';

type StageRow = typeof workOrderStages.$inferSelect;
type WorkOrderRow = typeof workOrders.$inferSelect;

async function shopToday(executor: typeof db | Tx = db): Promise<string> {
  const { rows } = await executor.execute<{ today: string }>(sql`select ${SHOP_TODAY}::text as today`);
  return rows[0]!.today;
}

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
    totalTimeMin,
    weightAfter: r.weightAfter,
    efficiency: efficiency === null ? null : Math.round(efficiency * 100) / 100,
    reportNo: r.reportNo,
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

const fieldError = (path: string, message: string) => errors.validation(message, [{ path, message }]);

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
    if (q.state) where.push(sql`j.state = ${q.state}`);
    if (q.stage) where.push(sql`j.stage_type = ${q.stage} and j.state <> 'cancelled'`);
    const { items, total } = await findStandings({
      where: sql.join(where, sql` and `),
      orderBy: sql`j.created_at desc, j.wo_no desc`,
      limit: q.pageSize,
      offset: (q.page - 1) * q.pageSize,
    });
    return { items, meta: paginationMeta(q.page, q.pageSize, total) };
  },

  async get(id: string): Promise<WorkOrderDetail> {
    const [standing] = (await findStandings({ where: sql`j.id = ${id}`, orderBy: sql`j.id` })).items;
    if (!standing) throw errors.notFound('Work order');
    const [[head], stages, history] = await Promise.all([
      db
        .select({ wo: workOrders, createdBy: admins.fullName })
        .from(workOrders)
        .leftJoin(admins, eq(admins.id, workOrders.createdBy))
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
    ]);
    const wo = head!.wo;
    return {
      ...standing,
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
      return wo!.id;
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Work order ${header.woNo} already exists`);
      throw err;
    });
    return this.get(id);
  },

  async update(id: string, input: WorkOrderUpdateInput, req: Request): Promise<WorkOrderDetail> {
    if (input.cardDate > (await shopToday())) throw fieldError('cardDate', 'Route card date cannot be in the future');
    await withTransaction(async (tx) => {
      const before = await lockWorkOrder(id, tx);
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
          patch = { ...fields, startedOn, status: 'done' };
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
