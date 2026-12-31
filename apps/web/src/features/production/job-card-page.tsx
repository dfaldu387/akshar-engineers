import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, BookOpenCheck, Lock, LockOpen, Pencil, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { planMinutes, type JobCardDetail, type ProductionLogEntry } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { DataTable, type Column } from '../../components/common/data-table';
import { PermissionGuard } from '../../components/common/permission-guard';
import { PrintDocument, PrintTable, type PrintColumn } from '../../components/common/print-document';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { usePermission } from '../../hooks/use-auth';
import { formatDay, formatNumber, shopToday } from '../../lib/format';
import { productionService, type JobCardAction } from '../../services/erp.service';
import { InfoGrid, Section } from '../orders/order-parts';
import { JobCardForm } from './job-card-form';
import { JobCardBadge, JobCardProgress } from './job-card-parts';
import { PRODUCTION_OPTIONS } from './production-fields';
import { Efficiency, LogDialog } from './production-log-page';

const LOG_COLUMNS: Column<ProductionLogEntry>[] = [
  {
    key: 'date',
    sort: (l) => l.logDate,
    header: 'Date',
    className: 'whitespace-nowrap tabular-nums',
    cell: (l) => formatDay(l.logDate),
  },
  {
    key: 'machine',
    sort: (l) => l.machineCode,
    header: 'Machine',
    className: 'font-medium',
    cell: (l) => l.machineCode,
  },
  { key: 'operator', sort: (l) => l.operatorName, header: 'Operator', cell: (l) => l.operatorName },
  {
    key: 'time',
    sort: (l) => l.startTime,
    header: 'Time',
    className: 'whitespace-nowrap tabular-nums',
    cell: (l) => `${l.startTime}–${l.endTime}`,
  },
  {
    key: 'target',
    sort: (l) => l.targetQty,
    header: 'Target',
    className: 'text-right tabular-nums',
    cell: (l) => formatNumber(l.targetQty),
  },
  {
    key: 'actual',
    sort: (l) => l.actualQty,
    header: 'Made',
    className: 'text-right font-semibold tabular-nums',
    cell: (l) => formatNumber(l.actualQty),
  },
  {
    key: 'rejected',
    sort: (l) => l.rejectedQty,
    header: 'Rejected',
    className: 'text-right tabular-nums',
    cell: (l) => l.rejectedQty,
  },
  {
    key: 'eff',
    sort: (l) => l.efficiency,
    header: 'Efficiency',
    className: 'text-right tabular-nums',
    cell: (l) => <Efficiency value={l.efficiency} />,
  },
];

/** Run time at the pace the machine plan uses, e.g. "4 h 20 min". */
function duration(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ');
}
const expectedTime = (c: JobCardDetail) => duration(planMinutes({ ...c, settingMin: 0, downtimeMin: 0 }));

