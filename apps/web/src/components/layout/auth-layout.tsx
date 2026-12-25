import type { ReactNode } from 'react';
import { Activity, ShieldCheck, Users, Sparkles } from 'lucide-react';

const HIGHLIGHTS = [
  { icon: Users, title: 'Centralized Administration', text: 'Manage every admin account and its access from one place.' },
  { icon: ShieldCheck, title: 'Secure Access Control', text: 'Granular roles and permissions enforced on every request.' },
  { icon: Activity, title: 'Real-time Business Insights', text: 'Live counts and activity drawn straight from the database.' },
];

/** Compact brand mark used on the form side and in the mobile header. */
export function AksharWordmark({ onDark = false }: { onDark?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={
          onDark
            ? 'flex size-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 backdrop-blur'
            : 'flex size-10 items-center justify-center rounded-xl bg-brand-gradient shadow-lift'
        }
        aria-hidden="true"
      >
        <img src="/akshar-mark.svg" alt="" className="size-6" />
      </span>
      <div className="leading-tight">
        <p className={onDark ? 'text-base font-semibold text-white' : 'text-base font-semibold text-foreground'}>
          Akshar Engineering
        </p>
        <p className={onDark ? 'text-xs text-white/70' : 'text-xs text-muted-foreground'}>Super Admin Panel</p>
      </div>
    </div>
  );
}

/** Decorative engineering-inspired geometry for the brand panel. Purely visual, hidden from assistive tech. */
function BrandArtwork() {
  return (
    <svg className="absolute inset-0 size-full opacity-[0.22]" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <g fill="none" stroke="white" strokeWidth="1">
        <circle cx="430" cy="260" r="180" />
        <circle cx="430" cy="260" r="260" strokeDasharray="6 10" />
        <circle cx="120" cy="620" r="140" />
        <polygon points="300,470 360,505 360,575 300,610 240,575 240,505" />
        <line x1="0" y1="560" x2="600" y2="360" />
        <line x1="0" y1="640" x2="600" y2="440" />
      </g>
      <g fill="white">
        <circle cx="430" cy="80" r="4" />
        <circle cx="120" cy="480" r="3" />
        <circle cx="520" cy="620" r="5" />
      </g>
    </svg>
  );
}

/**
 * Split-screen shell for sign-in, forgot-password and reset-password. On desktop a branded
 * gradient panel sits beside the form; on small screens the brand collapses to a compact header.
 */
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
    <div className="flex min-h-screen flex-col bg-background lg:flex-row">
      {/* Brand panel: desktop only. */}
      <aside className="relative hidden overflow-hidden bg-[linear-gradient(150deg,#24134D_0%,#4B2FB5_34%,#6C4CE6_58%,#3478F6_82%,#12B8A6_100%)] text-white lg:flex lg:w-[52%] xl:w-[55%]">
        <BrandArtwork />
        <div className="pointer-events-none absolute -left-24 -top-24 size-80 rounded-full bg-[#12B8A6]/30 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-32 right-0 size-96 rounded-full bg-[#FF6B6B]/25 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute right-12 top-24 size-16 animate-float rounded-2xl bg-white/15 ring-1 ring-white/30 backdrop-blur" aria-hidden="true" />
        <div className="pointer-events-none absolute bottom-40 left-14 size-10 animate-float rounded-full bg-[#FFC857]/80 shadow-lg" aria-hidden="true" />
        <div className="pointer-events-none absolute bottom-28 right-28 size-6 rotate-12 rounded-md bg-[#FF9F43]/90" aria-hidden="true" />

        <div className="relative z-10 flex w-full flex-col justify-between p-12 xl:p-16">
          <AksharWordmark onDark />
          <div className="max-w-lg">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium ring-1 ring-white/20">
              <Sparkles className="size-3.5" aria-hidden="true" /> Internal operations console
            </span>
            <h2 className="mt-6 text-4xl font-bold leading-tight tracking-tight xl:text-5xl">Welcome to Smarter Management.</h2>
            <p className="mt-4 text-base leading-relaxed text-white/80">
              Your centralized workspace for managing operations, people, and business intelligence.
            </p>
            <ul className="mt-10 space-y-4">
              {HIGHLIGHTS.map(({ icon: Icon, title: t, text }) => (
                <li key={t} className="flex items-start gap-4 rounded-2xl bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/20">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">{t}</span>
                    <span className="block text-sm text-white/75">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-white/60">© 2026 Akshar Engineering. All rights reserved.</p>
        </div>
      </aside>

      {/* Mobile header: compact branded band instead of the split layout. */}
      <header className="relative overflow-hidden bg-brand-gradient px-6 pb-10 pt-8 text-white lg:hidden">
        <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-white/15 blur-2xl" aria-hidden="true" />
        <div className="relative">
          <AksharWordmark onDark />
          <p className="mt-5 text-2xl font-bold tracking-tight">Welcome to Smarter Management.</p>
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-8 sm:px-6 lg:items-center lg:px-12 lg:py-12">
        <div className="w-full max-w-md animate-fade-in">
          <div className="rounded-3xl border border-border bg-card p-6 shadow-popover sm:p-8">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
            {description ? <p className="mt-1.5 text-sm text-muted-foreground">{description}</p> : null}
            <div className="mt-6">{children}</div>
          </div>
          <p className="mt-6 text-center text-xs text-muted-foreground lg:hidden">
            © 2026 Akshar Engineering. All rights reserved.
          </p>
          <p className="mt-2 text-center text-xs text-muted-foreground">Restricted to authorised Akshar Engineering personnel.</p>
        </div>
      </main>
    </div>
  );
}
