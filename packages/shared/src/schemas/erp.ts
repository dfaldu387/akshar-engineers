import { z } from 'zod';
import {
  GST_STATES,
  ITEM_GROUPS,
  ITEM_TYPES,
  MACHINE_PROCESSES,
  MATERIAL_KIND_KEYS,
  ORDER_MODE_KEYS,
  ORDER_STATUSES,
} from '../constants/erp.js';
import { JOB_CARD_STATUSES } from '../constants/planning.js';
import { shiftMinutes } from '../lib/production.js';
import { pageQuerySchema } from './admin.js';
import {
  amountField,
  blankToNull,
  dateField,
  documentNo,
  hsnField,
  optionalDate,
  optionalHsn,
  optionalId,
  optionalInt,
  optionalWeight,
  requiredId,
  requiredInt,
  requiredText,
  text,
} from './fields.js';

const search = z.string().trim().max(100).optional().default('');
const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => v === 'true');

/* Customers and suppliers */

export const optionalEmail = z.preprocess(
  (v) => (v === '' || v === undefined ? null : v),
  z.email('Enter a valid email').max(254).nullable(),
);
export const stateCodeField = z.string().refine((v) => v in GST_STATES, 'Choose the state');

const partyFields = {
  name: requiredText('Name', 200),
  contactPerson: text(120),
  phone: text(40),
  email: optionalEmail,
  gstin: text(15).transform((v) => v?.toUpperCase() ?? null),
  stateCode: stateCodeField,
  address: text(500),
  isActive: z.boolean().default(true),
};
export const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;
export const checkGstin = (v: { gstin: string | null; stateCode: string }, ctx: z.RefinementCtx) => {
  if (!v.gstin) return;
  if (!GSTIN_PATTERN.test(v.gstin)) {
    ctx.addIssue({ code: 'custom', path: ['gstin'], message: 'Enter a valid 15-character GSTIN' });
  } else if (v.gstin.slice(0, 2) !== v.stateCode) {
    ctx.addIssue({ code: 'custom', path: ['stateCode'], message: `State does not match the GSTIN ${v.gstin}` });
  }
};
/** Customers are known on the shop floor by their code, so it is required; suppliers go by name. */
export const customerSchema = z
  .object({ code: requiredText('Customer code', 40), city: text(100), ...partyFields })
  .superRefine(checkGstin);
export const supplierSchema = z.object({ code: text(40), ...partyFields }).superRefine(checkGstin);
export type PartyInput = z.infer<typeof supplierSchema> & { city?: string | null };
export const partyListQuerySchema = pageQuerySchema.extend({ search, includeInactive: flag });
export type PartyListQuery = z.infer<typeof partyListQuerySchema>;

/* Sales */

const gstRate = amountField('GST rate', 40);
const MAX_LINES = 50;

export const salesOrderSchema = z.object({
  orderNo: documentNo,
  orderDate: dateField,
  customerId: requiredId('Customer'),
  poNo: text(60),
  poDate: optionalDate,
  deliveryTerms: text(200),
  paymentTerms: text(120),
  gstRate,
  remarks: text(1000),
  lines: z
    .array(
      z.object({
        id: optionalId,
        partCode: text(60),
        partName: requiredText('Part name', 200),
        size: text(80),
        metal: requiredText('Metal', 40),
        qty: requiredInt('Quantity', 1),
        rate: amountField('Rate', 9_999_999),
        unitWeight: optionalWeight,
        deliveryDate: optionalDate,
        remark: text(500),
      }),
    )
    .min(1, 'Add at least one item')
    .max(MAX_LINES),
});
export type SalesOrderInput = z.infer<typeof salesOrderSchema>;
export const lineRemarkSchema = z.object({ remark: text(500) });

export const dispatchSchema = z.object({
  lineId: requiredId('Item'),
  dispatchedOn: dateField,
  qty: requiredInt('Quantity', 1),
  weightKg: optionalWeight,
  invoiceNo: text(60),
  note: text(500),
});
export type DispatchInput = z.infer<typeof dispatchSchema>;

export const orderListQuerySchema = pageQuerySchema.extend({
  search,
  status: z.enum(ORDER_STATUSES).optional(),
  overdue: flag,
});
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

/* Purchase */

