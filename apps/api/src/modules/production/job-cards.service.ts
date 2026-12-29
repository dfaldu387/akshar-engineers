import type { Request } from 'express';
import { eq, sql } from 'drizzle-orm';
import {
  JOB_CARD_STATUSES,
  JOB_CARD_STAGES,
  financialYear,
  type JobCardDetail,
  type JobCardInput,
  type JobCardJob,
  type JobCardListItem,
  type JobCardListQuery,
  type StageType,
} from '@akshar/shared';
import { db, withTransaction, type Tx } from '../../database/db.js';
import { jobCards, machines, workOrders, workOrderStages } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { errors } from '../../utils/errors.js';
import {
  natural,
  ranked,
  sortOrder,
  fieldError,
  matches,
  nextNumber,
  rowsOf,
  type Executor,
} from '../../utils/query.js';
import { paginationMeta } from '../../utils/response.js';
import { CARDS, COLUMNS, findCard } from './job-cards.js';
import { findLogs } from './production.service.js';

const audit = (tx: Tx, req: Request, action: string, id: string, ref: string) =>
  logActivity(
    tx,
    {
      actorId: req.auth!.adminId,
      action: `production.job_card_${action}`,
      entityType: 'job_card',
      entityId: id,
      metadata: { ref },
    },
    req,
  );

/** Pieces that live cards of a work order take up, by stage and setup. A card closed early only counts what it made. */
const taken = (workOrderId: string, executor: Executor, except: string | null = null) =>
  rowsOf<{ stageId: string; setup: string | null; qty: number }>(
    sql`select j."stageId", min(j.setup) as setup, sum(case when j."isClosed" then j."madeQty" else j.qty end)::int as qty
        from (${CARDS}) j
        where j."workOrderId" = ${workOrderId} and j.status <> 'cancelled' and j.id is distinct from ${except}::uuid
        group by j."stageId", lower(coalesce(j.setup, ''))`,
    executor,
  );

const sameSetup = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

/** The same pieces go through every setup of a stage, so each setup may have cards for the whole job, but not more. */
async function assertRoom(
  tx: Tx,
  wo: { id: string; jobQty: number },
  card: { stageId: string; setup?: string | null; qty: number },
  except: string | null,
): Promise<void> {
  const used = (await taken(wo.id, tx, except)).find(
    (t) => t.stageId === card.stageId && sameSetup(t.setup, card.setup),
  );
  const left = wo.jobQty - (used?.qty ?? 0);
  if (card.qty <= left) return;
  const where = card.setup ? ` in setup ${card.setup}` : '';
  throw fieldError(
    'qty',
    left > 0
      ? `Only ${left} of ${wo.jobQty} pieces are not on a job card yet${where}`
      : `All ${wo.jobQty} pieces are on job cards already${where}`,
  );
}

/** Locks the work order, so that two people cannot put the same pieces on two cards. */
async function lockOpenJob(tx: Tx, stageId: string) {
  const [found] = await tx.select().from(workOrderStages).where(eq(workOrderStages.id, stageId));
  if (!found) throw fieldError('stageId', 'Choose the operation');
  const [wo] = await tx.select().from(workOrders).where(eq(workOrders.id, found.workOrderId)).for('update');
  const [stage] = await tx.select().from(workOrderStages).where(eq(workOrderStages.id, stageId));
  if (wo!.cancelledAt) throw errors.conflict(`Work order ${wo!.woNo} is cancelled`);
  if (stage!.status === 'done') throw fieldError('stageId', `${stage!.name} is already complete`);
  return { wo: wo!, stage: stage! };
}

async function assertMachine(tx: Tx, machineId: string, keep?: string): Promise<void> {
  const [machine] = await tx.select().from(machines).where(eq(machines.id, machineId));
  if (!machine) throw fieldError('machineId', 'Machine not found');
  if (!machine.isActive && machine.id !== keep) throw fieldError('machineId', 'This machine is not in use');
}

const SORT = {
  no: natural(sql`j."cardNo"`),
  job: natural(sql`j."woNo"`),
  operation: natural(sql`j."stageName"`),
  machine: natural(sql`j."machineCode"`),
  operator: natural(sql`j."operatorName"`),
  made: sql`j."madeQty"`,
  rejected: sql`j."rejectedQty"`,
  status: ranked(sql`j.status`, JOB_CARD_STATUSES),
};

