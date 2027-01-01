import type {
  ItemType,
  MaterialKind,
  MachineProcess,
  OrderMode,
  OrderStatus,
  PartCategory,
  RateBasis,
  RejectionReason,
} from '../constants/erp.js';
import type { OrderTotals } from '../lib/money.js';
import type { LogFigures } from '../lib/production.js';
import type { JobCardStatus, JobState, StageType } from '../constants/planning.js';

/* All dates are YYYY-MM-DD and all local times are the shop's (IST). */

export interface Party {
  id: string;
  code: string | null;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  stateCode: string;
  /** Asked for customers only; suppliers have a full address. */
  city: string | null;
  address: string | null;
  isActive: boolean;
}

/** A part or material saved once and picked on orders, work orders and stock entries. */
export interface Item {
  id: string;
  type: ItemType;
  /** Raw material only. Null on material saved before there were kinds. */
  materialKind: MaterialKind | null;
  hsnCode: string | null;
  code: string | null;
  name: string;
  metal: string;
  size: string | null;
  rawWeight: number | null;
  finishWeight: number | null;
  drawingNo: string | null;
  drawingRev: string | null;
  note: string | null;
  isActive: boolean;
}

export interface OrderListItem {
  id: string;
  /** Order number for sales, PO number for purchase. */
  number: string;
  orderDate: string;
  partyCode: string | null;
  partyName: string;
  reference: string | null;
  lines: number;
  /** Lines still to be dispatched or received. */
  pendingLines: number;
  /** Earliest delivery date among pending lines. */
  dueDate: string | null;
  isOverdue: boolean;
  /** Before tax. */
  value: number;
  status: OrderStatus;
}

export interface SalesOrderLine {
  id: string;
  partCode: string | null;
  partName: string;
  size: string | null;
  metal: string;
  qty: number;
  rate: number;
  unitWeight: number | null;
  deliveryDate: string | null;
  remark: string | null;
  dispatched: number;
  workOrders: Array<{ id: string; woNo: string; state: JobState; stage: string | null }>;
}

export interface Dispatch {
  id: string;
  lineId: string;
  dispatchedOn: string;
  qty: number;
  weightKg: number | null;
  invoiceNo: string | null;
  /** Set when a tax invoice was raised here; otherwise invoiceNo was typed in by hand. */
  invoiceId: string | null;
  note: string | null;
  /** Set when the dispatch was recorded by completing the work order's Dispatch stage. */
  workOrderNo: string | null;
}

export interface SalesOrderDetail {
  id: string;
  orderNo: string;
  orderDate: string;
  customer: Party;
  poNo: string | null;
  poDate: string | null;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  gstRate: number;
  stateCode: string;
  remarks: string | null;
  status: OrderStatus;
  createdBy: string | null;
  lines: SalesOrderLine[];
  dispatches: Dispatch[];
  totals: OrderTotals;
}

export interface PurchaseOrderLine {
  id: string;
  itemCode: string | null;
  description: string;
  size: string | null;
  metal: string;
  hsnCode: string | null;
  woNo: string | null;
  deliveryDate: string | null;
  qtyNos: number | null;
  qtyKg: number | null;
  rateBasis: RateBasis;
  rate: number;
  receivedNos: number;
  receivedKg: number;
}

export interface PurchaseOrderDetail {
  id: string;
  poNo: string;
  orderDate: string;
  supplier: Party;
  orderMode: OrderMode;
  reference: string | null;
  transport: string | null;
  paymentTerms: string | null;
  deliveryPeriod: string | null;
  terms: string | null;
  gstRate: number;
  stateCode: string;
  status: OrderStatus;
  createdBy: string | null;
  lines: PurchaseOrderLine[];
  receipts: Array<{ id: string; grnNo: string; grnDate: string }>;
  totals: OrderTotals;
}

/** A purchase order line that can still be received against. */
export interface OpenPurchaseLine extends PurchaseOrderLine {
  poNo: string;
}

export interface GoodsReceiptListItem {
  id: string;
  grnNo: string;
  grnDate: string;
  supplierName: string;
  challanNo: string | null;
  invoiceNo: string | null;
  poNos: string;
  qtyNos: number;
  qtyKg: number;
  isCancelled: boolean;
}

export interface GoodsReceiptDetail {
  id: string;
  grnNo: string;
  grnDate: string;
  supplier: Party;
  challanNo: string | null;
  challanDate: string | null;
  invoiceNo: string | null;
  invoiceDate: string | null;
  note: string | null;
  isCancelled: boolean;
  createdBy: string | null;
  lines: Array<{
    id: string;
    poId: string;
    poNo: string;
    poDate: string;
    itemCode: string | null;
    description: string;
    size: string | null;
    metal: string;
    batchNo: string | null;
    heatNo: string | null;
    qtyNos: number | null;
    challanKg: number | null;
    qtyKg: number | null;
    rate: number;
    rateBasis: RateBasis;
  }>;
}

export interface Machine {
  id: string;
  code: string;
  process: MachineProcess;
  isActive: boolean;
}