export const purchaseOrderSchema = z.object({
  poNo: documentNo,
  orderDate: dateField,
  supplierId: requiredId('Supplier'),
  orderMode: z.enum(ORDER_MODE_KEYS),
  reference: text(120),
  transport: text(120),
  paymentTerms: text(120),
  deliveryPeriod: text(120),
  terms: text(2000),
  gstRate,
  lines: z
    .array(
      z
        .object({
          id: optionalId,
          itemCode: text(60),
          description: requiredText('Description', 200),
          size: text(80),
          metal: requiredText('Metal', 40),
          hsnCode: optionalHsn,
          woNo: text(30).transform((v) => v?.toUpperCase() ?? null),
          deliveryDate: optionalDate,
          qtyNos: optionalInt,
          qtyKg: optionalWeight,
          rateBasis: z.enum(['kg', 'nos']),
          rate: amountField('Rate', 9_999_999),
        })
        .superRefine((l, ctx) => {
          const key = l.rateBasis === 'kg' ? 'qtyKg' : 'qtyNos';
          if (!l[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required for this rate' });
        }),
    )
    .min(1, 'Add at least one item')
    .max(MAX_LINES),
});
export type PurchaseOrderInput = z.infer<typeof purchaseOrderSchema>;

export const goodsReceiptSchema = z.object({
  grnNo: documentNo,
  grnDate: dateField,
  supplierId: requiredId('Supplier'),
  challanNo: text(60),
  challanDate: optionalDate,
  invoiceNo: text(60),
  invoiceDate: optionalDate,
  note: text(1000),
  lines: z
    .array(
      z.object({
        poLineId: requiredId('Item'),
        batchNo: text(60),
        heatNo: text(60),
        qtyNos: optionalInt,
        challanKg: optionalWeight,
        qtyKg: optionalWeight,
      }),
    )
    .min(1, 'Add at least one item')
    .max(MAX_LINES),
});
export type GoodsReceiptInput = z.infer<typeof goodsReceiptSchema>;
export const receiptListQuerySchema = pageQuerySchema.extend({ search });
export type ReceiptListQuery = z.infer<typeof receiptListQuerySchema>;

/* Production floor */

export const machineSchema = z.object({
  code: requiredText('Machine No.', 20).transform((v) => v.toUpperCase()),
  process: z.enum(MACHINE_PROCESSES),
  isActive: z.boolean().default(true),
});
export type MachineInput = z.infer<typeof machineSchema>;

/** A name added to the operator drop-down. It is stored with the entry it is used on. */
export const operatorSchema = z.object({
  name: requiredText('Operator name', 80).transform((v) => v.toUpperCase()),
});
export type OperatorInput = z.infer<typeof operatorSchema>;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time');
const minutes = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? 0 : v),
  z.coerce.number().int().min(0).max(100_000),
);
const woNo = requiredText('Work order', 30).transform((v) => v.toUpperCase());

export const productionLogSchema = z
  .object({
    logDate: dateField,
    machineId: requiredId('Machine'),
    operatorName: requiredText('Operator', 80),
    woNo,
    setup: text(40),
    cycleTimeSec: requiredInt('Cycle time', 1),
    startTime: time,
    endTime: time,
    actualQty: requiredInt('Actual quantity', 0),
    rejectedQty: requiredInt('Rejected quantity', 0),
    setterName: text(80),
    settingMin: minutes,
    downtimeMin: minutes,
    downtimeReason: text(200),
    remark: text(500),
    jobCardId: optionalId,
  })
  .superRefine((v, ctx) => {
    if (v.rejectedQty > v.actualQty) {
      ctx.addIssue({ code: 'custom', path: ['rejectedQty'], message: 'Cannot exceed the actual quantity' });
    }
    if (v.settingMin + v.downtimeMin > shiftMinutes(v.startTime, v.endTime)) {
      ctx.addIssue({ code: 'custom', path: ['downtimeMin'], message: 'Setting and downtime exceed the time worked' });
    }
    if (v.downtimeMin > 0 && !v.downtimeReason) {
      ctx.addIssue({ code: 'custom', path: ['downtimeReason'], message: 'Give a reason for the downtime' });
    }
  });
export type ProductionLogInput = z.infer<typeof productionLogSchema>;

export const jobCardSchema = z.object({
  stageId: requiredId('Operation'),
  issuedOn: dateField,
  machineId: requiredId('Machine'),
  /** May be left open and written on the printed card. */
  operatorName: text(80).transform((v) => v?.toUpperCase() ?? null),
  setup: text(40),
  qty: requiredInt('Quantity', 1),
  cycleTimeSec: requiredInt('Cycle time', 1),
  instructions: text(1000),
});
export type JobCardInput = z.infer<typeof jobCardSchema>;
export const jobCardListQuerySchema = pageQuerySchema.extend({
  search,
  status: z.enum(JOB_CARD_STATUSES).optional(),
  machineId: z.uuid().optional(),
  workOrderId: z.uuid().optional(),
});
export type JobCardListQuery = z.infer<typeof jobCardListQuerySchema>;

export const machinePlanSchema = z.object({
  machineId: requiredId('Machine'),
  woNo,
  setup: text(40),
  qty: requiredInt('Quantity', 1),
  cycleTimeSec: requiredInt('Cycle time', 1),
  startAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, 'Enter the start date and time'),
  settingMin: minutes,
  downtimeMin: minutes,
  remarks: text(500),
});
export type MachinePlanInput = z.infer<typeof machinePlanSchema>;

/* Parts and materials list */

