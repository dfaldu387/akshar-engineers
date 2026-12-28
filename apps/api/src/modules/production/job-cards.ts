import type { Request } from 'express';
import { asc, eq, sql, type SQL } from 'drizzle-orm';
import type { JobCardListItem, ProductionLogInput, ProductionOptions } from '@akshar/shared';
import type { Tx } from '../../database/db.js';
import { workOrders, workOrderStages } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { fieldError, rowsOf, type Executor } from '../../utils/query.js';

/** Every job card with what was made on it and its status. Use as `from (${CARDS}) j`. */
export const CARDS: SQL = sql`
  select c.id, c.card_no as "cardNo", c.issued_on::text as "issuedOn", c.created_at,
    w.id as "workOrderId", w.wo_no as "woNo", w.customer_code as "customerCode", w.part_name as "partName", w.metal,
    w.delivery_date::text as "deliveryDate", s.id as "stageId", s.name as "stageName", s.type as "stageType",
    c.machine_id as "machineId", m.code as "machineCode", c.operator_name as "operatorName", c.setup, c.qty,
    c.cycle_time_sec as "cycleTimeSec", l.made as "madeQty", l.rejected as "rejectedQty", l.worked as "workedMin",
    l.started::text as "startedOn", c.closed_at is not null as "isClosed",
    case
      when c.cancelled_at is not null or w.cancelled_at is not null then 'cancelled'
      when c.closed_at is not null or s.status = 'done' or l.made >= c.qty then 'completed'
      when l.entries > 0 then 'running'
      else 'issued'
    end as status
  from job_cards c
  join work_orders w on w.id = c.work_order_id
  join work_order_stages s on s.id = c.stage_id
  join machines m on m.id = c.machine_id
  cross join lateral (
    select count(*) as entries, coalesce(sum(actual_qty), 0)::int as made, coalesce(sum(rejected_qty), 0)::int as rejected,
      min(log_date) as started,
      -- An end at or before the start means the shift ran past midnight.
      coalesce(sum(extract(epoch from end_time - start_time) / 60
        + case when end_time <= start_time then 1440 else 0 end), 0)::int as worked
    from production_logs where job_card_id = c.id) l`;

export const COLUMNS = sql.raw(
  [
    'id',
    'cardNo',
    'issuedOn',
    'status',
    'workOrderId',
    'woNo',
    'customerCode',
    'partName',
    'metal',
    'deliveryDate',
    'stageId',
    'stageName',
    'stageType',
    'machineId',
    'machineCode',
    'operatorName',
    'setup',
    'qty',
    'cycleTimeSec',
    'madeQty',
    'rejectedQty',
    'workedMin',
    'startedOn',
    'isClosed',
  ]
    .map((c) => `j."${c}"`)
    .join(', '),
);

export async function findCard(id: string, executor: Executor): Promise<JobCardListItem | undefined> {
  const [card] = await rowsOf<JobCardListItem>(sql`select ${COLUMNS} from (${CARDS}) j where j.id = ${id}`, executor);
  return card;
}

export const openJobCards = () =>
  rowsOf<ProductionOptions['jobCards'][number]>(sql`
    select j.id, j."cardNo", j."woNo", j."stageName", j."machineId", j."operatorName", j.setup, j."cycleTimeSec", j.qty,
      j."madeQty"
    from (${CARDS}) j where j.status in ('issued', 'running') order by j."woNo", j.created_at`);

/**
 * Checks that production may be logged on a card. The first entry also starts the stage on the work order, so the
 * planning board shows the job as running without anybody entering it twice.
 */
export async function startFromCard(
  tx: Tx,
  log: ProductionLogInput,
  workOrderId: string,
  before: string | null,
  req: Request,
): Promise<void> {
  const [wo] = await tx.select().from(workOrders).where(eq(workOrders.id, workOrderId)).for('update');
  const card = await findCard(log.jobCardId!, tx);
  if (!card) throw fieldError('jobCardId', 'Job card not found');
  if (card.workOrderId !== workOrderId) throw fieldError('jobCardId', `${card.cardNo} belongs to ${card.woNo}`);
  // Entries that are already on the card can still be corrected.
  if (before === card.id) return;
  if (card.status === 'cancelled' || card.isClosed || card.status === 'completed') {
    throw fieldError('jobCardId', `${card.cardNo} is ${card.status}`);
  }
  const stages = await tx
    .select()
    .from(workOrderStages)
    .where(eq(workOrderStages.workOrderId, workOrderId))
    .orderBy(asc(workOrderStages.sequence));
  const index = stages.findIndex((s) => s.status !== 'done');
  const stage = stages[index];
  const readyOn = stages[index - 1]?.completedOn ?? null;
  // Later stages may run ahead on part of the batch; the route itself still moves in order.
  if (stage?.id !== card.stageId || stage.status !== 'pending' || (readyOn && log.logDate < readyOn)) return;
  await tx
    .update(workOrderStages)
    .set({
      status: 'in_progress',
      startedOn: log.logDate,
      machineNo: card.machineCode,
      operatorName: log.operatorName.toUpperCase(),
      cycleTimeSec: log.cycleTimeSec,
      updatedAt: new Date(),
    })
    .where(eq(workOrderStages.id, stage.id));
  await logActivity(
    tx,
    {
      actorId: req.auth!.adminId,
      action: 'work_order.stage_start',
      entityType: 'work_order',
      entityId: workOrderId,
      metadata: { woNo: wo!.woNo, stage: stage.name, note: card.cardNo },
    },
    req,
  );
}
