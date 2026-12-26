import { z } from 'zod';
import { GST_STATES } from '../constants/erp.js';
import { DEFAULT_GRACE_DAYS, PAYMENT_METHODS, type PaymentMethod } from '../constants/platform.js';
import { emailSchema, passwordSchema } from './auth.js';
import { GSTIN_PATTERN, checkGstin, optionalEmail, stateCodeField } from './erp.js';
import {
  amountField,
  blankToNull,
  dateField,
  optionalDate,
  optionalId,
  optionalInt,
  requiredInt,
  requiredText,
  text,
} from './fields.js';

/* Plans */

export const planSchema = z.object({
  name: requiredText('Plan name', 80),
  description: text(300),
  /** Blank = the price is not shown anywhere. */
  price: z.preprocess((v) => (v === '' || v === undefined ? null : v), amountField('Price', 99_999_999).nullable()),
  months: requiredInt('Months', 1).pipe(z.number().max(60, 'At most 60 months')),
  maxUsers: optionalInt.refine((v) => v !== 0, 'Leave blank for no limit'),
  /** One per line, as shown to the company. */
  features: text(2000),
  isActive: z.boolean().default(true),
});
export type PlanInput = z.infer<typeof planSchema>;

/* Companies */

const companyFields = {
  name: requiredText('Company name', 120),
  address: text(500),
  phone: text(60),
  email: optionalEmail,
  website: text(120),
  gstin: text(15).transform((v) => v?.toUpperCase() ?? null),
  notes: text(1000),
  graceDays: z.preprocess(
    (v) => (v === '' || v === undefined || v === null ? DEFAULT_GRACE_DAYS : v),
    z.coerce.number().int().min(0).max(90, 'At most 90 days'),
  ),
};
const ownerFields = {
  fullName: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: emailSchema,
  phone: text(20),
  password: passwordSchema,
};

export const companyOwnerSchema = z.object(ownerFields);
export type CompanyOwnerInput = z.infer<typeof companyOwnerSchema>;

export const companyCreateSchema = z
  .object({
    ...companyFields,
    /** Home state for GST. Fixed afterwards: it decides CGST/SGST or IGST on every document already made. */
    stateCode: stateCodeField,
    planId: optionalId,
    endsOn: optionalDate,
    owner: companyOwnerSchema,
  })
  .superRefine(checkGstin);
export type CompanyCreateInput = z.infer<typeof companyCreateSchema>;

export const companyUpdateSchema = z.object({ ...companyFields, showFormNumbers: z.boolean().default(false) });
export type CompanyUpdateInput = z.infer<typeof companyUpdateSchema>;

/** What a company keeps up to date itself, on its Settings page. */
export const companyDetailsSchema = companyUpdateSchema.pick({
  name: true,
  address: true,
  phone: true,
  email: true,
  website: true,
  gstin: true,
});
export type CompanyDetailsInput = z.infer<typeof companyDetailsSchema>;

export const companyAccessSchema = z
  .object({ status: z.enum(['active', 'suspended']), reason: text(300) })
  .refine((v) => v.status === 'active' || v.reason, { path: ['reason'], message: 'Give the reason' });
export type CompanyAccessInput = z.infer<typeof companyAccessSchema>;

/* Subscription */

export const paymentSchema = z
  .object({
    planId: z.uuid('Choose the plan'),
    amount: amountField('Amount', 99_999_999),
    paidOn: dateField,
    method: z.enum(Object.keys(PAYMENT_METHODS) as [PaymentMethod, ...PaymentMethod[]], 'Choose how it was paid'),
    reference: text(120),
    periodFrom: dateField,
    periodTo: dateField,
    note: text(500),
  })
  .refine((v) => v.periodTo >= v.periodFrom, { path: ['periodTo'], message: 'Must be on or after the start date' });
export type PaymentInput = z.infer<typeof paymentSchema>;

/** A change made without a payment: free trial, extension, correction or another plan. */
export const subscriptionChangeSchema = z.object({
  planId: optionalId,
  endsOn: optionalDate,
  note: requiredText('Reason', 500),
});
export type SubscriptionChangeInput = z.infer<typeof subscriptionChangeSchema>;

export const recordCancelSchema = z.object({ reason: requiredText('Reason', 300) });

/* Owners and master admin */

export const ownerStatusSchema = z.object({ status: z.enum(['active', 'inactive']) });
export const ownerPasswordSchema = z.object({ password: passwordSchema });

export const billingContactSchema = z.object({
  name: text(120),
  phone: text(60),
  email: optionalEmail,
  /** Bank or UPI details shown to every company on its billing page. */
  instructions: text(1000),
});
export type BillingContactInput = z.infer<typeof billingContactSchema>;

/** The provider's own business, printed as the seller on subscription invoices. */
export const invoiceSettingsSchema = z
  .object({
    businessName: requiredText('Business name', 120),
    address: requiredText('Address', 500),
    /** Blank = not registered for GST, so no tax is shown. */
    gstin: text(15).transform((v) => v?.toUpperCase() ?? null),
    gstRate: z.preprocess(blankToNull, z.coerce.number().min(0).max(40).nullable()),
    sacCode: text(8),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.sacCode && !/^\d{4,8}$/.test(v.sacCode)) issue('sacCode', 'Enter 4 to 8 digits');
    if (!v.gstin) return;
    if (!GSTIN_PATTERN.test(v.gstin) || !(v.gstin.slice(0, 2) in GST_STATES)) {
      issue('gstin', 'Enter a valid 15-character GSTIN');
    }
    if (v.gstRate === null) issue('gstRate', 'Enter the GST rate');
    if (!v.sacCode) issue('sacCode', 'Enter the SAC code');
  });
export type InvoiceSettingsInput = z.infer<typeof invoiceSettingsSchema>;
