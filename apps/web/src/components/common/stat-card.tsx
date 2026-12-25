import type { LucideIcon } from 'lucide-react';
import { Skeleton } from '../ui/skeleton';
import { formatNumber } from '../../lib/format';
import { TONE_CLASSES, type Tone } from '../../lib/tones';
import { cn } from '../../lib/utils';

interface StatCardProps {
  label: string;
  value: number | undefined;
  icon: LucideIcon;
  tone: Tone;
  hint?: string;
  /** Only pass a trend when it is computed from real data. */
  trend?: { label: string; direction: 'up' | 'down' | 'flat' };
  loading?: boolean;
}

export function StatCard({ label, value, icon: Icon, tone, hint, trend, loading }: StatCardProps) {
  const t = TONE_CLASSES[tone];
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift">
      <div
        className={cn('pointer-events-none absolute -right-8 -top-8 size-28 rounded-full opacity-[0.12] blur-sm', t.bar)}
        aria-hidden="true"
      />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          {loading || value === undefined ? (
            <Skeleton className="mt-3 h-9 w-24" />
          ) : (
            <p className="mt-2 text-3xl font-bold tracking-tight text-foreground" data-testid="stat-value">
              {formatNumber(value)}
            </p>
          )}
          {trend ? (
            <p
              className={cn(
                'mt-1 text-xs font-medium',
                trend.direction === 'up' && 'text-success',
                trend.direction === 'down' && 'text-destructive',
                trend.direction === 'flat' && 'text-muted-foreground',
              )}
            >
              {trend.label}
            </p>
          ) : null}
          {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        <div
          className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl shadow-sm', t.solid)}
          aria-hidden="true"
        >
          <Icon className="size-5" />
        </div>
      </div>
    </div>
  );
}
