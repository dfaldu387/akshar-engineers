import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, PackageMinus, PackagePlus, Pause, Pencil, Play, Printer, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  HOLD_REASONS,
  type HoldReason,
  type StageActionInput,
  type WorkOrderDetail,
  type WorkOrderStage,
} from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { PermissionGuard } from '../../components/common/permission-guard';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card, CardHeader, CardTitle } from '../../components/ui/card';
import { usePermission } from '../../hooks/use-auth';
import { activitySummary } from '../../lib/activity';
import { formatDateTime, formatDay, formatNumber } from '../../lib/format';
import { cn } from '../../lib/utils';
import { PLANNING_KEY, planningService } from '../../services/planning.service';
import { OrderChat } from '../chat/order-chat';
import { WorkOrderJobCards } from '../production/work-order-job-cards';
import { MaterialIssueForm } from '../stock/material-issue-form';
import { StateBadge, plural, whereabouts } from './planning-parts';
import { RouteCardPrint } from './route-card-print';
import { StageActionDialog, type FormAction } from './stage-action-dialog';
import { WorkOrderFormDialog } from './work-order-form-dialog';

export function WorkOrderDetailPage() {
  const { workOrderId = '' } = useParams();
  const query = useQuery({
    queryKey: [...PLANNING_KEY, 'work-order', workOrderId],
    queryFn: async () => (await planningService.get(workOrderId)).data,
  });
  if (query.isPending) return <LoadingSkeleton rows={8} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  return <RouteCard key={query.data.id} wo={query.data} />;
}

