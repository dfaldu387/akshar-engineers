import {
  ORDER_MODES,
  REJECTION_REASONS,
  REJECTION_REASON_LABELS,
  round2,
  GST_STATES,
  type InvoiceRegisterRow,
  type IssueRegisterRow,
  type ProductionLogEntry,
  type ProductionSummaryRow,
  type PurchaseRegisterRow,
  type RejectionRegisterRow,
  type SalesRegisterRow,
} from '@akshar/shared';
import type { CsvValue } from '../../lib/csv';
import { formatDay, formatMoney, formatNumber } from '../../lib/format';

/** One definition drives the screen table, the CSV file and the printed sheet, so they cannot differ. */
export interface ReportColumn<T> {
  header: string;
  value: (row: T) => CsvValue;
  /** Numbers are right aligned and shown to this precision. */
  number?: 'count' | 'kg' | 'money' | 'percent';
  total?: boolean;
  /** Links the cell to a page. */
  to?: (row: T) => string;
}

const day = (d: string | null) => (d ? formatDay(d) : null);
const PRECISE = { kg: 3, money: 2, percent: 1 };

export function show<T>(column: ReportColumn<T>, value: CsvValue): string {
  if (value === null || value === undefined || value === '') return '–';
  if (typeof value === 'string' || !column.number) return String(value);
  if (column.number === 'count') return formatNumber(value);
  return column.number === 'money' ? formatMoney(value) : value.toFixed(PRECISE[column.number]);
}

export function totalOf<T>(column: ReportColumn<T>, rows: T[]): CsvValue {
  // Nothing recorded is shown as blank, not as zero.
  if (!column.total || rows.every((r) => column.value(r) === null)) return null;
  const sum = rows.reduce((n, r) => n + Number(column.value(r) ?? 0), 0);
  return column.number === 'kg' ? Number(sum.toFixed(3)) : round2(sum);
}

export const SALES_COLUMNS: ReportColumn<SalesRegisterRow>[] = [
  { header: 'OA date', value: (r) => day(r.orderDate) },
  { header: 'Order No.', value: (r) => r.orderNo, to: (r) => `/sales-orders/${r.orderId}` },
  { header: 'PO date', value: (r) => day(r.poDate) },
  { header: 'PO No.', value: (r) => r.poNo },
  { header: 'Customer', value: (r) => r.customerCode },
  { header: 'Part', value: (r) => r.partName },
  { header: 'Metal', value: (r) => r.metal },
  { header: 'Qty', value: (r) => r.qty, number: 'count', total: true },
  { header: 'Delivery', value: (r) => day(r.deliveryDate) },
  { header: 'RM size', value: (r) => r.size },
  { header: 'Wt./pc', value: (r) => r.unitWeight, number: 'kg' },
  { header: 'Reqd. wt.', value: (r) => r.requiredKg, number: 'kg', total: true },
  { header: 'P.C. No.', value: (r) => r.woNos },
  { header: 'Dispatched on', value: (r) => r.dispatchDates },
  { header: 'Disp. qty', value: (r) => r.dispatchedQty, number: 'count', total: true },
  { header: 'Disp. wt.', value: (r) => r.dispatchedKg, number: 'kg', total: true },
  { header: 'Pending', value: (r) => r.pendingQty, number: 'count', total: true },
  { header: 'Value (₹)', value: (r) => r.value, number: 'money', total: true },
];

export const INVOICE_COLUMNS: ReportColumn<InvoiceRegisterRow>[] = [
  { header: 'Date', value: (r) => day(r.invoiceDate) },
  { header: 'Invoice No.', value: (r) => r.invoiceNo, to: (r) => `/invoices/${r.invoiceId}` },
  { header: 'Customer', value: (r) => (r.isCancelled ? `${r.customerName} (cancelled)` : r.customerName) },
  { header: 'GSTIN', value: (r) => r.gstin },
  { header: 'Place of supply', value: (r) => `${r.stateCode}-${GST_STATES[r.stateCode as keyof typeof GST_STATES]}` },
  { header: 'GST %', value: (r) => r.gstRate, number: 'count' },
  { header: 'Taxable (₹)', value: (r) => r.taxable, number: 'money', total: true },
  { header: 'CGST', value: (r) => r.cgst, number: 'money', total: true },
  { header: 'SGST', value: (r) => r.sgst, number: 'money', total: true },
  { header: 'IGST', value: (r) => r.igst, number: 'money', total: true },
  { header: 'Round off', value: (r) => r.roundOff, number: 'money', total: true },
  { header: 'Total (₹)', value: (r) => r.total, number: 'money', total: true },
];

