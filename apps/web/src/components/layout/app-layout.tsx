import { Outlet, useLocation } from 'react-router-dom';
import { AppSidebar, MobileSidebar } from './app-sidebar';
import { SubscriptionEnded, SubscriptionNotice, useSubscriptionEnded } from './subscription-notice';
import { Breadcrumbs, TopNavbar } from './top-navbar';

/** The authenticated shell: sidebar, navbar, breadcrumbs for small screens, and the routed page. */
export function AppLayout() {
  const ended = useSubscriptionEnded(useLocation().pathname);
  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <MobileSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopNavbar />
        <SubscriptionNotice />
        <div className="border-b border-border bg-card px-4 py-2 md:hidden">
          <Breadcrumbs />
        </div>
        <main id="main" className="mx-auto w-full max-w-[1680px] flex-1 px-4 py-4 lg:px-5" tabIndex={-1}>
          {ended ? <SubscriptionEnded /> : <Outlet />}
        </main>
      </div>
    </div>
  );
}
