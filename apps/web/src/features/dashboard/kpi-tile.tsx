import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, Minus, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { KpiFigure } from '@akshar/shared';
import { formatNumber } from '../../lib/format';
import { cn } from '../../lib/utils';

const rupees = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
/** ₹18,500, ₹4.2 lakh, ₹1.35 crore: the way amounts are said here. */
export function shortMoney(n: number): string {
  if (Math.abs(n) >= 1e7) return `₹${rupees.format(n / 1e7)} crore`;
  if (Math.abs(n) >= 1e5) return `₹${rupees.format(n / 1e5)} lakh`;
  return `₹${formatNumber(Math.round(n))}`;
}

type Unit = 'count' | 'percent' | 'money' | 'days' | 'minutes';
export function showFigure(n: number | null, unit: Unit = 'count'): string {
  if (n === null) return '—';
  if (unit === 'money') return shortMoney(n);
  if (unit === 'percent') return `${formatNumber(n)}%`;
  if (unit === 'days') return `${formatNumber(n)} ${n === 1 ? 'day' : 'days'}`;
  if (unit === 'minutes') return `${formatNumber(n)} min`;
  return formatNumber(n);
}

/** How a figure moved. Percentages and days are compared by their difference, amounts by their share. */
export function changeOf({ value, previous }: KpiFigure, unit: Unit): { text: string; direction: -1 | 0 | 1 } | null {
  if (value === null || previous === null) return null;
  const diff = value - previous;
  if (diff === 0) return { text: 'No change', direction: 0 };
  const direction = diff > 0 ? 1 : -1;
  const size = Math.abs(diff);
  if (unit === 'percent') return { text: `${formatNumber(Math.round(size * 10) / 10)} points`, direction };
  if (unit === 'days') return { text: showFigure(Math.round(size * 10) / 10, 'days'), direction };
  // From nothing, or from next to nothing, a percentage says little.
  if (previous === 0 || size / previous >= 10) return { text: showFigure(size, unit), direction };
  return { text: `${formatNumber(Math.round((size / previous) * 100))}%`, direction };
}

interface Props {
  label: string;
  figure: KpiFigure;
  unit?: Unit;
  /** Which way is good. Without it a change is shown without judging it. */
  good?: 'up' | 'down';
  /** What the comparison is with, such as "01-07 to 30-09". */
  before: string;
  hint?: ReactNode;
}

export function KpiTile({ label, figure, unit = 'count', good, before, hint }: Props) {
  const change = changeOf(figure, unit);
  const Arrow = change?.direction === 1 ? ArrowUp : change?.direction === -1 ? ArrowDown : Minus;
  const isGood = change && good && change.direction !== 0 ? (change.direction === 1) === (good === 'up') : null;
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3 shadow-panel">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-2xl font-semibold tracking-tight">{showFigure(figure.value, unit)}</dd>
      <dd className="mt-1 text-xs text-muted-foreground">
        {change ? (
          <span title={`${showFigure(figure.previous, unit)} from ${before}`}>
            <span
              className={cn('font-semibold', isGood === true && 'text-success', isGood === false && 'text-destructive')}
            >
              <Arrow className="inline size-3 align-[-1px]" aria-hidden="true" />{' '}
              <span className="sr-only">{change.direction === 1 ? 'Up' : change.direction === -1 ? 'Down' : ''}</span>
              {change.text}
            </span>{' '}
            {change.direction === 0 ? '' : `from ${showFigure(figure.previous, unit)}`}
          </span>
        ) : figure.value === null ? (
          'Nothing to measure yet'
        ) : (
          'Nothing to compare with before'
        )}
      </dd>
      {hint ? <dd className="mt-0.5 text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

/** A figure as it stands today, leading to its page. */
export function NowTile({
  label,
  value,
  hint,
  to,
  alert = false,
}: {
  label: string;
  value: string;
  hint?: string;
  to: string;
  alert?: boolean;
}) {
  return (
    <Link
      to={to}
      className="block rounded-lg border border-border bg-card px-4 py-3 shadow-panel hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      <span
        className={cn(
          'mt-0.5 flex items-center gap-1.5 text-2xl font-semibold tracking-tight',
          alert && 'text-destructive',
        )}
      >
        {alert ? <TriangleAlert className="size-4" aria-hidden="true" /> : null}
        {value}
      </span>
      {hint ? <span className="mt-1 block text-xs text-muted-foreground">{hint}</span> : null}
    </Link>
  );
}
