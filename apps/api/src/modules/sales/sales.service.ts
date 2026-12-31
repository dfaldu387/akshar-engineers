import type { Request } from 'express';
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import {
  ORDER_STATUSES,
  orderTotals,
  type Dispatch,
  type DispatchInput,
  type OrderListItem,
  type OrderListQuery,
  type SalesOrderDetail,
  type SalesOrderInput,
  type SalesOrderLine,
} from '@akshar/shared';
import { currentCompany, withTransaction, type Tx } from '../../database/db.js';
import { dispatches, salesOrderLines, salesOrders } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import {
  natural,
  ranked,
  sortOrder,
  SHOP_TODAY,
  fieldError,
  matches,
  nextNumber,
  refuseFutureDate,
  rowsOf,
} from '../../utils/query.js';
import { paginationMeta } from '../../utils/response.js';
import { orderChannels } from '../chat/chat.records.js';
import { findParty } from '../parties/parties.service.js';
import { findStandings } from '../planning/work-order.query.js';

/** Order lines with the quantity dispatched so far. */
export const SALES_LINES = sql`
  select l.*, coalesce((select sum(d.qty) from dispatches d where d.line_id = l.id), 0)::int as dispatched
  from sales_order_lines l`;

/** One row per order with its derived status. The only place the status rule is written. */
export const SALES_ORDERS = sql`
  select o.*, t.lines, t.pending_lines, t.due_date, t.value,
    case
      when o.cancelled_at is not null then 'cancelled'
      when t.pending_lines = 0 then 'completed'
      when o.closed_at is not null then 'closed'
      when t.dispatched > 0 then 'partial'
      else 'open'
    end as status
  from sales_orders o
  cross join lateral (
    select count(*)::int as lines, coalesce(sum(l.dispatched), 0)::int as dispatched,
      (count(*) filter (where l.dispatched < l.qty))::int as pending_lines,
      min(l.delivery_date) filter (where l.dispatched < l.qty) as due_date,
      coalesce(sum(round(l.qty * l.rate, 2)), 0) as value
    from (${SALES_LINES}) l where l.order_id = o.id
  ) t`;

/** Dispatches on a live tax invoice. */
export const BILLED = sql`
  select x.dispatch_id, i.id, i.invoice_no from tax_invoice_lines x
  join tax_invoices i on i.id = x.invoice_id and i.cancelled_at is null
  where x.dispatch_id is not null`;

/** Locks the dispatches first, as raising an invoice does, so one cannot be billed while it is being removed. */
export async function refuseIfBilled(tx: Tx, where: SQL) {
  await tx.execute(sql`select d.id from dispatches d where ${where} for update`);
  const [billed] = await rowsOf<{ invoiceNo: string }>(
    sql`select b.invoice_no as "invoiceNo" from dispatches d join (${BILLED}) b on b.dispatch_id = d.id where ${where} limit 1`,
    tx,
  );
  if (billed) throw errors.conflict(`This dispatch is on tax invoice ${billed.invoiceNo}. Cancel the invoice first.`);
}

const ref = (orderNo: string) => ({ ref: orderNo });

async function lockOrder(id: string, tx: Tx) {
  const [row] = await tx.select().from(salesOrders).where(eq(salesOrders.id, id)).for('update');
  if (!row) throw errors.notFound('Sales order');
  if (row.cancelledAt) throw errors.conflict('This sales order is cancelled');
  return row;
}

/** Work orders raised from this order that are not cancelled. */
const linkedWorkOrders = (where: SQL, tx: Tx) =>
  rowsOf<{ lineId: string; woNo: string; dispatched: boolean }>(
    sql`select w.sales_order_line_id as "lineId", w.wo_no as "woNo",
          not exists (select 1 from work_order_stages s where s.work_order_id = w.id and s.status <> 'done') as dispatched
        from work_orders w join sales_order_lines l on l.id = w.sales_order_line_id
        where w.cancelled_at is null and ${where}`,
    tx,
  );

