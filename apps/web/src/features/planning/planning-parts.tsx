import type { ComponentProps, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HOLD_REASONS, JOB_STATES, type JobState, type PlanningBoard, type WorkOrderListItem } from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { EmptyState } from '../../components/common/state-views';
import { Badge, type BadgeProps } from '../../components/ui/badge';
import { Skeleton } from '../../components/ui/skeleton';
import { formatDay, formatNumber } from '../../lib/format';
import { cn } from '../../lib/utils';

export const STATE_META: Record<JobState, { label: string; tone: BadgeProps['tone'] }> = {
  stuck: { label: 'Stuck', tone: 'danger' },
  on_hold: { label: 'On hold', tone: 'warning' },
  running: { label: 'Running', tone: 'primary' },
  waiting: { label: 'Waiting', tone: 'neutral' },
  completed: { label: 'Dispatched', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export function StateBadge({ state }: { state: JobState }) {
  return <Badge tone={STATE_META[state].tone}>{STATE_META[state].label}</Badge>;
}

export const plural = (n: number, one: string) => `${formatNumber(n)} ${one}${n === 1 ? '' : 's'}`;

/** Who or what the job is with right now. */
export function whereabouts(current: NonNullable<WorkOrderListItem['current']>): string {
  if (current.vendorName) return current.vendorName;
  return (
    [current.machineNo, current.operatorName].filter(Boolean).join(' · ') ||
    (current.status === 'pending' ? 'Not started' : '')
  );
}

const KPIS: Array<{ key: keyof PlanningBoard['summary']; label: string; className?: string }> = [
  { key: 'open', label: 'Open work orders' },
  { key: 'stuck', label: 'Stuck', className: 'text-destructive' },
  { key: 'onHold', label: 'On hold', className: 'text-warning' },
  { key: 'running', label: 'Running', className: 'text-primary' },
  { key: 'waiting', label: 'Waiting to start' },
  { key: 'overdue', label: 'Past delivery date', className: 'text-destructive' },
];

export function BoardKpis({ summary }: { summary: PlanningBoard['summary'] | undefined }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border shadow-panel sm:grid-cols-3 xl:grid-cols-6">
      {KPIS.map(({ key, label, className }) => (
        <div key={key} className="bg-card px-4 py-2.5">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd
            className={cn('text-3xl font-semibold tabular-nums', summary && summary[key] > 0 ? className : undefined)}
          >
            {summary ? formatNumber(summary[key]) : <Skeleton className="mt-1 h-6 w-10" />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** One segment per stage: done, current (coloured by state) and still to come. */
export function RouteProgress({ job }: { job: WorkOrderListItem }) {
  const tone =
    job.state === 'stuck'
      ? 'bg-destructive'
      : job.state === 'on_hold'
        ? 'bg-warning'
        : 'bg-primary ring-1 ring-primary/30';
  return (
    <div className="flex items-center gap-2">
      <div className="flex w-24 gap-0.5" aria-hidden="true">
        {Array.from({ length: job.stagesTotal }, (_, i) => (
          <span
            key={i}
            className={cn(
              'h-1.5 flex-1 rounded-[1px]',
              i < job.stagesDone
                ? 'bg-primary/35'
                : i === job.stagesDone && job.state !== 'cancelled'
                  ? tone
                  : 'bg-border',
            )}
          />
        ))}
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">
        {job.stagesDone}/{job.stagesTotal}
      </span>
    </div>
  );
}

export function DaysInStage({ job }: { job: WorkOrderListItem }) {
  if (!job.current || job.state === 'cancelled') return <span className="text-muted-foreground">—</span>;
  const { days, allowedDays, since } = job.current;
  return (
    <span className="whitespace-nowrap tabular-nums" title={`In this stage since ${formatDay(since)}`}>
      <span className={cn('font-semibold', days > allowedDays && 'text-destructive')}>{plural(days, 'day')}</span>
      <span className="text-xs text-muted-foreground"> / limit {allowedDays}</span>
    </span>
  );
}

export function DeliveryDate({ job }: { job: WorkOrderListItem }) {
  return (
    <span className={cn('whitespace-nowrap tabular-nums', job.isOverdue && 'font-semibold text-destructive')}>
      {formatDay(job.deliveryDate)}
      {job.isOverdue ? <span className="block text-xs font-normal">Overdue</span> : null}
    </span>
  );
}

const COLUMNS: Column<WorkOrderListItem>[] = [
  {
    key: 'wo',
    sort: (j) => j.woNo,
    header: 'WO No.',
    className: 'whitespace-nowrap',
    cell: (j) => (
      <Link
        to={`/work-orders/${j.id}`}
        onClick={(e) => e.stopPropagation()}
        className="font-semibold tabular-nums text-primary hover:underline"
      >
        {j.woNo}
      </Link>
    ),
  },
  {
    key: 'part',
    sort: (j) => j.partName,
    header: 'Part',
    cell: (j) => (
      <div className="min-w-44">
        <p className="font-medium">{j.partName}</p>
        <p className="text-xs text-muted-foreground">
          {j.customerCode} · {j.metal}
          {j.poNo ? ` · PO ${j.poNo}` : ''}
        </p>
      </div>
    ),
  },
  {
    key: 'qty',
    sort: (j) => j.jobQty,
    header: 'Job qty',
    className: 'text-right tabular-nums',
    hideBelow: 'md',
    cell: (j) => formatNumber(j.jobQty),
  },
  {
    key: 'stage',
    sort: (j) => (j.state === 'cancelled' ? null : j.current?.name),
    header: 'Current stage',
    cell: (j) =>
      j.current && j.state !== 'cancelled' ? (
        <div className="min-w-32">
          <p className="font-semibold">{j.current.name}</p>
          <p className={cn('text-xs', j.current.holdReason ? 'text-warning' : 'text-muted-foreground')}>
            {j.current.holdReason ? HOLD_REASONS[j.current.holdReason] : whereabouts(j.current)}
          </p>
        </div>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    key: 'days',
    sort: (j) => (j.state === 'cancelled' ? null : j.current?.days),
    header: 'Time in stage',
    cell: (j) => <DaysInStage job={j} />,
  },
  {
    key: 'status',
    sort: (j) => JOB_STATES.indexOf(j.state),
    header: 'Status',
    cell: (j) => <StateBadge state={j.state} />,
  },
  {
    key: 'progress',
    sort: (j) => j.stagesDone / j.stagesTotal,
    header: 'Progress',
    hideBelow: 'lg',
    cell: (j) => <RouteProgress job={j} />,
  },
  { key: 'delivery', sort: (j) => j.deliveryDate, header: 'Delivery', cell: (j) => <DeliveryDate job={j} /> },
];

export function JobsTable({
  jobs,
  caption,
  isLoading,
  emptyState = <EmptyState title="No work orders" />,
  sorting,
}: {
  jobs: WorkOrderListItem[];
  caption: string;
  isLoading?: boolean;
  emptyState?: ReactNode;
  sorting?: ComponentProps<typeof DataTable>['sorting'];
}) {
  const navigate = useNavigate();
  return (
    <DataTable
      caption={caption}
      columns={COLUMNS}
      rows={jobs}
      rowKey={(j) => j.id}
      isLoading={isLoading}
      emptyState={emptyState}
      sorting={sorting}
      onRowClick={(j) => navigate(`/work-orders/${j.id}`)}
    />
  );
}
