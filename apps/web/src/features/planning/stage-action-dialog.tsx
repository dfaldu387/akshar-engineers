import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  HOLD_REASONS,
  REJECTION_REASONS,
  REJECTION_REASON_LABELS,
  defaultRejectionReason,
  stageActionSchema,
  type RejectionReason,
  type StageActionInput,
  type WorkOrderDetail,
  type WorkOrderStage,
} from '@akshar/shared';
import { FormDialog } from '../../components/common/form-dialog';
import { FormField } from '../../components/common/form-field';
import { Input, Select, Textarea } from '../../components/ui/input';
import { ApiError, applyFieldIssues } from '../../lib/api';
import { shopToday } from '../../lib/format';

export type FormAction = 'start' | 'complete' | 'hold';

type FieldName =
  | 'startedOn'
  | 'completedOn'
  | 'machineNo'
  | 'operatorName'
  | 'vendorName'
  | 'cycleTimeSec'
  | 'receivedQty'
  | 'rejectedQty'
  | 'totalTimeMin'
  | 'weightAfter'
  | 'reportNo'
  | 'note'
  | 'reason';
type FormValues = { action: FormAction } & Record<FieldName, string> & {
    rejections?: Partial<Record<RejectionReason, string>>;
  };

const TITLES: Record<FormAction, string> = { start: 'Start', complete: 'Complete', hold: 'Put on hold:' };

/** Records the start, completion or hold of the current stage. */
export function StageActionDialog({
  workOrder,
  stage,
  action,
  onSubmit,
  onClose,
}: {
  workOrder: WorkOrderDetail;
  stage: WorkOrderStage;
  action: FormAction;
  /** Rejects with an ApiError when the server refuses the entry. */
  onSubmit: (input: StageActionInput) => Promise<unknown>;
  onClose: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const good = workOrder.current?.qty ?? workOrder.jobQty;
  const text = (v: string | number | null) => String(v ?? '');
  const { register, handleSubmit, setError, watch, formState } = useForm<FormValues>({
    resolver: zodResolver(stageActionSchema) as never,
    defaultValues: {
      action,
      startedOn: stage.startedOn ?? shopToday(),
      completedOn: shopToday(),
      machineNo: text(stage.machineNo),
      operatorName: text(stage.operatorName),
      vendorName: text(stage.vendorName),
      cycleTimeSec: text(stage.cycleTimeSec),
      receivedQty: text(stage.receivedQty ?? good),
      rejectedQty: text(stage.rejectedQty ?? 0),
      totalTimeMin: text(stage.totalTimeMin),
      weightAfter: text(stage.weightAfter),
      reportNo: text(stage.reportNo),
      note: action === 'hold' ? '' : text(stage.note),
      reason: '',
    },
  });
  const errors = formState.errors;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    setFormError(null);
    void handleSubmit(async (values) => {
      try {
        await onSubmit(values as unknown as StageActionInput);
        onClose();
      } catch (err) {
        if (err instanceof ApiError) applyFieldIssues(err.details, setError as never);
        setFormError(err instanceof Error ? err.message : 'Could not save. Please try again.');
      }
    })(event);
  };

  const field = (
    name: FieldName,
    label: string,
    opts: { type?: string; step?: string; required?: boolean; hint?: string } = {},
  ) => (
    <FormField label={label} required={opts.required} hint={opts.hint} error={errors[name]?.message}>
      <Input
        type={opts.type ?? 'text'}
        step={opts.step}
        min={opts.type === 'number' ? 0 : undefined}
        autoComplete="off"
        {...register(name)}
      />
    </FormField>
  );
  const machining = ['cutting', 'turning', 'milling', 'other'].includes(stage.type);
  const [received, rejected] = [Number(watch('receivedQty')), Number(watch('rejectedQty'))];

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`${TITLES[action]} ${stage.name}`}
      description={`${workOrder.woNo} · ${workOrder.partName}`}
      submitLabel={action === 'start' ? 'Start stage' : action === 'complete' ? 'Complete stage' : 'Put on hold'}
      isSubmitting={formState.isSubmitting}
      onSubmit={submit}
      formError={formError}
      size={action === 'complete' ? 'lg' : 'md'}
    >
      {action === 'hold' ? (
        <div className="space-y-3">
          <FormField label="Reason" required error={errors.reason ? 'Choose a reason' : undefined}>
            <Select {...register('reason')}>
              <option value="">Choose a reason</option>
              {Object.entries(HOLD_REASONS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Details" error={errors.note?.message}>
            <Textarea {...register('note')} />
          </FormField>
        </div>
      ) : (
        <div className={action === 'complete' ? 'grid grid-cols-2 gap-3 md:grid-cols-3' : 'grid grid-cols-2 gap-3'}>
          {field('startedOn', stage.type === 'outsource' ? 'Sent on' : 'Started on', { type: 'date', required: true })}
          {action === 'complete'
            ? field('completedOn', stage.type === 'outsource' ? 'Received back on' : 'Completed on', {
                type: 'date',
                required: true,
              })
            : null}
          {stage.type === 'outsource' ? field('vendorName', 'Vendor') : null}
          {machining ? field('machineNo', 'Machine No.') : null}
          {stage.type === 'outsource'
            ? null
            : field('operatorName', stage.type === 'inspection' ? 'Inspected by' : 'Operator')}
          {machining ? field('cycleTimeSec', 'Cycle time (sec)', { type: 'number' }) : null}
          {action === 'complete' ? (
            <>
              {field('receivedQty', 'Received qty', { type: 'number', required: true })}
              {field('rejectedQty', 'Rejected qty', {
                type: 'number',
                required: true,
                hint: received >= rejected ? `${received - rejected} good pieces move on` : undefined,
              })}
              {rejected > 0 ? (
                <fieldset className="col-span-full rounded-lg border border-border p-3">
                  <legend className="px-1 text-xs font-medium">Cause of rejection</legend>
                  <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
                    {REJECTION_REASONS.map((r) => (
                      <label key={r} className="flex flex-col justify-end gap-1 text-xs text-muted-foreground">
                        {REJECTION_REASON_LABELS[r]}
                        <Input type="number" min={0} {...register(`rejections.${r}`, { shouldUnregister: true })} />
                      </label>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Used in the rejection register. Left blank, all {rejected} count as “
                    {REJECTION_REASON_LABELS[defaultRejectionReason(stage.type)]}”.
                  </p>
                </fieldset>
              ) : null}
              {machining ? field('totalTimeMin', 'Total time (min)', { type: 'number' }) : null}
              {machining ? field('weightAfter', 'Weight after (kg)', { type: 'number', step: '0.001' }) : null}
              {field('reportNo', 'Report No.')}
              <div className="col-span-full">{field('note', 'Note')}</div>
            </>
          ) : null}
        </div>
      )}
    </FormDialog>
  );
}
