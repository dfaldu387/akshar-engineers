import type { ReactNode } from 'react';
import { ClipboardList, Timer, Workflow } from 'lucide-react';
import { cn } from '../../lib/utils';

const HIGHLIGHTS = [
  {
    icon: Workflow,
    title: 'Every job on one board',
    text: 'See which stage each work order has reached, from cutting to dispatch.',
  },
  {
    icon: Timer,
    title: 'Stuck jobs come first',
    text: 'A job that overstays its stage is flagged with the days it has waited.',
  },
  {
    icon: ClipboardList,
    title: 'Digital route card',
    text: 'Machine, operator, quantity and rejection recorded stage by stage.',
  },
];

/** The company logo as supplied. It is drawn for white, so always place it on a white surface. */
export function AksharLogo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return compact ? (
    <img src="/akshar-mark.png" alt="Akshar Engineers" className={cn('h-[18px] w-auto', className)} />
  ) : (
    <img
      src="/akshar-logo.png"
      alt="Akshar Engineers"
      width={434}
      height={83}
      className={cn('h-8 w-auto', className)}
    />
  );
}

/** Shell for sign-in, forgot-password and reset-password. The brand panel is shown on desktop only. */
export function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center border-b border-border bg-white px-6 lg:px-10">
        <AksharLogo className="h-9" />
      </header>
      <div className="flex flex-1 flex-col lg:flex-row">
        <aside className="hidden flex-col justify-center bg-[#0058A0] p-12 text-white lg:flex lg:w-1/2 xl:p-16">
          <div className="max-w-md">
            <h2 className="text-3xl font-semibold leading-snug">One stop solution for ball valve components</h2>
            <ul className="mt-8 space-y-5">
              {HIGHLIGHTS.map(({ icon: Icon, title: t, text }) => (
                <li key={t} className="flex items-start gap-3">
                  <Icon className="mt-0.5 size-5 shrink-0 text-[#A9D4F7]" aria-hidden="true" />
                  <div>
                    <p className="text-base font-semibold">{t}</p>
                    <p className="text-sm text-[#DCEEFC]">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>
        <main className="flex flex-1 items-start justify-center px-4 py-8 sm:px-6 lg:items-center">
          <div className="w-full max-w-sm">
            <div className="rounded-lg border border-border bg-card p-6 shadow-panel">
              <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
              {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
              <div className="mt-5">{children}</div>
            </div>
            <p className="mt-4 text-center text-xs text-muted-foreground">
              Restricted to authorised Akshar Engineers personnel.
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
