import {
  Activity,
  BookOpenCheck,
  Boxes,
  Building2,
  CalendarClock,
  ChartColumn,
  ClipboardList,
  Factory,
  FileText,
  IdCard,
  IndianRupee,
  Layers,
  MessagesSquare,
  LayoutDashboard,
  Package,
  PackageCheck,
  PackageMinus,
  ReceiptText,
  Settings,
  ShoppingCart,
  Truck,
  Warehouse,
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
  { id: 'live', title: 'Live Dashboard', icon: Activity, to: '/live', permissions: ['reports.view'] },
  { id: 'chat', title: 'Team Chat', icon: MessagesSquare, to: '/chat', permissions: ['chat.view'] },
  {
    id: 'sales',
    title: 'Sales',
    icon: ReceiptText,
    startOpen: true,
    permissions: [],
    children: [
      { id: 'customers', title: 'Customers', icon: Building2, to: '/customers', permissions: ['sales.view'] },
      { id: 'items', title: 'Finish Product', icon: Layers, to: '/items', permissions: ['stock.view'] },
      { id: 'sales-orders', title: 'Sales Orders', icon: FileText, to: '/sales-orders', permissions: ['sales.view'] },
      { id: 'invoices', title: 'Tax Invoices', icon: IndianRupee, to: '/invoices', permissions: ['invoices.view'] },
    ],
  },
  {
    id: 'purchase',
    title: 'Purchase',
    icon: ShoppingCart,
    startOpen: true,
    permissions: [],
    children: [
      { id: 'item-master', title: 'Item Master', icon: Package, to: '/item-master', permissions: ['stock.view'] },
      {
        id: 'purchase-orders',
        title: 'Purchase Orders',
        icon: FileText,
        to: '/purchase-orders',
        permissions: ['purchase.view'],
      },
      {
        id: 'goods-receipts',
        title: 'Goods Receipts',
        icon: PackageCheck,
        to: '/goods-receipts',
        permissions: ['purchase.view'],
      },
      { id: 'suppliers', title: 'Suppliers', icon: Truck, to: '/suppliers', permissions: ['purchase.view'] },
    ],
  },
  {
    id: 'store',
    title: 'Store',
    icon: Warehouse,
    startOpen: true,
    permissions: [],
    children: [
      { id: 'stock', title: 'Material Stock', icon: Boxes, to: '/stock', permissions: ['stock.view'] },
      {
        id: 'material-issues',
        title: 'Material Issues',
        icon: PackageMinus,
        to: '/material-issues',
        permissions: ['stock.view'],
      },
    ],
  },
  {
    id: 'production',
    title: 'Production',
    icon: Factory,
    startOpen: true,
    permissions: [],
    children: [
      { id: 'planning', title: 'Planning Board', icon: Workflow, to: '/planning', permissions: ['planning.view'] },
      { id: 'work-orders', title: 'WIP', icon: ClipboardList, to: '/work-orders', permissions: ['planning.view'] },
      { id: 'job-cards', title: 'Job Cards', icon: IdCard, to: '/job-cards', permissions: ['production.view'] },
      {
        id: 'production-log',
        title: 'Production Log',
        icon: BookOpenCheck,
        to: '/production-log',
        permissions: ['production.view'],
      },
      {
        id: 'machine-plan',
        title: 'Machine Plan',
        icon: CalendarClock,
        to: '/machine-plan',
        permissions: ['production.view'],
      },
    ],
  },
  { id: 'reports', title: 'Reports', icon: ChartColumn, to: '/reports', permissions: ['reports.view'] },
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
