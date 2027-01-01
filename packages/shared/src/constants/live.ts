import type { PermissionKey } from './permissions.js';

export const ACTIVITY_AREAS = ['production', 'sales', 'purchase', 'store'] as const;
export type ActivityArea = (typeof ACTIVITY_AREAS)[number];

/** Which part of the company an audit entry belongs to, and what one must be allowed to open to read it. */
export const ACTIVITY_SOURCES: Record<string, { area: ActivityArea; permission: PermissionKey }> = {
  work_order: { area: 'production', permission: 'planning.view' },
  production: { area: 'production', permission: 'production.view' },
  job_card: { area: 'production', permission: 'production.view' },
  sales_order: { area: 'sales', permission: 'sales.view' },
  customer: { area: 'sales', permission: 'sales.view' },
  invoice: { area: 'sales', permission: 'invoices.view' },
  purchase_order: { area: 'purchase', permission: 'purchase.view' },
  goods_receipt: { area: 'purchase', permission: 'purchase.view' },
  supplier: { area: 'purchase', permission: 'purchase.view' },
  item: { area: 'store', permission: 'stock.view' },
  stock: { area: 'store', permission: 'stock.view' },
  material_issue: { area: 'store', permission: 'stock.view' },
};

export const LIVE_ACTIVITY_MOST = 100;
