import { sql, type SQL } from 'drizzle-orm';
import {
  ACTIVITY_SOURCES,
  LIVE_ACTIVITY_MOST,
  type DayFigure,
  type LiveActivity,
  type LiveDashboard,
  type LiveMachine,
  type PermissionKey,
  type PlanningBoard,
  type StageType,
} from '@akshar/shared';
import { currentCompany, db } from '../../database/db.js';
import { machines } from '../../database/schema.js';
import { refuseFutureDate, rowsOf, shopToday } from '../../utils/query.js';
import { planningService } from '../planning/planning.service.js';
import { reportsService } from '../reports/reports.service.js';

type Sees = (permission: PermissionKey) => boolean;

/** The jobs shown at once, worst first. The planning board has them all. */
const JOBS_MOST = 60;
/** What a line of the activity list needs. The rest of the audit entry stays in the audit log. */
const SHOWN = ['woNo', 'ref', 'stage', 'received', 'rejected', 'qty', 'reason'];
export const shownOnly = (metadata: Record<string, unknown> | null) =>
  metadata && Object.fromEntries(Object.entries(metadata).filter(([k]) => SHOWN.includes(k)));

const sum = <T>(rows: T[], of: (row: T) => number) => rows.reduce((n, r) => n + of(r), 0);
const enteredOn = (column: SQL, day: string) =>
  sql`${column} >= ${day}::date::timestamp at time zone 'Asia/Kolkata' and ${column} < (${day}::date + 1)::timestamp at time zone 'Asia/Kolkata'`;

/** The same total for the day and for the day before, from a query that gives it per day. */
async function byDay(day: string, perDay: SQL): Promise<DayFigure> {
  const [row] = await rowsOf<DayFigure>(sql`
    select coalesce(sum(n) filter (where x.day = ${day}::date), 0)::float8 as value,
      coalesce(sum(n) filter (where x.day = ${day}::date - 1), 0)::float8 as before
    from (${perDay}) x where x.day between ${day}::date - 1 and ${day}::date`);
  return row!;
}

async function process(day: string, board: PlanningBoard | null): Promise<LiveDashboard['process']> {
  const [done, newJobs, days] = await Promise.all([
    rowsOf<{ day: string; type: StageType; ops: number; good: number; rejected: number }>(sql`
      select s.completed_on::text as day, s.type, count(*)::int as ops,
        coalesce(sum(s.received_qty - coalesce(s.rejected_qty, 0)), 0)::int as good,
        coalesce(sum(s.rejected_qty), 0)::int as rejected
      from work_order_stages s join work_orders w on w.id = s.work_order_id
      where s.status = 'done' and w.cancelled_at is null and s.completed_on between ${day}::date - 6 and ${day}::date
      group by 1, 2`),
    byDay(
      day,
      sql`select (created_at at time zone 'Asia/Kolkata')::date as day, 1 as n from work_orders where cancelled_at is null`,
    ),
    rowsOf<{ day: string }>(sql`
      select d::date::text as day from generate_series(${day}::date - 6, ${day}::date, interval '1 day') d order by d`),
  ]);
  const trend = days.map(({ day: d }) => {
    const rows = done.filter((r) => r.day === d);
    return {
      day: d,
      good: sum(rows, (r) => r.good),
      rejected: sum(rows, (r) => r.rejected),
      ops: sum(rows, (r) => r.ops),
    };
  });
  const [before, now] = trend.slice(-2) as [(typeof trend)[number], (typeof trend)[number]];
  const figure = (key: 'good' | 'rejected' | 'ops'): DayFigure => ({ value: now[key], before: before[key] });
  return {
    completed: figure('ops'),
    goodQty: figure('good'),
    rejectedQty: figure('rejected'),
    newJobs,
    trend: trend.map(({ ops: _ops, ...t }) => t),
    now: board && {
      summary: board.summary,
      stages: board.stages.map((s) => {
        const today = done.filter((r) => r.day === day && r.type === s.type);
        return {
          ...s,
          running: board.jobs.filter((j) => j.current?.type === s.type && j.current.status === 'in_progress').length,
          doneOps: sum(today, (r) => r.ops),
          doneQty: sum(today, (r) => r.good),
        };
      }),
      jobs: board.jobs.slice(0, JOBS_MOST),
    },
  };
}

