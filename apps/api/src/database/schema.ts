import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/* -------------------------------------------------------------------------- */
/* Shared column helpers                                                       */
/* -------------------------------------------------------------------------- */

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/* -------------------------------------------------------------------------- */
/* admins – back-office operators                                              */
/* -------------------------------------------------------------------------- */

export const admins = pgTable(
  'admins',
  {
    id: id(),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    fullName: varchar('full_name', { length: 120 }).notNull(),
    phone: varchar('phone', { length: 20 }),
    jobTitle: varchar('job_title', { length: 120 }),
    department: varchar('department', { length: 120 }),
    avatarUrl: text('avatar_url'),
    status: varchar('status', { length: 16 }).notNull().default('active'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('admins_email_active_uidx')
      .on(t.email)
      .where(sql`${t.deletedAt} is null`),
    index('admins_status_idx').on(t.status),
    index('admins_deleted_at_idx').on(t.deletedAt),
    check('admins_status_chk', sql`${t.status} in ('active', 'inactive')`),
    check('admins_email_lower_chk', sql`${t.email} = lower(${t.email})`),
  ],
);

/* -------------------------------------------------------------------------- */
/* roles & permissions (RBAC)                                                  */
/* -------------------------------------------------------------------------- */

export const roles = pgTable(
  'roles',
  {
    id: id(),
    name: varchar('name', { length: 80 }).notNull(),
    slug: varchar('slug', { length: 80 }).notNull(),
    description: text('description'),
    isSystem: boolean('is_system').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('roles_slug_active_uidx')
      .on(t.slug)
      .where(sql`${t.deletedAt} is null`),
    uniqueIndex('roles_name_active_uidx')
      .on(t.name)
      .where(sql`${t.deletedAt} is null`),
    index('roles_is_active_idx').on(t.isActive),
  ],
);

/**
 * Permissions are data, not code: new modules add rows here, so the schema
 * never needs restructuring to support them.
 */
export const permissions = pgTable(
  'permissions',
  {
    id: id(),
    key: varchar('key', { length: 100 }).notNull().unique(),
    module: varchar('module', { length: 50 }).notNull(),
    action: varchar('action', { length: 50 }).notNull(),
    category: varchar('category', { length: 80 }).notNull(),
    label: varchar('label', { length: 80 }).notNull(),
    description: text('description').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('permissions_module_idx').on(t.module)],
);

export const adminRoles = pgTable(
  'admin_roles',
  {
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    assignedBy: uuid('assigned_by').references(() => admins.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.adminId, t.roleId] }), index('admin_roles_role_idx').on(t.roleId)],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionId] }),
    index('role_permissions_permission_idx').on(t.permissionId),
  ],
);

/* -------------------------------------------------------------------------- */
/* sessions (refresh tokens) – only SHA-256 hashes are stored                  */
/* -------------------------------------------------------------------------- */

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    refreshTokenHash: varchar('refresh_token_hash', { length: 64 }).notNull(),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: varchar('user_agent', { length: 512 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: varchar('revoked_reason', { length: 40 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_uidx').on(t.refreshTokenHash),
    index('sessions_admin_idx').on(t.adminId),
    index('sessions_expires_at_idx').on(t.expiresAt),
  ],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: id(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('password_reset_token_hash_uidx').on(t.tokenHash),
    index('password_reset_admin_idx').on(t.adminId),
  ],
);

/* -------------------------------------------------------------------------- */
/* security & audit                                                            */
/* -------------------------------------------------------------------------- */

export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: id(),
    email: varchar('email', { length: 254 }).notNull(),
    adminId: uuid('admin_id').references(() => admins.id, { onDelete: 'set null' }),
    success: boolean('success').notNull(),
    failureReason: varchar('failure_reason', { length: 40 }),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: varchar('user_agent', { length: 512 }),
    createdAt: createdAt(),
  },
  (t) => [
    index('login_attempts_email_created_idx').on(t.email, t.createdAt),
    index('login_attempts_admin_created_idx').on(t.adminId, t.createdAt),
    index('login_attempts_created_idx').on(t.createdAt),
  ],
);

export const activityLogs = pgTable(
  'activity_logs',
  {
    id: id(),
    actorId: uuid('actor_id').references(() => admins.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 100 }).notNull(),
    entityType: varchar('entity_type', { length: 60 }).notNull(),
    entityId: varchar('entity_id', { length: 64 }),
    metadata: jsonb('metadata'),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: varchar('user_agent', { length: 512 }),
    createdAt: createdAt(),
  },
  (t) => [
    index('activity_logs_created_idx').on(t.createdAt),
    index('activity_logs_actor_idx').on(t.actorId, t.createdAt),
    index('activity_logs_entity_idx').on(t.entityType, t.entityId),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 160 }).notNull(),
    body: text('body'),
    type: varchar('type', { length: 40 }).notNull().default('info'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_admin_read_idx').on(t.adminId, t.readAt, t.createdAt)],
);

