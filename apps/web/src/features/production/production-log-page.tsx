import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  MACHINE_PROCESSES,
  logFigures,
  productionLogSchema,
  type ProductionLogEntry,
  type ProductionLogInput,
  type ProductionOptions,
} from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { DataTable, type Column } from '../../components/common/data-table';
import { FilterDropdown } from '../../components/common/filter-dropdown';
import { FormField } from '../../components/common/form-field';
import { PageHeader } from '../../components/common/page-header';
import { PermissionGuard } from '../../components/common/permission-guard';
import { PrintDocument, PrintTable } from '../../components/common/print-document';
import { FieldGrid, RecordDialog, errorAt, type FieldDef } from '../../components/common/record-dialog';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input, Select } from '../../components/ui/input';
import { usePermission } from '../../hooks/use-auth';
import { formatDay, formatNumber, shopToday } from '../../lib/format';
import { cn } from '../../lib/utils';
import { productionService } from '../../services/erp.service';
import { MachineForm } from './machine-form';
import { OperatorForm } from './operator-form';
import { PROCESS_LABELS, PRODUCTION_OPTIONS, machineField, operatorField, workOrderField } from './production-fields';

export function Efficiency({ value }: { value: number | null }) {
  if (value === null) return <>—</>;
  return <span className={cn('font-semibold', value < 75 && 'text-destructive')}>{value.toFixed(1)}%</span>;
}

type Draft = Partial<ProductionLogEntry>;

