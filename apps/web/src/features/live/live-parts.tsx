import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  HOLD_REASONS,
  STAGE_TYPE_LABELS,
  type ActivityArea,
  type DayFigure,
  type HoldReason,
  type LiveActivity,
  type LiveDashboard,
  type LiveMachine,
  type LiveStage,
} from '@akshar/shared';
import { activitySummary } from '../../lib/activity';
import { formatDay, formatNumber, shopDay, shopFormat } from '../../lib/format';
import { cn } from '../../lib/utils';
import { plural } from '../planning/planning-parts';

/* Shared by the live page and the television. Sizes are in rem, which the television scales to its screen. */

const clock = shopFormat({ hour: 'numeric', minute: '2-digit', hour12: true });
export const timeOf = (iso: string) => clock.format(new Date(iso));

const kg = (n: number) => `${formatNumber(Math.round(n * 10) / 10)} kg`;

interface Tile {
  label: string;
  value: string;
  hint: string;
  bad?: boolean;
}

/** The figures of the day, in the order the work flows. */
export function dayTiles(l: LiveDashboard): Tile[] {
  const before = l.isToday ? 'Yesterday' : 'Day before';
  const tiles: Tile[] = [];
  const add = (label: string, f: DayFigure, show = formatNumber, bad = false) =>
    tiles.push({ label, value: show(f.value), hint: `${before} ${show(f.before)}`, bad });
  if (l.sales) add('New sales orders', l.sales.newOrders);
  if (l.process) add('New work orders', l.process.newJobs);
  if (l.purchase) add('Material received', l.purchase.receivedKg, kg);
  if (l.store) add('Material issued', l.store.issuedKg, kg);
  if (l.process) {
    const { completed, goodQty, rejectedQty } = l.process;
    add('Operations done', completed);
    add('Good pieces', goodQty);
    add('Rejected pieces', rejectedQty, formatNumber, rejectedQty.value > 0);
  }
  if (l.sales) add('Pieces dispatched', l.sales.dispatchedQty);
  return tiles;
}

