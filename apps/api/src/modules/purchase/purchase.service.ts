import type { Request } from 'express';
import { eq, inArray, sql } from 'drizzle-orm';
import {
  ORDER_STATUSES,
  financialYear,
  lineAmount,
  orderTotals,
  type GoodsReceiptDetail,
  type GoodsReceiptInput,
  type GoodsReceiptListItem,
  type OpenPurchaseLine,
  type OrderListItem,
  type OrderListQuery,
  type PurchaseOrderDetail,
  type PurchaseOrderInput,
  type PurchaseOrderLine,
  type ReceiptListQuery,
} from '@akshar/shared';
import { currentCompany, withTransaction, type Tx } from '../../database/db.js';
import { goodsReceiptLines, goodsReceipts, purchaseOrderLines, purchaseOrders } from '../../database/schema.js';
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
import { findParty } from '../parties/parties.service.js';
import { assertReceiptUnused, stockFromReceipt } from '../stock/stock.service.js';

/** Order lines with what has been received. A line is complete by the unit it is priced in. */
export const PURCHASE_LINES = sql`
  select l.*, r.received_nos, r.received_kg,
    case when l.rate_basis = 'kg' then r.received_kg < l.qty_kg else r.received_nos < l.qty_nos end as is_pending
  from purchase_order_lines l
  cross join lateral (
    select coalesce(sum(g.qty_nos), 0)::int as received_nos, coalesce(sum(g.qty_kg), 0) as received_kg
    from goods_receipt_lines g join goods_receipts h on h.id = g.receipt_id and h.cancelled_at is null
    where g.po_line_id = l.id
  ) r`;

export const PURCHASE_ORDERS = sql`
  select o.*, t.lines, t.pending_lines, t.due_date, t.value,
    case
      when o.cancelled_at is not null then 'cancelled'
      when t.pending_lines = 0 then 'completed'
      when o.closed_at is not null then 'closed'
      when t.any_received then 'partial'
      else 'open'
    end as status
  from purchase_orders o
  cross join lateral (
    select count(*)::int as lines, (count(*) filter (where l.is_pending))::int as pending_lines,
      min(l.delivery_date) filter (where l.is_pending) as due_date,
      coalesce(bool_or(l.received_nos > 0 or l.received_kg > 0), false) as any_received,
      coalesce(sum(round((case when l.rate_basis = 'kg' then l.qty_kg else l.qty_nos end) * l.rate, 2)), 0) as value
    from (${PURCHASE_LINES}) l where l.order_id = o.id
  ) t`;

const LINE_COLUMNS = sql`
  l.id, l.item_code as "itemCode", l.description, l.size, l.metal, l.hsn_code as "hsnCode", l.wo_no as "woNo", l.delivery_date::text as "deliveryDate",
  l.qty_nos as "qtyNos", l.qty_kg::float8 as "qtyKg", l.rate_basis as "rateBasis", l.rate::float8 as rate,
  l.received_nos as "receivedNos", l.received_kg::float8 as "receivedKg"`;

async function lockOrder(id: string, tx: Tx) {
  const [row] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).for('update');
  if (!row) throw errors.notFound('Purchase order');
  if (row.cancelledAt) throw errors.conflict('This purchase order is cancelled');
  return row;
}

async function audit(
  tx: Tx,
  req: Request,
  entityType: 'purchase_order' | 'goods_receipt',
  action: string,
  id: string,
  ref: string,
) {
  await logActivity(
    tx,
    { actorId: req.auth!.adminId, action: `${entityType}.${action}`, entityType, entityId: id, metadata: { ref } },
    req,
  );
}

/** Columns of each list that can be sorted, by the names the pages use. */
const ORDER_SORT = {
  number: natural(sql`o.po_no`),
  date: sql`o.order_date`,
  party: natural(sql`s.name`),
  reference: natural(sql`o.reference`),
  pending: sql`case when o.status in ('open', 'partial') then o.pending_lines else 0 end`,
  due: sql`o.due_date`,
  value: sql`o.value`,
  status: ranked(sql`o.status`, ORDER_STATUSES),
};
const RECEIPT_SORT = {
  no: natural(sql`h.grn_no`),
  date: sql`h.grn_date`,
  supplier: natural(sql`s.name`),
  po: natural(sql`t.po_nos`),
  challan: natural(sql`h.challan_no`),
  invoice: natural(sql`h.invoice_no`),
  nos: sql`t.nos`,
  kg: sql`t.kg`,
};

