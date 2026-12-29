import type { Request } from 'express';
import { eq, sql } from 'drizzle-orm';
import {
  financialYear,
  orderTotals,
  type ExternalInvoiceInput,
  type InvoiceDetail,
  type InvoiceInput,
  type InvoiceListItem,
  type ReceiptListQuery,
  type UnbilledDispatch,
} from '@akshar/shared';
import { currentCompany, withTransaction, type Tx } from '../../database/db.js';
import { dispatches, taxInvoiceLines, taxInvoices } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { natural, sortOrder, fieldError, matches, refuseFutureDate, rowsOf } from '../../utils/query.js';
import { paginationMeta } from '../../utils/response.js';
import { findParty } from '../parties/parties.service.js';
import { BILLED, refuseIfBilled } from '../sales/sales.service.js';

/** Dispatches with an invoice number typed in by hand were billed outside this system. */
const UNBILLED = sql`
  select d.id, d.dispatched_on, d.qty, d.created_at, l.part_code, l.part_name, l.size, l.metal, l.rate,
    o.id as order_id, o.order_no, o.po_no, o.gst_rate, o.customer_id
  from dispatches d join sales_order_lines l on l.id = d.line_id join sales_orders o on o.id = l.order_id
  where d.invoice_no is null and not exists (select 1 from (${BILLED}) b where b.dispatch_id = d.id)`;

/**
 * Next invoice number. It carries on in the style of the latest invoice of the same financial year, so
 * typing the first one by hand is enough to keep the company's own numbering: leading zeros are kept,
 * and so is a year at the end, as in 045/26-27.
 */
