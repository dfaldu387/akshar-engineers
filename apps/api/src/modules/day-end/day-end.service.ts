import type { Request } from 'express';
import { eq, sql, type SQL } from 'drizzle-orm';
import {
  DAY_END_DEFAULT,
  subscriptionState,
  type DayEndSettings,
  type DayEndSettingsInput,
  type WorkOrderListItem,
} from '@akshar/shared';
import { currentCompany, db, withTransaction, type Tx } from '../../database/db.js';
import { chatChannels, dayEndReports, dayEndSettings } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { rowsOf, SHOP_TODAY, shopToday } from '../../utils/query.js';
import { addMembership, announceChannel, whoMayOpen } from '../chat/chat.access.js';
import { addNote, announceNew } from '../chat/chat.messages.js';
import { systemChannel } from '../chat/chat.records.js';
import { planningService } from '../planning/planning.service.js';
import { reportsService } from '../reports/reports.service.js';

/** Lines shown under one heading. The rest is counted, so a busy day stays readable. */
const MOST = 8;
const num = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });
const count = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const shown = (day: string) => day.split('-').reverse().join('-');

function list(lines: string[]): string[] {
  const rest = lines.length - MOST;
  return rest > 0 ? [...lines.slice(0, MOST), `and ${num(rest)} more`] : lines;
}

/** What was entered or done on one day, as a chat message. Without prices: not everyone who reads it may see them. */
export async function dayEndText(day: string): Promise<string> {
  const rows = <T>(query: SQL) => rowsOf<T>(query);
  const enteredOn = (column: SQL) => sql`(${column} at time zone 'Asia/Kolkata')::date = ${day}`;
  const [production, stages, board, orders, jobs, sent, bought, received, issued, due] = await Promise.all([
    reportsService.production({ from: day, to: day, pendingOnly: false }),
    rows<{ woNo: string; name: string; good: number; rejected: number }>(sql`
      select w.wo_no as "woNo", s.name, coalesce(s.received_qty, 0) - coalesce(s.rejected_qty, 0) as good,
        coalesce(s.rejected_qty, 0) as rejected
      from work_order_stages s join work_orders w on w.id = s.work_order_id
      where s.status = 'done' and s.completed_on = ${day} and w.cancelled_at is null order by w.wo_no, s.sequence`),
    planningService.board(),
    rows<{ no: string; customer: string }>(sql`
      select o.order_no as no, p.name as customer from sales_orders o join parties p on p.id = o.customer_id
      where ${enteredOn(sql`o.created_at`)} and o.cancelled_at is null order by o.created_at, o.order_no`),
    rows<{ no: string; part: string; qty: number }>(sql`
      select wo_no as no, part_name as part, job_qty as qty from work_orders
      where ${enteredOn(sql`created_at`)} and cancelled_at is null order by created_at, wo_no`),
    rows<{ no: string; part: string; qty: number }>(sql`
      select o.order_no as no, l.part_name as part, d.qty from dispatches d
      join sales_order_lines l on l.id = d.line_id join sales_orders o on o.id = l.order_id
      where d.dispatched_on = ${day} order by o.order_no, l.sequence`),
    rows<{ no: string; supplier: string }>(sql`
      select o.po_no as no, p.name as supplier from purchase_orders o join parties p on p.id = o.supplier_id
      where ${enteredOn(sql`o.created_at`)} and o.cancelled_at is null order by o.created_at, o.po_no`),
    rows<{ no: string; supplier: string; kg: number }>(sql`
      select h.grn_no as no, p.name as supplier, coalesce(sum(g.qty_kg), 0)::float8 as kg from goods_receipts h
      join parties p on p.id = h.supplier_id join goods_receipt_lines g on g.receipt_id = h.id
      where h.grn_date = ${day} and h.cancelled_at is null group by h.id, p.name order by h.grn_no`),
    rows<{ no: string; kind: 'issue' | 'return'; woNo: string; kg: number }>(sql`
      select h.issue_no as no, h.kind, w.wo_no as "woNo", coalesce(sum(l.qty_kg), 0)::float8 as kg from material_issues h
      join work_orders w on w.id = h.work_order_id join material_issue_lines l on l.issue_id = h.id
      where h.issued_on = ${day} and h.cancelled_at is null group by h.id, w.wo_no order by h.issue_no`),
    rows<{ no: string; part: string; left: number }>(sql`
      select o.order_no as no, l.part_name as part, l.qty - coalesce(x.sent, 0) as "left" from sales_order_lines l
      join sales_orders o on o.id = l.order_id
      left join lateral (select sum(d.qty)::int as sent from dispatches d where d.line_id = l.id) x on true
      where l.delivery_date = ${day}::date + 1 and o.cancelled_at is null and o.closed_at is null
        and l.qty > coalesce(x.sent, 0) order by o.order_no, l.sequence`),
  ]);

  const out = [`*Day-End Report: ${shown(day)}*`];
  const section = (title: string, lines: string[]) => {
    if (lines.length > 0) out.push('', `*${title}*`, ...lines.map((l) => `- ${l}`));
  };

  const made = production.byMachine.reduce((n, m) => n + m.actualQty, 0);
  const target = production.byMachine.reduce((n, m) => n + m.targetQty, 0);
  const rejected = production.byMachine.reduce((n, m) => n + m.rejectedQty, 0);
  const percent = (part: number, whole: number) => (whole ? ` (${Math.round((part / whole) * 1000) / 10}%)` : '');
  section(
    'Production',
    production.entries.length === 0
      ? ['No production was logged']
      : [
          `${count(made, 'piece')} made against a target of ${num(target)}${percent(made, target)}, ${num(rejected)} rejected${percent(rejected, made)}`,
          ...list(
            production.byMachine.map(
              (m) =>
                `${m.name}: ${num(m.actualQty)} made, efficiency ${m.efficiency === null ? 'not known' : `${m.efficiency}%`}${
                  m.downtimeMin ? `, ${num(m.downtimeMin)} min downtime` : ''
                }`,
            ),
          ),
        ],
  );
  section(
    'Stages completed',
    list(
      stages.map((s) => `${s.woNo} ${s.name}: ${num(s.good)} good${s.rejected ? `, ${num(s.rejected)} rejected` : ''}`),
    ),
  );
  section('Dispatched', list(sent.map((d) => `${d.no}: ${count(d.qty, 'piece')} of ${d.part}`)));
  section('New sales orders', list(orders.map((o) => `${o.no}, ${o.customer}`)));
  section('New work orders', list(jobs.map((j) => `${j.no}: ${count(j.qty, 'piece')} of ${j.part}`)));
  section('Purchase and store', [
    ...list(bought.map((p) => `Purchase order ${p.no}, ${p.supplier}`)),
    ...list(received.map((r) => `Received ${r.no}, ${r.supplier}: ${num(r.kg)} kg`)),
    ...list(
      issued.map((i) => `${i.kind === 'issue' ? 'Issued to' : 'Returned from'} ${i.woNo} (${i.no}): ${num(i.kg)} kg`),
    ),
  ]);

  const { summary: s } = board;
  const stuck = (j: WorkOrderListItem) =>
    `${j.woNo} stuck at ${j.current?.name} for ${count(j.current?.days ?? 0, 'day')}`;
  section('Jobs now', [
    `${count(s.open, 'open job')}: ${num(s.running)} running, ${num(s.waiting)} waiting, ${num(s.stuck)} stuck, ${num(s.onHold)} on hold`,
    ...(s.overdue ? [`${num(s.overdue)} past the delivery date`] : []),
    ...list(board.jobs.filter((j) => j.state === 'stuck').map(stuck)),
  ]);
  section('Due tomorrow', list(due.map((d) => `${d.no}: ${count(d.left, 'piece')} of ${d.part} left`)));
  return out.join('\n');
}

