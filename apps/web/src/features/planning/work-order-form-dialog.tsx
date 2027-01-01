import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_ROUTE,
  MAX_ROUTE_STAGES,
  PART_CATEGORIES,
  STAGE_TYPES,
  STAGE_TYPE_LABELS,
  nameRoute,
  workOrderCreateSchema,
  workOrderUpdateSchema,
  type StageType,
  type WorkOrderCreateInput,
  type WorkOrderDetail,
  type WorkOrderStage,
  type WorkOrderUpdateInput,
} from '@akshar/shared';
import { FormDialog } from '../../components/common/form-dialog';
import { ItemPicker } from '../../components/common/item-picker';
import { FormField } from '../../components/common/form-field';
import { Button } from '../../components/ui/button';
import { Input, Select, Textarea } from '../../components/ui/input';
import { ApiError, applyFieldIssues } from '../../lib/api';
import { shopToday } from '../../lib/format';
import { cn } from '../../lib/utils';
import { planningService } from '../../services/planning.service';

type Header = Omit<WorkOrderCreateInput, 'route'>;
const ISSUED = 'Issued material (if not issued from stock)';
type FieldName = Exclude<keyof Header, 'salesOrderLineId'>;
type NewStage = WorkOrderUpdateInput['newStages'][number];
type FormValues = Record<FieldName, string> & {
  route: StageType[];
  newStages: NewStage[];
  salesOrderLineId?: string;
};

interface Field {
  name: FieldName;
  label: string;
  type?: 'date' | 'number' | 'category';
  step?: string;
  required?: boolean;
  wide?: boolean;
}

const SECTIONS: Array<{ title: string; fields: Field[] }> = [
  {
    title: 'Order',
    fields: [
      { name: 'woNo', label: 'WO No.', required: true },
      { name: 'customerCode', label: 'Customer code', required: true },
      { name: 'poNo', label: 'PO No.' },
      { name: 'poDate', label: 'PO date', type: 'date' },
      { name: 'cardDate', label: 'Route card date', type: 'date', required: true },
      { name: 'deliveryDate', label: 'Delivery date', type: 'date' },
      { name: 'orderQty', label: 'Order qty', type: 'number', required: true },
      { name: 'jobQty', label: 'Job qty', type: 'number', required: true },
    ],
  },
  {
    title: 'Part',
    fields: [
      { name: 'partName', label: 'Part name', required: true, wide: true },
      { name: 'category', label: 'Category', type: 'category', required: true },
      { name: 'partCode', label: 'Part code' },
      { name: 'customerPartCode', label: 'Customer part code' },
      { name: 'drawingNo', label: 'Drawing No.', wide: true },
      { name: 'drawingRev', label: 'Drawing rev.' },
      { name: 'metal', label: 'Metal', required: true },
      { name: 'rmSize', label: 'FM size', wide: true },
      { name: 'rawWeight', label: 'Raw weight (kg/pc)', type: 'number', step: '0.001' },
      { name: 'finishWeight', label: 'Finish weight (kg/pc)', type: 'number', step: '0.001' },
    ],
  },
  {
    title: ISSUED,
    fields: [
      { name: 'materialDescription', label: 'Material description', wide: true },
      { name: 'heatNo', label: 'Heat No.' },
      { name: 'issuedKg', label: 'Issued (kg)', type: 'number', step: '0.001' },
      { name: 'issuedNos', label: 'Issued (nos)', type: 'number' },
    ],
  },
];
/** `batchNo` has no box any more. It is still sent, so that editing an older card keeps its number. */
const FIELD_NAMES = [
  ...SECTIONS.flatMap((s) => s.fields.map((f) => f.name)),
  'batchNo' as const,
  'marking' as const,
  'remarks' as const,
];

