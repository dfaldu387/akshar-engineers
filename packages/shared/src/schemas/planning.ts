import { z } from 'zod';
import { HOLD_REASON_KEYS, JOB_STATES, MAX_ROUTE_STAGES, STAGE_TYPES } from '../constants/planning.js';
import { pageQuerySchema } from './admin.js';

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

/** Blank inputs arrive as '' from HTML forms; treat them as "not given" rather than zero. */
const blankToNull = (v: unknown) => (v === '' || v === undefined ? null : v);
const optionalWeight = z.preprocess(blankToNull, z.coerce.number().min(0).max(999_999).nullable());
const optionalInt = z.preprocess(blankToNull, z.coerce.number().int().min(0).max(9_999_999).nullable());
const requiredInt = (label: string, min: number) =>
  z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.coerce
      .number({ error: `${label} is required` })
      .int()
      .min(min, `${label} must be at least ${min}`)
      .max(9_999_999),
  );
const date = z.iso.date('Enter a valid date');
const optionalDate = z.preprocess(blankToNull, date.nullable());

const workOrderFields = {
  woNo: z
    .string()
    .trim()
    .min(1, 'Work order number is required')
    .max(30)
    .transform((v) => v.toUpperCase()),
  customerCode: z.string().trim().min(1, 'Customer code is required').max(40),
  poNo: text(60),
  poDate: optionalDate,
  cardDate: date,
  deliveryDate: optionalDate,
  partCode: text(60),
  customerPartCode: text(60),
  partName: z.string().trim().min(2, 'Part name is required').max(200),
  drawingNo: text(80),
  drawingRev: text(20),
  rmSize: text(80),
  metal: z.string().trim().min(1, 'Metal is required').max(40),
  rawWeight: optionalWeight,
  finishWeight: optionalWeight,
  orderQty: requiredInt('Order quantity', 1),
  jobQty: requiredInt('Job quantity', 1),
  materialDescription: text(160),
  batchNo: text(60),
  heatNo: text(60),
  issuedKg: optionalWeight,
  issuedNos: optionalInt,
  remarks: text(1000),
};

export const routeSchema = z
  .array(z.enum(STAGE_TYPES))
  .min(2, 'A route needs at least one operation and Dispatch')
  .max(MAX_ROUTE_STAGES)
  .refine((r) => r.indexOf('dispatch') === r.length - 1, 'Dispatch must be the last stage, and appear once');

export const workOrderCreateSchema = z.object({ ...workOrderFields, route: routeSchema });
export type WorkOrderCreateInput = z.infer<typeof workOrderCreateSchema>;

/** The whole header is sent on edit. The route is fixed once the card is raised. */
export const workOrderUpdateSchema = z.object(workOrderFields);
export type WorkOrderUpdateInput = z.infer<typeof workOrderUpdateSchema>;

export const workOrderListQuerySchema = pageQuerySchema.extend({
  search: z.string().trim().max(100).optional().default(''),
  state: z.enum(JOB_STATES).optional(),
  stage: z.enum(STAGE_TYPES).optional(),
});
export type WorkOrderListQuery = z.infer<typeof workOrderListQuerySchema>;

const resourceFields = {
  machineNo: text(40),
  operatorName: text(80),
  vendorName: text(120),
  cycleTimeSec: optionalInt,
};

export const stageActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), startedOn: date, ...resourceFields }),
  z
    .object({
      action: z.literal('complete'),
      startedOn: optionalDate,
      completedOn: date,
      receivedQty: requiredInt('Received quantity', 0),
      rejectedQty: requiredInt('Rejected quantity', 0),
      totalTimeMin: optionalInt,
      weightAfter: optionalWeight,
      reportNo: text(60),
      note: text(500),
      ...resourceFields,
    })
    .refine((v) => v.rejectedQty <= v.receivedQty, {
      path: ['rejectedQty'],
      message: 'Rejected quantity cannot exceed received quantity',
    }),
  z.object({ action: z.literal('hold'), reason: z.enum(HOLD_REASON_KEYS), note: text(500) }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('reopen') }),
]);
export type StageActionInput = z.infer<typeof stageActionSchema>;

export const stageLimitsSchema = z.object({
  limits: z
    .array(
      z.object({
        stageType: z.enum(STAGE_TYPES),
        allowedDays: requiredInt('Allowed days', 0).pipe(z.number().max(365)),
      }),
    )
    .min(1)
    .max(STAGE_TYPES.length),
});
export type StageLimitsInput = z.infer<typeof stageLimitsSchema>;