async function settings(): Promise<Omit<DayEndSettings, 'lastSentOn'>> {
  const [row] = await db.select().from(dayEndSettings).limit(1);
  return row ? { isEnabled: row.isEnabled, sendAt: row.sendAt.slice(0, 5) } : DAY_END_DEFAULT;
}

/** Posts the report. Everyone who may see the reports is in the channel, new people included. */
async function post(day: string, claim?: (tx: Tx) => Promise<boolean>): Promise<string | null> {
  const body = await dayEndText(day);
  const sent = await withTransaction(async (tx) => {
    if (claim && !(await claim(tx))) return null;
    const { channel } = await systemChannel(tx, 'day_end', null, {
      name: 'day-end',
      description: 'What was made, received and dispatched each day. The system writes here every evening.',
    });
    await addMembership(tx, channel.id, await whoMayOpen(channel.id, tx), 'all');
    const id = await addNote(tx, channel.id, null, body, 'report');
    await tx.update(chatChannels).set({ lastMessageAt: new Date() }).where(eq(chatChannels.id, channel.id));
    return { id, channelId: channel.id };
  });
  if (!sent) return null;
  await announceNew(sent.channelId, sent.id);
  await announceChannel(sent.channelId);
  return sent.channelId;
}

export const dayEndService = {
  async get(): Promise<DayEndSettings> {
    const [last] = await rowsOf<{ day: string | null }>(sql`select max(report_date)::text as day from day_end_reports`);
    return { ...(await settings()), lastSentOn: last!.day };
  },

  async save(input: DayEndSettingsInput, req: Request): Promise<DayEndSettings> {
    await withTransaction(async (tx) => {
      const values = { ...input, updatedAt: new Date() };
      await tx
        .insert(dayEndSettings)
        .values({ id: 1, ...values })
        .onConflictDoUpdate({ target: dayEndSettings.id, set: values });
      await logActivity(
        tx,
        { actorId: req.auth!.adminId, action: 'settings.day_end_updated', entityType: 'settings', metadata: input },
        req,
      );
    });
    return dayEndService.get();
  },

  /** Today's report as it stands now. The one of the evening still follows. */
  async sendNow(): Promise<{ channelId: string }> {
    return { channelId: (await post(await shopToday()))! };
  },

  /** For the scheduler: sends today's report once its time has come. */
  async runDue(): Promise<void> {
    const { isEnabled, sendAt } = await settings();
    if (!isEnabled) return;
    const [now] = await rowsOf<{ today: string; isDue: boolean; isSent: boolean }>(
      sql`select ${SHOP_TODAY}::text as today, (now() at time zone 'Asia/Kolkata')::time >= ${sendAt}::time as "isDue",
            exists (select 1 from day_end_reports where report_date = ${SHOP_TODAY}) as "isSent"`,
    );
    if (!now!.isDue || now!.isSent) return;
    const { endsOn, graceDays } = currentCompany();
    if (endsOn && subscriptionState(endsOn, graceDays, now!.today).status === 'expired') return;
    await post(now!.today, async (tx) => {
      const claimed = await tx
        .insert(dayEndReports)
        .values({ reportDate: now!.today })
        .onConflictDoNothing()
        .returning();
      return claimed.length > 0;
    });
  },
};
