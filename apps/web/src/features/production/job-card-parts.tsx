import { Link } from 'react-router-dom';
import { JOB_CARD_STATUSES, type JobCardListItem, type JobCardStatus } from '@akshar/shared';
import type { Column } from '../../components/common/data-table';
import { Badge, type BadgeProps } from '../../components/ui/badge';
import { formatDay, formatNumber } from '../../lib/format';

export const JOB_CARD_LABELS: Record<JobCardStatus, string> = {
  issued: 'Issued',
  running: 'Running',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
const TONES: Record<JobCardStatus, BadgeProps['tone']> = {
  issued: 'warning',
  running: 'primary',
  completed: 'success',
  cancelled: 'neutral',
};

export function JobCardBadge({ status }: { status: JobCardStatus }) {
  return <Badge tone={TONES[status]}>{JOB_CARD_LABELS[status]}</Badge>;
}

export function JobCardProgress({ card }: { card: Pick<JobCardListItem, 'madeQty' | 'qty'> }) {
  return (
    <div className="min-w-24">
      <p className="whitespace-nowrap tabular-nums">
        <span className="font-semibold">{formatNumber(card.madeQty)}</span>
        <span className="text-muted-foreground"> of {formatNumber(card.qty)}</span>
      </p>
      <div aria-hidden="true" className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-primary" style={{ width: `${Math.min(100, (card.madeQty / card.qty) * 100)}%` }} />
      </div>
    </div>
  );
}

export const JOB_CARD_COLUMNS: Column<JobCardListItem>[] = [
  {
    key: 'no',
    sort: (c) => c.cardNo,
    header: 'Job card',
    className: 'whitespace-nowrap',
    cell: (c) => (
      <>
        <Link
          to={`/job-cards/${c.id}`}
          onClick={(e) => e.stopPropagation()}
          className="font-semibold tabular-nums text-primary hover:underline"
        >
          {c.cardNo}
        </Link>
        <p className="text-xs tabular-nums text-muted-foreground">{formatDay(c.issuedOn)}</p>
      </>
    ),
  },
  {
    key: 'job',
    sort: (c) => c.woNo,
    header: 'Work order',
    cell: (c) => (
      <>
        <p className="font-medium">{c.woNo}</p>
        <p className="text-xs text-muted-foreground">
          {c.partName} · {c.metal}
        </p>
      </>
    ),
  },
  {
    key: 'operation',
    sort: (c) => c.stageName,
    header: 'Operation',
    className: 'whitespace-nowrap',
    cell: (c) => (
      <>
        {c.stageName}
        {c.setup ? <p className="text-xs text-muted-foreground">Setup {c.setup}</p> : null}
      </>
    ),
  },
  {
    key: 'machine',
    sort: (c) => c.machineCode,
    header: 'Machine',
    className: 'whitespace-nowrap font-medium',
    cell: (c) => c.machineCode,
  },
  {
    key: 'operator',
    sort: (c) => c.operatorName,
    header: 'Operator',
    hideBelow: 'md',
    cell: (c) => c.operatorName ?? '—',
  },
  { key: 'made', sort: (c) => c.madeQty, header: 'Made', cell: (c) => <JobCardProgress card={c} /> },
  {
    key: 'rejected',
    sort: (c) => c.rejectedQty,
    header: 'Rejected',
    className: 'text-right tabular-nums',
    hideBelow: 'md',
    cell: (c) => (
      <span className={c.rejectedQty ? 'font-semibold text-destructive' : undefined}>{c.rejectedQty || '—'}</span>
    ),
  },
  {
    key: 'status',
    sort: (c) => JOB_CARD_STATUSES.indexOf(c.status),
    header: 'Status',
    cell: (c) => <JobCardBadge status={c.status} />,
  },
];
