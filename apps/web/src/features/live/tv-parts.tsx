import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AksharLogo } from '../../components/layout/auth-layout';
import { formatNumber, shopFormat } from '../../lib/format';
import { cn } from '../../lib/utils';
import { timeOf } from './live-parts';

/** Lying, upright, or small enough that the page scrolls. */
export type Layout = 'wide' | 'tall' | 'phone';

const TURN_MS = 12_000;
const clock = shopFormat({ hour: 'numeric', minute: '2-digit', hour12: true });
const date = shopFormat({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** The logo is drawn for a light surface. */
export const Logo = ({ className }: { className?: string }) => (
  <span className="inline-block rounded-md bg-white px-2 py-1">
    <AksharLogo className={className} />
  </span>
);

export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="flex min-h-[calc(100vh-var(--notice-height))] flex-col items-center justify-center px-6 text-center">
      <Logo className="h-12" />
      <h1 className="mt-8 text-3xl font-semibold">{title}</h1>
      <div className="mt-3 text-xl text-muted-foreground">{children}</div>
    </main>
  );
}

/** One screen. Clipped rather than scrolled: nobody can scroll a television. */
export function Frame({ layout, children }: { layout: Layout; children: ReactNode }) {
  return (
    <main
      className={cn('flex flex-col p-4', layout !== 'phone' && 'h-[calc(100vh-var(--notice-height))] overflow-hidden')}
    >
      {children}
    </main>
  );
}

export function TvHeader({
  title,
  asOf,
  failed,
  layout,
  before,
}: {
  title: ReactNode;
  asOf: string;
  failed: boolean;
  layout: Layout;
  /** Stands in the place of the logo. */
  before?: ReactNode;
}) {
  const now = useNow();
  const phone = layout === 'phone';
  return (
    <header className="flex shrink-0 items-center justify-between">
      <div className="flex min-w-0 flex-1 items-center">
        {before ?? <Logo className="h-8" />}
        <h1
          className={cn(
            'ml-4 min-w-0 truncate text-3xl font-semibold',
            phone && !before && 'sr-only',
            phone && 'text-lg',
          )}
        >
          {title}
        </h1>
      </div>
      <div className="flex items-center pl-4 text-right">
        <p
          role="status"
          className={cn('mr-6 font-medium', failed ? 'text-destructive' : 'text-success', phone && 'mr-3')}
        >
          <span
            aria-hidden="true"
            className={cn(
              'mr-2 inline-block size-2.5 rounded-full',
              failed ? 'bg-destructive' : 'animate-pulse bg-success',
            )}
          />
          {failed ? `No connection since ${timeOf(asOf)}` : 'Live'}
        </p>
        <p className={cn(phone && before && 'hidden')}>
          <span className="block whitespace-nowrap text-[2rem] font-semibold leading-none tabular-nums">
            {clock.format(now)}
          </span>
          <span className={cn('mt-1 block text-muted-foreground', phone && 'hidden')}>{date.format(now)}</span>
        </p>
      </div>
    </header>
  );
}

interface ChartSeries {
  label: string;
  className: string;
}
export const GOOD_AND_REJECTED: ChartSeries[] = [
  { label: 'Good', className: 'bg-primary' },
  { label: 'Rejected', className: 'bg-destructive' },
];

/**
 * Columns that grow with the screen, each with its figure on top: there is no pointer on a television to ask for it.
 * Drawn without the chart library, which is large and measures in pixels.
 */
