import type {
  ChatRecordType,
  ItemType,
  MachineProcess,
  MaterialKind,
  OrderMode,
  RateBasis,
  RejectionReason,
} from '@akshar/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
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
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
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
    category: varchar('category', { length: 10 }).notNull().default('other'),
    salesOrderLineId: uuid('sales_order_line_id').references((): AnyPgColumn => salesOrderLines.id, {
      onDelete: 'restrict',
    }),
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
    marking: varchar('marking', { length: 100 }),
    remarks: text('remarks'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('work_orders_delivery_idx').on(t.deliveryDate),
    index('work_orders_customer_idx').on(t.customerCode),
    index('work_orders_sales_line_idx').on(t.salesOrderLineId),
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
    /** Rejected pieces by cause, for the monthly rejection register. */
    rejections: jsonb('rejections').$type<Partial<Record<RejectionReason, number>>>(),
    totalTimeMin: integer('total_time_min'),
    /** Weight after and report no. are no longer asked for or shown. Older entries are kept. */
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

/* -------------------------------------------------------------------------- */
/* Sales and purchase                                                          */
/* Status, received and dispatched quantities are always derived, never stored. */
/* -------------------------------------------------------------------------- */

const money = (name: string) => numeric(name, { precision: 14, scale: 3, mode: 'number' });
const createdBy = () => uuid('created_by').references(() => admins.id, { onDelete: 'set null' });

/** Customers and suppliers. */
export const parties = pgTable(
  'parties',
  {
    id: id(),
    kind: varchar('kind', { length: 10 }).notNull(),
    code: varchar('code', { length: 40 }),
    name: varchar('name', { length: 200 }).notNull(),
    contactPerson: varchar('contact_person', { length: 120 }),
    phone: varchar('phone', { length: 40 }),
    email: varchar('email', { length: 254 }),
    gstin: varchar('gstin', { length: 15 }),
    stateCode: varchar('state_code', { length: 2 }).notNull(),
    city: varchar('city', { length: 100 }),
    address: text('address'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('parties_code_uidx').on(t.kind, sql`lower(${t.code})`),
    uniqueIndex('parties_name_uidx').on(t.kind, sql`lower(${t.name})`),
    check('parties_kind_chk', sql`${t.kind} in ('customer', 'supplier')`),
  ],
);

/** Parts and materials saved once and picked on orders. Orders keep their own copy of the details. */
export const items = pgTable(
  'items',
  {
    id: id(),
    type: varchar('type', { length: 10 }).$type<ItemType>().notNull(),
    materialKind: varchar('material_kind', { length: 10 }).$type<MaterialKind>(),
    hsnCode: varchar('hsn_code', { length: 8 }),
    code: varchar('code', { length: 60 }),
    name: varchar('name', { length: 200 }).notNull(),
    metal: varchar('metal', { length: 40 }).notNull(),
    size: varchar('size', { length: 80 }),
    rawWeight: weight('raw_weight'),
    finishWeight: weight('finish_weight'),
    drawingNo: varchar('drawing_no', { length: 80 }),
    drawingRev: varchar('drawing_rev', { length: 20 }),
    note: text('note'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('items_name_metal_size_uidx').on(
      sql`lower(${t.name})`,
      sql`lower(${t.metal})`,
      sql`lower(coalesce(${t.size}, ''))`,
    ),
    check('items_type_chk', sql`${t.type} in ('ball', 'stem', 'other', 'material')`),
    check('items_material_kind_chk', sql`${t.materialKind} in ('bar', 'casting', 'ready_made', 'other')`),
  ],
);

/** Order Acceptance (F/MKT/08). */
export const salesOrders = pgTable(
  'sales_orders',
  {
    id: id(),
    orderNo: varchar('order_no', { length: 30 }).notNull().unique(),
    orderDate: date('order_date').notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    poNo: varchar('po_no', { length: 60 }),
    poDate: date('po_date'),
    deliveryTerms: varchar('delivery_terms', { length: 200 }),
    paymentTerms: varchar('payment_terms', { length: 120 }),
    gstRate: money('gst_rate').notNull(),
    /** Copied from the customer so a later change of address does not alter the tax on old orders. */
    stateCode: varchar('state_code', { length: 2 }).notNull(),
    remarks: text('remarks'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdBy: createdBy(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('sales_orders_date_idx').on(t.orderDate), index('sales_orders_customer_idx').on(t.customerId)],
);

export const salesOrderLines = pgTable(
  'sales_order_lines',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => salesOrders.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    partCode: varchar('part_code', { length: 60 }),
    partName: varchar('part_name', { length: 200 }).notNull(),
    size: varchar('size', { length: 80 }),
    metal: varchar('metal', { length: 40 }).notNull(),
    qty: integer('qty').notNull(),
    rate: money('rate').notNull(),
    unitWeight: weight('unit_weight'),
    deliveryDate: date('delivery_date'),
    remark: varchar('remark', { length: 500 }),
  },
  (t) => [
    index('sales_order_lines_order_idx').on(t.orderId, t.sequence),
    check('sales_order_lines_qty_chk', sql`${t.qty} > 0`),
  ],
);

export const dispatches = pgTable(
  'dispatches',
  {
    id: id(),
    lineId: uuid('line_id')
      .notNull()
      .references(() => salesOrderLines.id, { onDelete: 'restrict' }),
    /** Set when the work order's Dispatch stage recorded this, so reopening the stage can take it back. */
    workOrderId: uuid('work_order_id')
      .unique()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    dispatchedOn: date('dispatched_on').notNull(),
    qty: integer('qty').notNull(),
    weightKg: weight('weight_kg'),
    invoiceNo: varchar('invoice_no', { length: 60 }),
    note: text('note'),
    createdBy: createdBy(),
    createdAt: createdAt(),
  },
  (t) => [index('dispatches_line_idx').on(t.lineId), check('dispatches_qty_chk', sql`${t.qty} > 0`)],
);

/** Purchase Order (F/PUR/01). */
export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: id(),
    poNo: varchar('po_no', { length: 30 }).notNull().unique(),
    orderDate: date('order_date').notNull(),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    orderMode: varchar('order_mode', { length: 10 }).$type<OrderMode>().notNull().default('po'),
    reference: varchar('reference', { length: 120 }),
    transport: varchar('transport', { length: 120 }),
    paymentTerms: varchar('payment_terms', { length: 120 }),
    deliveryPeriod: varchar('delivery_period', { length: 120 }),
    terms: text('terms'),
    gstRate: money('gst_rate').notNull(),
    stateCode: varchar('state_code', { length: 2 }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdBy: createdBy(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('purchase_orders_date_idx').on(t.orderDate), index('purchase_orders_supplier_idx').on(t.supplierId)],
);

export const purchaseOrderLines = pgTable(
  'purchase_order_lines',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    itemCode: varchar('item_code', { length: 60 }),
    description: varchar('description', { length: 200 }).notNull(),
    size: varchar('size', { length: 80 }),
    metal: varchar('metal', { length: 40 }).notNull(),
    hsnCode: varchar('hsn_code', { length: 20 }),
    /** Work order the material is bought for. Free text: it is often ordered before the card is raised. */
    woNo: varchar('wo_no', { length: 30 }),
    deliveryDate: date('delivery_date'),
    qtyNos: integer('qty_nos'),
    qtyKg: weight('qty_kg'),
    rateBasis: varchar('rate_basis', { length: 3 }).$type<RateBasis>().notNull(),
    rate: money('rate').notNull(),
  },
  (t) => [
    index('purchase_order_lines_order_idx').on(t.orderId, t.sequence),
    check(
      'purchase_order_lines_qty_chk',
      sql`(${t.rateBasis} = 'kg' and ${t.qtyKg} > 0) or (${t.rateBasis} = 'nos' and ${t.qtyNos} > 0)`,
    ),
  ],
);

export const goodsReceipts = pgTable(
  'goods_receipts',
  {
    id: id(),
    grnNo: varchar('grn_no', { length: 30 }).notNull().unique(),
    grnDate: date('grn_date').notNull(),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    challanNo: varchar('challan_no', { length: 60 }),
    challanDate: date('challan_date'),
    invoiceNo: varchar('invoice_no', { length: 60 }),
    invoiceDate: date('invoice_date'),
    note: text('note'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdBy: createdBy(),
    createdAt: createdAt(),
  },
  (t) => [index('goods_receipts_date_idx').on(t.grnDate)],
);

export const goodsReceiptLines = pgTable(
  'goods_receipt_lines',
  {
    id: id(),
    receiptId: uuid('receipt_id')
      .notNull()
      .references(() => goodsReceipts.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    poLineId: uuid('po_line_id')
      .notNull()
      .references(() => purchaseOrderLines.id, { onDelete: 'restrict' }),
    batchNo: varchar('batch_no', { length: 60 }),
    heatNo: varchar('heat_no', { length: 60 }),
    qtyNos: integer('qty_nos'),
    challanKg: weight('challan_kg'),
    qtyKg: weight('qty_kg'),
  },
  (t) => [
    index('goods_receipt_lines_receipt_idx').on(t.receiptId, t.sequence),
    index('goods_receipt_lines_po_line_idx').on(t.poLineId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Production floor                                                            */
/* -------------------------------------------------------------------------- */

export const machines = pgTable('machines', {
  id: id(),
  code: varchar('code', { length: 20 }).notNull().unique(),
  process: varchar('process', { length: 10 }).$type<MachineProcess>().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
});

/** Orders one operation of a work order on one machine. What was made on it comes from the production log. */
export const jobCards = pgTable(
  'job_cards',
  {
    id: id(),
    cardNo: varchar('card_no', { length: 30 }).notNull().unique(),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => workOrderStages.id, { onDelete: 'cascade' }),
    issuedOn: date('issued_on').notNull(),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => machines.id, { onDelete: 'restrict' }),
    operatorName: varchar('operator_name', { length: 80 }),
    setup: varchar('setup', { length: 40 }),
    qty: integer('qty').notNull(),
    cycleTimeSec: integer('cycle_time_sec').notNull(),
    instructions: text('instructions'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdBy: createdBy(),
    createdAt: createdAt(),
  },
  (t) => [
    index('job_cards_work_order_idx').on(t.workOrderId),
    index('job_cards_stage_idx').on(t.stageId),
    index('job_cards_machine_idx').on(t.machineId),
    check('job_cards_qty_chk', sql`${t.qty} > 0`),
  ],
);

/** Daily Production Log Sheet (F/PRD/05): one row per operator, machine and job in a shift. */
export const productionLogs = pgTable(
  'production_logs',
  {
    id: id(),
    logDate: date('log_date').notNull(),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => machines.id, { onDelete: 'restrict' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    operatorName: varchar('operator_name', { length: 80 }).notNull(),
    setup: varchar('setup', { length: 40 }),
    cycleTimeSec: integer('cycle_time_sec').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    actualQty: integer('actual_qty').notNull(),
    rejectedQty: integer('rejected_qty').notNull(),
    setterName: varchar('setter_name', { length: 80 }),
    settingMin: integer('setting_min').notNull().default(0),
    downtimeMin: integer('downtime_min').notNull().default(0),
    downtimeReason: varchar('downtime_reason', { length: 200 }),
    remark: text('remark'),
    jobCardId: uuid('job_card_id').references(() => jobCards.id, { onDelete: 'set null' }),
    createdBy: createdBy(),
    createdAt: createdAt(),
  },
  (t) => [
    index('production_logs_job_card_idx').on(t.jobCardId),
    index('production_logs_date_idx').on(t.logDate),
    index('production_logs_machine_idx').on(t.machineId, t.logDate),
    index('production_logs_work_order_idx').on(t.workOrderId),
    check('production_logs_qty_chk', sql`${t.rejectedQty} <= ${t.actualQty}`),
  ],
);

/** Production Plan & Monitoring sheet (F/PRD/01). Times are the shop's local time. */
export const machinePlans = pgTable(
  'machine_plans',
  {
    id: id(),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => machines.id, { onDelete: 'restrict' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    setup: varchar('setup', { length: 40 }),
    qty: integer('qty').notNull(),
    cycleTimeSec: integer('cycle_time_sec').notNull(),
    startAt: timestamp('start_at', { mode: 'string' }).notNull(),
    settingMin: integer('setting_min').notNull().default(0),
    downtimeMin: integer('downtime_min').notNull().default(0),
    remarks: text('remarks'),
    createdAt: createdAt(),
  },
  (t) => [index('machine_plans_machine_idx').on(t.machineId, t.startAt)],
);

/* -------------------------------------------------------------------------- */
/* Stock – balances are derived from these rows, never stored                   */
/* -------------------------------------------------------------------------- */

/** Material received together. Copied from the goods receipt so a later edit of the order does not change stock. */
export const stockLots = pgTable(
  'stock_lots',
  {
    id: id(),
    /** Null for opening stock. */
    receiptLineId: uuid('receipt_line_id')
      .unique()
      .references(() => goodsReceiptLines.id, { onDelete: 'restrict' }),
    receivedOn: date('received_on').notNull(),
    itemCode: varchar('item_code', { length: 60 }),
    description: varchar('description', { length: 200 }).notNull(),
    size: varchar('size', { length: 80 }),
    metal: varchar('metal', { length: 40 }).notNull(),
    batchNo: varchar('batch_no', { length: 60 }),
    heatNo: varchar('heat_no', { length: 60 }),
    /** A lot is counted in the units given here; the other stays null. */
    qtyKg: weight('qty_kg'),
    qtyNos: integer('qty_nos'),
    rate: money('rate'),
    rateBasis: varchar('rate_basis', { length: 3 }).$type<RateBasis>().notNull(),
    note: text('note'),
    createdBy: createdBy(),
    createdAt: createdAt(),
  },
  (t) => [
    index('stock_lots_received_idx').on(t.receivedOn),
    check('stock_lots_qty_chk', sql`${t.qtyKg} > 0 or ${t.qtyNos} > 0`),
  ],
);

/** Differences found when the store was counted. */
export const stockCounts = pgTable(
  'stock_counts',
  {
    id: id(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    countedOn: date('counted_on').notNull(),
    diffKg: weight('diff_kg').notNull(),
    diffNos: integer('diff_nos').notNull(),
    reason: varchar('reason', { length: 200 }).notNull(),
    createdBy: createdBy(),
    createdAt: createdAt(),
  },
  (t) => [index('stock_counts_lot_idx').on(t.lotId)],
);

/** Material given to a work order, or surplus brought back from it. */
export const materialIssues = pgTable(
  'material_issues',
  {
    id: id(),
    issueNo: varchar('issue_no', { length: 30 }).notNull().unique(),
    kind: varchar('kind', { length: 6 }).$type<'issue' | 'return'>().notNull(),
    issuedOn: date('issued_on').notNull(),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    issuedTo: varchar('issued_to', { length: 80 }),
    note: text('note'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdBy: createdBy(),
    createdAt: createdAt(),
  },
  (t) => [
    index('material_issues_date_idx').on(t.issuedOn),
    index('material_issues_work_order_idx').on(t.workOrderId),
    check('material_issues_kind_chk', sql`${t.kind} in ('issue', 'return')`),
  ],
);

export const materialIssueLines = pgTable(
  'material_issue_lines',
  {
    id: id(),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => materialIssues.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    qtyKg: weight('qty_kg'),
    qtyNos: integer('qty_nos'),
  },
  (t) => [
    index('material_issue_lines_issue_idx').on(t.issueId, t.sequence),
    index('material_issue_lines_lot_idx').on(t.lotId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Tax invoices                                                                */
/* -------------------------------------------------------------------------- */

/** Party and item details are copied: an issued invoice must not change when the customer or order is edited. */
export const taxInvoices = pgTable(
  'tax_invoices',
  {
    id: id(),
    invoiceNo: varchar('invoice_no', { length: 16 }).notNull().unique(),
    invoiceDate: date('invoice_date').notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    billName: varchar('bill_name', { length: 200 }).notNull(),
    billAddress: text('bill_address'),
    billGstin: varchar('bill_gstin', { length: 15 }),
    stateCode: varchar('state_code', { length: 2 }).notNull(),
    shipTo: text('ship_to'),
    gstRate: money('gst_rate').notNull(),
    paymentTerms: varchar('payment_terms', { length: 120 }),
    transport: varchar('transport', { length: 120 }),
    vehicleNo: varchar('vehicle_no', { length: 20 }),
    ewayBillNo: varchar('eway_bill_no', { length: 20 }),
    remarks: text('remarks'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdBy: createdBy(),
    createdAt: createdAt(),
  },
  (t) => [index('tax_invoices_date_idx').on(t.invoiceDate), index('tax_invoices_customer_idx').on(t.customerId)],
);

export const taxInvoiceLines = pgTable(
  'tax_invoice_lines',
  {
    id: id(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => taxInvoices.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    /** Goes null if the dispatch is removed after the invoice was cancelled. */
    dispatchId: uuid('dispatch_id').references(() => dispatches.id, { onDelete: 'set null' }),
    orderNo: varchar('order_no', { length: 30 }).notNull(),
    poNo: varchar('po_no', { length: 60 }),
    partCode: varchar('part_code', { length: 60 }),
    partName: varchar('part_name', { length: 200 }).notNull(),
    size: varchar('size', { length: 80 }),
    metal: varchar('metal', { length: 40 }).notNull(),
    hsnCode: varchar('hsn_code', { length: 8 }).notNull(),
    qty: integer('qty').notNull(),
    rate: money('rate').notNull(),
  },
  (t) => [
    index('tax_invoice_lines_invoice_idx').on(t.invoiceId, t.sequence),
    index('tax_invoice_lines_dispatch_idx').on(t.dispatchId),
  ],
);

/* -------------------------------------------------------------------------- */
/* team chat                                                                   */
/* -------------------------------------------------------------------------- */

const seqColumn = (name: string) => bigint(name, { mode: 'number' });
const byAdmin = (name = 'admin_id') =>
  uuid(name)
    .notNull()
    .references(() => admins.id, { onDelete: 'cascade' });

/** Channels, and direct conversations between two or more people (or with oneself). */
export const chatChannels = pgTable(
  'chat_channels',
  {
    id: id(),
    kind: varchar('kind', { length: 10 }).notNull().default('channel'),
    name: varchar('name', { length: 60 }),
    /** Sorted member ids, so that the same people always share one direct conversation. */
    dmKey: text('dm_key').unique(),
    topic: varchar('topic', { length: 250 }),
    description: varchar('description', { length: 500 }),
    isPrivate: boolean('is_private').notNull().default(false),
    isGeneral: boolean('is_general').notNull().default(false),
    /** Set on channels the system keeps: one per sales order and work order, and the day-end reports. */
    recordType: varchar('record_type', { length: 12 }).$type<ChatRecordType>(),
    /** The order it belongs to. Null for the day-end channel. */
    recordId: uuid('record_id'),
    createdBy: uuid('created_by').references(() => admins.id, { onDelete: 'set null' }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('chat_channels_name_uidx').on(t.name),
    uniqueIndex('chat_channels_general_uidx')
      .on(t.isGeneral)
      .where(sql`${t.isGeneral}`),
    uniqueIndex('chat_channels_record_uidx').on(t.recordType, t.recordId),
    uniqueIndex('chat_channels_record_single_uidx')
      .on(t.recordType)
      .where(sql`${t.recordType} is not null and ${t.recordId} is null`),
    check('chat_channels_kind_chk', sql`(${t.kind} = 'channel') = (${t.name} is not null)`),
  ],
);

export const chatMembers = pgTable(
  'chat_members',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => chatChannels.id, { onDelete: 'cascade' }),
    adminId: byAdmin(),
    lastReadSeq: seqColumn('last_read_seq').notNull().default(0),
    starred: boolean('starred').notNull().default(false),
    /** A direct conversation taken off the list; the next message brings it back. */
    hidden: boolean('hidden').notNull().default(false),
    notify: varchar('notify', { length: 10 }).notNull().default('all'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.adminId] }), index('chat_members_admin_idx').on(t.adminId)],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: id(),
    seq: seqColumn('seq').notNull().generatedAlwaysAsIdentity().unique(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => chatChannels.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => admins.id, { onDelete: 'set null' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => chatMessages.id, { onDelete: 'cascade' }),
    broadcast: boolean('broadcast').notNull().default(false),
    kind: varchar('kind', { length: 10 }).notNull().default('user'),
    body: text('body').notNull(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    /** The text and files are erased with it; the row stays so that replies keep their place. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    pinnedAt: timestamp('pinned_at', { withTimezone: true }),
    pinnedBy: uuid('pinned_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('chat_messages_channel_idx').on(t.channelId, t.seq),
    index('chat_messages_parent_idx').on(t.parentId, t.seq),
    index('chat_messages_author_idx').on(t.authorId, t.seq),
  ],
);

export const chatMentions = pgTable(
  'chat_mentions',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    adminId: byAdmin(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.adminId] }), index('chat_mentions_admin_idx').on(t.adminId)],
);

export const chatReactions = pgTable(
  'chat_reactions',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    adminId: byAdmin(),
    emoji: varchar('emoji', { length: 32 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.adminId, t.emoji] })],
);

/** Files wait here without a message until the message they belong to is sent. */
export const chatFiles = pgTable(
  'chat_files',
  {
    id: id(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => chatChannels.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id').references(() => chatMessages.id, { onDelete: 'cascade' }),
    uploadedBy: uuid('uploaded_by').references(() => admins.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 200 }).notNull(),
    size: integer('size').notNull(),
    /** Set for images only, from their content. */
    imageType: varchar('image_type', { length: 20 }),
    storageKey: varchar('storage_key', { length: 100 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('chat_files_message_idx').on(t.messageId), index('chat_files_channel_idx').on(t.channelId)],
);

/** Who follows which thread, and how far they have read it. */
export const chatThreadFollows = pgTable(
  'chat_thread_follows',
  {
    rootId: uuid('root_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    adminId: byAdmin(),
    following: boolean('following').notNull().default(true),
    lastReadSeq: seqColumn('last_read_seq').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.rootId, t.adminId] }), index('chat_thread_follows_admin_idx').on(t.adminId)],
);

export const chatSaved = pgTable(
  'chat_saved',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    adminId: byAdmin(),
    savedAt: timestamp('saved_at', { withTimezone: true }).notNull().defaultNow(),
    remindAt: timestamp('remind_at', { withTimezone: true }),
    reminded: boolean('reminded').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.adminId] }), index('chat_saved_admin_idx').on(t.adminId)],
);

export const chatScheduled = pgTable(
  'chat_scheduled',
  {
    id: id(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => chatChannels.id, { onDelete: 'cascade' }),
    adminId: byAdmin(),
    parentId: uuid('parent_id').references(() => chatMessages.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    sendAt: timestamp('send_at', { withTimezone: true }).notNull(),
    error: varchar('error', { length: 200 }),
    createdAt: createdAt(),
  },
  (t) => [index('chat_scheduled_send_at_idx').on(t.sendAt), index('chat_scheduled_admin_idx').on(t.adminId)],
);

export const chatProfiles = pgTable('chat_profiles', {
  adminId: byAdmin().primaryKey(),
  statusEmoji: varchar('status_emoji', { length: 32 }),
  statusText: varchar('status_text', { length: 100 }),
  statusUntil: timestamp('status_until', { withTimezone: true }),
  dndUntil: timestamp('dnd_until', { withTimezone: true }),
  isAway: boolean('is_away').notNull().default(false),
});

/** One row at most: when the day-end report goes out. Without a row the defaults apply. */
export const dayEndSettings = pgTable(
  'day_end_settings',
  {
    id: integer('id').primaryKey().default(1),
    isEnabled: boolean('is_enabled').notNull(),
    sendAt: time('send_at').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [check('day_end_settings_single_chk', sql`${t.id} = 1`)],
);

/** The days whose report went out by itself, so that a restart never sends one twice. */
export const dayEndReports = pgTable('day_end_reports', {
  reportDate: date('report_date').primaryKey(),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Keys for AI programs (MCP). A key reads what its owner may see, and can change nothing. */
export const apiTokens = pgTable(
  'api_tokens',
  {
    id: id(),
    adminId: byAdmin(),
    name: varchar('name', { length: 60 }).notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    /** The last characters, to tell keys apart. */
    hint: varchar('hint', { length: 8 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('api_tokens_admin_idx').on(t.adminId)],
);

/** Televisions that show the live dashboard. Each holds a key of its own, which reads that page and nothing else. */
export const tvScreens = pgTable('tv_screens', {
  id: id(),
  name: varchar('name', { length: 60 }).notNull(),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  createdBy: createdBy(),
  createdAt: createdAt(),
});

export const schema = {
  tvScreens,
  dayEndSettings,
  dayEndReports,
  apiTokens,
  chatChannels,
  chatMembers,
  chatMessages,
  chatMentions,
  chatReactions,
  chatFiles,
  chatThreadFollows,
  chatSaved,
  chatScheduled,
  chatProfiles,
  stockLots,
  stockCounts,
  materialIssues,
  materialIssueLines,
  taxInvoices,
  taxInvoiceLines,
  parties,
  salesOrders,
  salesOrderLines,
  dispatches,
  purchaseOrders,
  purchaseOrderLines,
  goodsReceipts,
  goodsReceiptLines,
  machines,
  productionLogs,
  machinePlans,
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
