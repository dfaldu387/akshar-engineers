import type { PermissionKey } from './permissions.js';
import { PERMISSION_KEYS } from './permissions.js';

/** Slug of the role that has unrestricted access and cannot be removed. */
export const SUPER_ADMIN_ROLE_SLUG = 'super-admin';

export interface DefaultRoleDefinition {
  slug: string;
  name: string;
  description: string;
  /** Super Admin is locked: its permission set cannot be edited. */
  locked: boolean;
  permissions: readonly PermissionKey[] | 'ALL';
}

const PROFILE_SELF_SERVICE: PermissionKey[] = ['profile.view', 'profile.edit'];

export const DEFAULT_ROLES: readonly DefaultRoleDefinition[] = [
  {
    slug: SUPER_ADMIN_ROLE_SLUG,
    name: 'Super Admin',
    description: 'Unrestricted access to every module. Always keeps at least one active holder.',
    locked: true,
    permissions: 'ALL',
  },
  {
    slug: 'admin',
    name: 'Admin',
    description: 'Manages users, roles and settings, without full system ownership.',
    locked: false,
    permissions: [
      'dashboard.view',
      'chat.view',
      'chat.create',
      'chat.edit',
      'chat.delete',
      'planning.view',
      'planning.create',
      'planning.edit',
      'planning.delete',
      'planning.record',
      'sales.view',
      'sales.create',
      'sales.edit',
      'sales.delete',
      'sales.record',
      'invoices.view',
      'invoices.create',
      'invoices.delete',
      'stock.view',
      'stock.record',
      'stock.edit',
      'stock.delete',
      'purchase.view',
      'purchase.create',
      'purchase.edit',
      'purchase.delete',
      'purchase.record',
      'production.view',
      'production.edit',
      'production.record',
      'reports.view',
      'users.view',
      'users.create',
      'users.edit',
      'users.delete',
      'roles.view',
      'roles.create',
      'roles.edit',
      'permissions.view',
      'permissions.assign',
      'settings.view',
      'settings.edit',
      'subscription.view',
      ...PROFILE_SELF_SERVICE,
    ],
  },
  {
    slug: 'manager',
    name: 'Manager',
    description: 'Oversees admin users and views the role structure.',
    locked: false,
    permissions: [
      'dashboard.view',
      'chat.view',
      'chat.create',
      'planning.view',
      'planning.create',
      'planning.edit',
      'planning.record',
      'sales.view',
      'sales.create',
      'sales.edit',
      'sales.record',
      'invoices.view',
      'invoices.create',
      'stock.view',
      'stock.record',
      'stock.edit',
      'purchase.view',
      'purchase.create',
      'purchase.edit',
      'purchase.record',
      'production.view',
      'production.edit',
      'production.record',
      'reports.view',
      'users.view',
      'users.edit',
      'roles.view',
      'settings.view',
      ...PROFILE_SELF_SERVICE,
    ],
  },
  {
    slug: 'staff',
    name: 'Staff',
    description: 'Day-to-day operational access with a read-only view of users.',
    locked: false,
    permissions: [
      'dashboard.view',
      'chat.view',
      'planning.view',
      'planning.record',
      'production.view',
      'production.record',
      'stock.view',
      'stock.record',
      'users.view',
      ...PROFILE_SELF_SERVICE,
    ],
  },
  {
    slug: 'viewer',
    name: 'Viewer',
    description: 'Read-only access to the dashboard and directory.',
    locked: false,
    permissions: [
      'dashboard.view',
      'chat.view',
      'planning.view',
      'production.view',
      'stock.view',
      'users.view',
      'roles.view',
      'profile.view',
      'profile.edit',
    ],
  },
];

/** Resolve the permission keys a default role should hold. */
export function resolveDefaultRolePermissions(role: DefaultRoleDefinition): readonly PermissionKey[] {
  return role.permissions === 'ALL' ? (PERMISSION_KEYS as PermissionKey[]) : role.permissions;
}
