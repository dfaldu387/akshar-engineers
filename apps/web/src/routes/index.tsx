import { lazy, Suspense, type ReactNode } from 'react';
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