/* -------------------------------------------------------------------------- */
/* production planning – work orders and their route                           */
/* -------------------------------------------------------------------------- */

const weight = (name: string) => numeric(name, { precision: 12, scale: 3, mode: 'number' });

/** Header of the Process Route Card (F/PRD/04). Progress is derived from the stages, never stored here. */
export const workOrders = pgTable(
  'work_orders',
  {
    id: id(),
    woNo: varchar('wo_no', { length: 30 }).notNull().unique(),
    customerCode: varchar('customer_code', { length: 40 }).notNull(),
    poNo: varchar('po_no', { length: 60 }),
    poDate: date('po_date'),
    cardDate: date('card_date').notNull(),
    deliveryDate: date('delivery_date'),
    partCode: varchar('part_code', { length: 60 }),
    customerPartCode: varchar('customer_part_code', { length: 60 }),
    partName: varchar('part_name', { length: 200 }).notNull(),
    drawingNo: varchar('drawing_no', { length: 80 }),
    drawingRev: varchar('drawing_rev', { length: 20 }),
    rmSize: varchar('rm_size', { length: 80 }),
    metal: varchar('metal', { length: 40 }).notNull(),
    rawWeight: weight('raw_weight'),
    finishWeight: weight('finish_weight'),
    orderQty: integer('order_qty').notNull(),
    jobQty: integer('job_qty').notNull(),
    materialDescription: varchar('material_description', { length: 160 }),
    batchNo: varchar('batch_no', { length: 60 }),
    heatNo: varchar('heat_no', { length: 60 }),
    issuedKg: weight('issued_kg'),
    issuedNos: integer('issued_nos'),
    remarks: text('remarks'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('work_orders_delivery_idx').on(t.deliveryDate),
    index('work_orders_customer_idx').on(t.customerCode),
    check('work_orders_qty_chk', sql`${t.orderQty} > 0 and ${t.jobQty} > 0`),
  ],
);

export const workOrderStages = pgTable(
  'work_order_stages',
  {
    id: id(),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    type: varchar('type', { length: 20 }).notNull(),
    name: varchar('name', { length: 40 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('pending'),
    machineNo: varchar('machine_no', { length: 40 }),
    operatorName: varchar('operator_name', { length: 80 }),
    vendorName: varchar('vendor_name', { length: 120 }),
    cycleTimeSec: integer('cycle_time_sec'),
    startedOn: date('started_on'),
    completedOn: date('completed_on'),
    receivedQty: integer('received_qty'),
    rejectedQty: integer('rejected_qty'),
    totalTimeMin: integer('total_time_min'),
    weightAfter: weight('weight_after'),
    reportNo: varchar('report_no', { length: 60 }),
    note: text('note'),
    holdReason: varchar('hold_reason', { length: 20 }),
    holdNote: text('hold_note'),
    heldOn: date('held_on'),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('work_order_stages_seq_uidx').on(t.workOrderId, t.sequence),
    index('work_order_stages_open_idx')
      .on(t.workOrderId, t.sequence)
      .where(sql`${t.status} <> 'done'`),
    check('work_order_stages_status_chk', sql`${t.status} in ('pending', 'in_progress', 'on_hold', 'done')`),
    check('work_order_stages_done_chk', sql`${t.status} <> 'done' or ${t.completedOn} is not null`),
    check('work_order_stages_hold_chk', sql`${t.status} <> 'on_hold' or ${t.holdReason} is not null`),
    check('work_order_stages_qty_chk', sql`${t.rejectedQty} <= ${t.receivedQty}`),
  ],
);

/** Days a job may spend in each stage type before the board flags it as stuck. */
export const stageLimits = pgTable('stage_limits', {
  stageType: varchar('stage_type', { length: 20 }).primaryKey(),
  allowedDays: integer('allowed_days').notNull(),
  updatedAt: updatedAt(),
});

export const schema = {
  workOrders,
  workOrderStages,
  stageLimits,
  admins,
  roles,
  permissions,
  adminRoles,
  rolePermissions,
  sessions,
  passwordResetTokens,
  loginAttempts,
  activityLogs,
  notifications,
};
