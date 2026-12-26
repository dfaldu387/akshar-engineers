import type { PaymentMethod } from '../constants/platform.js';
import type { OrderTotals } from '../lib/money.js';
import type { SubscriptionState } from '../lib/subscription.js';

export interface MasterAdmin {
  id: string;
  email: string;
  fullName: string;
}

export interface Plan {
  id: string;
  name: string;
  description: string | null;
  /** Null = not shown to companies. */
  price: number | null;
  months: number;
  /** Null = no limit. */
  maxUsers: number | null;
  features: string | null;
  isActive: boolean;
}

/** What the ERP needs to know about the company of the signed-in user. Printed on every document. */
export interface CompanyProfile {
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  gstin: string | null;
  /** GST state code. Orders within this state carry CGST + SGST, all others IGST. */
  stateCode: string;
  logoUrl: string | null;
  showFormNumbers: boolean;
  subscription: SubscriptionState;
}

/** The invoice for one payment. Names, addresses and GST are as they were on the day it was made. */
export interface SubscriptionInvoice {
  invoiceNo: string;
  invoiceDate: string;
  seller: {
    name: string;
    address: string;
    phone: string | null;
    email: string | null;
    /** Null = not registered for GST: it is then a plain invoice without tax. */
    gstin: string | null;
  };
  billTo: { name: string; address: string | null; gstin: string | null; stateCode: string };
  gstRate: number;
  sacCode: string | null;
  totals: OrderTotals;
}

/** A payment, or a change of plan or date made without one. */
export interface SubscriptionRecord {
  id: string;
  kind: 'payment' | 'change';
  planName: string | null;
  amount: number | null;
  paidOn: string | null;
  method: PaymentMethod | null;
  reference: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  createdAt: string;
  cancelledAt: string | null;
  /** Null for a change, and for a payment recorded before the provider's business details were filled in. */
  invoice: SubscriptionInvoice | null;
}

export interface BillingContact {
  name: string | null;
  phone: string | null;
  email: string | null;
  instructions: string | null;
}

export interface InvoiceSettings {
  businessName: string | null;
  address: string | null;
  gstin: string | null;
  gstRate: number | null;
  sacCode: string | null;
}

/** Settings → Subscription & Billing in the ERP. */
export interface SubscriptionOverview {
  plan: Plan | null;
  subscription: SubscriptionState;
  users: { active: number; max: number | null };
  payments: SubscriptionRecord[];
  plans: Plan[];
  contact: BillingContact;
}

export interface CompanyListItem {
  id: string;
  name: string;
  status: 'active' | 'suspended';
  planName: string | null;
  subscription: SubscriptionState;
  activeUsers: number;
  maxUsers: number | null;
  createdAt: string;
}

export interface CompanyOwner {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  status: 'active' | 'inactive';
  lastLoginAt: string | null;
}

export interface MasterRecord extends SubscriptionRecord {
  note: string | null;
  cancelReason: string | null;
  createdBy: string | null;
  /** Only the latest record can be cancelled: that puts the plan and date back as they were before it. */
  canCancel: boolean;
}

export interface CompanyDetail extends CompanyListItem {
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  gstin: string | null;
  stateCode: string;
  notes: string | null;
  graceDays: number;
  showFormNumbers: boolean;
  suspendedReason: string | null;
  planId: string | null;
  owners: CompanyOwner[];
  records: MasterRecord[];
  activity: Array<{ id: string; action: string; by: string | null; createdAt: string }>;
}
