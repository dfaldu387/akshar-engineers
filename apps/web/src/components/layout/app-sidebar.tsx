import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, X } from 'lucide-react';
import { useAuth } from '../../hooks/use-auth';
import { useSidebar } from '../../contexts/sidebar-context';
import { NAV_ITEMS, visibleNav, type NavItem } from '../../layouts/nav-config';
import { TONE_CLASSES } from '../../lib/tones';
import { cn } from '../../lib/utils';
import { Tooltip } from '../ui/tooltip';
import { Button } from '../ui/button';
import { UserAvatar } from '../common/user-avatar';
import { AksharWordmark } from './auth-layout';

/** Icon tile: a solid accent colour, dimmed when the row is inactive so the active state stands out. */
function IconTile({ item, active, small = false }: { item: NavItem; active: boolean; small?: boolean }) {
  const Icon = item.icon;
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center transition-transform duration-150 group-hover:scale-105',
        small ? 'size-6 rounded-md' : 'size-8 rounded-lg',
        active ? 'bg-white/20 text-white' : TONE_CLASSES[item.tone].solid,
      )}
      aria-hidden="true"
    >
      <Icon className={small ? 'size-3.5' : 'size-4'} />
    </span>
  );
}

const ROW =
  'group flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-1.5 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70';
const ROW_IDLE = 'text-indigo-100/85 hover:bg-white/10 hover:text-white';
const ROW_ACTIVE = 'bg-brand-gradient text-white shadow-lift';

/** Renders one navigation level. Nested groups expand inline; collapsed groups open via their first child. */
function NavList({
  items,
  collapsed,
  depth = 0,
  onNavigate,
}: {
  items: NavItem[];
  collapsed: boolean;
  depth?: number;
  onNavigate?: () => void;
}) {
  const location = useLocation();
  return (
    <ul className={cn('space-y-1', depth > 0 && 'mt-1 border-l border-white/15 pl-3')}>
      {items.map((item) => {
        if (item.children) {
          const containsActive = item.children.some((c) => c.to && location.pathname.startsWith(c.to));
          return (
            <NavGroup key={item.id} item={item} collapsed={collapsed} depth={depth} defaultOpen={containsActive} onNavigate={onNavigate} />
          );
        }
        const link = (
          <NavLink
            to={item.to!}
            onClick={onNavigate}
            aria-label={collapsed ? item.title : undefined}
            className={({ isActive }) =>
              cn(ROW, collapsed && 'justify-center px-2', depth > 0 && !collapsed && 'py-1 text-[13px]', isActive ? ROW_ACTIVE : ROW_IDLE)
            }
          >
            {({ isActive }) => (
              <>
                <IconTile item={item} active={isActive} small={depth > 0} />
                {collapsed ? null : <span className="truncate">{item.title}</span>}
              </>
            )}
          </NavLink>
        );
        return (
          <li key={item.id} className={collapsed ? 'flex justify-center' : undefined}>
            {collapsed ? <Tooltip label={item.title}>{link}</Tooltip> : link}
          </li>
        );
      })}
    </ul>
  );
}