/** Raises a work order, optionally for an item on a sales order, or edits the header of an existing one. */
export function WorkOrderFormDialog({
  workOrder,
  fromSalesLine,
  onClose,
}: {
  workOrder?: WorkOrderDetail;
  fromSalesLine?: { salesOrderLineId: string; values: Partial<Record<FieldName, string | number | null>> };
  onClose: () => void;
}) {
  const initial = workOrder ?? { category: 'other', cardDate: shopToday(), ...fromSalesLine?.values };
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, setError, setValue, watch, formState } = useForm<FormValues>({
    resolver: zodResolver(workOrder ? workOrderUpdateSchema : workOrderCreateSchema) as never,
    defaultValues: {
      ...(Object.fromEntries(FIELD_NAMES.map((n) => [n, String((initial as Partial<Header>)[n] ?? '')])) as Record<
        FieldName,
        string
      >),
      ...(fromSalesLine ? { salesOrderLineId: fromSalesLine.salesOrderLineId } : {}),
      route: [...DEFAULT_ROUTE],
      newStages: [],
    },
  });
  // Once material has been issued from stock, the issue slips fill in this part of the card.
  const sections = workOrder?.materialIssues.length ? SECTIONS.filter((s) => s.title !== ISSUED) : SECTIONS;
  const route = watch('route');
  const setRoute = (next: StageType[]) => setValue('route', next, { shouldValidate: formState.isSubmitted });

  const save = useMutation({
    mutationFn: (values: WorkOrderCreateInput & WorkOrderUpdateInput) =>
      workOrder ? planningService.update(workOrder.id, values) : planningService.create(values),
    onSuccess: ({ data }) => {
      toast.success(workOrder ? 'Work order updated' : `Work order ${data.woNo} raised`);
      void queryClient.invalidateQueries();
      onClose();
      if (!workOrder) navigate(`/work-orders/${data.id}`);
    },
    onError: (err: Error) => {
      if (err instanceof ApiError) applyFieldIssues(err.details, setError as never);
      setFormError(err.message);
    },
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    setFormError(null);
    // The resolver returns the schema's parsed output, so numbers and blanks are already converted.
    void handleSubmit((values) => save.mutate(values as unknown as WorkOrderCreateInput & WorkOrderUpdateInput))(event);
  };

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={workOrder ? `Edit ${workOrder.woNo}` : 'New work order'}
      description={
        workOrder
          ? 'A process that was missed can be added under Route.'
          : 'The same details as the Process Route Card (F/PRD/04).'
      }
      submitLabel={workOrder ? 'Save changes' : 'Raise work order'}
      isSubmitting={save.isPending}
      onSubmit={onSubmit}
      formError={formError}
      size="xl"
    >
      <div className="space-y-5">
        <ItemPicker
          group="product"
          onPick={(i) => {
            const values = {
              partName: i.name,
              category: i.type,
              partCode: i.code,
              metal: i.metal,
              rmSize: i.size,
              rawWeight: i.rawWeight,
              finishWeight: i.finishWeight,
              drawingNo: i.drawingNo,
              drawingRev: i.drawingRev,
            };
            for (const [name, value] of Object.entries(values)) {
              setValue(name as FieldName, String(value ?? ''), { shouldDirty: true });
            }
          }}
        />
        {sections.map((section) => (
          <fieldset key={section.title}>
            <legend className="mb-2 font-heading text-sm font-semibold text-primary">{section.title}</legend>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {section.fields.map((f) => (
                <FormField
                  key={f.name}
                  label={f.label}
                  required={f.required}
                  error={formState.errors[f.name]?.message}
                  className={f.wide ? 'col-span-2' : undefined}
                >
                  {f.type === 'category' ? (
                    <Select {...register(f.name)}>
                      {PART_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c.charAt(0).toUpperCase() + c.slice(1)}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Input
                      type={f.type ?? 'text'}
                      step={f.step}
                      min={f.type === 'number' ? 0 : undefined}
                      autoComplete="off"
                      {...register(f.name)}
                    />
                  )}
                </FormField>
              ))}
            </div>
          </fieldset>
        ))}
        {workOrder ? (
          <AddStages
            stages={workOrder.stages}
            onChange={(next) => setValue('newStages', next, { shouldDirty: true })}
            error={formState.errors.newStages?.message}
          />
        ) : (
          <RouteBuilder route={route} onChange={setRoute} error={formState.errors.route?.message} />
        )}
        <FormField
          label="Marking details"
          hint="Printed in the marking box of the route card. Left blank, the box prints empty."
          error={formState.errors.marking?.message}
        >
          <Textarea className="min-h-14" {...register('marking')} />
        </FormField>
        <FormField label="Remarks" error={formState.errors.remarks?.message}>
          <Textarea className="min-h-14" {...register('remarks')} />
        </FormField>
      </div>
    </FormDialog>
  );
}

