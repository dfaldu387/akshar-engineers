import { LayoutDashboard, Settings, ShieldCheck, Users, KeyRound, type LucideIcon } from 'lucide-react';
import type { Tone } from '../lib/tones';

export interface NavItem {
  id: string;
  title: string;
  icon: LucideIcon;
  /** Accent colour for the icon tile. */
  tone: Tone;
  /** Destination for leaf items. Group items open their children instead. */
  to?: string;
  /** Permissions required to see the item. Empty = visible to any signed-in admin. */
  permissions: string[];
  children?: NavItem[];
}

/** Single source of truth for navigation. Items the admin cannot access are removed, not just disabled. */
export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', title: 'Dashboard', icon: LayoutDashboard, tone: 'purple', to: '/dashboard', permissions: ['dashboard.view'] },
  { id: 'users', title: 'User Management', icon: Users, tone: 'blue', to: '/users', permissions: ['users.view'] },
  {
    id: 'access',
    title: 'Role & Permissions',
    icon: ShieldCheck,
    tone: 'teal',
    permissions: [],
    children: [
      { id: 'roles', title: 'Roles', icon: ShieldCheck, tone: 'pink', to: '/roles', permissions: ['roles.view'] },
      {
        id: 'permission-catalogue',
        title: 'Permission Catalogue',
        icon: KeyRound,
        tone: 'coral',
        to: '/permissions',
        permissions: ['permissions.view'],
      },
    ],
  },
  { id: 'settings', title: 'Settings', icon: Settings, tone: 'orange', to: '/settings', permissions: ['settings.view'] },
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