function NavGroup({
  item,
  collapsed,
  depth,
  defaultOpen,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  depth: number;
  defaultOpen: boolean;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (collapsed) {
    const first = item.children![0]!;
    return (
      <li>
        <Tooltip label={item.title}>
          <NavLink
            to={first.to!}
            onClick={onNavigate}
            aria-label={item.title}
            className={cn(ROW, 'justify-center px-2', ROW_IDLE)}
          >
            <IconTile item={item} active={false} />
          </NavLink>
        </Tooltip>
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(ROW, ROW_IDLE, 'text-left')}
      >
        <IconTile item={item} active={false} />
        <span className="flex-1 truncate">{item.title}</span>
        <ChevronDown className={cn('size-4 opacity-70 transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open ? <NavList items={item.children!} collapsed={false} depth={depth + 1} onNavigate={onNavigate} /> : null}
    </li>
  );
}

/** Profile summary pinned to the bottom of the sidebar. Links to the profile page. */
function SidebarProfile({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { admin } = useAuth();
  if (!admin) return null;
  const role = admin.roles.find((r) => r.isActive)?.name ?? 'No active role';
  const body = (
    <Link
      to="/profile"
      onClick={onNavigate}
      aria-label={collapsed ? `${admin.fullName}, ${role}. Open profile` : undefined}
      className={cn(
        'flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70',
        collapsed && 'justify-center',
      )}
    >
      <UserAvatar name={admin.fullName} src={admin.avatarUrl} size="sm" />
      {collapsed ? null : (
        <>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-semibold text-white">{admin.fullName}</span>
            <span className="block truncate text-xs text-indigo-200/80">{role}</span>
          </span>
          <ChevronRight className="size-4 text-indigo-200/70" aria-hidden="true" />
        </>
      )}
    </Link>
  );
  return collapsed ? <Tooltip label={`${admin.fullName} · ${role}`}>{body}</Tooltip> : body;
}

function SidebarBody({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { can } = useAuth();
  const items = visibleNav(NAV_ITEMS, can);
  return (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4">
      {collapsed ? null : (
        <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-indigo-200/60">Navigation</p>
      )}
      <NavList items={items} collapsed={collapsed} onNavigate={onNavigate} />
    </nav>
  );
}

function DarkBrand({ compact }: { compact: boolean }) {
  return compact ? (
    <span className="flex size-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
      <img src="/akshar-mark.svg" alt="" className="size-6" aria-hidden="true" />
    </span>
  ) : (
    <AksharWordmark onDark />
  );
}

/** Desktop sidebar: dark purple gradient, collapsible with a persisted preference, tooltips when collapsed. */
export function AppSidebar() {
  const { collapsed, toggleCollapsed } = useSidebar();
  return (
    <aside
      data-collapsed={collapsed}
      className={cn(
        'sticky top-0 z-40 hidden h-screen shrink-0 flex-col bg-sidebar-gradient text-white shadow-xl transition-[width] duration-200 ease-out md:flex',
        collapsed ? 'w-[76px]' : 'w-[264px]',
      )}
      aria-label="Sidebar"
    >
      <div className={cn('flex h-16 items-center border-b border-white/10 px-5', collapsed && 'justify-center px-2')}>
        <DarkBrand compact={collapsed} />
      </div>
      <SidebarBody collapsed={collapsed} />
      {collapsed ? null : (
        <div className="border-t border-white/10 p-3">
          <SidebarProfile collapsed={collapsed} />
        </div>
      )}
      <button
        type="button"
        onClick={toggleCollapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-expanded={!collapsed}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        className={cn('group absolute -right-3 z-40 flex size-6 items-center justify-center rounded-full border border-border bg-card text-primary shadow-card transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', 'top-8 -translate-y-1/2')}
      >
        {collapsed ? (
          <ChevronsRight className="size-3.5 group-hover:animate-nudge-right" aria-hidden="true" />
        ) : (
          <ChevronsLeft className="size-3.5 group-hover:animate-nudge-left" aria-hidden="true" />
        )}
      </button>
    </aside>
  );
}

/** Mobile drawer: a full-height overlay that closes on navigation, backdrop tap or Escape. */
export function MobileSidebar() {
  const { mobileOpen, setMobileOpen } = useSidebar();
  if (!mobileOpen) return null;
  return (
    <div className="fixed inset-0 z-50 md:hidden">
      <button type="button" aria-label="Close navigation" className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
      <aside
        className="relative flex h-full w-[300px] max-w-[88vw] flex-col bg-sidebar-gradient text-white shadow-popover animate-fade-in"
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        onKeyDown={(e) => e.key === 'Escape' && setMobileOpen(false)}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <DarkBrand compact={false} />
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/10 hover:text-white" onClick={() => setMobileOpen(false)} aria-label="Close navigation">
            <X aria-hidden="true" />
          </Button>
        </div>
        <SidebarBody collapsed={false} onNavigate={() => setMobileOpen(false)} />
        <div className="border-t border-white/10 p-3">
          <SidebarProfile collapsed={false} onNavigate={() => setMobileOpen(false)} />
        </div>
      </aside>
    </div>
  );
}