/** A work order as offered in the drop-downs. */
export interface WorkOrderChoice {
  woNo: string;
  partName: string;
  metal: string;
  jobQty: number;
  isOpen: boolean;
}

export interface ProductionOptions {
  machines: Machine[];
  /** Open jobs, and those finished lately: a shift may be written down after the job is done. */
  workOrders: Array<WorkOrderChoice & { hasMachineWork: boolean }>;
  operators: string[];
  /** Cards that are issued or running. */
  jobCards: Array<
    Pick<
      JobCardListItem,
      | 'id'
      | 'cardNo'
      | 'woNo'
      | 'stageName'
      | 'machineId'
      | 'operatorName'
      | 'setup'
      | 'cycleTimeSec'
      | 'qty'
      | 'madeQty'
    >
  >;
}

/** One operation of a work order, given to one machine and operator. */
export interface JobCardListItem {
  id: string;
  cardNo: string;
  issuedOn: string;
  status: JobCardStatus;
  workOrderId: string;
  woNo: string;
  customerCode: string;
  partName: string;
  metal: string;
  deliveryDate: string | null;
  stageId: string;
  stageName: string;
  stageType: StageType;
  machineId: string;
  machineCode: string;
  operatorName: string | null;
  setup: string | null;
  qty: number;
  cycleTimeSec: number;
  /** From the production log entries made on this card. */
  madeQty: number;
  rejectedQty: number;
  workedMin: number;
  startedOn: string | null;
  /** Closed by hand, so it can be opened again. */
  isClosed: boolean;
}

export interface JobCardDetail extends JobCardListItem {
  instructions: string | null;
  jobQty: number;
  partCode: string | null;
  size: string | null;
  drawingNo: string | null;
  drawingRev: string | null;
  batchNo: string | null;
  heatNo: string | null;
  createdBy: string | null;
  logs: ProductionLogEntry[];
}

/** What the form for a new job card needs to know about a work order. */
export interface JobCardJob {
  workOrderId: string;
  woNo: string;
  partName: string;
  metal: string;
  jobQty: number;
  /** Open machine stages, with the pieces already put on cards for each setup. */
  stages: Array<{
    id: string;
    name: string;
    type: StageType;
    cards: Array<{ setup: string | null; qty: number }>;
  }>;
}

export interface ProductionLogEntry extends LogFigures {
  id: string;
  logDate: string;
  machineId: string;
  machineCode: string;
  process: MachineProcess;
  operatorName: string;
  workOrderId: string;
  woNo: string;
  partName: string;
  metal: string;
  setup: string | null;
  cycleTimeSec: number;
  startTime: string;
  endTime: string;
  actualQty: number;
  rejectedQty: number;
  setterName: string | null;
  settingMin: number;
  downtimeMin: number;
  downtimeReason: string | null;
  remark: string | null;
  jobCardId: string | null;
  jobCardNo: string | null;
}

export interface MachinePlanItem {
  id: string;
  machineId: string;
  workOrderId: string;
  woNo: string;
  customerCode: string;
  partName: string;
  size: string | null;
  metal: string;
  setup: string | null;
  qty: number;
  cycleTimeSec: number;
  startAt: string;
  endAt: string;
  settingMin: number;
  downtimeMin: number;
  deliveryDate: string | null;
  remarks: string | null;
  /** Pieces logged on this machine for the same work order and setup since the planned start date. */
  producedQty: number;
  isDone: boolean;
  /** Starts before the previous job on the machine is due to end. */
  overlaps: boolean;
  /** Planned to end after the delivery date. */
  isLate: boolean;
}

/** F/MKT/03 */
export interface SalesRegisterRow {
  orderId: string;
  orderNo: string;
  orderDate: string;
  poDate: string | null;
  poNo: string | null;
  customerCode: string;
  partName: string;
  metal: string;
  qty: number;
  deliveryDate: string | null;
  size: string | null;
  unitWeight: number | null;
  requiredKg: number | null;
  woNos: string | null;
  dispatchDates: string | null;
  dispatchedQty: number;
  dispatchedKg: number | null;
  pendingQty: number;
  value: number;
  status: OrderStatus;
}

/** F/PUR/02 */
export interface PurchaseRegisterRow {
  receiptId: string;
  grnNo: string;
  grnDate: string;
  supplierName: string;
  description: string;
  poNo: string;
  orderMode: OrderMode;
  metal: string;
  size: string | null;
  challanKg: number | null;
  receivedKg: number | null;
  challanNo: string | null;
  invoiceNo: string | null;
  qtyNos: number | null;
  heatNo: string | null;
  value: number;
  receivedBy: string | null;
}

/** F/QC/07 */
export interface RejectionRegisterRow {
  workOrderId: string;
  woNo: string;
  dispatchedOn: string;
  category: PartCategory;
  partName: string;
  metal: string;
  totalQty: number;
  okQty: number;
  rejectedQty: number;
  reasons: Record<RejectionReason, number>;
}