async function nextInvoiceNo(tx: Tx, invoiceDate: string): Promise<string> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('tax_invoices'))`);
  const fy = financialYear(invoiceDate);
  const year = Number(invoiceDate.slice(0, 4)) - (Number(invoiceDate.slice(5, 7)) < 4 ? 1 : 0);
  const used = await rowsOf<{ no: string }>(
    sql`select invoice_no as no from tax_invoices where invoice_date between ${`${year}-04-01`} and ${`${year + 1}-03-31`}
        order by created_at desc`,
    tx,
  );
  const split = (no: string) => {
    const [, body, tail] = /^(.*?)([/-](?:20)?\d\d-\d\d)?$/.exec(no)!;
    // "INV/26-27" alone has no serial number in front, so the year is only a tail when digits remain.
    const m = /^(.*?)(\d{1,9})$/.exec(tail && /\d$/.test(body!) ? body! : no);
    return m && { head: m[1]!, serial: m[2]!, tail: tail && /\d$/.test(body!) ? tail : '' };
  };
  const style = used.map((r) => split(r.no)).find(Boolean) ?? { head: `INV/${fy}/`, serial: '0', tail: '' };
  const last = Math.max(
    ...used.map((r) => {
      const s = split(r.no);
      return s && s.head === style.head && s.tail === style.tail ? Number(s.serial) : 0;
    }),
    0,
  );
  const no = `${style.head}${String(last + 1).padStart(style.serial.length, '0')}${style.tail}`;
  if (no.length > 16)
    throw fieldError('invoiceNo', 'The next number is longer than 16 characters. Type a shorter one.');
  return no;
}

async function audit(tx: Tx, req: Request, action: string, id: string, ref: string) {
  await logActivity(
    tx,
    { actorId: req.auth!.adminId, action: `invoice.${action}`, entityType: 'invoice', entityId: id, metadata: { ref } },
    req,
  );
}

const SORT = {
  no: natural(sql`i.invoice_no`),
  date: sql`i.invoice_date`,
  customer: natural(sql`i.bill_name`),
  orders: natural(sql`t.orders`),
  taxable: sql`t.amount`,
  total: sql`t.amount * (100 + i.gst_rate)`,
};

export const invoicesService = {
  async list(q: ReceiptListQuery) {
    const rows = await rowsOf<
      Omit<InvoiceListItem, 'taxable' | 'grandTotal'> & {
        total: number;
        amount: number;
        gstRate: number;
        stateCode: string;
      }
    >(sql`
      select i.id, i.invoice_no as "invoiceNo", i.invoice_date::text as "invoiceDate", i.bill_name as "customerName",
        t.orders as "orderNos", t.amount::float8 as amount, i.gst_rate::float8 as "gstRate", i.state_code as "stateCode",
        (i.cancelled_at is not null) as "isCancelled", (count(*) over ())::int as total
      from tax_invoices i cross join lateral (
        select string_agg(distinct l.order_no, ', ') as orders, sum(round(l.qty * l.rate, 2)) as amount
        from tax_invoice_lines l where l.invoice_id = i.id
      ) t
      where ${matches(q.search, sql`i.invoice_no`, sql`i.bill_name`, sql`t.orders`)}
      order by ${sortOrder(q, SORT, sql`i.invoice_date desc, i.created_at desc`)} limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
    return {
      items: rows.map(({ total: _t, amount, gstRate, stateCode, ...r }): InvoiceListItem => {
        const { subTotal, grandTotal } = orderTotals([amount], gstRate, stateCode, currentCompany().stateCode);
        return { ...r, taxable: subTotal, grandTotal };
      }),
      meta: paginationMeta(q.page, q.pageSize, rows[0]?.total ?? 0),
    };
  },

  unbilled(): Promise<UnbilledDispatch[]> {
    return rowsOf<UnbilledDispatch>(sql`
      select u.id, u.customer_id as "customerId", c.name as "customerName", u.order_id as "orderId", u.order_no as "orderNo", u.po_no as "poNo",
        u.part_code as "partCode", u.part_name as "partName", u.size, u.metal, u.dispatched_on::text as "dispatchedOn", u.qty,
        u.rate::float8 as rate, u.gst_rate::float8 as "gstRate",
        (select x.hsn_code from tax_invoice_lines x join tax_invoices i on i.id = x.invoice_id
          where x.part_name = u.part_name order by i.created_at desc limit 1) as "hsnCode"
      from (${UNBILLED}) u join parties c on c.id = u.customer_id
      order by c.name, u.dispatched_on, u.created_at limit 500`);
  },

  async get(id: string): Promise<InvoiceDetail> {
    const [head] = await rowsOf<Omit<InvoiceDetail, 'lines' | 'totals'>>(sql`
      select i.id, i.invoice_no as "invoiceNo", i.invoice_date::text as "invoiceDate", i.ship_to as "shipTo",
        json_build_object('name', i.bill_name, 'address', i.bill_address, 'gstin', i.bill_gstin, 'stateCode', i.state_code) as "billTo",
        i.gst_rate::float8 as "gstRate", i.payment_terms as "paymentTerms", i.transport, i.vehicle_no as "vehicleNo",
        i.eway_bill_no as "ewayBillNo", i.remarks, (i.cancelled_at is not null) as "isCancelled", a.full_name as "createdBy"
      from tax_invoices i left join admins a on a.id = i.created_by where i.id = ${id}`);
    if (!head) throw errors.notFound('Tax invoice');
    const lines = await rowsOf<InvoiceDetail['lines'][number]>(sql`
      select x.id, l.order_id as "orderId", x.order_no as "orderNo", x.po_no as "poNo", x.part_code as "partCode",
        x.part_name as "partName", x.size, x.metal, x.hsn_code as "hsnCode", x.qty, x.rate::float8 as rate
      from tax_invoice_lines x left join dispatches d on d.id = x.dispatch_id left join sales_order_lines l on l.id = d.line_id
      where x.invoice_id = ${id} order by x.sequence`);
    return {
      ...head,
      lines,
      totals: orderTotals(
        lines.map((l) => l.qty * l.rate),
        head.gstRate,
        head.billTo.stateCode,
        currentCompany().stateCode,
      ),
    };
  },

  async create(input: InvoiceInput, req: Request): Promise<InvoiceDetail> {
    const id = await withTransaction(async (tx) => {
      const { lines, ...header } = input;
      await refuseFutureDate(header.invoiceDate, 'invoiceDate', 'Invoice date', tx);
      const customer = await findParty(header.customerId, 'customer', tx);
      const ids = sql.join(
        lines.map((l) => sql`${l.dispatchId}`),
        sql`, `,
      );
      // Waits for anyone billing or removing the same dispatches; the next query then sees their result.
      await tx.execute(sql`select id from dispatches where id in (${ids}) order by id for update`);
      const found = await rowsOf<{
        id: string;
        customerId: string;
        dispatchedOn: string;
        gstRate: number;
        orderNo: string;
        poNo: string | null;
        partCode: string | null;
        partName: string;
        size: string | null;
        metal: string;
        qty: number;
        rate: number;
      }>(
        sql`select u.id, u.customer_id as "customerId", u.dispatched_on::text as "dispatchedOn", u.gst_rate::float8 as "gstRate",
              u.order_no as "orderNo", u.po_no as "poNo", u.part_code as "partCode", u.part_name as "partName", u.size, u.metal,
              u.qty, u.rate::float8 as rate
            from (${UNBILLED}) u where u.id in (${ids})`,
        tx,
      );
      const seen = new Set<string>();
      const values = lines.map((l, i) => {
        const d = found.find((f) => f.id === l.dispatchId);
        const at = `lines.${i}.dispatchId`;
        if (!d || seen.has(d.id)) throw fieldError(at, 'This dispatch has already been invoiced or removed');
        seen.add(d.id);
        if (d.customerId !== customer.id) throw fieldError(at, `This dispatch is not for ${customer.name}`);
        if (d.gstRate !== found[0]!.gstRate) {
          throw fieldError(at, 'These orders have different GST rates. Raise a separate invoice for each rate.');
        }
        if (header.invoiceDate < d.dispatchedOn) throw fieldError('invoiceDate', 'Invoice date is before the dispatch');
        const { id: dispatchId, customerId: _c, dispatchedOn: _d, gstRate: _g, ...copy } = d;
        return { ...copy, dispatchId, hsnCode: l.hsnCode, sequence: i + 1 };
      });
      const invoiceNo = header.invoiceNo ?? (await nextInvoiceNo(tx, header.invoiceDate));
      const [invoice] = await tx
        .insert(taxInvoices)
        .values({
          ...header,
          invoiceNo,
          billName: customer.name,
          billAddress: customer.address ?? customer.city,
          billGstin: customer.gstin,
          stateCode: customer.stateCode,
          gstRate: found[0]!.gstRate,
          createdBy: req.auth!.adminId,
        })
        .returning({ id: taxInvoices.id });
      await tx.insert(taxInvoiceLines).values(values.map((v) => ({ ...v, invoiceId: invoice!.id })));
      await audit(tx, req, 'created', invoice!.id, invoiceNo);
      return invoice!.id;
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Invoice ${input.invoiceNo ?? ''} already exists`);
      throw err;
    });
    return this.get(id);
  },

  /** Records the number of an invoice made outside this system, or clears it. */
  async setExternal(dispatchId: string, { invoiceNo }: ExternalInvoiceInput, req: Request): Promise<void> {
    await withTransaction(async (tx) => {
      await refuseIfBilled(tx, sql`d.id = ${dispatchId}`);
      const [row] = await tx
        .update(dispatches)
        .set({ invoiceNo })
        .where(eq(dispatches.id, dispatchId))
        .returning({ lineId: dispatches.lineId });
      if (!row) throw errors.notFound('Dispatch');
      const [order] = await rowsOf<{ id: string; orderNo: string }>(
        sql`select o.id, o.order_no as "orderNo" from sales_order_lines l join sales_orders o on o.id = l.order_id where l.id = ${row.lineId}`,
        tx,
      );
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: 'sales_order.invoice_no_set',
          entityType: 'sales_order',
          entityId: order!.id,
          metadata: { ref: `${order!.orderNo} · ${invoiceNo ?? 'cleared'}` },
        },
        req,
      );
    });
  },

  /** The number stays used, as GST requires; the dispatches can be invoiced again. */
  async cancel(id: string, req: Request): Promise<InvoiceDetail> {
    await withTransaction(async (tx) => {
      const [row] = await tx.select().from(taxInvoices).where(eq(taxInvoices.id, id)).for('update');
      if (!row) throw errors.notFound('Tax invoice');
      if (row.cancelledAt) throw errors.conflict('This invoice is already cancelled');
      await tx.update(taxInvoices).set({ cancelledAt: new Date() }).where(eq(taxInvoices.id, id));
      await audit(tx, req, 'cancelled', id, row.invoiceNo);
    });
    return this.get(id);
  },
};