export const jobCardsService = {
  async list(q: JobCardListQuery) {
    const where = sql`${matches(q.search, sql`j."cardNo"`, sql`j."woNo"`, sql`j."partName"`, sql`j."operatorName"`, sql`j."machineCode"`)}
      and ${q.status ? sql`j.status = ${q.status}` : sql`true`}
      and ${q.machineId ? sql`j."machineId" = ${q.machineId}` : sql`true`}
      and ${q.workOrderId ? sql`j."workOrderId" = ${q.workOrderId}` : sql`true`}`;
    const [items, [count]] = await Promise.all([
      rowsOf<JobCardListItem>(sql`select ${COLUMNS} from (${CARDS}) j where ${where}
        order by ${sortOrder(q, SORT, sql`j.created_at desc, j."cardNo" desc`)} limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`),
      rowsOf<{ total: number }>(sql`select count(*)::int as total from (${CARDS}) j where ${where}`),
    ]);
    return { items, meta: paginationMeta(q.page, q.pageSize, count!.total) };
  },

  async get(id: string): Promise<JobCardDetail> {
    const card = await findCard(id, db);
    if (!card) throw errors.notFound('Job card');
    const [[more], logs] = await Promise.all([
      rowsOf<Omit<JobCardDetail, keyof JobCardListItem | 'logs'>>(sql`
        select c.instructions, w.job_qty as "jobQty", w.part_code as "partCode", w.rm_size as size,
          w.drawing_no as "drawingNo", w.drawing_rev as "drawingRev", w.batch_no as "batchNo", w.heat_no as "heatNo",
          a.full_name as "createdBy"
        from job_cards c join work_orders w on w.id = c.work_order_id left join admins a on a.id = c.created_by
        where c.id = ${id}`),
      findLogs(sql`l.job_card_id = ${id}`),
    ]);
    return { ...card, ...more!, logs };
  },

  async job(woNo: string): Promise<JobCardJob> {
    const [wo] = await db.select().from(workOrders).where(eq(workOrders.woNo, woNo.toUpperCase()));
    if (!wo || wo.cancelledAt) throw errors.notFound('Open work order');
    const [stages, used] = await Promise.all([
      db.select().from(workOrderStages).where(eq(workOrderStages.workOrderId, wo.id)).orderBy(workOrderStages.sequence),
      taken(wo.id, db),
    ]);
    return {
      workOrderId: wo.id,
      woNo: wo.woNo,
      partName: wo.partName,
      metal: wo.metal,
      jobQty: wo.jobQty,
      stages: stages
        .filter((s) => s.status !== 'done' && JOB_CARD_STAGES.includes(s.type as StageType))
        .map((s) => ({
          id: s.id,
          name: s.name,
          type: s.type as StageType,
          cards: used.filter((u) => u.stageId === s.id).map(({ setup, qty }) => ({ setup, qty })),
        })),
    };
  },

  async create(input: JobCardInput, req: Request): Promise<JobCardDetail> {
    const id = await withTransaction(async (tx) => {
      const { wo, stage } = await lockOpenJob(tx, input.stageId);
      if (!JOB_CARD_STAGES.includes(stage.type as StageType)) {
        throw fieldError('stageId', `${stage.name} is recorded on the work order, not on a job card`);
      }
      await assertMachine(tx, input.machineId);
      await assertRoom(tx, wo, input, null);
      const cardNo = await nextNumber(tx, 'job_cards', `JC/${financialYear(input.issuedOn)}/`);
      const [row] = await tx
        .insert(jobCards)
        .values({ ...input, cardNo, workOrderId: wo.id, createdBy: req.auth!.adminId })
        .returning({ id: jobCards.id });
      await audit(tx, req, 'issued', row!.id, `${cardNo} · ${wo.woNo} · ${stage.name}`);
      return row!.id;
    });
    return this.get(id);
  },

  async update(id: string, input: JobCardInput, req: Request): Promise<JobCardDetail> {
    await withTransaction(async (tx) => {
      const { card, wo } = await lockCard(tx, id);
      if (card.status === 'cancelled' || card.isClosed) throw errors.conflict(`${card.cardNo} is ${card.status}`);
      if (input.stageId !== card.stageId) throw fieldError('stageId', 'Issue a new card for another operation');
      await assertMachine(tx, input.machineId, card.machineId);
      if (input.qty < card.madeQty) throw fieldError('qty', `${card.madeQty} pieces are already made on this card`);
      await assertRoom(tx, wo, input, id);
      await tx.update(jobCards).set(input).where(eq(jobCards.id, id));
      await audit(tx, req, 'updated', id, card.cardNo);
    });
    return this.get(id);
  },

  /** Closing ends a card before all pieces are made; the rest can then go on another one. */
  async setState(id: string, action: 'close' | 'reopen' | 'cancel', req: Request): Promise<JobCardDetail> {
    await withTransaction(async (tx) => {
      const { card, wo } = await lockCard(tx, id);
      if (card.status === 'cancelled') throw errors.conflict(`${card.cardNo} is cancelled`);
      if (action === 'reopen') {
        if (!card.isClosed) throw errors.conflict(`${card.cardNo} was not closed by hand`);
        await assertRoom(tx, wo, card, id);
      } else if (card.status === 'completed') {
        throw errors.conflict(`${card.cardNo} is already completed`);
      }
      if (action === 'cancel' && card.startedOn) {
        throw errors.conflict('Production is recorded on this card. Close it instead.');
      }
      await tx
        .update(jobCards)
        .set(action === 'cancel' ? { cancelledAt: new Date() } : { closedAt: action === 'close' ? new Date() : null })
        .where(eq(jobCards.id, id));
      if (action === 'reopen' && (await findCard(id, tx))!.status === 'completed') {
        throw errors.conflict(`${card.cardNo} has nothing left to make`);
      }
      await audit(tx, req, action, id, card.cardNo);
    });
    return this.get(id);
  },
};

async function lockCard(tx: Tx, id: string) {
  const [row] = await tx.select().from(jobCards).where(eq(jobCards.id, id));
  if (!row) throw errors.notFound('Job card');
  const [wo] = await tx.select().from(workOrders).where(eq(workOrders.id, row.workOrderId)).for('update');
  return { wo: wo!, card: (await findCard(id, tx))! };
}