/** F/PRD/05, with totals the paper sheet leaves to be worked out by hand. */
export interface ProductionReport {
  entries: ProductionLogEntry[];
  byMachine: ProductionSummaryRow[];
  byOperator: ProductionSummaryRow[];
}
export interface ProductionSummaryRow {
  name: string;
  entries: number;
  totalMin: number;
  settingMin: number;
  downtimeMin: number;
  targetQty: number;
  actualQty: number;
  rejectedQty: number;
  efficiency: number | null;
}

/* Stock */

/** Material received together: one line of a goods receipt, or an opening balance. */
export interface StockLot {
  id: string;
  receivedOn: string;
  /** Null for opening stock. */
  receipt: { id: string; grnNo: string; supplierName: string } | null;
  itemCode: string | null;
  description: string;
  size: string | null;
  metal: string;
  batchNo: string | null;
  heatNo: string | null;
  /** Null when the lot is not counted in that unit. */
  qtyKg: number | null;
  qtyNos: number | null;
  balanceKg: number | null;
  balanceNos: number | null;
  /** Null without purchase.view, and for opening stock entered without a rate. */
  value: number | null;
}
export interface StockList {
  items: StockLot[];
  totals: { lots: number; kg: number; nos: number; value: number | null };
}
export interface StockMove {
  id: string;
  date: string;
  kind: 'received' | 'opening' | 'issue' | 'return' | 'count';
  /** Document number or, for a count, the reason. */
  reference: string | null;
  workOrderNo: string | null;
  kg: number | null;
  nos: number | null;
  by: string | null;
}
export interface StockLotDetail extends StockLot {
  note: string | null;
  moves: StockMove[];
}

export interface MaterialIssueListItem {
  id: string;
  issueNo: string;
  issuedOn: string;
  kind: 'issue' | 'return';
  workOrderId: string;
  woNo: string;
  partName: string;
  materials: string;
  kg: number;
  nos: number;
  isCancelled: boolean;
}
export interface MaterialIssueDetail extends Omit<MaterialIssueListItem, 'materials' | 'kg' | 'nos'> {
  jobMetal: string;
  jobQty: number;
  issuedTo: string | null;
  note: string | null;
  createdBy: string | null;
  lines: Array<{
    id: string;
    lotId: string;
    description: string;
    size: string | null;
    metal: string;
    batchNo: string | null;
    heatNo: string | null;
    qtyKg: number | null;
    qtyNos: number | null;
  }>;
}
/** Everything needed to fill in an issue or return for one work order. */
export interface IssueJob {
  id: string;
  woNo: string;
  partName: string;
  metal: string;
  size: string | null;
  jobQty: number;
  /** Raw weight per piece × job quantity. */
  requiredKg: number | null;
  issuedKg: number;
  canIssue: boolean;
  /** Net quantity still out per lot, which is the most that can come back. */
  out: Array<{ lotId: string; label: string; kg: number; nos: number }>;
}

/* Tax invoices */

/** A dispatch that has not been invoiced. */
export interface UnbilledDispatch {
  id: string;
  customerId: string;
  customerName: string;
  orderId: string;
  orderNo: string;
  poNo: string | null;
  partCode: string | null;
  partName: string;
  size: string | null;
  metal: string;
  dispatchedOn: string;
  qty: number;
  rate: number;
  gstRate: number;
  /** HSN code used the last time this part was invoiced. */
  hsnCode: string | null;
}
export interface InvoiceListItem {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  customerName: string;
  orderNos: string;
  taxable: number;
  grandTotal: number;
  isCancelled: boolean;
}
export interface InvoiceDetail {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  /** As they stood when the invoice was raised. */
  billTo: { name: string; address: string | null; gstin: string | null; stateCode: string };
  shipTo: string | null;
  gstRate: number;
  paymentTerms: string | null;
  transport: string | null;
  vehicleNo: string | null;
  ewayBillNo: string | null;
  remarks: string | null;
  isCancelled: boolean;
  createdBy: string | null;
  lines: Array<{
    id: string;
    orderId: string | null;
    orderNo: string;
    poNo: string | null;
    partCode: string | null;
    partName: string;
    size: string | null;
    metal: string;
    hsnCode: string;
    qty: number;
    rate: number;
  }>;
  totals: OrderTotals;
}

export interface InvoiceRegisterRow {
  invoiceId: string;
  invoiceNo: string;
  invoiceDate: string;
  customerName: string;
  gstin: string | null;
  stateCode: string;
  gstRate: number;
  isCancelled: boolean;
  /** All zero for a cancelled invoice, which stays listed because its number is used up. */
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
}
export interface IssueRegisterRow {
  issueId: string;
  issueNo: string;
  issuedOn: string;
  kind: 'issue' | 'return';
  woNo: string;
  partName: string;
  description: string;
  metal: string;
  batchNo: string | null;
  heatNo: string | null;
  /** Negative for a return. */
  kg: number | null;
  nos: number | null;
  issuedTo: string | null;
}
