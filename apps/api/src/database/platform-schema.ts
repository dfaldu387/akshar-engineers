import type { PaymentMethod } from '@akshar/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Tables of the master admin panel: companies, plans and subscriptions. They are kept apart from the
 * ERP tables of each company and have their own migrations in /database/platform-migrations.
 */
export const platform = pgSchema('platform');

const id = () => uuid('id').primaryKey().defaultRandom();
const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at('created_at').notNull().defaultNow();
const updatedAt = () => at('updated_at').notNull().defaultNow();

export const plans = platform.table(
  'plans',
  {
    id: id(),
    name: varchar('name', { length: 80 }).notNull(),
    description: varchar('description', { length: 300 }),
    /** Null = the price is not shown. */
    price: numeric('price', { precision: 12, scale: 2, mode: 'number' }),
    months: integer('months').notNull(),
    maxUsers: integer('max_users'),
    features: text('features'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('plans_name_uidx').on(sql`lower(${t.name})`),
    check(
      'plans_values_chk',
      sql`${t.price} >= 0 and ${t.months} > 0 and (${t.maxUsers} is null or ${t.maxUsers} > 0)`,
    ),
  ],
);

export const companies = platform.table(
  'companies',
  {
    id: id(),
    /** PostgreSQL schema holding this company's ERP tables. Never changes. */
    schemaName: varchar('schema_name', { length: 63 }).notNull().unique(),
    name: varchar('name', { length: 120 }).notNull(),
    address: varchar('address', { length: 500 }),
    phone: varchar('phone', { length: 60 }),
    email: varchar('email', { length: 254 }),
    website: varchar('website', { length: 120 }),
    gstin: varchar('gstin', { length: 15 }),
    stateCode: varchar('state_code', { length: 2 }).notNull(),
    logoUrl: varchar('logo_url', { length: 300 }),
    showFormNumbers: boolean('show_form_numbers').notNull().default(false),
    notes: text('notes'),
    status: varchar('status', { length: 16 }).notNull().default('active').$type<'active' | 'suspended'>(),
    suspendedReason: varchar('suspended_reason', { length: 300 }),
    planId: uuid('plan_id').references(() => plans.id, { onDelete: 'restrict' }),
    /** Last day of the subscription. Null = no end date, so access never lapses by itself. */
    endsOn: date('ends_on'),
    graceDays: integer('grace_days').notNull().default(7),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('companies_name_uidx').on(sql`lower(${t.name})`),
    check('companies_status_chk', sql`${t.status} in ('active', 'suspended')`),
    check('companies_grace_chk', sql`${t.graceDays} >= 0`),
  ],
);

/**
 * Which company an email belongs to. Kept up to date by a trigger on every company's `admins` table,
 * so one sign-in page serves all companies and an email can never be used by two of them.
 */
export const logins = platform.table(
  'logins',
  {
    email: varchar('email', { length: 254 }).primaryKey(),
    schemaName: varchar('schema_name', { length: 63 }).notNull(),
    isActive: boolean('is_active').notNull(),
  },
  (t) => [index('logins_schema_idx').on(t.schemaName)],
);

export const masterAdmins = platform.table('admins', {
  id: id(),
  email: varchar('email', { length: 254 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: varchar('full_name', { length: 120 }).notNull(),
  lastLoginAt: at('last_login_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const masterSessions = platform.table('sessions', {
  id: id(),
  adminId: uuid('admin_id')
    .notNull()
    .references(() => masterAdmins.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: at('expires_at').notNull(),
  ipAddress: varchar('ip_address', { length: 64 }),
  createdAt: createdAt(),
});

export const masterLoginAttempts = platform.table(
  'login_attempts',
  {
    id: id(),
    email: varchar('email', { length: 254 }).notNull(),
    success: boolean('success').notNull(),
    ipAddress: varchar('ip_address', { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [index('login_attempts_email_idx').on(t.email, t.createdAt)],
);

/** Payments taken by hand, and changes of plan or date made without one. Never deleted, only cancelled. */
export const subscriptionRecords = platform.table(
  'subscription_records',
  {
    id: id(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    kind: varchar('kind', { length: 10 }).notNull().$type<'payment' | 'change'>(),
    /** Copied, so renaming a plan does not rewrite history. */
    planName: varchar('plan_name', { length: 80 }),
    amount: numeric('amount', { precision: 12, scale: 2, mode: 'number' }),
    paidOn: date('paid_on'),
    method: varchar('method', { length: 20 }).$type<PaymentMethod>(),
    reference: varchar('reference', { length: 120 }),
    periodFrom: date('period_from'),
    periodTo: date('period_to'),
    note: varchar('note', { length: 500 }),
    /** What cancelling this record puts back. */
    previousPlanId: uuid('previous_plan_id').references(() => plans.id, { onDelete: 'restrict' }),
    previousEndsOn: date('previous_ends_on'),
    createdBy: uuid('created_by').references(() => masterAdmins.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    cancelledAt: at('cancelled_at'),
    cancelReason: varchar('cancel_reason', { length: 300 }),
  },
  (t) => [
    index('subscription_records_company_idx').on(t.companyId, t.createdAt),
    check('subscription_records_kind_chk', sql`${t.kind} in ('payment', 'change')`),
  ],
);

/** One invoice per payment. Copies who sold to whom, so later changes do not rewrite it. Never deleted. */
export const subscriptionInvoices = platform.table('subscription_invoices', {
  recordId: uuid('record_id')
    .primaryKey()
    .references(() => subscriptionRecords.id, { onDelete: 'restrict' }),
  invoiceNo: varchar('invoice_no', { length: 16 }).notNull().unique(),
  invoiceDate: date('invoice_date').notNull(),
  /** The payment: what the invoice comes to, GST included. */
  total: numeric('total', { precision: 12, scale: 2, mode: 'number' }).notNull(),
  sellerName: varchar('seller_name', { length: 120 }).notNull(),
  sellerAddress: varchar('seller_address', { length: 500 }).notNull(),
  sellerPhone: varchar('seller_phone', { length: 60 }),
  sellerEmail: varchar('seller_email', { length: 254 }),
  sellerGstin: varchar('seller_gstin', { length: 15 }),
  billName: varchar('bill_name', { length: 120 }).notNull(),
  billAddress: varchar('bill_address', { length: 500 }),
  billGstin: varchar('bill_gstin', { length: 15 }),
  billStateCode: varchar('bill_state_code', { length: 2 }).notNull(),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2, mode: 'number' }).notNull(),
  sacCode: varchar('sac_code', { length: 8 }),
  createdBy: uuid('created_by').references(() => masterAdmins.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const masterActivity = platform.table(
  'activity',
  {
    id: id(),
    adminId: uuid('admin_id').references(() => masterAdmins.id, { onDelete: 'set null' }),
    companyId: uuid('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    action: varchar('action', { length: 500 }).notNull(),
    ipAddress: varchar('ip_address', { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [index('activity_company_idx').on(t.companyId, t.createdAt)],
);

/** Whom to pay and how, shown to every company, and the provider's details for its invoices. A single row. */
export const billingContact = platform.table(
  'billing_contact',
  {
    id: integer('id').primaryKey().default(1),
    name: varchar('name', { length: 120 }),
    phone: varchar('phone', { length: 60 }),
    email: varchar('email', { length: 254 }),
    instructions: varchar('instructions', { length: 1000 }),
    businessName: varchar('business_name', { length: 120 }),
    address: varchar('address', { length: 500 }),
    gstin: varchar('gstin', { length: 15 }),
    gstRate: numeric('gst_rate', { precision: 5, scale: 2, mode: 'number' }),
    sacCode: varchar('sac_code', { length: 8 }),
    updatedAt: updatedAt(),
  },
  (t) => [check('billing_contact_single_chk', sql`${t.id} = 1`)],
);
