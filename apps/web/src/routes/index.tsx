import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from '../components/layout/app-layout';
import { FullPageSpinner } from '../components/common/full-page-spinner';
import { NotFoundPage } from '../features/errors/error-pages';
import { PublicOnlyRoute, ProtectedRoute, RequirePermission } from './route-guards';

const LoginPage = lazy(() => import('../features/auth/login-page').then((m) => ({ default: m.LoginPage })));
const ForgotPasswordPage = lazy(() =>
  import('../features/auth/forgot-password-page').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('../features/auth/reset-password-page').then((m) => ({ default: m.ResetPasswordPage })),
);
const DashboardPage = lazy(() =>
  import('../features/dashboard/dashboard-page').then((m) => ({ default: m.DashboardPage })),
);
const PlanningPage = lazy(() =>
  import('../features/planning/planning-page').then((m) => ({ default: m.PlanningPage })),
);
const WorkOrdersPage = lazy(() =>
  import('../features/planning/work-orders-page').then((m) => ({ default: m.WorkOrdersPage })),
);
const WorkOrderDetailPage = lazy(() =>
  import('../features/planning/work-order-detail-page').then((m) => ({ default: m.WorkOrderDetailPage })),
);
const UsersPage = lazy(() => import('../features/users/users-page').then((m) => ({ default: m.UsersPage })));
const RolesPage = lazy(() => import('../features/roles/roles-page').then((m) => ({ default: m.RolesPage })));
const RoleDetailPage = lazy(() =>
  import('../features/roles/role-detail-page').then((m) => ({ default: m.RoleDetailPage })),
);
const PermissionsPage = lazy(() =>
  import('../features/permissions/permissions-page').then((m) => ({ default: m.PermissionsPage })),
);
const ProfilePage = lazy(() => import('../features/profile/profile-page').then((m) => ({ default: m.ProfilePage })));
const SettingsPage = lazy(() =>
  import('../features/settings/settings-page').then((m) => ({ default: m.SettingsPage })),
);

const MasterRoutes = lazy(() => import('../features/master/master-routes').then((m) => ({ default: m.MasterRoutes })));

/** Pages of the sales, purchase, production and reporting modules: path, permission, component. */
const MODULE_PAGES: Array<[path: string, permission: string, page: ComponentType]> = [
  [
    '/chat/:view?',
    'chat.view',
    lazy(() => import('../features/chat/chat-page').then((m) => ({ default: m.ChatPage }))),
  ],
  [
    '/sales-orders',
    'sales.view',
    lazy(() => import('../features/orders/orders-page').then((m) => ({ default: m.SalesOrdersPage }))),
  ],
  [
    '/sales-orders/:orderId',
    'sales.view',
    lazy(() => import('../features/sales/sales-order-page').then((m) => ({ default: m.SalesOrderPage }))),
  ],
  [
    '/customers',
    'sales.view',
    lazy(() => import('../features/orders/parties-page').then((m) => ({ default: m.CustomersPage }))),
  ],
  [
    '/invoices',
    'invoices.view',
    lazy(() => import('../features/invoices/invoices-page').then((m) => ({ default: m.InvoicesPage }))),
  ],
  [
    '/invoices/:invoiceId',
    'invoices.view',
    lazy(() => import('../features/invoices/invoice-page').then((m) => ({ default: m.InvoicePage }))),
  ],
  [
    '/items',
    'stock.view',
    lazy(() => import('../features/stock/items-page').then((m) => ({ default: m.FinishProductPage }))),
  ],
  [
    '/item-master',
    'stock.view',
    lazy(() => import('../features/stock/items-page').then((m) => ({ default: m.ItemMasterPage }))),
  ],
  ['/stock', 'stock.view', lazy(() => import('../features/stock/stock-page').then((m) => ({ default: m.StockPage })))],
  [
    '/stock/:lotId',
    'stock.view',
    lazy(() => import('../features/stock/stock-lot-page').then((m) => ({ default: m.StockLotPage }))),
  ],
  [
    '/material-issues',
    'stock.view',
    lazy(() => import('../features/stock/material-issues-page').then((m) => ({ default: m.MaterialIssuesPage }))),
  ],
  [
    '/material-issues/:issueId',
    'stock.view',
    lazy(() => import('../features/stock/material-issues-page').then((m) => ({ default: m.MaterialIssuePage }))),
  ],
  [
    '/purchase-orders',
    'purchase.view',
    lazy(() => import('../features/orders/orders-page').then((m) => ({ default: m.PurchaseOrdersPage }))),
  ],
  [
    '/purchase-orders/:orderId',
    'purchase.view',
    lazy(() => import('../features/purchase/purchase-order-page').then((m) => ({ default: m.PurchaseOrderPage }))),
  ],
  [
    '/goods-receipts',
    'purchase.view',
    lazy(() => import('../features/purchase/goods-receipts-page').then((m) => ({ default: m.GoodsReceiptsPage }))),
  ],
  [
    '/goods-receipts/:receiptId',
    'purchase.view',
    lazy(() => import('../features/purchase/goods-receipts-page').then((m) => ({ default: m.GoodsReceiptPage }))),
  ],
  [
    '/suppliers',
    'purchase.view',
    lazy(() => import('../features/orders/parties-page').then((m) => ({ default: m.SuppliersPage }))),
  ],
  [
    '/job-cards',
    'production.view',
    lazy(() => import('../features/production/job-cards-page').then((m) => ({ default: m.JobCardsPage }))),
  ],
  [
    '/job-cards/:jobCardId',
    'production.view',
    lazy(() => import('../features/production/job-card-page').then((m) => ({ default: m.JobCardPage }))),
  ],
  [
    '/production-log',
    'production.view',
    lazy(() => import('../features/production/production-log-page').then((m) => ({ default: m.ProductionLogPage }))),
  ],
  [
    '/machine-plan',
    'production.view',
    lazy(() => import('../features/production/machine-plan-page').then((m) => ({ default: m.MachinePlanPage }))),
  ],
  ['/live', 'reports.view', lazy(() => import('../features/live/live-page').then((m) => ({ default: m.LivePage })))],
  [
    '/reports',
    'reports.view',
    lazy(() => import('../features/reports/reports-page').then((m) => ({ default: m.ReportsPage }))),
  ],
];