export const purchaseService = {
  async list(q: OrderListQuery) {
    const rows = await rowsOf<OrderListItem & { total: number }>(sql`
      select o.id, o.po_no as number, o.order_date::text as "orderDate", s.code as "partyCode", s.name as "partyName",
        o.reference, o.lines, o.pending_lines as "pendingLines", o.due_date::text as "dueDate",
        (o.status in ('open', 'partial') and coalesce(o.due_date < ${SHOP_TODAY}, false)) as "isOverdue",
        o.value::float8 as value, o.status, (count(*) over ())::int as total
      from (${PURCHASE_ORDERS}) o join parties s on s.id = o.supplier_id
      where ${matches(q.search, sql`o.po_no`, sql`s.name`, sql`o.reference`)}
        and ${q.status ? sql`o.status = ${q.status}` : sql`true`}
        and ${q.overdue ? sql`o.status in ('open', 'partial') and o.due_date < ${SHOP_TODAY}` : sql`true`}
      order by ${sortOrder(q, ORDER_SORT, sql`o.order_date desc, o.created_at desc`)}
      limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
    return {
      items: rows.map(({ total: _total, ...r }) => r),
      meta: paginationMeta(q.page, q.pageSize, rows[0]?.total ?? 0),
    };
  },

  async get(id: string): Promise<PurchaseOrderDetail> {
    const [head] = await rowsOf<
      Omit<PurchaseOrderDetail, 'supplier' | 'lines' | 'receipts' | 'totals'> & { supplierId: string }
    >(sql`
      select o.id, o.po_no as "poNo", o.order_date::text as "orderDate", o.supplier_id as "supplierId",
        o.order_mode as "orderMode", o.reference, o.transport, o.payment_terms as "paymentTerms",
        o.delivery_period as "deliveryPeriod", o.terms, o.gst_rate::float8 as "gstRate", o.state_code as "stateCode",
        o.status, a.full_name as "createdBy"
      from (${PURCHASE_ORDERS}) o left join admins a on a.id = o.created_by where o.id = ${id}`);
    if (!head) throw errors.notFound('Purchase order');
    const [supplier, lines, receipts] = await Promise.all([
      findParty(head.supplierId, 'supplier'),
      rowsOf<PurchaseOrderLine>(
        sql`select ${LINE_COLUMNS} from (${PURCHASE_LINES}) l where l.order_id = ${id} order by l.sequence`,
      ),
      rowsOf<PurchaseOrderDetail['receipts'][number]>(sql`
        select distinct h.id, h.grn_no as "grnNo", h.grn_date::text as "grnDate"
        from goods_receipts h join goods_receipt_lines g on g.receipt_id = h.id
        join purchase_order_lines l on l.id = g.po_line_id
        where l.order_id = ${id} and h.cancelled_at is null order by 3, 2`),
    ]);
    const { supplierId: _supplierId, ...rest } = head;
    return {
      ...rest,
      supplier,
      lines,
      receipts,
      totals: orderTotals(lines.map(lineAmount), head.gstRate, head.stateCode, currentCompany().stateCode),
    };
  },

  async create(input: PurchaseOrderInput, req: Request): Promise<PurchaseOrderDetail> {
    await refuseFutureDate(input.orderDate, 'orderDate', 'Order date');
    const id = await withTransaction(async (tx) => {
      const { lines, ...header } = input;
      const supplier = await findParty(header.supplierId, 'supplier', tx);
      const poNo = header.poNo ?? (await nextNumber(tx, 'purchase_orders', `PO/${financialYear(header.orderDate)}/`));
      const [order] = await tx
        .insert(purchaseOrders)
        .values({ ...header, poNo, stateCode: supplier.stateCode, createdBy: req.auth!.adminId })
        .returning({ id: purchaseOrders.id });
      await tx
        .insert(purchaseOrderLines)
        .values(lines.map(({ id: _id, ...l }, i) => ({ ...l, orderId: order!.id, sequence: i + 1 })));
      await audit(tx, req, 'purchase_order', 'created', order!.id, poNo);
      return order!.id;
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Purchase order ${input.poNo} already exists`);
      throw err;
    });
    return this.get(id);
  },

  async update(id: string, input: PurchaseOrderInput, req: Request): Promise<PurchaseOrderDetail> {
    await refuseFutureDate(input.orderDate, 'orderDate', 'Order date');
    await withTransaction(async (tx) => {
      const before = await lockOrder(id, tx);
      const { lines, ...header } = input;
      const supplier = await findParty(header.supplierId, 'supplier', tx);
      const poNo = header.poNo ?? before.poNo;
      // Cancelled receipts still refer to their lines, so they keep a line from being deleted too.
      const existing = await rowsOf<{ id: string; description: string; used: boolean }>(
        sql`select l.id, l.description, exists (select 1 from goods_receipt_lines g where g.po_line_id = l.id) as used
            from purchase_order_lines l where l.order_id = ${id}`,
        tx,
      );
      if (header.supplierId !== before.supplierId && existing.some((e) => e.used)) {
        throw fieldError('supplierId', 'Goods have been received on this order, so the supplier cannot change');
      }
      if (lines.some((l) => l.id && !existing.some((e) => e.id === l.id))) {
        throw errors.conflict('This order was changed by someone else. Reload it and try again.');
      }
      const kept = new Set(lines.map((l) => l.id));
      const removed = existing.filter((e) => !kept.has(e.id));
      const used = removed.find((r) => r.used);
      if (used) throw errors.conflict(`${used.description} is on a goods receipt, so it cannot be removed`);
      await tx
        .update(purchaseOrders)
        .set({ ...header, poNo, stateCode: supplier.stateCode, updatedAt: new Date() })
        .where(eq(purchaseOrders.id, id));
      if (removed.length) {
        await tx.delete(purchaseOrderLines).where(
          inArray(
            purchaseOrderLines.id,
            removed.map((r) => r.id),
          ),
        );
      }
      for (const [i, { id: lineId, ...l }] of lines.entries()) {
        const values = { ...l, orderId: id, sequence: i + 1 };
        if (lineId) await tx.update(purchaseOrderLines).set(values).where(eq(purchaseOrderLines.id, lineId));
        else await tx.insert(purchaseOrderLines).values(values);
      }
      await audit(tx, req, 'purchase_order', 'updated', id, poNo);
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Purchase order ${input.poNo} already exists`);
      throw err;
    });
    return this.get(id);
  },

  async setState(id: string, action: 'cancel' | 'close' | 'reopen', req: Request): Promise<PurchaseOrderDetail> {
    await withTransaction(async (tx) => {
      const order = await lockOrder(id, tx);
      if (action === 'reopen' && !order.closedAt) throw errors.conflict('This purchase order is not closed');
      if (action === 'close' && order.closedAt) throw errors.conflict('This purchase order is already closed');
      if (action === 'cancel') {
        const [got] = await rowsOf<{ n: number }>(
          sql`select count(*)::int as n from (${PURCHASE_LINES}) l where l.order_id = ${id} and (l.received_nos > 0 or l.received_kg > 0)`,
          tx,
        );
        if (got!.n > 0) throw errors.conflict('Goods have been received against this order. Close it instead.');
      }
      const now = new Date();
      await tx
        .update(purchaseOrders)
        .set({
          updatedAt: now,
          ...(action === 'cancel' ? { cancelledAt: now } : { closedAt: action === 'close' ? now : null }),
        })
        .where(eq(purchaseOrders.id, id));
      const done = { cancel: 'cancelled', close: 'closed', reopen: 'reopened' }[action];
      await audit(tx, req, 'purchase_order', done, id, order.poNo);
    });
    return this.get(id);
  },

  /** What can still be received from a supplier, oldest order first. */
  async openLines(supplierId: string): Promise<OpenPurchaseLine[]> {
    return rowsOf<OpenPurchaseLine>(sql`
      select ${LINE_COLUMNS}, o.po_no as "poNo"
      from (${PURCHASE_LINES}) l join purchase_orders o on o.id = l.order_id
      where o.supplier_id = ${supplierId} and o.cancelled_at is null and o.closed_at is null and l.is_pending
      order by o.order_date, o.po_no, l.sequence`);
  },

  async listReceipts(q: ReceiptListQuery) {
    const rows = await rowsOf<GoodsReceiptListItem & { total: number }>(sql`
      select h.id, h.grn_no as "grnNo", h.grn_date::text as "grnDate", s.name as "supplierName", h.challan_no as "challanNo",
        h.invoice_no as "invoiceNo", t.po_nos as "poNos", t.nos as "qtyNos", t.kg::float8 as "qtyKg",
        (h.cancelled_at is not null) as "isCancelled", (count(*) over ())::int as total
      from goods_receipts h join parties s on s.id = h.supplier_id
      cross join lateral (
        select string_agg(distinct o.po_no, ', ') as po_nos, string_agg(g.heat_no || ' ' || g.batch_no, ' ') as marks,
          coalesce(sum(g.qty_nos), 0)::int as nos, coalesce(sum(g.qty_kg), 0) as kg
        from goods_receipt_lines g join purchase_order_lines l on l.id = g.po_line_id
        join purchase_orders o on o.id = l.order_id where g.receipt_id = h.id
      ) t
      where ${
        q.search
          ? sql`(${matches(q.search, sql`h.grn_no`, sql`s.name`, sql`h.challan_no`, sql`h.invoice_no`, sql`t.po_nos`)}
              or exists (select 1 from goods_receipt_lines g where g.receipt_id = h.id and ${matches(q.search, sql`g.heat_no`, sql`g.batch_no`)}))`
          : sql`true`
      }
      order by ${sortOrder(q, RECEIPT_SORT, sql`h.grn_date desc, h.created_at desc`)}
      limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
    return {
      items: rows.map(({ total: _total, ...r }) => r),
      meta: paginationMeta(q.page, q.pageSize, rows[0]?.total ?? 0),
    };
  },

  async getReceipt(id: string): Promise<GoodsReceiptDetail> {
    const [head] = await rowsOf<Omit<GoodsReceiptDetail, 'supplier' | 'lines'> & { supplierId: string }>(sql`
      select h.id, h.grn_no as "grnNo", h.grn_date::text as "grnDate", h.supplier_id as "supplierId",
        h.challan_no as "challanNo", h.challan_date::text as "challanDate", h.invoice_no as "invoiceNo",
        h.invoice_date::text as "invoiceDate", h.note,
        (h.cancelled_at is not null) as "isCancelled", a.full_name as "createdBy"
      from goods_receipts h left join admins a on a.id = h.created_by where h.id = ${id}`);
    if (!head) throw errors.notFound('Goods receipt');
    const [supplier, lines] = await Promise.all([
      findParty(head.supplierId, 'supplier'),
      rowsOf<GoodsReceiptDetail['lines'][number]>(sql`
        select g.id, o.id as "poId", o.po_no as "poNo", o.order_date::text as "poDate", l.item_code as "itemCode",
          l.description, l.size, l.metal, g.batch_no as "batchNo", g.heat_no as "heatNo", g.qty_nos as "qtyNos",
          g.challan_kg::float8 as "challanKg", g.qty_kg::float8 as "qtyKg", l.rate::float8 as rate, l.rate_basis as "rateBasis"
        from goods_receipt_lines g join purchase_order_lines l on l.id = g.po_line_id
        join purchase_orders o on o.id = l.order_id where g.receipt_id = ${id} order by g.sequence`),
    ]);
    const { supplierId: _supplierId, ...rest } = head;
    return { ...rest, supplier, lines };
  },

  async receive(input: GoodsReceiptInput, req: Request): Promise<GoodsReceiptDetail> {
    const id = await withTransaction(async (tx) => {
      const { lines, ...header } = input;
      await refuseFutureDate(header.grnDate, 'grnDate', 'GRN date', tx);
      await findParty(header.supplierId, 'supplier', tx);
      const ids = [...new Set(lines.map((l) => l.poLineId))];
      const poLines = await tx
        .select({ line: purchaseOrderLines, order: purchaseOrders })
        .from(purchaseOrderLines)
        .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.orderId))
        .where(inArray(purchaseOrderLines.id, ids))
        .orderBy(purchaseOrders.id)
        .for('update');
      lines.forEach((l, i) => {
        const found = poLines.find((p) => p.line.id === l.poLineId);
        const at = (field: string) => `lines.${i}.${field}`;
        if (!found || found.order.supplierId !== header.supplierId) {
          throw fieldError(at('poLineId'), 'This item is not on an order to this supplier');
        }
        const { order, line } = found;
        if (order.cancelledAt || order.closedAt) throw fieldError(at('poLineId'), `${order.poNo} is no longer open`);
        if (header.grnDate < order.orderDate)
          throw fieldError('grnDate', `GRN date is before ${order.poNo} was placed`);
        if (line.rateBasis === 'kg' ? !l.qtyKg : !l.qtyNos) {
          throw fieldError(at(line.rateBasis === 'kg' ? 'qtyKg' : 'qtyNos'), 'Enter the received quantity');
        }
      });
      const grnNo = header.grnNo ?? (await nextNumber(tx, 'goods_receipts', `GRN/${financialYear(header.grnDate)}/`));
      const [receipt] = await tx
        .insert(goodsReceipts)
        .values({ ...header, grnNo, createdBy: req.auth!.adminId })
        .returning({ id: goodsReceipts.id });
      const saved = await tx
        .insert(goodsReceiptLines)
        .values(lines.map((l, i) => ({ ...l, receiptId: receipt!.id, sequence: i + 1 })))
        .returning({ id: goodsReceiptLines.id });
      await stockFromReceipt(
        tx,
        saved.map((l) => l.id),
      );
      await audit(tx, req, 'goods_receipt', 'created', receipt!.id, grnNo);
      return receipt!.id;
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Goods receipt ${input.grnNo} already exists`);
      throw err;
    });
    return this.getReceipt(id);
  },

  async cancelReceipt(id: string, req: Request): Promise<GoodsReceiptDetail> {
    await withTransaction(async (tx) => {
      const [row] = await tx.select().from(goodsReceipts).where(eq(goodsReceipts.id, id)).for('update');
      if (!row) throw errors.notFound('Goods receipt');
      if (row.cancelledAt) throw errors.conflict('This goods receipt is already cancelled');
      await assertReceiptUnused(tx, id);
      await tx.update(goodsReceipts).set({ cancelledAt: new Date() }).where(eq(goodsReceipts.id, id));
      await audit(tx, req, 'goods_receipt', 'cancelled', id, row.grnNo);
    });
    return this.getReceipt(id);
  },
};
