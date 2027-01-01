import { z } from 'zod';
import { HOLD_REASON_KEYS, JOB_STATES, MAX_ROUTE_STAGES, STAGE_TYPES } from '../constants/planning.js';
import { PART_CATEGORIES, REJECTION_REASONS } from '../constants/erp.js';
import { pageQuerySchema } from './admin.js';
import {
  dateField as date,
  optionalDate,
  optionalId,
  optionalInt,
  optionalWeight,
  requiredInt,
  text,
} from './fields.js';

const workOrderFields = {
  woNo: z
    .string()
    .trim()
    .min(1, 'Work order number is required')
    .max(30)
    .transform((v) => v.toUpperCase()),
  category: z.enum(PART_CATEGORIES).default('other'),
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
  marking: text(100),
  remarks: text(1000),
};

export const routeSchema = z
  .array(z.enum(STAGE_TYPES))
  .min(2, 'A route needs at least one operation and Dispatch')
  .max(MAX_ROUTE_STAGES)
  .refine((r) => r.indexOf('dispatch') === r.length - 1, 'Dispatch must be the last stage, and appear once');

export const workOrderCreateSchema = z.object({
  ...workOrderFields,
  route: routeSchema,
  /** Set when the card is raised from a sales order line; its dispatch then updates that order. */
  salesOrderLineId: optionalId,
});
export type WorkOrderCreateInput = z.infer<typeof workOrderCreateSchema>;

/** The whole header is sent on edit. Operations that were missed can be added to the route; none can be taken out. */
export const workOrderUpdateSchema = z.object({
  ...workOrderFields,
  newStages: z
    .array(
      z.object({
        type: z.enum(STAGE_TYPES).exclude(['dispatch']),
        /** The stage already on the card that the new one goes in front of. */
        before: z.uuid('Invalid id'),
      }),
    )
    .max(MAX_ROUTE_STAGES)
    .optional()
    .default([]),
});
export type WorkOrderUpdateInput = z.infer<typeof workOrderUpdateSchema>;

export const workOrderListQuerySchema = pageQuerySchema.extend({
  search: z.string().trim().max(100).optional().default(''),
  /** `open`: work in progress, everything not dispatched or cancelled. */
  state: z.enum([...JOB_STATES, 'open']).optional(),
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
  /** Corrects what was entered at the start, while the stage is still open. */
  z.object({ action: z.literal('edit'), startedOn: date, ...resourceFields }),
  z
    .object({
      action: z.literal('complete'),
      startedOn: optionalDate,
      completedOn: date,
      receivedQty: requiredInt('Received quantity', 0),
      rejectedQty: requiredInt('Rejected quantity', 0),
      /** Split of the rejected pieces by cause. Left out, they are put down to the stage itself. */
      rejections: z.partialRecord(z.enum(REJECTION_REASONS), optionalInt).optional(),
      totalTimeMin: optionalInt,
      note: text(500),
      ...resourceFields,
    })
    .refine((v) => v.rejectedQty <= v.receivedQty, {
      path: ['rejectedQty'],
      message: 'Rejected quantity cannot exceed received quantity',
    })
    .refine(
      (v) => {
        const split = Object.values(v.rejections ?? {}).reduce<number>((n, q) => n + (q ?? 0), 0);
        return split === 0 || split === v.rejectedQty;
      },
      { path: ['rejectedQty'], message: 'The causes must add up to the rejected quantity' },
    ),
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
