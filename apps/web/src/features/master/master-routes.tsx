import { useEffect } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CreditCard, LogOut, Settings } from 'lucide-react';
import type { MasterAdmin } from '@akshar/shared';
import { FullPageSpinner } from '../../components/common/full-page-spinner';
import { ErrorState } from '../../components/common/state-views';
import { ThemeToggle } from '../../components/common/theme-toggle';
import { Button } from '../../components/ui/button';
import { ApiError, MASTER_SESSION_EXPIRED_EVENT } from '../../lib/api';
import { cn } from '../../lib/utils';
import { masterService } from '../../services/master.service';
import { CompaniesPage } from './companies-page';
import { CompanyPage } from './company-page';
import { MasterLogin } from './master-login';
import { MasterSettingsPage } from './master-settings-page';
import { PlansPage } from './plans-page';

const ME = ['master', 'me'];
const LINKS = [
  { to: '/master/companies', label: 'Companies', icon: Building2 },
  { to: '/master/plans', label: 'Plans', icon: CreditCard },
  { to: '/master/settings', label: 'Settings', icon: Settings },
];

/** The provider's own panel. It shares the site with the ERP but not its accounts, session or menu. */
export function MasterRoutes() {
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: ME,
    queryFn: () =>
      masterService.me().catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }),
    retry: false,
    staleTime: 60_000,
  });

  useEffect(() => {
    const onExpired = () => {
      queryClient.setQueryData(ME, null);
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] === 'master' && q.queryKey[1] !== 'me' });
    };
    window.addEventListener(MASTER_SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(MASTER_SESSION_EXPIRED_EVENT, onExpired);
  }, [queryClient]);

  if (me.isPending) return <FullPageSpinner label="Checking your session" />;
  if (me.isError) return <ErrorState message={me.error.message} onRetry={() => me.refetch()} />;
  if (!me.data) return <MasterLogin onSignedIn={(admin) => queryClient.setQueryData(ME, admin)} />;
  const signOut = async () => {
    await masterService.logout().catch(() => undefined);
    window.dispatchEvent(new CustomEvent(MASTER_SESSION_EXPIRED_EVENT));
  };
  return (
    <div className="min-h-[calc(100dvh-var(--notice-height))] bg-background">
      <MasterHeader admin={me.data} onSignOut={signOut} />
      <main className="mx-auto w-full max-w-[1400px] px-4 py-4 lg:px-5">
        <Routes>
          <Route path="companies" element={<CompaniesPage />} />
          <Route path="companies/:companyId" element={<CompanyPage />} />
          <Route path="plans" element={<PlansPage />} />
          <Route path="settings" element={<MasterSettingsPage />} />
          <Route path="*" element={<Navigate to="/master/companies" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function MasterHeader({ admin, onSignOut }: { admin: MasterAdmin; onSignOut: () => void }) {
  return (
    <header className="sticky top-[var(--notice-height)] z-30 border-b border-border bg-card">
      <div className="mx-auto flex min-h-14 max-w-[1400px] flex-wrap items-center gap-x-6 gap-y-1 px-4 py-1.5 lg:px-5">
        <p className="font-heading text-base font-semibold text-primary">Master Admin</p>
        <nav aria-label="Master navigation" className="flex gap-1">
          {LINKS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex h-8 items-center gap-2 rounded-lg px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted',
                )
              }
            >
              <Icon className="size-4" aria-hidden="true" /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-sm text-muted-foreground md:inline">{admin.fullName}</span>
          <ThemeToggle />
          <Button variant="ghost" onClick={onSignOut}>
            <LogOut aria-hidden="true" /> Sign out
          </Button>
        </div>
      </div>
    </header>
  );
}
