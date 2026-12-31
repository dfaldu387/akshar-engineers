import type { Request } from 'express';
import { asc, eq, sql, type SQL } from 'drizzle-orm';
import {
  JOB_CARD_STAGES,
  addMinutes,
  logFigures,
  planMinutes,
  type Machine,
  type MachineInput,
  type MachinePlanInput,
  type MachinePlanItem,
  type ProductionLogEntry,
  type ProductionLogInput,
  type ProductionOptions,
} from '@akshar/shared';
import { db, withTransaction, type Tx } from '../../database/db.js';
import { machinePlans, machines, productionLogs, workOrders } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { SHOP_TODAY, fieldError, natural, ranked, refuseFutureDate, rowsOf } from '../../utils/query.js';
import { openJobCards, startFromCard } from './job-cards.js';

const toMachine = ({ createdAt: _createdAt, ...m }: typeof machines.$inferSelect): Machine => m;

/** Turns the machine and work order a person typed into ids, refusing ones that cannot be worked on. */
async function resolve(
  tx: Tx,
  input: { machineId: string; woNo: string },
  keep?: { machineId: string; workOrderId: string },
) {
  const [machine] = await tx.select().from(machines).where(eq(machines.id, input.machineId));
  if (!machine) throw fieldError('machineId', 'Machine not found');
  if (!machine.isActive && keep?.machineId !== machine.id) throw fieldError('machineId', 'This machine is not in use');
  const [wo] = await tx.select().from(workOrders).where(eq(workOrders.woNo, input.woNo));
  if (!wo) throw fieldError('woNo', `Work order ${input.woNo} does not exist`);
  if (wo.cancelledAt && keep?.workOrderId !== wo.id) throw fieldError('woNo', `Work order ${input.woNo} is cancelled`);
  return { machine, wo };
}

async function audit(tx: Tx, req: Request, action: string, id: string, metadata: Record<string, unknown>) {
  await logActivity(
    tx,
    { actorId: req.auth!.adminId, action: `production.${action}`, entityType: 'production', entityId: id, metadata },
    req,
  );
}

type LogRow = Omit<ProductionLogEntry, 'totalMin' | 'targetQty' | 'efficiency'>;

export async function findLogs(where: SQL): Promise<ProductionLogEntry[]> {
  const rows = await rowsOf<LogRow>(sql`
    select l.id, l.log_date::text as "logDate", l.machine_id as "machineId", m.code as "machineCode", m.process,
      l.operator_name as "operatorName", l.work_order_id as "workOrderId", w.wo_no as "woNo", w.part_name as "partName", w.metal,
      l.setup, l.cycle_time_sec as "cycleTimeSec", to_char(l.start_time, 'HH24:MI') as "startTime",
      to_char(l.end_time, 'HH24:MI') as "endTime", l.actual_qty as "actualQty", l.rejected_qty as "rejectedQty",
      l.setter_name as "setterName", l.setting_min as "settingMin", l.downtime_min as "downtimeMin",
      l.downtime_reason as "downtimeReason", l.remark, l.job_card_id as "jobCardId", c.card_no as "jobCardNo"
    from production_logs l join machines m on m.id = l.machine_id join work_orders w on w.id = l.work_order_id
      left join job_cards c on c.id = l.job_card_id
    where ${where}
    order by l.log_date desc, m.code, l.start_time`);
  return rows.map((r) => ({ ...r, ...logFigures(r) }));
}