export function JobCardPage() {
  const { jobCardId = '' } = useParams();
  const queryClient = useQueryClient();
  const canOpenJobs = usePermission('planning.view');
  const [dialog, setDialog] = useState<'edit' | 'log' | 'close' | 'cancel' | null>(null);
  const options = useQuery(PRODUCTION_OPTIONS);
  const query = useQuery({
    queryKey: ['production', 'job-cards', jobCardId],
    queryFn: () => productionService.jobCard(jobCardId),
  });
  const change = useMutation({
    mutationFn: (action: JobCardAction) => productionService.setJobCard(jobCardId, action),
    onSuccess: (_res, action) => {
      toast.success({ close: 'Job card closed', reopen: 'Job card reopened', cancel: 'Job card cancelled' }[action]);
      return queryClient.invalidateQueries();
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setDialog(null),
  });
  if (query.isPending) return <LoadingSkeleton rows={8} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  const c = query.data;
  const open = c.status === 'issued' || c.status === 'running';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            {c.cardNo} <JobCardBadge status={c.status} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {c.stageName} of {c.woNo} · {c.partName}
          </p>
        </div>
        <PermissionGuard allOf={['production.edit']}>
          {open && !c.logs.length ? (
            <Button variant="outline" onClick={() => setDialog('cancel')}>
              <Ban aria-hidden="true" /> Cancel card
            </Button>
          ) : null}
          {open && c.logs.length ? (
            <Button variant="outline" onClick={() => setDialog('close')}>
              <Lock aria-hidden="true" /> Close card
            </Button>
          ) : null}
          {c.isClosed && c.status === 'completed' ? (
            <Button variant="outline" onClick={() => change.mutate('reopen')} loading={change.isPending}>
              <LockOpen aria-hidden="true" /> Reopen
            </Button>
          ) : null}
          {open ? (
            <Button variant="outline" onClick={() => setDialog('edit')}>
              <Pencil aria-hidden="true" /> Edit
            </Button>
          ) : null}
        </PermissionGuard>
        <Button variant="outline" onClick={() => window.print()}>
          <Printer aria-hidden="true" /> Print
        </Button>
        {open ? (
          <PermissionGuard allOf={['production.record']}>
            <Button onClick={() => setDialog('log')}>
              <BookOpenCheck aria-hidden="true" /> Log production
            </Button>
          </PermissionGuard>
        ) : null}
      </div>

      <Section title="Job">
        <InfoGrid
          items={[
            ['Made', <JobCardProgress key="made" card={c} />],
            ['Rejected', formatNumber(c.rejectedQty)],
            ['Machine', c.machineCode],
            ['Operator', c.operatorName],
            ['Operation', c.stageName],
            ['Setup', c.setup],
            ['Cycle time', `${c.cycleTimeSec} sec`],
            ['Expected run time', expectedTime(c)],
            ['Issued on', formatDay(c.issuedOn)],
            ['Started on', c.startedOn ? formatDay(c.startedOn) : null],
            ['Time worked', c.workedMin ? duration(c.workedMin) : null],
            ['Issued by', c.createdBy],
          ]}
        />
        {c.instructions ? (
          <div className="border-t border-border px-4 py-3">
            <p className="text-xs text-muted-foreground">Instructions</p>
            <p className="whitespace-pre-line text-sm font-medium">{c.instructions}</p>
          </div>
        ) : null}
      </Section>
      <Section title="Work order">
        <InfoGrid
          items={[
            [
              'Work order',
              canOpenJobs ? (
                <Link to={`/work-orders/${c.workOrderId}`} className="text-primary hover:underline">
                  {c.woNo}
                </Link>
              ) : (
                c.woNo
              ),
            ],
            ['Customer', c.customerCode],
            ['Job qty', formatNumber(c.jobQty)],
            ['Delivery date', c.deliveryDate ? formatDay(c.deliveryDate) : null],
            ['Metal', c.metal],
            ['Size', c.size],
            ['Drawing', [c.drawingNo, c.drawingRev && `rev. ${c.drawingRev}`].filter(Boolean).join(', ')],
            [c.batchNo ? 'Batch / heat' : 'Heat No.', [c.batchNo, c.heatNo].filter(Boolean).join(' / ')],
          ]}
        />
      </Section>
      <Section title="Production on this card">
        <DataTable
          caption="Production log entries for this job card"
          columns={LOG_COLUMNS}
          rows={c.logs}
          rowKey={(l) => l.id}
          emptyState={<EmptyState title="Nothing logged yet" />}
        />
      </Section>

      {dialog === 'edit' ? <JobCardForm card={c} onClose={() => setDialog(null)} /> : null}
      {dialog === 'log' && options.data ? (
        <LogDialog
          entry={null}
          draft={{
            logDate: shopToday(),
            jobCardId: c.id,
            woNo: c.woNo,
            machineId: c.machineId,
            operatorName: c.operatorName ?? '',
            setup: c.setup,
            cycleTimeSec: c.cycleTimeSec,
          }}
          options={options.data}
          onSaved={() => undefined}
          onClose={() => setDialog(null)}
        />
      ) : null}
      <ConfirmDialog
        open={dialog === 'close' || dialog === 'cancel'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`${dialog === 'close' ? 'Close' : 'Cancel'} ${c.cardNo}?`}
        description={
          dialog === 'close'
            ? `${formatNumber(c.madeQty)} of ${formatNumber(c.qty)} pieces are made. The rest can go on another job card.`
            : 'The pieces can then go on another job card. This cannot be undone.'
        }
        confirmLabel={dialog === 'close' ? 'Close card' : 'Cancel this card'}
        tone={dialog === 'close' ? undefined : 'destructive'}
        loading={change.isPending}
        onConfirm={() => (dialog === 'close' || dialog === 'cancel') && change.mutate(dialog)}
      />
      <JobCardPrint card={c} />
    </div>
  );
}