function RouteCard({ wo }: { wo: WorkOrderDetail }) {
  const queryClient = useQueryClient();
  const canRecord = usePermission('planning.record');
  const canOpenSales = usePermission('sales.view');
  const canOpenStock = usePermission('stock.view');
  const [material, setMaterial] = useState<'issue' | 'return' | null>(null);
  const [dialog, setDialog] = useState<FormAction | 'details' | 'cancel' | null>(null);

  const refresh = () => queryClient.invalidateQueries();
  const act = useMutation({
    mutationFn: ({ stage, input }: { stage: WorkOrderStage; input: StageActionInput }) =>
      planningService.act(wo.id, stage.id, input),
    onSuccess: (_res, { stage, input }) => {
      const done = {
        start: 'started',
        edit: 'updated',
        complete: 'completed',
        hold: 'put on hold',
        resume: 'resumed',
        reopen: 'reopened',
      };
      toast.success(`${stage.name} ${done[input.action]}`);
      return refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: () => planningService.cancel(wo.id),
    onSuccess: () => {
      toast.success(`${wo.woNo} cancelled`);
      setDialog(null);
      return refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const quickAct = (stage: WorkOrderStage, action: 'resume' | 'reopen') =>
    act.mutate({ stage, input: { action } }, { onError: (err) => toast.error(err.message) });

  const open = wo.state !== 'completed' && wo.state !== 'cancelled';
  const current = open ? wo.stages.find((s) => s.id === wo.current?.stageId) : undefined;
  // Only the last finished stage can be reopened, and only while the next one is untouched.
  const lastDone = wo.state === 'cancelled' ? undefined : wo.stages[wo.stagesDone - 1];
  const canReopen = canRecord && lastDone && (!current || current.status === 'pending');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="mr-auto min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            {wo.woNo} <StateBadge state={wo.state} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {wo.partName} · {wo.customerCode}
          </p>
        </div>
        {open || wo.materialIssues.length ? (
          <PermissionGuard allOf={['stock.record']}>
            {wo.materialIssues.length ? (
              <Button variant="outline" onClick={() => setMaterial('return')}>
                <PackagePlus aria-hidden="true" /> Return material
              </Button>
            ) : null}
            {open ? (
              <Button variant="outline" onClick={() => setMaterial('issue')}>
                <PackageMinus aria-hidden="true" /> Issue material
              </Button>
            ) : null}
          </PermissionGuard>
        ) : null}
        {open ? (
          <>
            <PermissionGuard allOf={['planning.delete']}>
              <Button variant="outline" onClick={() => setDialog('cancel')}>
                <Ban aria-hidden="true" /> Cancel work order
              </Button>
            </PermissionGuard>
            <PermissionGuard allOf={['planning.edit']}>
              <Button variant="outline" onClick={() => setDialog('details')}>
                <Pencil aria-hidden="true" /> Edit details
              </Button>
            </PermissionGuard>
          </>
        ) : null}
        <Button variant="outline" onClick={() => window.print()}>
          <Printer aria-hidden="true" /> Print route card
        </Button>
        <OrderChat type="work_order" id={wo.id} />
      </div>
      <RouteCardPrint wo={wo} />

      {material ? <MaterialIssueForm kind={material} woNo={wo.woNo} onClose={() => setMaterial(null)} /> : null}
      {current && wo.current ? (
        <section
          aria-label="Current stage"
          className={cn(
            'flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-l-4 border-border bg-card px-4 py-3 shadow-panel',
            wo.state === 'stuck'
              ? 'border-l-destructive'
              : wo.state === 'on_hold'
                ? 'border-l-warning'
                : 'border-l-primary',
          )}
        >
          <div className="mr-auto min-w-0">
            <p
              className={cn(
                'font-heading text-lg font-semibold',
                wo.state === 'stuck' && 'text-destructive',
                wo.state === 'on_hold' && 'text-warning',
              )}
            >
              {wo.state === 'stuck'
                ? `Stuck at ${current.name} for ${plural(wo.current.days, 'day')}`
                : wo.state === 'on_hold'
                  ? `${current.name} on hold: ${HOLD_REASONS[current.holdReason ?? 'other']}`
                  : `${wo.state === 'running' ? 'Running at' : 'Waiting for'} ${current.name}`}
            </p>
            <p className="text-sm text-muted-foreground">
              In this stage since {formatDay(wo.current.since)} (limit {plural(wo.current.allowedDays, 'day')}) ·{' '}
              {formatNumber(wo.current.qty)} pcs
              {whereabouts(wo.current) ? ` · ${whereabouts(wo.current)}` : ''}
              {current.heldOn ? ` · held since ${formatDay(current.heldOn)}` : ''}
              {current.holdNote ? ` · ${current.holdNote}` : ''}
            </p>
          </div>
          {canRecord ? (
            <div className="flex flex-wrap gap-2">
              {current.status === 'on_hold' ? (
                <Button onClick={() => quickAct(current, 'resume')} loading={act.isPending}>
                  <Play aria-hidden="true" /> Resume
                </Button>
              ) : (
                <>
                  <Button variant="outline" onClick={() => setDialog('hold')}>
                    <Pause aria-hidden="true" /> Hold
                  </Button>
                  {current.status === 'pending' ? (
                    <Button variant="outline" onClick={() => setDialog('start')}>
                      <Play aria-hidden="true" /> Start
                    </Button>
                  ) : null}
                  <Button onClick={() => setDialog('complete')}>
                    <Check aria-hidden="true" /> Complete
                  </Button>
                </>
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      <RouteStepper wo={wo} />

      <Card className="overflow-hidden">
        <CardHeader className="flex-row items-center justify-between border-b border-border py-2">
          <CardTitle>Process details</CardTitle>
          {canReopen ? (
            <Button variant="ghost" size="sm" onClick={() => quickAct(lastDone, 'reopen')} loading={act.isPending}>
              <RotateCcw aria-hidden="true" /> Reopen {lastDone.name}
            </Button>
          ) : null}
        </CardHeader>
        <ProcessTable
          stages={wo.stages}
          currentId={current?.id}
          onEdit={canRecord && current?.startedOn ? () => setDialog('edit') : undefined}
        />
      </Card>

      <WorkOrderJobCards wo={wo} canIssue={open} />

      <div className="grid gap-3 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="border-b border-border py-2">
            <CardTitle>Work order details</CardTitle>
          </CardHeader>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 md:grid-cols-4">
            <Info label="Order qty">{formatNumber(wo.orderQty)}</Info>
            <Info label="Job qty">{formatNumber(wo.jobQty)}</Info>
            <Info label="Delivery date">
              <span className={wo.isOverdue ? 'text-destructive' : undefined}>
                {formatDay(wo.deliveryDate)}
                {wo.isOverdue ? ' (overdue)' : ''}
              </span>
            </Info>
            <Info label="Route card date">{formatDay(wo.cardDate)}</Info>
            <Info label="Sales order">
              {wo.salesOrder && canOpenSales ? (
                <Link to={`/sales-orders/${wo.salesOrder.id}`} className="text-primary hover:underline">
                  {wo.salesOrder.orderNo}
                </Link>
              ) : (
                wo.salesOrder?.orderNo
              )}
            </Info>
            <Info label="PO No.">{wo.poNo}</Info>
            <Info label="PO date">{formatDay(wo.poDate)}</Info>
            <Info label="Category">{wo.category.charAt(0).toUpperCase() + wo.category.slice(1)}</Info>
            <Info label="Part code">{wo.partCode}</Info>
            <Info label="Customer part code">{wo.customerPartCode}</Info>
            <Info label="Drawing No.">{wo.drawingNo}</Info>
            <Info label="Drawing rev.">{wo.drawingRev}</Info>
            <Info label="Metal">{wo.metal}</Info>
            <Info label="FM size">{wo.rmSize}</Info>
            <Info label="Raw weight">{wo.rawWeight === null ? null : `${wo.rawWeight} kg`}</Info>
            <Info label="Required weight">
              {wo.rawWeight === null ? null : `${(wo.rawWeight * wo.orderQty).toFixed(3)} kg`}
            </Info>
            <Info label="Finish weight">{wo.finishWeight === null ? null : `${wo.finishWeight} kg`}</Info>
            <Info label="Material issued">{wo.materialDescription}</Info>
            {wo.batchNo ? <Info label="Batch No.">{wo.batchNo}</Info> : null}
            <Info label="Heat No.">{wo.heatNo}</Info>
            <Info label="Issued weight">{wo.issuedKg === null ? null : `${wo.issuedKg} kg`}</Info>
            <Info label="Issued nos">{wo.issuedNos === null ? null : formatNumber(wo.issuedNos)}</Info>
            <Info label="Issue slips">
              {wo.materialIssues.length ? (
                <span className="flex flex-wrap gap-x-3">
                  {wo.materialIssues.map((m) => (
                    <span key={m.id}>
                      {canOpenStock ? (
                        <Link to={`/material-issues/${m.id}`} className="text-primary hover:underline">
                          {m.issueNo}
                        </Link>
                      ) : (
                        m.issueNo
                      )}
                      {m.kind === 'return' ? ' (return)' : ''}
                    </span>
                  ))}
                </span>
              ) : null}
            </Info>
            <Info label="Marking details">
              {wo.marking ? <span className="whitespace-pre-line">{wo.marking}</span> : null}
            </Info>
            <div className="col-span-full">
              <Info label="Remarks">{wo.remarks}</Info>
            </div>
          </dl>
        </Card>
        <Card>
          <CardHeader className="border-b border-border py-2">
            <CardTitle>History</CardTitle>
          </CardHeader>
          {wo.history.length ? (
            <ol className="max-h-72 divide-y divide-border overflow-y-auto">
              {wo.history.map((h) => (
                <li key={h.id} className="px-4 py-2">
                  <p className="text-sm font-medium">{activitySummary(h.action, h.metadata, false)}</p>
                  {typeof h.metadata?.reason === 'string' ? (
                    <p className="text-xs">
                      {HOLD_REASONS[h.metadata.reason as HoldReason]}
                      {typeof h.metadata.note === 'string' ? `: ${h.metadata.note}` : ''}
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {h.actorName ?? 'System'} · {formatDateTime(h.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="p-4 text-sm text-muted-foreground">No changes recorded in the system yet.</p>
          )}
        </Card>
      </div>

      {current && (dialog === 'start' || dialog === 'edit' || dialog === 'complete' || dialog === 'hold') ? (
        <StageActionDialog
          workOrder={wo}
          stage={current}
          action={dialog}
          onSubmit={(input) => act.mutateAsync({ stage: current, input })}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'details' ? <WorkOrderFormDialog workOrder={wo} onClose={() => setDialog(null)} /> : null}
      <ConfirmDialog
        open={dialog === 'cancel'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Cancel ${wo.woNo}?`}
        description="It will leave the planning board and no more progress can be recorded. This cannot be undone. The record stays in the register."
        confirmLabel="Cancel this work order"
        tone="destructive"
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
      />
    </div>
  );
}

function RouteStepper({ wo }: { wo: WorkOrderDetail }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card px-4 py-3 shadow-panel">
      <ol className="flex min-w-max" aria-label="Route">
        {wo.stages.map((s, i) => {
          const isCurrent = s.id === wo.current?.stageId && wo.state !== 'cancelled';
          const tone =
            wo.state === 'stuck'
              ? 'border-destructive bg-destructive text-destructive-foreground'
              : wo.state === 'on_hold'
                ? 'border-warning bg-warning text-white dark:text-slate-900'
                : 'border-primary bg-primary text-primary-foreground';
          return (
            <li key={s.id} aria-current={isCurrent ? 'step' : undefined} className="relative w-28 flex-1 text-center">
              {i > 0 ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute right-1/2 top-3 h-0.5 w-full',
                    i <= wo.stagesDone ? 'bg-primary/50' : 'bg-border',
                  )}
                />
              ) : null}
              <span
                className={cn(
                  'relative z-10 mx-auto flex size-6 items-center justify-center rounded-full border-2 text-xs font-semibold tabular-nums',
                  isCurrent
                    ? tone
                    : s.status === 'done'
                      ? 'border-primary/50 bg-accent text-accent-foreground'
                      : 'border-border bg-card text-muted-foreground',
                )}
              >
                {s.status === 'done' ? <Check className="size-3.5" aria-label="Done" /> : i + 1}
              </span>
              <span className={cn('mt-1 block text-xs', isCurrent ? 'font-semibold' : 'text-muted-foreground')}>
                {s.name}
              </span>
              <span className="block text-xs tabular-nums text-muted-foreground">
                {s.completedOn
                  ? formatDay(s.completedOn)
                  : isCurrent && wo.current
                    ? plural(wo.current.days, 'day')
                    : ''}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const HEADINGS: Array<[label: string, numeric?: boolean]> = [
  ['Operation'],
  ['Machine'],
  ['Operator'],
  ['Start'],
  ['End'],
  ['Cycle (s)', true],
  ['Rec’d', true],
  ['Rej', true],
  ['Good', true],
  ['Time (min)', true],
  ['Eff. %', true],
  ['Note'],
];

/** The Process Details grid of the paper route card. */
function ProcessTable({
  stages,
  currentId,
  onEdit,
}: {
  stages: WorkOrderStage[];
  currentId?: string;
  /** Corrects the entry of the current stage. Left out when there is nothing to correct. */
  onEdit?: () => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1000px] text-left text-sm">
        <caption className="sr-only">Process details by operation</caption>
        <thead className="border-b border-border bg-muted/70 text-xs text-muted-foreground">
          <tr>
            {HEADINGS.map(([label, numeric]) => (
              <th
                key={label}
                scope="col"
                className={cn('whitespace-nowrap px-3 py-2 font-semibold', numeric && 'text-right')}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {stages.map((s) => {
            const good = s.receivedQty === null ? null : s.receivedQty - (s.rejectedQty ?? 0);
            const cells: ReactNode[] = [
              s.vendorName ?? s.machineNo,
              s.operatorName,
              s.startedOn && formatDay(s.startedOn),
              s.completedOn && formatDay(s.completedOn),
              s.cycleTimeSec,
              s.receivedQty,
              s.rejectedQty,
              good,
              s.totalTimeMin,
              s.efficiency?.toFixed(2),
              s.note,
            ];
            return (
              <tr key={s.id} className={s.id === currentId ? 'bg-accent' : undefined}>
                <th scope="row" className="whitespace-nowrap px-3 py-1.5 font-semibold">
                  {s.name}
                  {onEdit && s.id === currentId ? (
                    <Button variant="outline" size="sm" className="ml-2" onClick={onEdit} aria-label={`Edit ${s.name}`}>
                      <Pencil aria-hidden="true" /> Edit
                    </Button>
                  ) : null}
                </th>
                {cells.map((c, i) => (
                  <td
                    key={HEADINGS[i + 1]![0]}
                    className={cn(
                      'px-3 py-1.5 tabular-nums',
                      i < cells.length - 1 && 'whitespace-nowrap',
                      HEADINGS[i + 1]![1] && 'text-right',
                      i === 6 && Number(c) > 0 && 'font-semibold text-destructive',
                    )}
                  >
                    {c ?? <span className="text-muted-foreground/50">–</span>}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm font-medium">{children || '—'}</dd>
    </div>
  );
}
