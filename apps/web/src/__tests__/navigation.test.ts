import { describe, expect, it } from 'vitest';
import { buildCrumbs } from '../layouts/breadcrumbs';
import { NAV_ITEMS, visibleNav } from '../layouts/nav-config';

describe('breadcrumbs', () => {
  it('builds the trail for a top-level page', () => {
    expect(buildCrumbs('/users')).toEqual([{ label: 'User Management', to: undefined }]);
  });

  it('nests roles under Role & Permissions and hides the link on the current page', () => {
    expect(buildCrumbs('/roles')).toEqual([{ label: 'Role & Permissions' }, { label: 'Roles', to: undefined }]);
    expect(buildCrumbs('/roles/9f1c2d3e-0000-4000-8000-000000000000')).toEqual([
      { label: 'Role & Permissions' },
      { label: 'Roles', to: '/roles' },
      { label: 'Details', to: undefined },
    ]);
  });

  it('falls back to the dashboard for the root path', () => {
    expect(buildCrumbs('/')).toEqual([{ label: 'Dashboard', to: '/dashboard' }]);
  });
});

describe('navigation visibility', () => {
  const everything = () => true;
  const nothing = () => false;

  it('shows every item to a Super Admin', () => {
    const flatten = (items: typeof NAV_ITEMS): string[] =>
      items.flatMap((i) => [i.id, ...(i.children ? flatten(i.children) : [])]);
    expect(flatten(visibleNav(NAV_ITEMS, everything))).toEqual(flatten(NAV_ITEMS));
  });

  it('removes items the admin cannot access, and prunes groups with no visible children', () => {
    const can = (...p: string[]) => p.every((x) => x === 'users.view' || x === 'dashboard.view');
    const ids = visibleNav(NAV_ITEMS, can).map((i) => i.id);
    expect(ids).toEqual(['dashboard', 'users']);
    expect(ids).not.toContain('access');
    expect(ids).not.toContain('settings');
  });

  it('keeps a group when one of its children is visible', () => {
    const can = (...p: string[]) => p.includes('roles.view') && p.length === 1;
    const access = visibleNav(NAV_ITEMS, can).find((i) => i.id === 'access');
    expect(access?.children?.map((c) => c.id)).toEqual(['roles']);
  });

  it('an admin with no permissions sees an empty menu', () => {
    expect(visibleNav(NAV_ITEMS, nothing)).toEqual([]);
  });
});