const PRINT_COLUMNS: PrintColumn<ProductionLogEntry | null>[] = [
  { header: 'Date', cell: (l) => (l ? formatDay(l.logDate) : '\u00a0') },
  { header: 'M/C', cell: (l) => l?.machineCode ?? '' },
  { header: 'Operator', cell: (l) => l?.operatorName ?? '' },
  { header: 'Start', cell: (l) => l?.startTime ?? '' },
  { header: 'End', cell: (l) => l?.endTime ?? '' },
  { header: 'Setting', numeric: true, cell: (l) => l?.settingMin ?? '' },
  { header: 'Downtime', numeric: true, cell: (l) => l?.downtimeMin ?? '' },
  { header: 'Made', numeric: true, cell: (l) => l?.actualQty ?? '' },
  { header: 'Rejected', numeric: true, cell: (l) => l?.rejectedQty ?? '' },
  {
    header: 'Remark',
    cell: (l) => (l ? [l.downtimeReason, l.remark].filter(Boolean).join('. ') : <span className="inline-block w-28" />),
  },
  { header: 'Sign', cell: () => <span className="inline-block w-16" /> },
];

/** The card that goes to the machine, with empty rows to fill in by hand. */
function JobCardPrint({ card: c }: { card: JobCardDetail }) {
  const details: Array<[string, string | null]> = [
    ['Job Card No.', c.cardNo],
    ['Issue Date', formatDay(c.issuedOn)],
    ['Work Order', c.woNo],
    ['Customer', c.customerCode],
    ['Part', c.partName],
    ['Part Code', c.partCode],
    ['Drawing', [c.drawingNo, c.drawingRev && `Rev. ${c.drawingRev}`].filter(Boolean).join(', ')],
    ['Metal / Size', [c.metal, c.size].filter(Boolean).join(' / ')],
    ...(c.batchNo ? ([['Batch No.', c.batchNo]] satisfies Array<[string, string]>) : []),
    ['Heat No.', c.heatNo],
    ['Operation', [c.stageName, c.setup && `Setup ${c.setup}`].filter(Boolean).join(', ')],
    ['Machine', c.machineCode],
    ['Operator', c.operatorName],
    ['Delivery Date', c.deliveryDate ? formatDay(c.deliveryDate) : null],
    ['Quantity', `${formatNumber(c.qty)} of ${formatNumber(c.jobQty)} pcs`],
    ['Cycle Time', `${c.cycleTimeSec} sec (about ${expectedTime(c)} in all)`],
  ];
  const rows = [
    ...[...c.logs].sort((a, b) => `${a.logDate}${a.startTime}`.localeCompare(`${b.logDate}${b.startTime}`)),
    ...Array<null>(Math.max(2, 12 - c.logs.length)).fill(null),
  ];
  return (
    <PrintDocument title={c.status === 'cancelled' ? 'Job Card (Cancelled)' : 'Job Card'} signature={false}>
      <dl className="mb-2 grid grid-cols-[auto_1fr_auto_1fr] gap-x-3 gap-y-1 border border-black p-2 text-[11px]">
        {details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-bold">{label}</dt>
            <dd>: {value || (label === 'Operator' ? '____________________' : '-')}</dd>
          </div>
        ))}
      </dl>
      <div className="mb-2 min-h-16 border border-black p-2 text-[11px]">
        <p className="font-bold">Instructions</p>
        <p className="whitespace-pre-line">{c.instructions}</p>
      </div>
      <PrintTable rows={rows} columns={PRINT_COLUMNS} />
      <div className="mt-14 flex break-inside-avoid justify-between text-[10px] font-semibold">
        <p>Issued by</p>
        <p>Operator</p>
        <p>Supervisor</p>
        <p>Quality</p>
      </div>
    </PrintDocument>
  );
}
