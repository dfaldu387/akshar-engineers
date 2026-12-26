/** How a subscription was paid. Payments are taken by hand; no payment gateway is connected. */
export const PAYMENT_METHODS = {
  bank_transfer: 'Bank transfer',
  upi: 'UPI',
  cheque: 'Cheque',
  cash: 'Cash',
  other: 'Other',
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;

export const SUBSCRIPTION_STATUSES = {
  open: 'No end date',
  active: 'Active',
  ending: 'Ending soon',
  grace: 'Payment due',
  expired: 'Ended',
} as const;
export type SubscriptionStatus = keyof typeof SUBSCRIPTION_STATUSES;

/** Days before the end date from which the company is reminded to renew. */
export const RENEWAL_REMINDER_DAYS = 15;
/** Days a company can keep working after its end date, unless the master admin sets another number. */
export const DEFAULT_GRACE_DAYS = 7;