export function ProductionLogPage() {
  const queryClient = useQueryClient();
  const canRecord = usePermission('production.record');
  const canEdit = usePermission('production.edit');
  const [date, setDate] = useState(shopToday());
  const [machineId, setMachineId] = useState('');
  const [editing, setEditing] = useState<ProductionLogEntry | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ProductionLogEntry | null>(null);
  /** The previous entry seeds the next one: a sheet is filled in machine by machine, shift by shift. */
  const [last, setLast] = useState<Draft>({});
  const options = useQuery(PRODUCTION_OPTIONS);
  const logs = useQuery({
    queryKey: ['production', 'logs', date, machineId],
    queryFn: () => productionService.logs({ from: date, to: date, ...(machineId ? { machineId } : {}) }),
    placeholderData: keepPreviousData,
    enabled: date !== '',
  });
  const remove = useMutation({
    mutationFn: (id: string) => productionService.deleteLog(id),
    onSuccess: () => {
      toast.success('Entry deleted');
      return queryClient.invalidateQueries();
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setDeleting(null),
  });
  const rows = logs.data ?? [];
  const sum = (key: 'targetQty' | 'actualQty' | 'rejectedQty' | 'downtimeMin') => rows.reduce((n, r) => n + r[key], 0);

  const columns: Column<ProductionLogEntry>[] = [
    {
      key: 'machine',
      sort: (l) => l.machineCode,
      header: 'Machine',
      className: 'whitespace-nowrap',
      cell: (l) => (
        <>
          <p className="font-semibold">{l.machineCode}</p>
          <p className="text-xs text-muted-foreground">{PROCESS_LABELS[l.process]}</p>
        </>
      ),
    },
    { key: 'operator', sort: (l) => l.operatorName, header: 'Operator', cell: (l) => l.operatorName },
    {
      key: 'job',
      sort: (l) => l.woNo,
      header: 'Work order',
      cell: (l) => (
        <>
          <p className="font-semibold">
            {l.woNo}
            {l.setup ? <span className="font-normal text-muted-foreground"> · Setup {l.setup}</span> : null}
          </p>
          <p className="text-xs text-muted-foreground">
            {l.partName} · {l.metal}
          </p>
          {l.jobCardId ? (
            <Link to={`/job-cards/${l.jobCardId}`} className="text-xs text-primary hover:underline">
              {l.jobCardNo}
            </Link>
          ) : null}
        </>
      ),
    },
    {
      key: 'time',
      sort: (l) => l.startTime,
      header: 'Time',
      className: 'whitespace-nowrap tabular-nums',
      cell: (l) => (
        <>
          {l.startTime}–{l.endTime}
          <p className="text-xs text-muted-foreground">{l.totalMin} min</p>
        </>
      ),
    },
    {
      key: 'cycle',
      sort: (l) => l.cycleTimeSec,
      header: 'Cycle (s)',
      className: 'text-right tabular-nums',
      cell: (l) => l.cycleTimeSec,
    },
    {
      key: 'setting',
      sort: (l) => l.settingMin,
      header: 'Setting (min)',
      className: 'text-right tabular-nums',
      cell: (l) => l.settingMin || '—',
    },
    {
      key: 'down',
      sort: (l) => l.downtimeMin,
      header: 'Downtime (min)',
      className: 'text-right tabular-nums',
      cell: (l) => (
        <>
          {l.downtimeMin || '—'}
          {l.downtimeReason ? <p className="text-xs text-muted-foreground">{l.downtimeReason}</p> : null}
        </>
      ),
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
      header: 'Actual',
      className: 'text-right font-semibold tabular-nums',
      cell: (l) => formatNumber(l.actualQty),
    },
    {
      key: 'rejected',
      sort: (l) => l.rejectedQty,
      header: 'Rejected',
      className: 'text-right tabular-nums',
      cell: (l) => (
        <span className={l.rejectedQty ? 'font-semibold text-destructive' : undefined}>{l.rejectedQty}</span>
      ),
    },
    {
      key: 'eff',
      sort: (l) => l.efficiency,
      header: 'Efficiency',
      className: 'text-right tabular-nums',
      cell: (l) => <Efficiency value={l.efficiency} />,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'whitespace-nowrap text-right',
      cell: (l) => (
        <>
          {canRecord ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Edit ${l.machineCode} ${l.woNo}`}
              onClick={() => setEditing(l)}
            >
              <Pencil aria-hidden="true" />
            </Button>
          ) : null}
          {canEdit ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete ${l.machineCode} ${l.woNo}`}
              onClick={() => setDeleting(l)}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          ) : null}
        </>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Production Log"
        description="What each machine and operator produced in the day (F/PRD/05)"
        actions={
          <>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer aria-hidden="true" /> Print
            </Button>
            <PermissionGuard allOf={['production.record']}>
              <Button onClick={() => setEditing('new')}>
                <Plus aria-hidden="true" /> New entry
              </Button>
            </PermissionGuard>
          </>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <Input
            type="date"
            required
            aria-label="Date"
            className="w-40"
            value={date}
            max={shopToday()}
            onChange={(e) => setDate(e.target.value)}
          />
          <FilterDropdown
            label="Machine"
            value={machineId}
            onChange={setMachineId}
            options={[
              { label: 'All machines', value: '' },
              ...(options.data?.machines ?? []).map((m) => ({ label: m.code, value: m.id })),
            ]}
          />
          {rows.length ? (
            <p className="ml-auto text-sm tabular-nums text-muted-foreground">
              {formatNumber(sum('actualQty'))} made of {formatNumber(sum('targetQty'))} target ·{' '}
              {formatNumber(sum('rejectedQty'))} rejected · {formatNumber(sum('downtimeMin'))} min downtime
            </p>
          ) : null}
        </div>
        {logs.isError ? (
          <ErrorState message={logs.error.message} onRetry={() => logs.refetch()} />
        ) : (
          <DataTable
            caption={`Production log for ${formatDay(date)}`}
            columns={columns}
            rows={rows}
            rowKey={(l) => l.id}
            isLoading={logs.isPending}
            emptyState={<EmptyState title={`Nothing logged on ${formatDay(date)}`} />}
          />
        )}
      </Card>

      {editing ? (
        <LogDialog
          entry={editing === 'new' ? null : editing}
          draft={{ logDate: date || shopToday(), ...last }}
          options={options.data}
          onSaved={(e) =>
            setLast({ machineId: e.machineId, operatorName: e.operatorName, startTime: e.endTime, endTime: '' })
          }
          onClose={() => setEditing(null)}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this entry?"
        description={
          deleting
            ? `${deleting.machineCode} · ${deleting.woNo} · ${formatNumber(deleting.actualQty)} pieces by ${deleting.operatorName}. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete entry"
        tone="destructive"
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />

      <PrintDocument
        title={`Daily Production Log Sheet · ${formatDay(date)}`}
        formNo="F/PRD/05(00/01.01.16)"
        landscape
        signature={false}
      >
        {MACHINE_PROCESSES.map((process) => {
          const sheet = rows.filter((r) => r.process === process);
          if (!sheet.length) return null;
          return (
            <section key={process} className="mb-3">
              <h2 className="mb-1 text-[11px] font-bold uppercase">{PROCESS_LABELS[process]}</h2>
              <PrintTable
                rows={sheet}
                columns={[
                  { header: 'M/C', cell: (l) => l.machineCode },
                  { header: 'Operator', cell: (l) => l.operatorName },
                  { header: 'WO No.', cell: (l) => l.woNo },
                  { header: 'Part', cell: (l) => l.partName },
                  { header: 'Metal', cell: (l) => l.metal },
                  { header: 'Setup', cell: (l) => l.setup },
                  { header: 'Cycle (s)', numeric: true, cell: (l) => l.cycleTimeSec },
                  { header: 'Start', cell: (l) => l.startTime },
                  { header: 'End', cell: (l) => l.endTime },
                  { header: 'Total min', numeric: true, cell: (l) => l.totalMin },
                  { header: 'Target', numeric: true, cell: (l) => l.targetQty },
                  { header: 'Actual', numeric: true, cell: (l) => l.actualQty },
                  { header: 'Rej.', numeric: true, cell: (l) => l.rejectedQty },
                  { header: 'Eff. %', numeric: true, cell: (l) => l.efficiency?.toFixed(1) },
                  { header: 'Setter', cell: (l) => l.setterName },
                  { header: 'Setting', numeric: true, cell: (l) => l.settingMin },
                  { header: 'Downtime', cell: (l) => (l.downtimeMin ? `${l.downtimeMin} (${l.downtimeReason})` : '-') },
                  { header: 'Remark', cell: (l) => l.remark },
                ]}
              />
            </section>
          );
        })}
      </PrintDocument>
    </div>
  );
}

const BLANK = {
  jobCardId: '',
  machineId: '',
  operatorName: '',
  woNo: '',
  setup: '',
  cycleTimeSec: '',
  startTime: '08:00',
  endTime: '20:00',
  actualQty: '',
  rejectedQty: 0,
  setterName: '',
  settingMin: 0,
  downtimeMin: 0,
  downtimeReason: '',
  remark: '',
};

export function LogDialog({
  entry,
  draft,
  options,
  onSaved,
  onClose,
}: {
  entry: ProductionLogEntry | null;
  draft: Draft;
  options: ProductionOptions | undefined;
  onSaved: (input: ProductionLogInput) => void;
  onClose: () => void;
}) {
  const canAddMachine = usePermission('production.edit');
  const [addingMachine, setAddingMachine] = useState(false);
  const [addingOperator, setAddingOperator] = useState(false);
  const machines = (options?.machines ?? []).filter((m) => m.isActive || m.id === entry?.machineId);
  const cards = options?.jobCards ?? [];
  const cardChoices = cards.map((c) => ({
    value: c.id,
    label: `${c.cardNo} · ${c.woNo} · ${c.stageName}${c.setup ? `, setup ${c.setup}` : ''} · ${formatNumber(c.madeQty)} of ${formatNumber(c.qty)} made`,
  }));
  // The card of an entry being corrected may be completed by now.
  if (entry?.jobCardId && !cards.some((c) => c.id === entry.jobCardId)) {
    cardChoices.unshift({ value: entry.jobCardId, label: `${entry.jobCardNo} · ${entry.woNo}` });
  }
  const fieldsFor = (operator: unknown): FieldDef[] => [
    { name: 'logDate', label: 'Date', type: 'date', required: true },
    machineField(machines, canAddMachine ? () => setAddingMachine(true) : undefined),
    { ...operatorField(options?.operators, operator, () => setAddingOperator(true)), required: true, wide: true },
    workOrderField(options?.workOrders, entry?.woNo ?? draft.woNo),
    { name: 'setup', label: 'Setup' },
    { name: 'cycleTimeSec', label: 'Cycle time (sec)', type: 'number', required: true },
    { name: 'startTime', label: 'Start time', type: 'time', required: true },
    { name: 'endTime', label: 'End time', type: 'time', required: true },
    { name: 'actualQty', label: 'Actual qty', type: 'number', required: true },
    { name: 'rejectedQty', label: 'Rejected qty', type: 'number', required: true },
    { name: 'setterName', label: 'Setter' },
    { name: 'settingMin', label: 'Setting (min)', type: 'number' },
    { name: 'downtimeMin', label: 'Downtime (min)', type: 'number' },
    { name: 'downtimeReason', label: 'Downtime reason' },
    { name: 'remark', label: 'Remark', type: 'textarea' },
  ];
  return (
    <RecordDialog<ProductionLogInput>
      schema={productionLogSchema}
      defaults={entry ?? { ...BLANK, ...draft }}
      title={entry ? 'Edit log entry' : 'New log entry'}
      description="An end time earlier than the start time counts as the next morning."
      submitLabel="Save entry"
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        await productionService.saveLog(entry?.id ?? null, input);
        onSaved(input);
        toast.success('Entry saved');
      }}
    >
      {(form) => {
        const v = form.watch();
        const job = options?.workOrders.find((w) => w.woNo === String(v.woNo).trim().toUpperCase());
        const figures =
          v.startTime && v.endTime && Number(v.cycleTimeSec) > 0
            ? logFigures({
                startTime: v.startTime,
                endTime: v.endTime,
                settingMin: Number(v.settingMin),
                downtimeMin: Number(v.downtimeMin),
                cycleTimeSec: Number(v.cycleTimeSec),
                actualQty: Number(v.actualQty),
              })
            : null;
        return (
          <div className="space-y-3">
            {cardChoices.length ? (
              <FormField label="Job card" error={errorAt(form.formState.errors, 'jobCardId')}>
                <Select
                  value={String(v.jobCardId ?? '')}
                  onChange={(e) => {
                    form.setValue('jobCardId', e.target.value);
                    form.clearErrors('jobCardId');
                    const card = cards.find((c) => c.id === e.target.value);
                    if (!card) return;
                    form.setValue('woNo', card.woNo);
                    form.setValue('machineId', card.machineId);
                    form.setValue('setup', card.setup ?? '');
                    form.setValue('cycleTimeSec', String(card.cycleTimeSec));
                    if (card.operatorName) form.setValue('operatorName', card.operatorName);
                  }}
                >
                  <option value="">Without a job card</option>
                  {cardChoices.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}
            <FieldGrid fields={fieldsFor(v.operatorName)} form={form} />
            {addingMachine ? (
              <MachineForm
                onSaved={(m) => form.setValue('machineId', m.id, { shouldDirty: true, shouldValidate: true })}
                onClose={() => setAddingMachine(false)}
              />
            ) : null}
            {addingOperator ? (
              <OperatorForm
                onSaved={(name) => form.setValue('operatorName', name, { shouldDirty: true, shouldValidate: true })}
                onClose={() => setAddingOperator(false)}
              />
            ) : null}
            <p role="status" className="rounded-md border border-border bg-muted/60 px-3 py-2 text-sm tabular-nums">
              {job ? `${job.partName}, ${job.metal}, job of ${formatNumber(job.jobQty)}. ` : ''}
              {figures ? (
                <>
                  {figures.totalMin} min worked, target {formatNumber(figures.targetQty)}
                  {v.actualQty !== '' && figures.efficiency !== null ? (
                    <>
                      , efficiency <Efficiency value={figures.efficiency} />
                    </>
                  ) : null}
                </>
              ) : (
                'Enter the cycle time and hours to see the target.'
              )}
            </p>
          </div>
        );
      }}
    </RecordDialog>
  );
}