export const productionService = {
  async options(): Promise<ProductionOptions> {
    const [machineRows, jobs, operators, cards] = await Promise.all([
      db.select().from(machines).orderBy(asc(machines.code)),
      rowsOf<ProductionOptions['workOrders'][number]>(sql`
        select w.wo_no as "woNo", w.part_name as "partName", w.metal, w.job_qty as "jobQty", t.open as "isOpen",
          t.machine as "hasMachineWork"
        from work_orders w cross join lateral (
          select bool_or(s.status <> 'done') as open, max(s.completed_on) as finished,
            bool_or(s.status <> 'done' and ${ranked(sql`s.type`, JOB_CARD_STAGES)} is not null) as machine
          from work_order_stages s where s.work_order_id = w.id
        ) t
        where w.cancelled_at is null and (t.open or t.finished > ${SHOP_TODAY} - 60)
        order by t.open desc, ${natural(sql`w.wo_no`)}`),
      rowsOf<{ name: string }>(sql`
        select distinct upper(trim(name)) as name from (
          select operator_name as name from production_logs
          union all select operator_name from job_cards
          union all select operator_name from work_order_stages
        ) used
        where trim(name) <> '' order by 1`),
      openJobCards(),
    ]);
    return {
      machines: machineRows.map(toMachine),
      workOrders: jobs,
      operators: operators.map((o) => o.name),
      jobCards: cards,
    };
  },

  async saveMachine(id: string | null, input: MachineInput, req: Request): Promise<Machine> {
    return withTransaction(async (tx) => {
      const [row] = id
        ? await tx.update(machines).set(input).where(eq(machines.id, id)).returning()
        : await tx.insert(machines).values(input).returning();
      if (!row) throw errors.notFound('Machine');
      await audit(tx, req, id ? 'machine_updated' : 'machine_created', row.id, { ref: row.code });
      return toMachine(row);
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Machine ${input.code} already exists`);
      throw err;
    });
  },

  logs(q: { from: string; to: string; machineId?: string }): Promise<ProductionLogEntry[]> {
    const machine = q.machineId ? sql`l.machine_id = ${q.machineId}` : sql`true`;
    return findLogs(sql`l.log_date between ${q.from} and ${q.to} and ${machine}`);
  },

  async saveLog(id: string | null, input: ProductionLogInput, req: Request): Promise<ProductionLogEntry> {
    const { woNo, ...fields } = input;
    const savedId = await withTransaction(async (tx) => {
      await refuseFutureDate(input.logDate, 'logDate', 'Date', tx);
      const [before] = id
        ? await tx.select().from(productionLogs).where(eq(productionLogs.id, id)).for('update')
        : [undefined];
      if (id && !before) throw errors.notFound('Log entry');
      const { machine, wo } = await resolve(tx, input, before);
      if (input.jobCardId) await startFromCard(tx, input, wo.id, before?.jobCardId ?? null, req);
      const values = { ...fields, operatorName: fields.operatorName.toUpperCase(), workOrderId: wo.id };
      const [row] = id
        ? await tx.update(productionLogs).set(values).where(eq(productionLogs.id, id)).returning()
        : await tx
            .insert(productionLogs)
            .values({ ...values, createdBy: req.auth!.adminId })
            .returning();
      await audit(tx, req, id ? 'log_updated' : 'log_created', row!.id, {
        ref: `${machine.code} · ${woNo}`,
        date: input.logDate,
        qty: input.actualQty,
      });
      return row!.id;
    });
    return (await findLogs(sql`l.id = ${savedId}`))[0]!;
  },

  async deleteLog(id: string, req: Request): Promise<void> {
    await withTransaction(async (tx) => {
      const [row] = await tx.delete(productionLogs).where(eq(productionLogs.id, id)).returning();
      if (!row) throw errors.notFound('Log entry');
      // The full row goes to the audit log, since the entry itself is gone.
      await audit(tx, req, 'log_deleted', id, { ref: row.logDate, entry: { ...row, createdAt: undefined } });
    });
  },

  /** The plan for every machine, in start order, with clashes and late jobs marked. */
  async plan(includeDone: boolean): Promise<MachinePlanItem[]> {
    const rows = await rowsOf<
      Omit<MachinePlanItem, 'endAt' | 'isDone' | 'overlaps' | 'isLate'> & { finished: boolean }
    >(sql`
      select p.id, p.machine_id as "machineId", p.work_order_id as "workOrderId", w.wo_no as "woNo",
        w.customer_code as "customerCode", w.part_name as "partName", w.rm_size as size, w.metal, p.setup, p.qty,
        p.cycle_time_sec as "cycleTimeSec", to_char(p.start_at, 'YYYY-MM-DD"T"HH24:MI') as "startAt",
        p.setting_min as "settingMin", p.downtime_min as "downtimeMin", w.delivery_date::text as "deliveryDate", p.remarks,
        coalesce((
          select sum(l.actual_qty) from production_logs l
          where l.machine_id = p.machine_id and l.work_order_id = p.work_order_id
            and coalesce(lower(l.setup), '') = coalesce(lower(p.setup), '') and l.log_date >= p.start_at::date
        ), 0)::int as "producedQty",
        (w.cancelled_at is not null
          or not exists (select 1 from work_order_stages s where s.work_order_id = w.id and s.status <> 'done')) as finished
      from machine_plans p join work_orders w on w.id = p.work_order_id join machines m on m.id = p.machine_id
      order by m.code, p.start_at, p.created_at`);
    const items = rows.map(({ finished, ...r }) => {
      const endAt = addMinutes(r.startAt, planMinutes(r));
      return {
        ...r,
        endAt,
        isDone: finished || r.producedQty >= r.qty,
        overlaps: false,
        isLate: r.deliveryDate !== null && endAt.slice(0, 10) > r.deliveryDate,
      };
    });
    const busyUntil = new Map<string, string>();
    for (const item of items) {
      if (item.isDone) continue;
      const until = busyUntil.get(item.machineId);
      item.overlaps = until !== undefined && item.startAt < until;
      if (!until || item.endAt > until) busyUntil.set(item.machineId, item.endAt);
    }
    return includeDone ? items : items.filter((i) => !i.isDone);
  },

  async savePlan(id: string | null, input: MachinePlanInput, req: Request): Promise<{ id: string }> {
    const { woNo, ...fields } = input;
    return withTransaction(async (tx) => {
      const [before] = id
        ? await tx.select().from(machinePlans).where(eq(machinePlans.id, id)).for('update')
        : [undefined];
      if (id && !before) throw errors.notFound('Planned job');
      const { machine, wo } = await resolve(tx, input, before);
      const values = { ...fields, workOrderId: wo.id };
      const [row] = id
        ? await tx.update(machinePlans).set(values).where(eq(machinePlans.id, id)).returning({ id: machinePlans.id })
        : await tx.insert(machinePlans).values(values).returning({ id: machinePlans.id });
      await audit(tx, req, id ? 'plan_updated' : 'plan_created', row!.id, { ref: `${machine.code} · ${woNo}` });
      return row!;
    });
  },

  async deletePlan(id: string, req: Request): Promise<void> {
    await withTransaction(async (tx) => {
      const [row] = await tx.delete(machinePlans).where(eq(machinePlans.id, id)).returning();
      if (!row) throw errors.notFound('Planned job');
      await audit(tx, req, 'plan_deleted', id, { ref: row.startAt.slice(0, 10) });
    });
  },
};
