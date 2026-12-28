import { Construction } from 'lucide-react';
import { APP_VERSION, UNDER_DEVELOPMENT } from '@akshar/shared';

/** A strip above every page: sign-in, ERP and master panel. Its height is `--notice-height` in index.css. */
export function DevelopmentNotice() {
  if (!UNDER_DEVELOPMENT) return null;
  return (
    <div
      role="note"
      data-development-notice
      className="sticky top-0 z-40 flex h-[var(--notice-height)] items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap bg-amber-100 px-3 text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100"
    >
      <Construction className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">This system is under development</span>
      <span aria-hidden="true">·</span>
      <span className="shrink-0">Version {APP_VERSION}</span>
    </div>
  );
}
