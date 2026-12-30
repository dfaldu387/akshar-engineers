import type { Request } from 'express';
import { sql } from 'drizzle-orm';
import {
  REJECTION_REASONS,
  stockListQuerySchema,
  type KpiDashboard,
  type KpiFigure,
  type KpiPeriod,
  type ReportQuery,
} from '@akshar/shared';
import { actorHas } from '../../middleware/authorize.js';
import { rowsOf, SHOP_TODAY } from '../../utils/query.js';
import { invoicesService } from '../invoices/invoices.service.js';
import { PURCHASE_ORDERS } from '../purchase/purchase.service.js';
import { reportsService } from '../reports/reports.service.js';
import { SALES_LINES, SALES_ORDERS } from '../sales/sales.service.js';
import { stockService } from '../stock/stock.service.js';

/** Most bars and rows shown at once. The pages behind them have the rest. */
const MOST = 8;
const MONTHS: Record<KpiPeriod, number> = { month: 1, quarter: 3, half: 6, year: 12 };

interface Span {
  from: string;
  to: string;
}
type Spans = [now: Span, before: Span];

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
const sum = <T>(rows: T[], of: (row: T) => number) => rows.reduce((n, row) => n + of(row), 0);

/** Runs the same question for the period and for the one before it. */
async function both<T>([now, before]: Spans, ask: (span: Span) => Promise<T>): Promise<[T, T]> {
  return Promise.all([ask(now), ask(before)]);
}
const figure = <T>([now, before]: [T, T], of: (answer: T) => number | null): KpiFigure => ({
  value: of(now),
  previous: of(before),
});

async function spansOf(period: KpiPeriod): Promise<Spans> {
  const months = MONTHS[period];
  const start =
    period === 'year'
      ? sql`(date_trunc('year', t.today - interval '3 months') + interval '3 months')::date`
      : sql`(date_trunc('month', t.today) - make_interval(months => ${months - 1}))::date`;
  const [row] = await rowsOf<{ from: string; to: string; previousFrom: string; previousTo: string }>(
    sql`select s.day::text as "from", t.today::text as "to",
          (s.day - make_interval(months => ${months}))::date::text as "previousFrom",
          (t.today - make_interval(months => ${months}))::date::text as "previousTo"
        from (select ${SHOP_TODAY} as today) t cross join lateral (select ${start} as day) s`,
  );
  return [
    { from: row!.from, to: row!.to },
    { from: row!.previousFrom, to: row!.previousTo },
  ];
}

const PENDING = sql`
  select l.id, l.order_id, l.part_name, l.sequence, l.delivery_date, l.rate, l.qty - l.dispatched as pending, o.order_no,
    c.name as customer, coalesce(l.delivery_date < ${SHOP_TODAY}, false) as is_late
  from (${SALES_LINES}) l join (${SALES_ORDERS}) o on o.id = l.order_id join parties c on c.id = o.customer_id
  where o.status in ('open', 'partial') and l.dispatched < l.qty`;

async function sales(spans: Spans, period: KpiPeriod): Promise<KpiDashboard['sales']> {
  const [now] = spans;
  const trendBy = period === 'month' ? 'week' : 'month';
  const [totals, [open], trend, customers, late] = await Promise.all([
    both(spans, async ({ from, to }) => {
      const [row] = await rowsOf<{ orders: number; value: number; sent: number; due: number; onTime: number }>(sql`
        select
          (select count(*)::int from sales_orders o where o.cancelled_at is null and o.order_date between ${from} and ${to})
            as orders,
          (select coalesce(sum(o.value), 0)::float8 from (${SALES_ORDERS}) o
            where o.cancelled_at is null and o.order_date between ${from} and ${to}) as value,
          (select coalesce(sum(qty), 0)::int from dispatches where dispatched_on between ${from} and ${to}) as sent,
          count(d.id)::int as due, (count(d.id) filter (where d.sent >= d.qty))::int as "onTime"
        from (
          select l.id, l.qty, (select sum(x.qty) from dispatches x
            where x.line_id = l.id and x.dispatched_on <= l.delivery_date) as sent
          from sales_order_lines l join sales_orders o on o.id = l.order_id
          -- A line due today can still leave in time.
          where o.cancelled_at is null and l.delivery_date between ${from} and ${to} and l.delivery_date < ${SHOP_TODAY}
        ) d`);
      return row!;
    }),
    rowsOf<{ qty: number; value: number; orders: number; late: number; unpriced: number }>(sql`
      select coalesce(sum(p.pending), 0)::int as qty, coalesce(sum(round(p.pending * p.rate, 2)), 0)::float8 as value,
        count(distinct p.order_id)::int as orders, (count(*) filter (where p.is_late))::int as late,
        (count(*) filter (where p.rate <= 1))::int as unpriced
      from (${PENDING}) p`),
    rowsOf<{ start: string; ordered: number; dispatched: number }>(sql`
      select greatest(b.day::date, ${now.from}::date)::text as start,
        (select coalesce(sum(l.qty), 0)::int from sales_order_lines l join sales_orders o on o.id = l.order_id
          where o.cancelled_at is null and o.order_date between ${now.from} and ${now.to}
            and date_trunc(${trendBy}, o.order_date) = b.day) as ordered,
        (select coalesce(sum(d.qty), 0)::int from dispatches d
          where d.dispatched_on between ${now.from} and ${now.to}
            and date_trunc(${trendBy}, d.dispatched_on) = b.day) as dispatched
      from generate_series(date_trunc(${trendBy}, ${now.from}::date), ${now.to}::date, ${`1 ${trendBy}`}::interval) b(day)
      order by b.day`),
    rowsOf<{ name: string; pendingQty: number; lateQty: number }>(sql`
      select p.customer as name, sum(p.pending)::int as "pendingQty",
        coalesce(sum(p.pending) filter (where p.is_late), 0)::int as "lateQty"
      from (${PENDING}) p group by p.customer order by 2 desc, 1 limit ${MOST}`),
    rowsOf<NonNullable<KpiDashboard['sales']>['late'][number]>(sql`
      select p.id as "lineId", p.order_id as "orderId", p.order_no as "orderNo", p.customer as "customerName",
        p.part_name as "partName", p.pending as "pendingQty", p.delivery_date::text as "deliveryDate",
        ${SHOP_TODAY} - p.delivery_date as "daysLate"
      from (${PENDING}) p where p.is_late order by p.delivery_date, p.order_no, p.sequence limit ${MOST}`),
  ]);
  return {
    orders: figure(totals, (t) => t.orders),
    value: figure(totals, (t) => t.value),
    dispatchedQty: figure(totals, (t) => t.sent),
    onTime: figure(totals, (t) => percent(t.onTime, t.due)),
    linesDue: totals[0].due,
    pendingQty: open!.qty,
    pendingValue: open!.value,
    pendingOrders: open!.orders,
    lateLines: open!.late,
    unpricedLines: open!.unpriced,
    trendBy,
    trend,
    customers,
    late,
  };
}