/** Every machine in use, what stands on it now, and what it made on the day. */
async function production(day: string, board: PlanningBoard | null): Promise<LiveDashboard['production']> {
  const [list, report, madeQty] = await Promise.all([
    db.select().from(machines),
    reportsService.production({ from: day, to: day, pendingOnly: false }),
    byDay(day, sql`select log_date as day, actual_qty as n from production_logs`),
  ]);
  const found = new Map<string, LiveMachine>();
  const at = (code: string): LiveMachine => {
    const key = code.trim().toUpperCase();
    let machine = found.get(key);
    if (!machine) {
      const known = list.find((m) => m.code === key);
      machine = { code: key, process: known?.process ?? null, jobs: [], log: null };
      found.set(key, machine);
    }
    return machine;
  };
  for (const m of list) if (m.isActive) at(m.code);
  for (const j of board?.jobs ?? []) {
    const c = j.current;
    // A job that is only waiting for a machine does not occupy it.
    if (!c?.machineNo?.trim() || c.status === 'pending') continue;
    at(c.machineNo).jobs.push({
      workOrderId: j.id,
      woNo: j.woNo,
      partName: j.partName,
      stage: c.name,
      operator: c.operatorName,
      onHold: c.status === 'on_hold',
      isStuck: j.state === 'stuck',
      since: c.since,
    });
  }
  for (const m of report.byMachine) {
    at(m.name).log = {
      madeQty: m.actualQty,
      targetQty: m.targetQty,
      rejectedQty: m.rejectedQty,
      efficiency: m.efficiency,
      downtimeMin: m.downtimeMin,
    };
  }
  const targetQty = sum(report.byMachine, (m) => m.targetQty);
  const rank = (m: LiveMachine) => (m.jobs.length ? 0 : m.log ? 1 : 2);
  return {
    madeQty,
    targetQty,
    efficiency: targetQty ? Math.round((madeQty.value / targetQty) * 1000) / 10 : null,
    machines: [...found.values()].sort(
      (a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code, 'en', { numeric: true }),
    ),
  };
}

/** What people entered in the ERP on the day, whatever date they gave the work itself. */
async function activity(day: string, sees: Sees): Promise<Pick<LiveDashboard, 'activity' | 'activityTotal' | 'team'>> {
  const types = Object.keys(ACTIVITY_SOURCES).filter((t) => sees(ACTIVITY_SOURCES[t]!.permission));
  if (!types.length) return { activity: [], activityTotal: 0, team: [] };
  // A material slip writes to the log of its work order as well, which would show it twice.
  const where = sql`${enteredOn(sql`l.created_at`, day)} and l.entity_type = any(string_to_array(${types.join(',')}, ','))
    and l.action not like 'work\\_order.material\\_%'`;
  const moment = (c: SQL) => sql`to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  const [rows, people] = await Promise.all([
    rowsOf<Omit<LiveActivity, 'area'>>(sql`
      select l.id, l.action, l.entity_type as "entityType", l.entity_id as "entityId", a.full_name as "actorName",
        l.metadata, ${moment(sql`l.created_at`)} as at
      from activity_logs l left join admins a on a.id = l.actor_id
      where ${where} order by l.created_at desc, l.id limit ${LIVE_ACTIVITY_MOST}`),
    rowsOf<{ name: string | null; entries: number; lastAt: string }>(sql`
      select a.full_name as name, count(*)::int as entries, ${moment(sql`max(l.created_at)`)} as "lastAt"
      from activity_logs l left join admins a on a.id = l.actor_id
      where ${where} group by l.actor_id, a.full_name order by count(*) desc, a.full_name`),
  ]);
  return {
    activity: rows.map((r) => ({
      ...r,
      area: ACTIVITY_SOURCES[r.entityType]!.area,
      metadata: shownOnly(r.metadata),
    })),
    activityTotal: sum(people, (p) => p.entries),
    team: people.flatMap(({ name, ...p }) => (name ? [{ name, ...p }] : [])),
  };
}

export const liveService = {
  /** `sees` says which permissions the reader holds. Prices are left out for everybody: this page hangs on a wall. */
  async get(sees: Sees, wanted?: string): Promise<LiveDashboard> {
    const today = await shopToday();
    const day = wanted ?? today;
    if (day > today) await refuseFutureDate(day, 'day', 'Day');
    const isToday = day === today;
    const plans = sees('planning.view');
    const board = isToday && plans ? await planningService.board() : null;
    const [processPart, productionPart, sales, purchase, store, entries] = await Promise.all([
      plans ? process(day, board) : null,
      sees('production.view') ? production(day, board) : null,
      sees('sales.view')
        ? Promise.all([
            byDay(
              day,
              sql`select (created_at at time zone 'Asia/Kolkata')::date as day, 1 as n from sales_orders where cancelled_at is null`,
            ),
            byDay(day, sql`select dispatched_on as day, qty as n from dispatches`),
          ]).then(([newOrders, dispatchedQty]) => ({ newOrders, dispatchedQty }))
        : null,
      sees('purchase.view')
        ? byDay(
            day,
            sql`select h.grn_date as day, l.qty_kg as n from goods_receipts h
                join goods_receipt_lines l on l.receipt_id = h.id where h.cancelled_at is null`,
          ).then((receivedKg) => ({ receivedKg }))
        : null,
      sees('stock.view')
        ? byDay(
            day,
            sql`select h.issued_on as day, l.qty_kg as n from material_issues h
                join material_issue_lines l on l.issue_id = h.id where h.cancelled_at is null and h.kind = 'issue'`,
          ).then((issuedKg) => ({ issuedKg }))
        : null,
      activity(day, sees),
    ]);
    return {
      day,
      isToday,
      asOf: new Date().toISOString(),
      companyName: currentCompany().name,
      process: processPart,
      production: productionPart,
      sales,
      purchase,
      store,
      ...entries,
    };
  },
};
