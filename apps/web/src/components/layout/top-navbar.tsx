import { Fragment } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { useSidebar } from '../../contexts/sidebar-context';
import { buildCrumbs } from '../../layouts/breadcrumbs';
import { Button } from '../ui/button';
import { ThemeToggle } from '../common/theme-toggle';
import { GlobalSearch } from './global-search';
import { NotificationsDropdown } from './notifications-dropdown';
import { ProfileDropdown } from './profile-dropdown';

export function Breadcrumbs() {
  const { pathname } = useLocation();
  const crumbs = buildCrumbs(pathname);
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <Fragment key={`${c.label}-${i}`}>
              {i > 0 ? (
                <li aria-hidden="true" className="text-border">
                  /
                </li>
              ) : null}
              <li className="min-w-0 truncate" aria-current={last ? 'page' : undefined}>
                {c.to && !last ? (
                  <Link to={c.to} className="hover:text-primary hover:underline">
                    {c.label}
                  </Link>
                ) : (
                  <span className={last ? 'font-semibold text-foreground' : undefined}>{c.label}</span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

export function TopNavbar() {
  const { setMobileOpen } = useSidebar();
  return (
    <header className="sticky top-[var(--notice-height)] z-30 flex h-14 items-center gap-3 border-b border-border bg-card px-4 lg:px-5">
      <Button
        variant="ghost"
        size="icon"
        className="md:hidden"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation"
      >
        <Menu aria-hidden="true" />
      </Button>
      <div className="hidden min-w-0 md:block md:w-auto md:max-w-[40%]">
        <Breadcrumbs />
      </div>
      <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-1.5">
        <GlobalSearch />
        <ThemeToggle />
        <NotificationsDropdown />
        <ProfileDropdown />
      </div>
    </header>
  );
}