/** Adds operations that were missed to a card in use. What is finished or under way cannot move. */
function AddStages({
  stages,
  onChange,
  error,
}: {
  stages: WorkOrderStage[];
  onChange: (added: NewStage[]) => void;
  error?: string;
}) {
  const [plan, setPlan] = useState<Array<{ key: string; type: StageType; saved?: WorkOrderStage }>>(() =>
    stages.map((s) => ({ key: s.id, type: s.type, saved: s })),
  );
  const nextKey = useRef(0);
  const firstOpen = stages.findIndex((s) => s.status !== 'done' && !s.startedOn);
  // Later stages wait for this one, so everything from here on is still to come.
  const from = firstOpen < 0 ? stages.length : firstOpen;
  const change = (next: typeof plan) => {
    setPlan(next);
    onChange(
      next.flatMap((s, i) =>
        s.saved ? [] : [{ type: s.type as NewStage['type'], before: next.slice(i).find((n) => n.saved)!.saved!.id }],
      ),
    );
  };
  const move = (i: number, to: number) => {
    const next = [...plan];
    next.splice(to, 0, next.splice(i, 1)[0]!);
    change(next);
  };
  const add = (type: StageType) => {
    // After the last of its kind, or before inspection and dispatch, but never ahead of finished work.
    const last = plan.map((s) => s.type).lastIndexOf(type);
    const tail = plan.findIndex((s) => s.type === 'inspection' || s.type === 'dispatch');
    const at = Math.max(from, last >= 0 ? last + 1 : tail);
    change([...plan.slice(0, at), { key: `new-${nextKey.current++}`, type }, ...plan.slice(at)]);
  };
  const full = plan.length >= MAX_ROUTE_STAGES;
  return (
    <fieldset>
      <legend className="mb-2 font-heading text-sm font-semibold text-primary">Route</legend>
      <ol className="flex flex-wrap gap-1.5">
        {plan.map((s, i) => {
          const label = s.saved?.name ?? STAGE_TYPE_LABELS[s.type];
          return (
            <li
              key={s.key}
              className={cn(
                'flex items-center gap-1 rounded-lg border py-1 pl-2 pr-2 text-xs font-medium',
                s.saved ? 'border-input bg-card' : 'border-primary bg-accent pr-1 text-accent-foreground',
              )}
            >
              <span className="tabular-nums text-muted-foreground">{i + 1}</span> {label}
              {s.saved?.status === 'done' ? <Check className="size-3 text-primary" aria-label="Done" /> : null}
              {s.saved ? null : (
                <span className="flex">
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    disabled={i <= from}
                    onClick={() => move(i, i - 1)}
                    aria-label={`Move new ${label} earlier`}
                  >
                    <ArrowLeft className="size-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    disabled={i >= plan.length - 2}
                    onClick={() => move(i, i + 1)}
                    aria-label={`Move new ${label} later`}
                  >
                    <ArrowRight className="size-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    onClick={() => change(plan.filter((p) => p !== s))}
                    aria-label={`Remove new ${label}`}
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {firstOpen < 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">The last process has started, so none can be added.</p>
      ) : (
        <AddButtons disabled={full} onAdd={add} />
      )}
      {error ? (
        <p role="alert" className="mt-1 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

const ICON_BUTTON = 'rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30';

function AddButtons({ disabled, onAdd }: { disabled: boolean; onAdd: (type: StageType) => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted-foreground">Add:</span>
      {STAGE_TYPES.filter((t) => t !== 'dispatch').map((t) => (
        <Button key={t} variant="outline" size="sm" type="button" disabled={disabled} onClick={() => onAdd(t)}>
          {STAGE_TYPE_LABELS[t]}
        </Button>
      ))}
    </div>
  );
}

function RouteBuilder({
  route,
  onChange,
  error,
}: {
  route: StageType[];
  onChange: (r: StageType[]) => void;
  error?: string;
}) {
  const named = nameRoute(route);
  const move = (from: number, to: number) => {
    const next = [...route];
    next.splice(to, 0, next.splice(from, 1)[0]!);
    onChange(next);
  };
  const add = (type: StageType) => {
    // New operations go after the last of their kind, or before inspection and dispatch.
    const last = route.lastIndexOf(type);
    const tail = route.findIndex((t) => t === 'inspection' || t === 'dispatch');
    const at = last >= 0 ? last + 1 : tail >= 0 ? tail : route.length;
    onChange([...route.slice(0, at), type, ...route.slice(at)]);
  };
  return (
    <fieldset>
      <legend className="mb-2 font-heading text-sm font-semibold text-primary">Route</legend>
      <ol className="flex flex-wrap gap-1.5">
        {named.map((s, i) => {
          const fixed = s.type === 'dispatch';
          return (
            <li
              key={`${s.name}-${i}`}
              className="flex items-center gap-1 rounded-lg border border-input bg-card py-1 pl-2 pr-1 text-xs font-medium"
            >
              <span className="tabular-nums text-muted-foreground">{i + 1}</span> {s.name}
              {fixed ? null : (
                <span className="flex">
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    disabled={i === 0}
                    onClick={() => move(i, i - 1)}
                    aria-label={`Move ${s.name} earlier`}
                  >
                    <ArrowLeft className="size-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    disabled={i >= route.length - 2}
                    onClick={() => move(i, i + 1)}
                    aria-label={`Move ${s.name} later`}
                  >
                    <ArrowRight className="size-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    onClick={() => onChange(route.filter((_, n) => n !== i))}
                    aria-label={`Remove ${s.name}`}
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <AddButtons disabled={route.length >= MAX_ROUTE_STAGES} onAdd={add} />
      {error ? (
        <p role="alert" className="mt-1 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