const reportQuery = (span: Span): ReportQuery => ({ ...span, pendingOnly: false });

async function quality(spans: Spans): Promise<KpiDashboard['quality']> {
  const [jobs, lead] = await Promise.all([
    both(spans, (span) => reportsService.rejections(reportQuery(span))),
    both(spans, async ({ from, to }) => {
      const [row] = await rowsOf<{ days: number | null }>(sql`
        select round(avg(d.completed_on - w.card_date), 1)::float8 as days
        from work_orders w join work_order_stages d on d.work_order_id = w.id and d.type = 'dispatch' and d.status = 'done'
        where w.cancelled_at is null and d.completed_on between ${from} and ${to}`);
      return row!.days;
    }),
  ]);
  return {
    jobsDispatched: figure(jobs, (rows) => rows.length),
    leadDays: figure(lead, (days) => days),
    rejection: figure(jobs, (rows) =>
      percent(
        sum(rows, (r) => r.rejectedQty),
        sum(rows, (r) => r.totalQty),
      ),
    ),
    causes: REJECTION_REASONS.map((reason) => ({ reason, qty: sum(jobs[0], (r) => r.reasons[reason]) }))
      .filter((c) => c.qty > 0)
      .sort((a, b) => b.qty - a.qty),
  };
}

async function machines(spans: Spans): Promise<KpiDashboard['machines']> {
  const logs = await both(spans, async (span) => (await reportsService.production(reportQuery(span))).byMachine);
  return {
    efficiency: figure(logs, (rows) =>
      percent(
        sum(rows, (r) => r.actualQty),
        sum(rows, (r) => r.targetQty),
      ),
    ),
    madeQty: figure(logs, (rows) => sum(rows, (r) => r.actualQty)),
    downtimeMin: figure(logs, (rows) => (rows.length ? sum(rows, (r) => r.downtimeMin) : null)),
    byMachine: logs[0].map((r) => ({
      name: r.name,
      efficiency: r.efficiency,
      madeQty: r.actualQty,
      targetQty: r.targetQty,
    })),
  };
}

async function purchase(spans: Spans): Promise<KpiDashboard['purchase']> {
  const [received, [open]] = await Promise.all([
    both(spans, async (span) => sum(await reportsService.purchase(reportQuery(span)), (r) => r.value)),
    rowsOf<{ pending: number; late: number }>(sql`
      select count(*)::int as pending, (count(*) filter (where o.due_date < ${SHOP_TODAY}))::int as late
      from (${PURCHASE_ORDERS}) o where o.status in ('open', 'partial')`),
  ]);
  return { receivedValue: figure(received, (v) => v), pendingOrders: open!.pending, lateOrders: open!.late };
}

async function invoices(spans: Spans): Promise<KpiDashboard['invoices']> {
  const [billed, waiting] = await Promise.all([
    both(spans, async (span) => sum(await reportsService.invoices(reportQuery(span)), (r) => r.taxable)),
    invoicesService.unbilled(),
  ]);
  return { billed: figure(billed, (v) => v), unbilledDispatches: waiting.length };
}

export const kpisService = {
  /** Each part needs the permission of its module, so nobody learns here what a page would refuse them. */
  async get(period: KpiPeriod, req: Request): Promise<KpiDashboard> {
    const spans = await spansOf(period);
    const [now, before] = spans;
    const [salesPart, qualityPart, machinesPart, purchasePart, stockPart, invoicesPart] = await Promise.all([
      actorHas(req, 'sales.view') ? sales(spans, period) : null,
      actorHas(req, 'planning.view') ? quality(spans) : null,
      actorHas(req, 'production.view') ? machines(spans) : null,
      actorHas(req, 'purchase.view') ? purchase(spans) : null,
      actorHas(req, 'stock.view') ? stockService.list(stockListQuerySchema.parse({ pageSize: 1 }), req) : null,
      actorHas(req, 'invoices.view') ? invoices(spans) : null,
    ]);
    const totals = stockPart?.data.totals;
    return {
      period,
      from: now.from,
      to: now.to,
      previousFrom: before.from,
      previousTo: before.to,
      sales: salesPart,
      quality: qualityPart,
      machines: machinesPart,
      purchase: purchasePart,
      stock: totals ? { kg: totals.kg, lots: totals.lots, value: totals.value } : null,
      invoices: invoicesPart,
    };
  },
};
