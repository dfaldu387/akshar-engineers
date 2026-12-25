import { Fragment, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, Search } from 'lucide-react';
import { useSidebar } from '../../contexts/sidebar-context';
import { useAuth } from '../../hooks/use-auth';
import { buildCrumbs } from '../../layouts/breadcrumbs';
import { Button } from '../ui/button';
import { ThemeToggle } from '../common/theme-toggle';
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

/** Searches admin users by name or email. Submitting opens User Management with the query applied. */
function GlobalSearch() {
  const navigate = useNavigate();
  const [term, setTerm] = useState('');
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = term.trim();
    navigate(q ? `/users?q=${encodeURIComponent(q)}` : '/users');
    setTerm('');
  };
  return (
    <form role="search" onSubmit={submit} className="relative hidden w-full max-w-xs sm:block lg:max-w-sm">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input
        type="search"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder="Search admins by name or email…"
        aria-label="Search admin users"
        className="h-10 w-full rounded-xl border border-input bg-muted/60 pl-9 pr-3 text-sm placeholder:text-muted-foreground focus:border-primary focus:bg-card focus:outline-none focus:ring-2 focus:ring-ring/30"
      />
    </form>
  );
}

export function TopNavbar() {
  const { setMobileOpen } = useSidebar();
  const { can } = useAuth();
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-card/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/70 sm:px-6">
      <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
        <Menu aria-hidden="true" />
      </Button>
      <div className="hidden min-w-0 md:block md:w-auto md:max-w-[30%]">
        <Breadcrumbs />
      </div>
      <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 sm:gap-3">
        {can('users.view') ? <GlobalSearch /> : null}
        <ThemeToggle />
        <NotificationsDropdown />
        <ProfileDropdown />
      </div>
    </header>
  );
}
