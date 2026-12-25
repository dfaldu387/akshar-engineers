import { sql, type SQL } from 'drizzle-orm';
import type { HoldReason, JobState, StageStatus, StageType, WorkOrderListItem } from '@akshar/shared';
import { db, type Tx } from '../../database/db.js';

/** The shop's calendar date. Day counts must not depend on the server's time zone. */
export const SHOP_TODAY = sql`(now() at time zone 'Asia/Kolkata')::date`;

/**
 * One row per work order with its current stage (the first that is not done) and derived state.
 * This is the only place the "stuck" rule is written, so the board, register and card always agree.
 *
 * A job counts as being in its stage from the day that stage started or, if it has not started,
 * from the day the previous stage finished (the route card date for the first stage).
 */
const STANDING = sql`
  select
    w.id, w.wo_no, w.customer_code, w.part_name, w.metal, w.po_no, w.order_qty, w.job_qty, w.created_at,
    w.delivery_date,
    totals.total as stages_total, totals.done as stages_done,
    cur.id as stage_id, cur.type as stage_type, cur.name as stage_name, cur.status as stage_status,
    cur.machine_no, cur.operator_name, cur.vendor_name, cur.hold_reason, cur.hold_note,
    since.day as since, (${SHOP_TODAY} - since.day) as days, lim.allowed_days,
    coalesce(prev.received_qty - prev.rejected_qty, w.job_qty) as qty,
    case
      when w.cancelled_at is not null then 'cancelled'
      when cur.id is null then 'completed'
      when cur.status = 'on_hold' then 'on_hold'
      when ${SHOP_TODAY} - since.day > lim.allowed_days then 'stuck'
      when cur.status = 'in_progress' then 'running'
      else 'waiting'
    end as state,
    (w.cancelled_at is null and cur.id is not null and w.delivery_date < ${SHOP_TODAY}) as is_overdue
  from work_orders w
  cross join lateral (
    select count(*)::int as total, (count(*) filter (where s.status = 'done'))::int as done
    from work_order_stages s where s.work_order_id = w.id
  ) totals
  left join lateral (
    select * from work_order_stages s
    where s.work_order_id = w.id and s.status <> 'done'
    order by s.sequence limit 1
  ) cur on true
  left join lateral (
    select * from work_order_stages s
    where s.work_order_id = w.id and s.sequence < cur.sequence
    order by s.sequence desc limit 1
  ) prev on true
  left join lateral (select coalesce(cur.started_on, prev.completed_on, w.card_date) as day) since on true
  left join stage_limits lim on lim.stage_type = cur.type`;

interface StandingRow extends Record<string, unknown> {
  id: string;
  wo_no: string;
  customer_code: string;
  part_name: string;
  metal: string;
  po_no: string | null;
  order_qty: number;
  job_qty: number;
  delivery_date: string | null;
  stages_total: number;
  stages_done: number;
  stage_id: string | null;
  stage_type: StageType;
  stage_name: string;
  stage_status: StageStatus;
  machine_no: string | null;
  operator_name: string | null;
  vendor_name: string | null;
  hold_reason: HoldReason | null;
  hold_note: string | null;
  since: string;
  days: number;
  allowed_days: number;
  qty: number;
  state: JobState;
  is_overdue: boolean | null;
  total_count: number;
}

function toItem(r: StandingRow): WorkOrderListItem {
  return {
    id: r.id,
    woNo: r.wo_no,
    customerCode: r.customer_code,
    partName: r.part_name,
    metal: r.metal,
    poNo: r.po_no,
    orderQty: r.order_qty,
    jobQty: r.job_qty,
    deliveryDate: r.delivery_date,
    isOverdue: r.is_overdue === true,
    state: r.state,
    stagesTotal: r.stages_total,
    stagesDone: r.stages_done,
    current: r.stage_id
      ? {
          stageId: r.stage_id,
          type: r.stage_type,
          name: r.stage_name,
          status: r.stage_status,
          machineNo: r.machine_no,
          operatorName: r.operator_name,
          vendorName: r.vendor_name,
          since: r.since,
          days: r.days,
          allowedDays: r.allowed_days,
          qty: r.qty,
          holdReason: r.hold_reason,
          holdNote: r.hold_note,
        }
      : null,
  };
}

/** Runs the standing query. `where` and `orderBy` may use any column it exposes, through the alias `j`. */
export async function findStandings(
  opts: { where: SQL; orderBy: SQL; limit?: number; offset?: number },
  executor: typeof db | Tx = db,
): Promise<{ items: WorkOrderListItem[]; total: number }> {
  const page = opts.limit === undefined ? sql`` : sql`limit ${opts.limit} offset ${opts.offset ?? 0}`;
  // Dates are read as text: the driver would otherwise shift them through the server's time zone.
  const { rows } = await executor.execute<StandingRow>(sql`
    select j.*, j.since::text as since, j.delivery_date::text as delivery_date, (count(*) over ())::int as total_count
    from (${STANDING}) j
    where ${opts.where}
    order by ${opts.orderBy}
    ${page}`);
  return { items: rows.map(toItem), total: rows[0]?.total_count ?? 0 };
}