export function ColumnChart({
  title,
  note,
  series,
  rows,
  layout,
}: {
  title: string;
  note?: string;
  series: ChartSeries[];
  rows: Array<{ key: string; label: string; name?: string; values: Array<number | null>; className?: string }>;
  layout: Layout;
}) {
  const total = (values: Array<number | null>) => values.reduce<number>((n, v) => n + (v ?? 0), 0);
  const most = Math.max(1, ...rows.map((r) => total(r.values)));
  return (
    <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card">
      <header className="flex items-baseline justify-between border-b border-border px-4 py-2">
        <h2 className="whitespace-nowrap text-lg font-semibold">{title}</h2>
        <p className="truncate pl-3 text-xs text-muted-foreground">
          {note}
          {series.length > 1
            ? series.map((s) => (
                <span key={s.label} className="ml-3">
                  <span aria-hidden="true" className={cn('mr-1 inline-block size-2 rounded-[1px]', s.className)} />
                  {s.label}
                </span>
              ))
            : null}
        </p>
      </header>
      <ol className={cn('flex min-h-0 flex-1 px-2 pb-1.5 pt-2', layout === 'phone' && 'h-44 flex-none')}>
        {rows.map((r) => {
          const sum = total(r.values);
          const known = r.values.some((v) => v !== null);
          return (
            <li key={r.key} title={r.name} className="flex min-w-0 flex-1 flex-col px-1 text-center">
              <div className="flex min-h-0 flex-1 flex-col justify-end border-b border-border">
                <p className="shrink-0 truncate text-xs font-semibold tabular-nums">
                  {known ? formatNumber(r.values[0] ?? 0) : '–'}
                  {r.values[1] ? (
                    <span className="sr-only">
                      , {series[1]!.label} {formatNumber(r.values[1])}
                    </span>
                  ) : null}
                </p>
                {/* Room for the tallest column is what the figure above it leaves. */}
                <div className="flex w-full flex-col items-center" style={{ height: `${(sum / most) * 78}%` }}>
                  {[...series].reverse().map((s, k) => {
                    const v = r.values[series.length - 1 - k] ?? 0;
                    return v > 0 ? (
                      <span
                        key={s.label}
                        className={cn(
                          'mt-px w-full max-w-[2.25rem] first:rounded-t',
                          (series.length === 1 && r.className) || s.className,
                        )}
                        style={{ flex: `${v} 1 0%`, minHeight: 2 }}
                      />
                    ) : null;
                  })}
                </div>
              </div>
              <p className="truncate pt-1 text-xs text-muted-foreground">{r.label}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** A list cut to what fits. With more, it turns to the next page by itself. */
export function Panel<T>({
  title,
  note,
  items,
  rowRem,
  perRow = 1,
  turns = true,
  layout,
  className,
  listClass,
  empty,
  render,
}: {
  title: string;
  note: string;
  items: T[];
  /** Height of one row with its gap. */
  rowRem: number;
  perRow?: number;
  turns?: boolean;
  layout: Layout;
  className?: string;
  listClass: string;
  empty: string;
  render: (item: T) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(3);
  const [turn, setTurn] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const room = box.current?.clientHeight ?? 0;
      if (room) setRows(Math.max(1, Math.floor((room / rem - 0.4) / rowRem)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [rowRem, layout]);
  const phone = layout === 'phone';
  const size = phone ? 12 : rows * perRow;
  const pages = turns ? Math.max(1, Math.ceil(items.length / size)) : 1;
  useEffect(() => {
    if (pages < 2) return;
    const timer = window.setInterval(() => setTurn((t) => t + 1), TURN_MS);
    return () => window.clearInterval(timer);
  }, [pages]);
  const page = turn % pages;
  return (
    <section
      className={cn('flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card', className)}
    >
      <header className="flex items-baseline justify-between border-b border-border px-4 py-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-muted-foreground">
          {note}
          {pages > 1 ? ` · page ${page + 1} of ${pages}` : ''}
        </p>
      </header>
      <div ref={box} className="min-h-0 flex-1 overflow-hidden">
        {items.length ? (
          <ul
            className={cn('grid', !phone && 'h-full', listClass)}
            // The rows that fit share the whole height, so no strip stays empty below them.
            style={phone ? undefined : { gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
          >
            {items.slice(page * size, (page + 1) * size).map(render)}
          </ul>
        ) : (
          <p className="p-4 text-base text-muted-foreground">{empty}</p>
        )}
      </div>
    </section>
  );
}