export const ISSUE_COLUMNS: ReportColumn<IssueRegisterRow>[] = [
  { header: 'Date', value: (r) => day(r.issuedOn) },
  { header: 'Issue No.', value: (r) => r.issueNo, to: (r) => `/material-issues/${r.issueId}` },
  { header: 'Type', value: (r) => (r.kind === 'issue' ? 'Issue' : 'Return') },
  { header: 'WO No.', value: (r) => r.woNo },
  { header: 'Part', value: (r) => r.partName },
  { header: 'Material', value: (r) => r.description },
  { header: 'Metal', value: (r) => r.metal },
  { header: 'Batch', value: (r) => r.batchNo },
  { header: 'Heat No.', value: (r) => r.heatNo },
  { header: 'Kg', value: (r) => r.kg, number: 'kg', total: true },
  { header: 'Nos', value: (r) => r.nos, number: 'count', total: true },
  { header: 'Issued to', value: (r) => r.issuedTo },
];

export const PURCHASE_COLUMNS: ReportColumn<PurchaseRegisterRow>[] = [
  { header: 'Date', value: (r) => day(r.grnDate) },
  { header: 'GRN No.', value: (r) => r.grnNo, to: (r) => `/goods-receipts/${r.receiptId}` },
  { header: 'Supplier', value: (r) => r.supplierName },
  { header: 'Item', value: (r) => r.description },
  { header: 'PO No.', value: (r) => r.poNo },
  { header: 'Mode', value: (r) => ORDER_MODES[r.orderMode] },
  { header: 'Metal', value: (r) => r.metal },
  { header: 'Size', value: (r) => r.size },
  { header: 'Challan wt.', value: (r) => r.challanKg, number: 'kg', total: true },
  { header: 'Recd. wt.', value: (r) => r.receivedKg, number: 'kg', total: true },
  { header: 'Challan No.', value: (r) => r.challanNo },
  { header: 'Invoice No.', value: (r) => r.invoiceNo },
  { header: 'Qty', value: (r) => r.qtyNos, number: 'count', total: true },
  { header: 'Heat No.', value: (r) => r.heatNo },
  { header: 'Value (₹)', value: (r) => r.value, number: 'money', total: true },
  { header: 'Received by', value: (r) => r.receivedBy },
];

export const REJECTION_COLUMNS: ReportColumn<RejectionRegisterRow>[] = [
  { header: 'Dispatch date', value: (r) => day(r.dispatchedOn) },
  { header: 'Category', value: (r) => r.category.toUpperCase() },
  { header: 'Part', value: (r) => r.partName },
  { header: 'Metal', value: (r) => r.metal },
  { header: 'WO No.', value: (r) => r.woNo, to: (r) => `/work-orders/${r.workOrderId}` },
  { header: 'Total', value: (r) => r.totalQty, number: 'count', total: true },
  { header: 'OK', value: (r) => r.okQty, number: 'count', total: true },
  { header: 'Rejected', value: (r) => r.rejectedQty, number: 'count', total: true },
  ...REJECTION_REASONS.map((reason): ReportColumn<RejectionRegisterRow> => ({
    header: REJECTION_REASON_LABELS[reason],
    value: (r) => r.reasons[reason],
    number: 'count',
    total: true,
  })),
  {
    header: 'Rejection %',
    value: (r) => (r.totalQty ? round2((r.rejectedQty / r.totalQty) * 100) : null),
    number: 'percent',
  },
];

export const LOG_COLUMNS: ReportColumn<ProductionLogEntry>[] = [
  { header: 'Date', value: (r) => day(r.logDate) },
  { header: 'Machine', value: (r) => r.machineCode },
  { header: 'Operator', value: (r) => r.operatorName },
  { header: 'WO No.', value: (r) => r.woNo },
  { header: 'Part', value: (r) => r.partName },
  { header: 'Metal', value: (r) => r.metal },
  { header: 'Setup', value: (r) => r.setup },
  { header: 'Start', value: (r) => r.startTime },
  { header: 'End', value: (r) => r.endTime },
  { header: 'Cycle (s)', value: (r) => r.cycleTimeSec, number: 'count' },
  { header: 'Total min', value: (r) => r.totalMin, number: 'count', total: true },
  { header: 'Setting', value: (r) => r.settingMin, number: 'count', total: true },
  { header: 'Downtime', value: (r) => r.downtimeMin, number: 'count', total: true },
  { header: 'Downtime reason', value: (r) => r.downtimeReason },
  { header: 'Target', value: (r) => r.targetQty, number: 'count', total: true },
  { header: 'Actual', value: (r) => r.actualQty, number: 'count', total: true },
  { header: 'Rejected', value: (r) => r.rejectedQty, number: 'count', total: true },
  { header: 'Eff. %', value: (r) => r.efficiency, number: 'percent' },
];

export const summaryColumns = (name: string): ReportColumn<ProductionSummaryRow>[] => [
  { header: name, value: (r) => r.name },
  { header: 'Entries', value: (r) => r.entries, number: 'count', total: true },
  { header: 'Downtime', value: (r) => r.downtimeMin, number: 'count', total: true },
  { header: 'Target', value: (r) => r.targetQty, number: 'count', total: true },
  { header: 'Actual', value: (r) => r.actualQty, number: 'count', total: true },
  { header: 'Rejected', value: (r) => r.rejectedQty, number: 'count', total: true },
  { header: 'Eff. %', value: (r) => r.efficiency, number: 'percent' },
];
