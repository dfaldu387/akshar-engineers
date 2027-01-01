export interface Crumb {
  label: string;
  to?: string;
}

const LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  live: 'Live Dashboard',
  chat: 'Team Chat',
  customers: 'Customers',
  'sales-orders': 'Sales Orders',
  invoices: 'Tax Invoices',
  suppliers: 'Suppliers',
  'purchase-orders': 'Purchase Orders',
  'goods-receipts': 'Goods Receipts',
  items: 'Finish Product',
  'item-master': 'Item Master',
  stock: 'Material Stock',
  'material-issues': 'Material Issues',
  planning: 'Planning Board',
  'work-orders': 'WIP',
  'job-cards': 'Job Cards',
  'production-log': 'Production Log',
  'machine-plan': 'Machine Plan',
  reports: 'Reports',
  users: 'User Management',
  roles: 'Roles',
  permissions: 'Permission Catalogue',
  profile: 'Profile',
  settings: 'Settings',
};

const SECTION_PARENTS: Record<string, Crumb> = {
  customers: { label: 'Sales' },
  'sales-orders': { label: 'Sales' },
  invoices: { label: 'Sales' },
  suppliers: { label: 'Purchase' },
  'purchase-orders': { label: 'Purchase' },
  'goods-receipts': { label: 'Purchase' },
  items: { label: 'Sales' },
  'item-master': { label: 'Purchase' },
  stock: { label: 'Store' },
  'material-issues': { label: 'Store' },
  planning: { label: 'Production' },
  'work-orders': { label: 'Production' },
  'job-cards': { label: 'Production' },
  'production-log': { label: 'Production' },
  'machine-plan': { label: 'Production' },
  roles: { label: 'Role & Permissions' },
};

/** Builds breadcrumbs from the URL. Dynamic segments (ids) are shown as "Details". */
export function buildCrumbs(pathname: string): Crumb[] {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return [{ label: 'Dashboard', to: '/dashboard' }];

  // The chat shows the open conversation in its own header.
  if (segments[0] === 'chat') return [{ label: LABELS.chat! }];

  const crumbs: Crumb[] = [];
  let path = '';
  segments.forEach((segment, index) => {
    path += `/${segment}`;
    const isLast = index === segments.length - 1;
    const parent = SECTION_PARENTS[segment];
    if (index === 0 && parent) crumbs.push(parent);
    const known = LABELS[segment];
    if (known) {
      crumbs.push({ label: known, to: isLast ? undefined : path });
    } else if (index > 0) {
      crumbs.push({ label: 'Details', to: isLast ? undefined : path });
    } else {
      crumbs.push({ label: segment.charAt(0).toUpperCase() + segment.slice(1), to: isLast ? undefined : path });
    }
  });
  return crumbs;
}