export function DayTiles({ live, className }: { live: LiveDashboard; className?: string }) {
  return (
    <dl className={cn('grid gap-px overflow-hidden rounded-lg border border-border bg-border shadow-panel', className)}>
      {dayTiles(live).map((t) => (
        <div key={t.label} className="min-w-0 bg-card px-3 py-2">
          <dt className="truncate text-xs text-muted-foreground">{t.label}</dt>
          <dd className={cn('text-3xl font-semibold tabular-nums', t.bad && 'text-destructive')}>{t.value}</dd>
          <dd className="truncate text-xs text-muted-foreground">{t.hint}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Makes a link fill the box around it, which has to be `relative`. */
export const WHOLE =
  "after:absolute after:bottom-0 after:left-0 after:right-0 after:top-0 after:content-[''] focus:outline-none focus:after:ring-2 focus:after:ring-inset focus:after:ring-ring";

/** How the jobs of a stage are split. A running job that is past its limit counts as stuck alone. */
function splitOf(s: LiveStage) {
  const running = Math.min(s.running, Math.max(0, s.jobs - s.stuck - s.onHold));
  return { stuck: s.stuck, onHold: s.onHold, running, waiting: Math.max(0, s.jobs - s.stuck - s.onHold - running) };
}

/** The route from left to right: what stands at each stage now, and what it finished today. */
export function ProcessFlow({ stages }: { stages: LiveStage[] }) {
  const most = Math.max(1, ...stages.map((s) => s.jobs));
  return (
    <ol
      aria-label="Process"
      className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-border bg-border shadow-panel"
    >
      {stages.map((s) => {
        const split = splitOf(s);
        return (
          <li key={s.type} className="relative bg-card px-3 pb-2 pt-2.5">
            <span
              aria-hidden="true"
              className={cn(
                'absolute left-0 right-0 top-0 h-[3px]',
                s.stuck ? 'bg-destructive' : s.onHold ? 'bg-warning' : s.jobs ? 'bg-primary' : 'bg-border',
              )}
            />
            <p className="font-heading text-sm font-semibold">{STAGE_TYPE_LABELS[s.type]}</p>
            <p className="whitespace-nowrap">
              <span className={cn('text-2xl font-semibold tabular-nums', !s.jobs && 'text-muted-foreground')}>
                {s.jobs}
              </span>{' '}
              <span className="text-xs text-muted-foreground">
                {s.jobs === 1 ? 'job' : 'jobs'}
                {s.jobs ? ` · ${formatNumber(s.pieces)} pcs` : ''}
              </span>
            </p>
            <div aria-hidden="true" className="my-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="flex h-full" style={{ width: `${(s.jobs / most) * 100}%` }}>
                {(
                  [
                    ['bg-destructive', split.stuck],
                    ['bg-warning', split.onHold],
                    ['bg-primary', split.running],
                    ['bg-muted-foreground', split.waiting],
                  ] as const
                ).map(([colour, n]) =>
                  n ? <span key={colour} className={cn('mr-px h-full', colour)} style={{ flex: `${n} 1 0%` }} /> : null,
                )}
              </div>
            </div>
            <p className="min-h-4 text-xs">
              {split.running ? (
                <span className="mr-1.5 whitespace-nowrap font-semibold text-primary">{split.running} running</span>
              ) : null}{' '}
              {s.stuck ? (
                <span className="mr-1.5 whitespace-nowrap font-semibold text-destructive">{s.stuck} stuck</span>
              ) : null}{' '}
              {s.onHold ? (
                <span className="mr-1.5 whitespace-nowrap font-semibold text-warning">{s.onHold} on hold</span>
              ) : null}{' '}
              {split.waiting ? (
                <span className="whitespace-nowrap text-muted-foreground">{split.waiting} waiting</span>
              ) : null}{' '}
            </p>
            <p className={cn('text-xs', s.doneOps ? 'font-medium text-success' : 'text-muted-foreground')}>
              {s.doneOps ? (
                <>
                  Done today: {s.doneOps} · <span className="whitespace-nowrap">{formatNumber(s.doneQty)} pcs</span>
                </>
              ) : (
                'None done today'
              )}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

const STATUS = {
  running: { label: 'Running', dot: 'bg-success', text: 'text-success' },
  stuck: { label: 'Stuck', dot: 'bg-destructive', text: 'text-destructive' },
  hold: { label: 'On hold', dot: 'bg-warning', text: 'text-warning' },
  idle: { label: 'No job', dot: 'bg-muted-foreground/40', text: 'text-muted-foreground' },
};
export function machineStatus(m: LiveMachine): keyof typeof STATUS {
  if (!m.jobs.length) return 'idle';
  if (m.jobs.some((j) => j.isStuck)) return 'stuck';
  return m.jobs.every((j) => j.onHold) ? 'hold' : 'running';
}

/** One machine: what stands on it now and what it made. `now` is false for a past day. */
export function MachineCard({
  machine: m,
  now,
  jobLink,
}: {
  machine: LiveMachine;
  now: boolean;
  /** Wraps the job number, to make it a link where there is somebody to click it. */
  jobLink?: (job: LiveMachine['jobs'][number]) => ReactNode;
}) {
  const status = STATUS[machineStatus(m)];
  const job = m.jobs[0];
  return (
    <li className="relative flex min-h-0 min-w-0 flex-col justify-center overflow-hidden rounded-lg border border-border bg-card px-3 py-2 shadow-panel">
      <div className="flex items-baseline justify-between">
        <span className="font-heading text-base font-semibold">{m.code}</span>
        {now ? (
          <span className={cn('whitespace-nowrap text-xs font-semibold', status.text)}>
            <span aria-hidden="true" className={cn('mr-1.5 inline-block size-2 rounded-full', status.dot)} />
            {status.label}
          </span>
        ) : null}
      </div>
      {now ? (
        <>
          <p className="truncate text-sm">
            {job ? (
              <>
                <span className="font-semibold">{jobLink ? jobLink(job) : job.woNo}</span> {job.stage}
                {m.jobs.length > 1 ? <span className="text-muted-foreground"> +{m.jobs.length - 1}</span> : null}
              </>
            ) : (
              <span className="text-muted-foreground">Nothing started</span>
            )}
          </p>
          <p className="min-h-4 truncate text-xs text-muted-foreground">
            {[job?.operator, job?.partName].filter(Boolean).join(' · ')}
          </p>
        </>
      ) : null}
      <p className="truncate text-xs tabular-nums text-muted-foreground">
        {m.log ? (
          <>
            Made <span className="font-semibold text-foreground">{formatNumber(m.log.madeQty)}</span> of{' '}
            {formatNumber(m.log.targetQty)}
            {m.log.efficiency === null ? '' : ` (${m.log.efficiency}%)`}
            {m.log.downtimeMin ? ` · ${formatNumber(m.log.downtimeMin)} min stopped` : ''}
          </>
        ) : (
          'No production logged'
        )}
      </p>
    </li>
  );
}

const AREAS: Record<ActivityArea, { label: string; className: string }> = {
  production: { label: 'Production', className: 'bg-primary' },
  sales: { label: 'Sales', className: 'bg-success' },
  purchase: { label: 'Purchase', className: 'bg-warning' },
  store: { label: 'Store', className: 'bg-muted-foreground' },
};
export const areaLabel = (area: ActivityArea) => AREAS[area].label;

/** What an entry was about, beyond its name: pieces, or why a job was stopped. */
export function activityDetail({ metadata: m }: LiveActivity): string {
  if (!m) return '';
  if (typeof m.received === 'number') {
    const rejected = Number(m.rejected) || 0;
    return `${formatNumber(m.received - rejected)} good${rejected ? `, ${formatNumber(rejected)} rejected` : ''}`;
  }
  if (typeof m.reason === 'string') return HOLD_REASONS[m.reason as HoldReason] ?? '';
  return typeof m.qty === 'number' ? plural(m.qty, 'piece') : '';
}

export function ActivityLine({
  entry: e,
  link,
  clip = false,
  withDay = false,
}: {
  entry: LiveActivity;
  link?: string;
  /** One line each, for a list that has to fit. */
  clip?: boolean;
  /** For a list of more than one day. */
  withDay?: boolean;
}) {
  const detail = activityDetail(e);
  const text = activitySummary(e.action, e.metadata);
  return (
    <div className="relative flex items-baseline px-4 py-1.5">
      <time dateTime={e.at} className="w-[4.25rem] shrink-0 text-xs tabular-nums text-muted-foreground">
        {withDay ? formatDay(shopDay(new Date(e.at))).slice(0, 5) : timeOf(e.at)}
      </time>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium', clip && 'truncate')}>
          {link ? (
            <Link to={link} className={cn('hover:text-primary hover:underline', clip && WHOLE)}>
              {text}
            </Link>
          ) : (
            text
          )}
        </p>
        <p className={cn('text-xs text-muted-foreground', clip && 'truncate')}>
          <span
            aria-hidden="true"
            className={cn('mr-1.5 inline-block size-1.5 rounded-full', AREAS[e.area].className)}
          />
          {[areaLabel(e.area), e.actorName ?? 'System', detail].filter(Boolean).join(' · ')}
        </p>
      </div>
    </div>
  );
}