const TvPage = lazy(() => import('../features/live/tv-page').then((m) => ({ default: m.TvPage })));

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<FullPageSpinner label="Loading page" />}>{children}</Suspense>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <Lazy>
              <LoginPage />
            </Lazy>
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <PublicOnlyRoute>
            <Lazy>
              <ForgotPasswordPage />
            </Lazy>
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/reset-password"
        element={
          <Lazy>
            <ResetPasswordPage />
          </Lazy>
        }
      />

      {/* Outside the sign-in: a television proves itself with its own key. */}
      <Route
        path="/tv/:jobId?"
        element={
          <Lazy>
            <TvPage />
          </Lazy>
        }
      />

      <Route
        path="/master/*"
        element={
          <Lazy>
            <MasterRoutes />
          </Lazy>
        }
      />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route
            path="/dashboard"
            element={
              <RequirePermission permissions={['dashboard.view']}>
                <Lazy>
                  <DashboardPage />
                </Lazy>
              </RequirePermission>
            }
          />
          <Route
            path="/planning"
            element={
              <RequirePermission permissions={['planning.view']}>
                <Lazy>
                  <PlanningPage />
                </Lazy>
              </RequirePermission>
            }
          />
          <Route
            path="/work-orders"
            element={
              <RequirePermission permissions={['planning.view']}>
                <Lazy>
                  <WorkOrdersPage />
                </Lazy>
              </RequirePermission>
            }
          />
          <Route
            path="/work-orders/:workOrderId"
            element={
              <RequirePermission permissions={['planning.view']}>
                <Lazy>
                  <WorkOrderDetailPage />
                </Lazy>
              </RequirePermission>
            }
          />
          {MODULE_PAGES.map(([path, permission, Page]) => (
            <Route
              key={path}
              path={path}
              element={
                <RequirePermission permissions={[permission]}>
                  <Lazy>
                    <Page />
                  </Lazy>
                </RequirePermission>
              }
            />
          ))}
          <Route
            path="/users"
            element={
              <RequirePermission permissions={['users.view']}>
                <Lazy>
                  <UsersPage />
                </Lazy>
              </RequirePermission>
            }
          />
          <Route
            path="/roles"
            element={
              <RequirePermission permissions={['roles.view']}>
                <Lazy>
                  <RolesPage />
                </Lazy>
              </RequirePermission>
            }
          />
          <Route
            path="/roles/:roleId"
            element={
              <RequirePermission permissions={['roles.view']}>
                <Lazy>
                  <RoleDetailPage />
                </Lazy>
              </RequirePermission>
            }
          />
          <Route
            path="/permissions"
            element={
              <RequirePermission permissions={['permissions.view']}>
                <Lazy>
                  <PermissionsPage />
                </Lazy>
              </RequirePermission>
            }
          />
          <Route
            path="/profile"
            element={
              <RequirePermission permissions={['profile.view']}>
                <Lazy>
                  <ProfilePage />
                </Lazy>
              </RequirePermission>
            }
          />
          <Route
            path="/settings"
            element={
              <RequirePermission permissions={['settings.view']}>
                <Lazy>
                  <SettingsPage />
                </Lazy>
              </RequirePermission>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
