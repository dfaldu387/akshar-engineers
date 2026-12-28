import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/use-auth';
import { PermissionGuard } from '../components/common/permission-guard';
import { ForbiddenPage } from '../features/errors/error-pages';
import { ErrorState } from '../components/common/state-views';
import { FullPageSpinner } from '../components/common/full-page-spinner';

/** Requires an authenticated session. Unauthenticated users are sent to login, remembering where they were going. */
export function ProtectedRoute() {
  const { isLoading, isAuthenticated, error, retry } = useAuth();
  const location = useLocation();
  if (isLoading) return <FullPageSpinner label="Checking your session" />;
  if (error) return <ErrorState message={error.message} onRetry={retry} />;
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <Outlet />;
}

/** Login and password pages are for signed-out visitors only. */
export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated, error, retry } = useAuth();
  if (isLoading) return <FullPageSpinner label="Loading" />;
  if (error) return <ErrorState message={error.message} onRetry={retry} />;
  if (isAuthenticated) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

/** Route-level permission gate. Denied users see a 403 page, not a blank screen. */
export function RequirePermission({ permissions, children }: { permissions: string[]; children: ReactNode }) {
  return (
    <PermissionGuard allOf={permissions} fallback={<ForbiddenPage />}>
      {children}
    </PermissionGuard>
  );
}
