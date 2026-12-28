import { useEffect } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { jobCardSchema, type JobCardDetail, type JobCardInput } from '@akshar/shared';
import { FieldGrid, RecordDialog, type FieldDef } from '../../components/common/record-dialog';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { formatNumber, shopToday } from '../../lib/format';
import { productionService } from '../../services/erp.service';
import { PROCESS_LABELS, PRODUCTION_OPTIONS } from './production-log-page';

const BLANK = {
  stageId: '',
  issuedOn: '',
  machineId: '',
  operatorName: '',
  setup: '',
  qty: '',
  cycleTimeSec: '',
  instructions: '',
};

/** Issues a job card, or changes one. Opened from a work order, that work order is fixed. */
export function JobCardForm({
  card,
  woNo = '',
  onClose,
}: {
  card?: JobCardDetail;
  woNo?: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  return (
    <RecordDialog<JobCardInput>
      schema={jobCardSchema}
      defaults={card ?? { ...BLANK, issuedOn: shopToday(), woNo }}
      title={card ? `Edit ${card.cardNo}` : 'New job card'}
      description={
        card
          ? `${card.woNo} · ${card.stageName} · ${card.partName}`
          : 'Gives one operation of a work order to a machine and operator.'
      }
      submitLabel={card ? 'Save changes' : 'Issue job card'}
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        const { data } = await productionService.saveJobCard(card?.id ?? null, input);
        toast.success(card ? `${data.cardNo} saved` : `${data.cardNo} issued`);
        if (!card) navigate(`/job-cards/${data.id}`);
      }}
    >
      {(form) => <JobCardFields form={form} card={card} fixedJob={woNo !== ''} />}
    </RecordDialog>
  );
}

function JobCardFields({
  form,
  card,
  fixedJob,
}: {
  form: UseFormReturn<FieldValues>;
  card?: JobCardDetail;
  fixedJob: boolean;
}) {
  const options = useQuery(PRODUCTION_OPTIONS);
  const text = (name: string) => String(form.watch(name) ?? '').trim();
  const woNo = useDebouncedValue(text('woNo'), 300).toUpperCase();
  const job = useQuery({
    queryKey: ['production', 'job-cards', 'job', woNo],
    queryFn: () => productionService.jobCardJob(woNo),
    enabled: !card && woNo !== '',
    retry: false,
  });
  const j = job.data;
  const stage = j?.stages.find((s) => s.id === text('stageId'));
  const setup = text('setup').toLowerCase();
  const onCards = stage?.cards.find((c) => (c.setup ?? '').toLowerCase() === setup)?.qty ?? 0;
  const left = j && stage ? Math.max(0, j.jobQty - onCards) : null;

  // An operation chosen for one work order means nothing on another.
  const { setValue, getValues } = form;
  useEffect(() => {
    if (j && !j.stages.some((s) => s.id === getValues('stageId'))) setValue('stageId', j.stages[0]?.id ?? '');
  }, [j, getValues, setValue]);
  // The pieces still to be given out are offered until someone types another quantity.
  const typedQty = Boolean(form.formState.dirtyFields.qty);
  useEffect(() => {
    if (left !== null && !typedQty) setValue('qty', left ? String(left) : '');
  }, [left, typedQty, setValue]);

  const process = card?.stageType ?? stage?.type;
  const machines = (options.data?.machines ?? [])
    .filter((m) => m.isActive || m.id === card?.machineId)
    .sort((a, b) => Number(b.process === process) - Number(a.process === process));
  const fields: FieldDef[] = [
    ...(card
      ? []
      : ([
          ...(fixedJob
            ? []
            : [
                {
                  name: 'woNo',
                  label: 'Work order',
                  required: true,
                  wide: true,
                  suggestions: options.data?.workOrders.map((w) => ({
                    value: w.woNo,
                    label: `${w.partName}, ${w.metal}`,
                  })),
                },
              ]),
          {
            name: 'stageId',
            label: 'Operation',
            type: 'select',
            required: true,
            wide: true,
            placeholder: j ? (j.stages.length ? 'Choose' : 'No machine operation left') : 'Enter the work order first',
            options: j?.stages.map((s) => ({ value: s.id, label: s.name })) ?? [],
          },
        ] as FieldDef[])),
    {
      name: 'machineId',
      label: 'Machine',
      type: 'select',
      required: true,
      placeholder: 'Choose',
      options: machines.map((m) => ({ value: m.id, label: `${m.code} · ${PROCESS_LABELS[m.process]}` })),
    },
    {
      name: 'operatorName',
      label: 'Operator',
      suggestions: (options.data?.operators ?? []).map((value) => ({ value })),
    },
    { name: 'setup', label: 'Setup' },
    { name: 'issuedOn', label: 'Issue date', type: 'date', required: true },
    { name: 'qty', label: 'Quantity', type: 'number', required: true },
    { name: 'cycleTimeSec', label: 'Cycle time (sec)', type: 'number', required: true },
    { name: 'instructions', label: 'Instructions for the operator', type: 'textarea' },
  ];
  return (
    <div className="space-y-3">
      <FieldGrid fields={fields} form={form} />
      {!card && woNo && (j || job.isError) ? (
        <p role="status" className="rounded-md border border-border bg-muted/60 px-3 py-2 text-sm">
          {j ? (
            <>
              <span className="font-semibold">
                {j.partName} · {j.metal} · job of {formatNumber(j.jobQty)}
              </span>
              .{' '}
              {stage
                ? `${formatNumber(onCards)} already on job cards for ${stage.name}${setup ? ` setup ${text('setup')}` : ''}, ${formatNumber(left ?? 0)} left.`
                : j.stages.length
                  ? ''
                  : 'Every machine operation of this job is complete.'}
            </>
          ) : (
            job.error?.message
          )}
        </p>
      ) : null}
    </div>
  );
}
