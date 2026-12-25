export interface Crumb {
  label: string;
  to?: string;
}

const LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  planning: 'Planning Board',
  'work-orders': 'Work Orders',
  users: 'User Management',
  roles: 'Roles',
  permissions: 'Permission Catalogue',
  profile: 'Profile',
  settings: 'Settings',
};

const SECTION_PARENTS: Record<string, Crumb> = {
  planning: { label: 'Production' },
  'work-orders': { label: 'Production' },
  roles: { label: 'Role & Permissions' },
};

/** Builds breadcrumbs from the URL. Dynamic segments (ids) are shown as "Details". */
export function buildCrumbs(pathname: string): Crumb[] {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return [{ label: 'Dashboard', to: '/dashboard' }];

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
