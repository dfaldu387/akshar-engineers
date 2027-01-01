import { Construction } from 'lucide-react';
import { APP_VERSION, GO_LIVE_DATE, UNDER_DEVELOPMENT } from '@akshar/shared';

/** A strip above every page: sign-in, ERP and master panel. Its height is `--notice-height` in index.css. */
export function DevelopmentNotice() {
  if (!UNDER_DEVELOPMENT) return null;
  return (
    <div
      role="note"
      data-development-notice
      className="sticky top-0 z-40 flex h-[var(--notice-height)] items-center justify-center gap-1 overflow-hidden whitespace-nowrap bg-amber-100 px-2 text-[10px] font-medium text-amber-950 sm:gap-1.5 sm:px-3 sm:text-xs dark:bg-amber-950 dark:text-amber-100"
    >
      <Construction className="hidden size-3.5 shrink-0 sm:block" aria-hidden="true" />
      <span className="truncate first-letter:uppercase">
        <span className="hidden sm:inline">This system is </span>under development
      </span>
      <span aria-hidden="true">·</span>
      <span className="shrink-0">Version {APP_VERSION}</span>
      <span aria-hidden="true">·</span>
      <span className="shrink-0">Go-live on {GO_LIVE_DATE}</span>
    </div>
  );
}