export const itemSchema = z
  .object({
    type: z.enum(ITEM_TYPES),
    /** Raw material only. */
    materialKind: z.preprocess(blankToNull, z.enum(MATERIAL_KIND_KEYS).nullable()),
    hsnCode: optionalHsn,
    code: text(60),
    name: requiredText('Name', 200),
    metal: requiredText('Metal', 40),
    size: text(80),
    rawWeight: optionalWeight,
    finishWeight: optionalWeight,
    drawingNo: text(80),
    drawingRev: text(20),
    note: text(500),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'material' && !v.materialKind) {
      ctx.addIssue({ code: 'custom', path: ['materialKind'], message: 'Choose the type' });
    }
  });
export type ItemInput = z.infer<typeof itemSchema>;
export const itemListQuerySchema = pageQuerySchema.extend({
  search,
  type: z.enum(ITEM_TYPES).optional(),
  group: z.enum(ITEM_GROUPS).optional(),
  materialKind: z.enum(MATERIAL_KIND_KEYS).optional(),
  includeInactive: flag,
});
export type ItemListQuery = z.infer<typeof itemListQuerySchema>;

/* Stock */

export const stockListQuerySchema = pageQuerySchema.extend({ search, includeEmpty: flag });
export type StockListQuery = z.infer<typeof stockListQuerySchema>;

/** Material already in the store when the system was started. */
export const openingStockSchema = z
  .object({
    receivedOn: dateField,
    itemCode: text(60),
    description: requiredText('Description', 200),
    size: text(80),
    metal: requiredText('Metal', 40),
    batchNo: text(60),
    heatNo: text(60),
    qtyKg: optionalWeight,
    qtyNos: optionalInt,
    rate: z.preprocess(
      (v) => (v === '' || v === undefined ? null : v),
      z.coerce.number().min(0).max(9_999_999).nullable(),
    ),
    rateBasis: z.enum(['kg', 'nos']),
    note: text(500),
  })
  .superRefine((v, ctx) => {
    if (!v.qtyKg && !v.qtyNos) {
      ctx.addIssue({ code: 'custom', path: ['qtyKg'], message: 'Enter the weight or the number of pieces' });
    } else if (v.rate && !(v.rateBasis === 'kg' ? v.qtyKg : v.qtyNos)) {
      ctx.addIssue({ code: 'custom', path: ['rateBasis'], message: 'There is no quantity in this unit' });
    }
  });
export type OpeningStockInput = z.infer<typeof openingStockSchema>;

/** What was physically counted. The difference is worked out and kept. */
export const stockCountSchema = z.object({
  countedOn: dateField,
  countedKg: optionalWeight,
  countedNos: optionalInt,
  reason: requiredText('Reason', 200),
});
export type StockCountInput = z.infer<typeof stockCountSchema>;

export const materialIssueSchema = z.object({
  kind: z.enum(['issue', 'return']),
  issueNo: documentNo,
  issuedOn: dateField,
  woNo,
  issuedTo: text(80),
  note: text(500),
  lines: z
    .array(z.object({ lotId: requiredId('Material'), qtyKg: optionalWeight, qtyNos: optionalInt }))
    .min(1, 'Add at least one item')
    .max(MAX_LINES),
});
export type MaterialIssueInput = z.infer<typeof materialIssueSchema>;

/* Tax invoices */

/** GST allows at most 16 characters: letters, digits, "/" and "-". */
export const invoiceSchema = z.object({
  invoiceNo: documentNo.refine((v) => v === null || /^[A-Z0-9/-]{1,16}$/.test(v), {
    message: 'Use up to 16 letters, digits, / or -',
  }),
  invoiceDate: dateField,
  customerId: requiredId('Customer'),
  shipTo: text(500),
  paymentTerms: text(120),
  transport: text(120),
  vehicleNo: text(20).transform((v) => v?.toUpperCase() ?? null),
  ewayBillNo: text(20),
  remarks: text(1000),
  lines: z
    .array(
      z.object({
        dispatchId: requiredId('Dispatch'),
        hsnCode: hsnField,
      }),
    )
    .min(1, 'Choose at least one dispatch')
    .max(MAX_LINES),
});
export type InvoiceInput = z.infer<typeof invoiceSchema>;

/** For goods billed outside this system. Blank puts the dispatch back on the list to be invoiced. */
export const externalInvoiceSchema = z.object({ invoiceNo: text(60) });
export type ExternalInvoiceInput = z.infer<typeof externalInvoiceSchema>;

/* Reports */

export const reportQuerySchema = z
  .object({ from: dateField, to: dateField, pendingOnly: flag })
  .refine((v) => v.from <= v.to, { path: ['to'], message: 'The end date is before the start date' })
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) <= 366 * 86_400_000, {
    path: ['to'],
    message: 'Choose a period of up to one year',
  });
export type ReportQuery = z.infer<typeof reportQuerySchema>;
