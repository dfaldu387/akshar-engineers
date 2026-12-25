import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cog, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  MACHINE_PROCESSES,
  addMinutes,
  machinePlanSchema,
  machineSchema,
  planMinutes,
  type Machine,
  type MachineInput,
  type MachinePlanInput,
  type MachinePlanItem,
  type ProductionOptions,
} from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { DataTable, type Column } from '../../components/common/data-table';
import { PageHeader } from '../../components/common/page-header';
import { PermissionGuard } from '../../components/common/permission-guard';
import { PrintDocument, PrintTable } from '../../components/common/print-document';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { Dialog, DialogBody, DialogContent, DialogHeader } from '../../components/ui/dialog';
import { usePermission } from '../../hooks/use-auth';
import { formatDay, formatNumber, shopToday } from '../../lib/format';
import { productionService } from '../../services/erp.service';
import { PRODUCTION_OPTIONS, PROCESS_LABELS } from './production-log-page';

const formatMoment = (local: string) => `${formatDay(local.slice(0, 10))} ${local.slice(11, 16)}`;

export function MachinePlanPage() {
  const queryClient = useQueryClient();
  const canEdit = usePermission('production.edit');
  const [includeDone, setIncludeDone] = useState(false);
  const [editing, setEditing] = useState<{ item: MachinePlanItem | null; machineId: string } | null>(null);
  const [deleting, setDeleting] = useState<MachinePlanItem | null>(null);
  const [managing, setManaging] = useState(false);
  const options = useQuery(PRODUCTION_OPTIONS);
  const plan = useQuery({
    queryKey: ['production', 'plan', includeDone],
    queryFn: () => productionService.plan(includeDone),
  });
  const remove = useMutation({
    mutationFn: (id: string) => productionService.deletePlan(id),
    onSuccess: () => {
      toast.success('Job removed from the plan');
      return queryClient.invalidateQueries();
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setDeleting(null),
  });

  const items = plan.data ?? [];
  const machines = (options.data?.machines ?? []).filter((m) => m.isActive || items.some((i) => i.machineId === m.id));
  /** When the machine comes free, the natural start for its next job. */
  const freeAt = (machineId: string) =>
    items
      .filter((i) => i.machineId === machineId && !i.isDone)
      .reduce((latest, i) => (i.endAt > latest ? i.endAt : latest), `${shopToday()}T08:00`);

  const columns: Column<MachinePlanItem>[] = [
    {
      key: 'job',
      header: 'Work order',
      cell: (p) => (
        <div className="min-w-40">
          <p className="font-semibold">
            {p.woNo} <span className="font-normal text-muted-foreground">· {p.customerCode}</span>
          </p>
          <p className="text-xs text-muted-foreground">{[p.partName, p.size, p.metal].filter(Boolean).join(' · ')}</p>
        </div>
      ),
    },
    { key: 'setup', header: 'Setup', cell: (p) => p.setup ?? '—' },
    { key: 'qty', header: 'Qty', className: 'text-right tabular-nums', cell: (p) => formatNumber(p.qty) },
    { key: 'made', header: 'Made', className: 'text-right tabular-nums', cell: (p) => formatNumber(p.producedQty) },
    { key: 'cycle', header: 'Cycle (s)', className: 'text-right tabular-nums', cell: (p) => p.cycleTimeSec },
    {
      key: 'start',
      header: 'Start',
      className: 'whitespace-nowrap tabular-nums',
      cell: (p) => formatMoment(p.startAt),
    },
    {
      key: 'end',
      header: 'Expected end',
      className: 'whitespace-nowrap tabular-nums',
      cell: (p) => formatMoment(p.endAt),
    },
    {
      key: 'due',
      header: 'Delivery',
      className: 'whitespace-nowrap tabular-nums',
      cell: (p) => formatDay(p.deliveryDate),
    },
    {
      key: 'flags',
      header: 'Status',
      cell: (p) => (
        <div className="flex flex-wrap gap-1">
          {p.isDone ? <Badge tone="success">Done</Badge> : null}
          {p.overlaps ? <Badge tone="warning">Clashes with job above</Badge> : null}
          {p.isLate ? <Badge tone="danger">After delivery date</Badge> : null}
          {!p.isDone && !p.overlaps && !p.isLate ? <Badge tone="primary">Planned</Badge> : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'whitespace-nowrap text-right',
      cell: (p) =>
        canEdit ? (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Edit plan for ${p.woNo}`}
              onClick={() => setEditing({ item: p, machineId: p.machineId })}
            >
              <Pencil aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${p.woNo} from the plan`}
              onClick={() => setDeleting(p)}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Machine Plan"
        description="Jobs lined up on each machine, with the expected end time (F/PRD/01)"
        actions={
          <>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={includeDone}
                onChange={(e) => setIncludeDone(e.target.checked)}
              />
              Show finished
            </label>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer aria-hidden="true" /> Print
            </Button>
            <PermissionGuard allOf={['production.edit']}>
              <Button variant="outline" onClick={() => setManaging(true)}>
                <Cog aria-hidden="true" /> Machines
              </Button>
              <Button onClick={() => setEditing({ item: null, machineId: '' })} disabled={!machines.length}>
                <Plus aria-hidden="true" /> Plan a job
              </Button>
            </PermissionGuard>
          </>
        }
      />
      {plan.isError || options.isError ? (
        <ErrorState
          message={(plan.error ?? options.error)!.message}
          onRetry={() => void Promise.all([plan.refetch(), options.refetch()])}
        />
      ) : plan.isPending || options.isPending ? (
        <LoadingSkeleton rows={6} />
      ) : machines.length === 0 ? (
        <Card>
          <EmptyState title="No machines yet" description="Add your machines first, then line up jobs on them." />
        </Card>
      ) : (
        machines.map((m) => {
          const jobs = items.filter((i) => i.machineId === m.id);
          return (
            <Card key={m.id} className="overflow-hidden">
              <CardHeader className="flex-row items-center justify-between border-b border-border py-2">
                <CardTitle>
                  {m.code}{' '}
                  <span className="font-body text-sm font-normal text-muted-foreground">
                    {PROCESS_LABELS[m.process]}
                  </span>
                </CardTitle>
                <span className="text-sm text-muted-foreground">
                  {jobs.some((j) => !j.isDone) ? `Free from ${formatMoment(freeAt(m.id))}` : 'Free now'}
                </span>
              </CardHeader>
              {jobs.length ? (
                <DataTable caption={`Plan for ${m.code}`} columns={columns} rows={jobs} rowKey={(p) => p.id} />
              ) : (
                <div className="flex items-center justify-between px-4 py-2.5 text-sm text-muted-foreground">
                  No jobs planned
                  {canEdit && m.isActive ? (
                    <Button variant="ghost" size="sm" onClick={() => setEditing({ item: null, machineId: m.id })}>
                      <Plus aria-hidden="true" /> Plan a job
                    </Button>
                  ) : null}
                </div>
              )}
            </Card>
          );
        })
      )}
      {editing ? (
        <PlanDialog {...editing} options={options.data} freeAt={freeAt} onClose={() => setEditing(null)} />
      ) : null}
      {managing ? <MachinesDialog machines={options.data?.machines ?? []} onClose={() => setManaging(false)} /> : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={deleting ? `Remove ${deleting.woNo} from the plan?` : ''}
        description="Only the plan is removed. The work order and anything already logged stay as they are."
        confirmLabel="Remove from plan"
        tone="destructive"
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
      <PrintDocument
        title={`Production Plan & Monitoring · ${formatDay(shopToday())}`}
        formNo="F/PRD/01(01/01.07.22)"
        landscape
        signature={false}
      >
        <PrintTable
          rows={machines.flatMap((m) =>
            items.filter((i) => i.machineId === m.id).map((i) => ({ ...i, machine: m.code })),
          )}
          columns={[
            { header: 'M/C', cell: (p) => p.machine },
            { header: 'WO No.', cell: (p) => p.woNo },
            { header: 'Cust.', cell: (p) => p.customerCode },
            { header: 'Part', cell: (p) => p.partName },
            { header: 'Size', cell: (p) => p.size },
            { header: 'Metal', cell: (p) => p.metal },
            { header: 'Setup', cell: (p) => p.setup },
            { header: 'Qty', numeric: true, cell: (p) => formatNumber(p.qty) },
            { header: 'Made', numeric: true, cell: (p) => formatNumber(p.producedQty) },
            { header: 'Cycle (s)', numeric: true, cell: (p) => p.cycleTimeSec },
            { header: 'Start', cell: (p) => formatMoment(p.startAt) },
            { header: 'Expected end', cell: (p) => formatMoment(p.endAt) },
            { header: 'Delivery', cell: (p) => formatDay(p.deliveryDate) },
            { header: 'Remarks', cell: (p) => p.remarks },
          ]}
        />
      </PrintDocument>
    </div>
  );
}

function PlanDialog({
  item,
  machineId,
  options,
  freeAt,
  onClose,
}: {
  item: MachinePlanItem | null;
  machineId: string;
  options: ProductionOptions | undefined;
  freeAt: (machineId: string) => string;
  onClose: () => void;
}) {
  const machines = (options?.machines ?? []).filter((m) => m.isActive || m.id === item?.machineId);
  return (
    <RecordDialog<MachinePlanInput>
      schema={machinePlanSchema}
      defaults={
        item ?? {
          machineId,
          woNo: '',
          setup: '',
          qty: '',
          cycleTimeSec: '',
          startAt: freeAt(machineId),
          settingMin: 0,
          downtimeMin: 0,
          remarks: '',
        }
      }
      title={item ? `Edit plan for ${item.woNo}` : 'Plan a job'}
      submitLabel="Save plan"
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        await productionService.savePlan(item?.id ?? null, input);
        toast.success(`${input.woNo} planned`);
      }}
    >
      {(form) => {
        const v = form.watch();
        const ready = v.startAt && Number(v.qty) > 0 && Number(v.cycleTimeSec) > 0;
        const need = ready
          ? planMinutes({
              qty: Number(v.qty),
              cycleTimeSec: Number(v.cycleTimeSec),
              settingMin: Number(v.settingMin),
              downtimeMin: Number(v.downtimeMin),
            })
          : 0;
        return (
          <div className="space-y-3">
            <FieldGrid
              form={form}
              fields={[
                {
                  name: 'machineId',
                  label: 'Machine',
                  type: 'select',
                  required: true,
                  wide: true,
                  placeholder: 'Choose a machine',
                  options: machines.map((m) => ({ value: m.id, label: `${m.code} · ${PROCESS_LABELS[m.process]}` })),
                },
                {
                  name: 'woNo',
                  label: 'Work order',
                  required: true,
                  wide: true,
                  suggestions: (options?.workOrders ?? []).map((w) => ({
                    value: w.woNo,
                    label: `${w.partName} · ${w.metal} · ${w.jobQty} pcs`,
                  })),
                },
                { name: 'setup', label: 'Setup' },
                { name: 'qty', label: 'Quantity', type: 'number', required: true },
                { name: 'cycleTimeSec', label: 'Cycle time (sec)', type: 'number', required: true },
                { name: 'settingMin', label: 'Setting (min)', type: 'number' },
                { name: 'startAt', label: 'Start', type: 'datetime-local', required: true, wide: true },
                { name: 'downtimeMin', label: 'Planned downtime (min)', type: 'number', wide: true },
                { name: 'remarks', label: 'Remarks', type: 'textarea' },
              ]}
            />
            <p role="status" className="rounded-md border border-border bg-muted/60 px-3 py-2 text-sm tabular-nums">
              {ready
                ? `Needs ${Math.floor(need / 60)} h ${need % 60} min. Expected to end ${formatMoment(addMinutes(v.startAt, need))}, running without a break.`
                : 'Enter the quantity, cycle time and start to see the expected end.'}
            </p>
          </div>
        );
      }}
    </RecordDialog>
  );
}

function MachinesDialog({ machines, onClose }: { machines: Machine[]; onClose: () => void }) {
  const [editing, setEditing] = useState<Machine | 'new' | null>(null);
  const machine = editing === 'new' ? null : editing;
  if (editing) {
    return (
      <RecordDialog<MachineInput>
        schema={machineSchema}
        defaults={machine ?? { code: '', process: 'turning', isActive: true }}
        title={machine ? `Edit ${machine.code}` : 'New machine'}
        submitLabel="Save machine"
        size="sm"
        onClose={() => setEditing(null)}
        onSave={async (input) => {
          await productionService.saveMachine(machine?.id ?? null, input);
          toast.success(`${input.code} saved`);
        }}
      >
        {(form) => (
          <div className="space-y-3">
            <FieldGrid
              form={form}
              fields={[
                { name: 'code', label: 'Machine No.', required: true, wide: true },
                {
                  name: 'process',
                  label: 'Process',
                  type: 'select',
                  required: true,
                  wide: true,
                  options: MACHINE_PROCESSES.map((p) => ({ value: p, label: PROCESS_LABELS[p] })),
                },
              ]}
            />
            <label className="flex w-fit items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" {...form.register('isActive')} /> In use
            </label>
          </div>
        )}
      </RecordDialog>
    );
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md">
        <DialogHeader title="Machines" />
        <DialogBody className="space-y-3">
          <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {machines.map((m) => (
              <li key={m.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                <span className="font-semibold">{m.code}</span>
                <span className="mr-auto text-muted-foreground">{PROCESS_LABELS[m.process]}</span>
                {m.isActive ? null : <Badge tone="neutral">Not in use</Badge>}
                <Button variant="ghost" size="icon" aria-label={`Edit ${m.code}`} onClick={() => setEditing(m)}>
                  <Pencil aria-hidden="true" />
                </Button>
              </li>
            ))}
            {machines.length === 0 ? <li className="p-3 text-sm text-muted-foreground">No machines yet.</li> : null}
          </ul>
          <Button className="w-fit" onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" /> New machine
          </Button>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
