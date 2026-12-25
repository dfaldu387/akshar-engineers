import {
  ClipboardList,
  Factory,
  LayoutDashboard,
  Settings,
  Workflow,
  ShieldCheck,
  Users,
  KeyRound,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  id: string;
  title: string;
  icon: LucideIcon;
  /** Destination for leaf items. Group items open their children instead. */
  to?: string;
  /** Permissions required to see the item. Empty = visible to any signed-in admin. */
  permissions: string[];
  children?: NavItem[];
  /** Keep the group expanded on first load. */
  startOpen?: boolean;
}

/** Single source of truth for navigation. Items the admin cannot access are removed, not just disabled. */
export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', title: 'Dashboard', icon: LayoutDashboard, to: '/dashboard', permissions: ['dashboard.view'] },
  {
    id: 'production',
    title: 'Production',
    icon: Factory,
    startOpen: true,
    permissions: [],
    children: [
      { id: 'planning', title: 'Planning Board', icon: Workflow, to: '/planning', permissions: ['planning.view'] },
      {
        id: 'work-orders',
        title: 'Work Orders',
        icon: ClipboardList,
        to: '/work-orders',
        permissions: ['planning.view'],
      },
    ],
  },
  { id: 'users', title: 'User Management', icon: Users, to: '/users', permissions: ['users.view'] },
  {
    id: 'access',
    title: 'Role & Permissions',
    icon: ShieldCheck,
    permissions: [],
    children: [
      { id: 'roles', title: 'Roles', icon: ShieldCheck, to: '/roles', permissions: ['roles.view'] },
      {
        id: 'permission-catalogue',
        title: 'Permission Catalogue',
        icon: KeyRound,
        to: '/permissions',
        permissions: ['permissions.view'],
      },
    ],
  },
  { id: 'settings', title: 'Settings', icon: Settings, to: '/settings', permissions: ['settings.view'] },
];

/** Returns the items visible to the given permission checker, pruning empty groups. */
export function visibleNav(items: NavItem[], can: (...p: string[]) => boolean): NavItem[] {
  return items
    .map((item) => {
      if (item.children) {
        const children = visibleNav(item.children, can);
        if (children.length === 0) return null;
        return { ...item, children };
      }
      return item.permissions.length === 0 || can(...item.permissions) ? item : null;
    })
    .filter((x): x is NavItem => x !== null);
}
