import { sql } from 'drizzle-orm';
import {
  REJECTION_REASONS,
  defaultRejectionReason,
  orderTotals,
  type InvoiceRegisterRow,
  type IssueRegisterRow,
  type ProductionLogEntry,
  type ProductionReport,
  type ProductionSummaryRow,
  type PurchaseRegisterRow,
  type RejectionReason,
  type RejectionRegisterRow,
  type ReportQuery,
  type SalesRegisterRow,
} from '@akshar/shared';
import { currentCompany } from '../../database/db.js';
import { rowsOf } from '../../utils/query.js';
import { findLogs } from '../production/production.service.js';
import { SALES_LINES, SALES_ORDERS } from '../sales/sales.service.js';

function summarise(entries: ProductionLogEntry[], nameOf: (e: ProductionLogEntry) => string): ProductionSummaryRow[] {
  const groups = new Map<string, ProductionSummaryRow>();
  for (const e of entries) {
    const name = nameOf(e);
    const g = groups.get(name) ?? {
      name,
      entries: 0,
      totalMin: 0,
      settingMin: 0,
      downtimeMin: 0,
      targetQty: 0,
      actualQty: 0,
      rejectedQty: 0,
      efficiency: null,
    };
    g.entries += 1;
    for (const k of ['totalMin', 'settingMin', 'downtimeMin', 'targetQty', 'actualQty', 'rejectedQty'] as const) {
      g[k] += e[k];
    }
    groups.set(name, g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, efficiency: g.targetQty ? Math.round((g.actualQty / g.targetQty) * 1000) / 10 : null }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

export const reportsService = {
  /** Customer Order Monitoring Register, F/MKT/03. */
  sales(q: ReportQuery): Promise<SalesRegisterRow[]> {
    return rowsOf<SalesRegisterRow>(sql`
      select o.id as "orderId", o.order_no as "orderNo", o.order_date::text as "orderDate", o.po_date::text as "poDate",
        o.po_no as "poNo", c.code as "customerCode", l.part_name as "partName", l.metal, l.qty,
        l.delivery_date::text as "deliveryDate", l.size, l.unit_weight::float8 as "unitWeight",
        round(l.unit_weight * l.qty, 3)::float8 as "requiredKg",
        (select string_agg(w.wo_no, ', ' order by w.wo_no) from work_orders w
          where w.sales_order_line_id = l.id and w.cancelled_at is null) as "woNos",
        d.dates as "dispatchDates", l.dispatched as "dispatchedQty", d.kg::float8 as "dispatchedKg",
        case when o.status in ('open', 'partial') then greatest(l.qty - l.dispatched, 0) else 0 end as "pendingQty",
        round(l.qty * l.rate, 2)::float8 as value, o.status
      from (${SALES_LINES}) l
      join (${SALES_ORDERS}) o on o.id = l.order_id
      join parties c on c.id = o.customer_id
      cross join lateral (
        select string_agg(to_char(x.dispatched_on, 'DD-MM-YYYY'), ', ' order by x.dispatched_on) as dates, sum(x.weight_kg) as kg
        from dispatches x where x.line_id = l.id
      ) d
      where o.cancelled_at is null and o.order_date between ${q.from} and ${q.to}
        and ${q.pendingOnly ? sql`o.status in ('open', 'partial') and l.dispatched < l.qty` : sql`true`}
      order by o.order_date, o.created_at, l.sequence`);
  },

  /** Purchase Order Monitoring Register, F/PUR/02. */
  purchase(q: ReportQuery): Promise<PurchaseRegisterRow[]> {
    return rowsOf<PurchaseRegisterRow>(sql`
      select h.id as "receiptId", h.grn_no as "grnNo", h.grn_date::text as "grnDate", s.name as "supplierName", l.description,
        o.po_no as "poNo", o.order_mode as "orderMode", l.metal, l.size, g.challan_kg::float8 as "challanKg",
        g.qty_kg::float8 as "receivedKg", h.challan_no as "challanNo", h.invoice_no as "invoiceNo", g.qty_nos as "qtyNos",
        coalesce(g.heat_no, g.batch_no) as "heatNo",
        coalesce(round((case when l.rate_basis = 'kg' then g.qty_kg else g.qty_nos end) * l.rate, 2), 0)::float8 as value,
        a.full_name as "receivedBy"
      from goods_receipt_lines g
      join goods_receipts h on h.id = g.receipt_id
      join purchase_order_lines l on l.id = g.po_line_id
      join purchase_orders o on o.id = l.order_id
      join parties s on s.id = h.supplier_id
      left join admins a on a.id = h.created_by
      where h.cancelled_at is null and h.grn_date between ${q.from} and ${q.to}
      order by h.grn_date, h.created_at, g.sequence`);
  },

  /** Monthly Rejection Register, F/QC/07: work orders dispatched in the period, with every stage's rejections. */
  async rejections(q: ReportQuery): Promise<RejectionRegisterRow[]> {
    type Stage = { type: string; rejected: number; rejections: Partial<Record<RejectionReason, number>> | null };
    const rows = await rowsOf<
      Pick<
        RejectionRegisterRow,
        'workOrderId' | 'woNo' | 'dispatchedOn' | 'category' | 'partName' | 'metal' | 'okQty'
      > & {
        stages: Stage[];
      }
    >(sql`
      select w.id as "workOrderId", w.wo_no as "woNo", d.completed_on::text as "dispatchedOn", w.category,
        w.part_name as "partName", w.metal, (d.received_qty - d.rejected_qty) as "okQty",
        (select json_agg(json_build_object('type', s.type, 'rejected', coalesce(s.rejected_qty, 0), 'rejections', s.rejections))
          from work_order_stages s where s.work_order_id = w.id) as stages
      from work_orders w join work_order_stages d on d.work_order_id = w.id and d.type = 'dispatch' and d.status = 'done'
      where w.cancelled_at is null and d.completed_on between ${q.from} and ${q.to}
      order by d.completed_on, w.wo_no`);
    return rows.map(({ stages, ...r }) => {
      const reasons = Object.fromEntries(REJECTION_REASONS.map((k) => [k, 0])) as Record<RejectionReason, number>;
      for (const s of stages) {
        const split = s.rejections ?? { [defaultRejectionReason(s.type)]: s.rejected };
        for (const [k, n] of Object.entries(split)) reasons[k as RejectionReason] += n ?? 0;
      }
      const rejectedQty = stages.reduce((n, s) => n + s.rejected, 0);
      return { ...r, reasons, rejectedQty, totalQty: r.okQty + rejectedQty };
    });
  },

  /** Every invoice number used in the period, cancelled ones included. */
  async invoices(q: ReportQuery): Promise<InvoiceRegisterRow[]> {
    const rows = await rowsOf<
      Omit<InvoiceRegisterRow, 'taxable' | 'cgst' | 'sgst' | 'igst' | 'roundOff' | 'total'> & { amount: number }
    >(sql`
      select i.id as "invoiceId", i.invoice_no as "invoiceNo", i.invoice_date::text as "invoiceDate",
        i.bill_name as "customerName", i.bill_gstin as gstin, i.state_code as "stateCode", i.gst_rate::float8 as "gstRate",
        (i.cancelled_at is not null) as "isCancelled",
        case when i.cancelled_at is null
          then (select sum(round(l.qty * l.rate, 2)) from tax_invoice_lines l where l.invoice_id = i.id) else 0
        end::float8 as amount
      from tax_invoices i where i.invoice_date between ${q.from} and ${q.to}
      order by i.invoice_date, i.created_at`);
    return rows.map(({ amount, ...r }) => {
      const { subTotal, grandTotal, ...tax } = orderTotals(
        [amount],
        r.gstRate,
        r.stateCode,
        currentCompany().stateCode,
      );
      return { ...r, ...tax, taxable: subTotal, total: grandTotal };
    });
  },

  /** Material issued to and returned from work orders. */
  issues(q: ReportQuery): Promise<IssueRegisterRow[]> {
    return rowsOf<IssueRegisterRow>(sql`
      select h.id as "issueId", h.issue_no as "issueNo", h.issued_on::text as "issuedOn", h.kind, w.wo_no as "woNo",
        w.part_name as "partName", s.description, s.metal, s.batch_no as "batchNo", s.heat_no as "heatNo",
        (l.qty_kg * case h.kind when 'issue' then 1 else -1 end)::float8 as kg,
        l.qty_nos * case h.kind when 'issue' then 1 else -1 end as nos, h.issued_to as "issuedTo"
      from material_issue_lines l join material_issues h on h.id = l.issue_id
      join stock_lots s on s.id = l.lot_id join work_orders w on w.id = h.work_order_id
      where h.cancelled_at is null and h.issued_on between ${q.from} and ${q.to}
      order by h.issued_on, h.created_at, l.sequence`);
  },

  /** Daily Production Log, F/PRD/05, totalled by machine and by operator. */
  async production(q: ReportQuery): Promise<ProductionReport> {
    const entries = await findLogs(sql`l.log_date between ${q.from} and ${q.to}`);
    return {
      entries,
      byMachine: summarise(entries, (e) => e.machineCode),
      byOperator: summarise(entries, (e) => e.operatorName),
    };
  },
};