async function audit(tx: Tx, req: Request, action: string, id: string, metadata: Record<string, unknown>) {
  await logActivity(
    tx,
    { actorId: req.auth!.adminId, action: `sales_order.${action}`, entityType: 'sales_order', entityId: id, metadata },
    req,
  );
}

/** Columns of the order list that can be sorted, by the names the page uses. */
const ORDER_SORT = {
  number: natural(sql`r.number`),
  date: sql`r."orderDate"`,
  party: natural(sql`r."partyName"`),
  reference: natural(sql`r.reference`),
  pending: sql`case when r.status in ('open', 'partial') then r."pendingLines" else 0 end`,
  due: sql`r."dueDate"`,
  value: sql`r.value`,
  status: ranked(sql`r.status`, ORDER_STATUSES),
};

export const salesService = {
  async list(q: OrderListQuery) {
    const rows = await rowsOf<OrderListItem & { total: number }>(sql`
      select * from (
        select o.id, o.order_no as number, o.order_date::text as "orderDate", c.code as "partyCode", c.name as "partyName",
          o.po_no as reference, o.lines, o.pending_lines as "pendingLines", o.due_date::text as "dueDate",
          (o.status in ('open', 'partial') and coalesce(o.due_date < ${SHOP_TODAY}, false)) as "isOverdue",
          o.value::float8 as value, o.status, o.created_at,
          (count(*) over ())::int as total
        from (${SALES_ORDERS}) o join parties c on c.id = o.customer_id
        where ${matches(q.search, sql`o.order_no`, sql`c.code`, sql`c.name`, sql`o.po_no`)}
          and ${q.status ? sql`o.status = ${q.status}` : sql`true`}
          and ${q.overdue ? sql`o.status in ('open', 'partial') and o.due_date < ${SHOP_TODAY}` : sql`true`}
      ) r
      order by ${sortOrder(q, ORDER_SORT, sql`r."orderDate" desc, r.created_at desc`)}
      limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
    const items = rows.map(({ total: _total, ...r }) => {
      delete (r as Record<string, unknown>).created_at;
      return r;
    });
    return { items, meta: paginationMeta(q.page, q.pageSize, rows[0]?.total ?? 0) };
  },

  async get(id: string): Promise<SalesOrderDetail> {
    const [head] = await rowsOf<
      Omit<SalesOrderDetail, 'customer' | 'lines' | 'dispatches' | 'totals'> & { customerId: string }
    >(sql`
      select o.id, o.order_no as "orderNo", o.order_date::text as "orderDate", o.customer_id as "customerId",
        o.po_no as "poNo", o.po_date::text as "poDate", o.delivery_terms as "deliveryTerms", o.payment_terms as "paymentTerms",
        o.gst_rate::float8 as "gstRate", o.state_code as "stateCode", o.remarks, o.status, a.full_name as "createdBy"
      from (${SALES_ORDERS}) o left join admins a on a.id = o.created_by
      where o.id = ${id}`);
    if (!head) throw errors.notFound('Sales order');
    const [customer, lines, sent, jobs, links] = await Promise.all([
      findParty(head.customerId, 'customer'),
      rowsOf<Omit<SalesOrderLine, 'workOrders'>>(sql`
        select l.id, l.part_code as "partCode", l.part_name as "partName", l.size, l.metal, l.qty, l.rate::float8 as rate,
          l.unit_weight::float8 as "unitWeight", l.delivery_date::text as "deliveryDate", l.remark, l.dispatched
        from (${SALES_LINES}) l where l.order_id = ${id} order by l.sequence`),
      rowsOf<Dispatch>(sql`
        select d.id, d.line_id as "lineId", d.dispatched_on::text as "dispatchedOn", d.qty, d.weight_kg::float8 as "weightKg",
          coalesce(b.invoice_no, d.invoice_no) as "invoiceNo", b.id as "invoiceId", d.note, w.wo_no as "workOrderNo"
        from dispatches d join sales_order_lines l on l.id = d.line_id left join work_orders w on w.id = d.work_order_id
        left join (${BILLED}) b on b.dispatch_id = d.id
        where l.order_id = ${id} order by d.dispatched_on, d.created_at`),
      findStandings({
        where: sql`j.id in (select w.id from work_orders w join sales_order_lines l on l.id = w.sales_order_line_id where l.order_id = ${id})`,
        orderBy: sql`j.wo_no`,
      }),
      rowsOf<{ id: string; lineId: string }>(sql`
        select w.id, w.sales_order_line_id as "lineId" from work_orders w
        join sales_order_lines l on l.id = w.sales_order_line_id where l.order_id = ${id}`),
    ]);
    const lineOf = new Map(links.map((l) => [l.id, l.lineId]));
    const { customerId: _customerId, ...rest } = head;
    return {
      ...rest,
      customer,
      lines: lines.map((l) => ({
        ...l,
        workOrders: jobs.items
          .filter((j) => lineOf.get(j.id) === l.id)
          .map((j) => ({ id: j.id, woNo: j.woNo, state: j.state, stage: j.current?.name ?? null })),
      })),
      dispatches: sent,
      totals: orderTotals(
        lines.map((l) => l.qty * l.rate),
        head.gstRate,
        head.stateCode,
        currentCompany().stateCode,
      ),
    };
  },

  async create(input: SalesOrderInput, req: Request): Promise<SalesOrderDetail> {
    await refuseFutureDate(input.orderDate, 'orderDate', 'Order date');
    const id = await withTransaction(async (tx) => {
      const { lines, ...header } = input;
      const customer = await findParty(header.customerId, 'customer', tx);
      const orderNo = header.orderNo ?? (await nextNumber(tx, 'sales_orders', ''));
      const [order] = await tx
        .insert(salesOrders)
        .values({ ...header, orderNo, stateCode: customer.stateCode, createdBy: req.auth!.adminId })
        .returning({ id: salesOrders.id });
      await tx
        .insert(salesOrderLines)
        .values(lines.map(({ id: _id, ...l }, i) => ({ ...l, orderId: order!.id, sequence: i + 1 })));
      await audit(tx, req, 'created', order!.id, ref(orderNo));
      await orderChannels.create(tx, 'sales_order', order!.id, orderNo, req.auth!.adminId);
      return order!.id;
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Sales order ${input.orderNo} already exists`);
      throw err;
    });
    await orderChannels.announce('sales_order', id);
    return this.get(id);
  },

  async update(id: string, input: SalesOrderInput, req: Request): Promise<SalesOrderDetail> {
    await refuseFutureDate(input.orderDate, 'orderDate', 'Order date');
    await withTransaction(async (tx) => {
      const before = await lockOrder(id, tx);
      const { lines, ...header } = input;
      const customer = await findParty(header.customerId, 'customer', tx);
      const orderNo = header.orderNo ?? before.orderNo;
      const existing = await rowsOf<{ id: string; partName: string; dispatched: number }>(
        sql`select l.id, l.part_name as "partName", l.dispatched from (${SALES_LINES}) l where l.order_id = ${id}`,
        tx,
      );
      const jobs = await linkedWorkOrders(sql`l.order_id = ${id}`, tx);
      if (header.customerId !== before.customerId) {
        const [billed] = await rowsOf(
          sql`select 1 from dispatches d join sales_order_lines l on l.id = d.line_id
              join (${BILLED}) b on b.dispatch_id = d.id where l.order_id = ${id} limit 1`,
          tx,
        );
        if (billed) throw fieldError('customerId', 'This order has been invoiced, so the customer cannot change');
      }
      const kept = new Set(lines.map((l) => l.id).filter(Boolean));
      if (lines.some((l) => l.id && !existing.some((e) => e.id === l.id))) {
        throw errors.conflict('This order was changed by someone else. Reload it and try again.');
      }
      const removed = existing.filter((e) => !kept.has(e.id));
      for (const r of removed) {
        const job = jobs.find((j) => j.lineId === r.id);
        if (r.dispatched > 0) throw errors.conflict(`${r.partName} has been dispatched, so it cannot be removed`);
        if (job) throw errors.conflict(`${r.partName} is on work order ${job.woNo}, so it cannot be removed`);
      }
      await tx
        .update(salesOrders)
        .set({ ...header, orderNo, stateCode: customer.stateCode, updatedAt: new Date() })
        .where(eq(salesOrders.id, id));
      if (removed.length) {
        const ids = removed.map((r) => r.id);
        // Cancelled cards keep their history but no longer belong to an order line.
        await tx.execute(
          sql`update work_orders set sales_order_line_id = null where sales_order_line_id in (${sql.join(
            ids.map((x) => sql`${x}`),
            sql`, `,
          )})`,
        );
        await tx.delete(salesOrderLines).where(inArray(salesOrderLines.id, ids));
      }
      for (const [i, { id: lineId, ...l }] of lines.entries()) {
        const values = { ...l, orderId: id, sequence: i + 1 };
        if (lineId) await tx.update(salesOrderLines).set(values).where(eq(salesOrderLines.id, lineId));
        else await tx.insert(salesOrderLines).values(values);
      }
      if (orderNo !== before.orderNo) await orderChannels.rename(tx, 'sales_order', id, orderNo);
      await audit(tx, req, 'updated', id, ref(orderNo));
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Sales order ${input.orderNo} already exists`);
      throw err;
    });
    return this.get(id);
  },

  /** Fills in the remark of one item from the order page, without opening the whole order for editing. */
  async setRemark(id: string, lineId: string, remark: string | null, req: Request): Promise<SalesOrderDetail> {
    await withTransaction(async (tx) => {
      const order = await lockOrder(id, tx);
      const [line] = await tx
        .update(salesOrderLines)
        .set({ remark })
        .where(and(eq(salesOrderLines.id, lineId), eq(salesOrderLines.orderId, id)))
        .returning({ partName: salesOrderLines.partName });
      if (!line) throw errors.notFound('Item');
      await audit(tx, req, 'updated', id, { ...ref(order.orderNo), part: line.partName });
    });
    return this.get(id);
  },

  async setState(id: string, action: 'cancel' | 'close' | 'reopen', req: Request): Promise<SalesOrderDetail> {
    await withTransaction(async (tx) => {
      const order = await lockOrder(id, tx);
      if (action === 'reopen') {
        if (!order.closedAt) throw errors.conflict('This sales order is not closed');
      } else {
        const unfinished = (await linkedWorkOrders(sql`l.order_id = ${id}`, tx)).filter((j) => !j.dispatched);
        if (unfinished.length) {
          throw errors.conflict(`Work order ${unfinished[0]!.woNo} is still open. Finish or cancel it first.`);
        }
        const [sent] = await rowsOf<{ n: number }>(
          sql`select count(*)::int as n from dispatches d join sales_order_lines l on l.id = d.line_id where l.order_id = ${id}`,
          tx,
        );
        if (action === 'cancel' && sent!.n > 0) {
          throw errors.conflict('Goods have been dispatched against this order. Close it instead.');
        }
        if (action === 'close' && order.closedAt) throw errors.conflict('This sales order is already closed');
      }
      const now = new Date();
      await tx
        .update(salesOrders)
        .set({
          updatedAt: now,
          ...(action === 'cancel' ? { cancelledAt: now } : { closedAt: action === 'close' ? now : null }),
        })
        .where(eq(salesOrders.id, id));
      await audit(
        tx,
        req,
        { cancel: 'cancelled', close: 'closed', reopen: 'reopened' }[action],
        id,
        ref(order.orderNo),
      );
    });
    return this.get(id);
  },

  async dispatch(id: string, input: DispatchInput, req: Request): Promise<SalesOrderDetail> {
    await withTransaction(async (tx) => {
      const order = await lockOrder(id, tx);
      if (order.closedAt) throw errors.conflict('This sales order is closed. Reopen it first.');
      await refuseFutureDate(input.dispatchedOn, 'dispatchedOn', 'Dispatch date', tx);
      if (input.dispatchedOn < order.orderDate)
        throw fieldError('dispatchedOn', 'Dispatch date is before the order date');
      const [line] = await tx.select().from(salesOrderLines).where(eq(salesOrderLines.id, input.lineId));
      if (!line || line.orderId !== id) throw fieldError('lineId', 'This item is not on the order');
      // A line made on a work order is dispatched from its route card, so it is never counted twice.
      const [job] = (await linkedWorkOrders(sql`l.id = ${line.id}`, tx)).filter((j) => !j.dispatched);
      if (job) throw errors.conflict(`Complete the Dispatch stage of work order ${job.woNo} instead`);
      await tx.insert(dispatches).values({ ...input, createdBy: req.auth!.adminId });
      await audit(tx, req, 'dispatched', id, { ...ref(order.orderNo), part: line.partName, qty: input.qty });
    });
    return this.get(id);
  },

  async removeDispatch(id: string, dispatchId: string, req: Request): Promise<SalesOrderDetail> {
    await withTransaction(async (tx) => {
      const order = await lockOrder(id, tx);
      const [row] = await tx
        .select({ d: dispatches, orderId: salesOrderLines.orderId })
        .from(dispatches)
        .innerJoin(salesOrderLines, eq(salesOrderLines.id, dispatches.lineId))
        .where(eq(dispatches.id, dispatchId));
      if (!row || row.orderId !== id) throw errors.notFound('Dispatch');
      if (row.d.workOrderId) throw errors.conflict('Reopen the Dispatch stage on the work order to undo this');
      await refuseIfBilled(tx, sql`d.id = ${dispatchId}`);
      await tx.delete(dispatches).where(eq(dispatches.id, dispatchId));
      await audit(tx, req, 'dispatch_removed', id, { ...ref(order.orderNo), qty: row.d.qty });
    });
    return this.get(id);
  },
};

/* Called by the planning module, inside its transaction. */

/** Checks a work order may be raised for this line. */
export async function assertLineOpen(lineId: string, tx: Tx): Promise<void> {
  const [row] = await tx
    .select({ orderId: salesOrderLines.orderId })
    .from(salesOrderLines)
    .where(eq(salesOrderLines.id, lineId));
  if (!row) throw fieldError('salesOrderLineId', 'Sales order item not found');
  const order = await lockOrder(row.orderId, tx);
  if (order.closedAt) throw errors.conflict(`Sales order ${order.orderNo} is closed`);
}

/** Keeps the sales order in step when a work order's Dispatch stage is completed or reopened. */
export async function syncWorkOrderDispatch(
  tx: Tx,
  wo: { id: string; salesOrderLineId: string | null },
  sent: { dispatchedOn: string; qty: number; createdBy: string } | null,
): Promise<void> {
  if (!wo.salesOrderLineId) return;
  const [line] = await tx
    .select({ orderId: salesOrderLines.orderId })
    .from(salesOrderLines)
    .where(eq(salesOrderLines.id, wo.salesOrderLineId));
  const [order] = await tx.select().from(salesOrders).where(eq(salesOrders.id, line!.orderId)).for('update');
  if (!sent) {
    if (order!.closedAt) throw errors.conflict(`Sales order ${order!.orderNo} is closed. Reopen it first.`);
    await refuseIfBilled(tx, sql`d.work_order_id = ${wo.id}`);
    await tx.delete(dispatches).where(eq(dispatches.workOrderId, wo.id));
  } else if (sent.qty > 0) {
    await tx.insert(dispatches).values({ ...sent, lineId: wo.salesOrderLineId, workOrderId: wo.id });
  }
}
