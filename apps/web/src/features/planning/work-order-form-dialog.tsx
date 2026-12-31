import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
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
} from '@akshar/shared';
import { FormDialog } from '../../components/common/form-dialog';
import { ItemPicker } from '../../components/common/item-picker';
import { FormField } from '../../components/common/form-field';
import { Button } from '../../components/ui/button';
import { Input, Select, Textarea } from '../../components/ui/input';
import { ApiError, applyFieldIssues } from '../../lib/api';
import { shopToday } from '../../lib/format';
import { planningService } from '../../services/planning.service';

type Header = Omit<WorkOrderCreateInput, 'route'>;
const ISSUED = 'Issued material (if not issued from stock)';
type FieldName = Exclude<keyof Header, 'salesOrderLineId'>;
type FormValues = Record<FieldName, string> & { route: StageType[]; salesOrderLineId?: string };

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
const FIELD_NAMES = [...SECTIONS.flatMap((s) => s.fields.map((f) => f.name)), 'batchNo' as const, 'remarks' as const];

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
    },
  });
  // Once material has been issued from stock, the issue slips fill in this part of the card.
  const sections = workOrder?.materialIssues.length ? SECTIONS.filter((s) => s.title !== ISSUED) : SECTIONS;
  const route = watch('route');
  const setRoute = (next: StageType[]) => setValue('route', next, { shouldValidate: formState.isSubmitted });

  const save = useMutation({
    mutationFn: (values: WorkOrderCreateInput) =>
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
    void handleSubmit((values) => save.mutate(values as unknown as WorkOrderCreateInput))(event);
  };

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={workOrder ? `Edit ${workOrder.woNo}` : 'New work order'}
      description={
        workOrder
          ? 'The route cannot be changed after the card is raised.'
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
        {workOrder ? null : <RouteBuilder route={route} onChange={setRoute} error={formState.errors.route?.message} />}
        <FormField label="Remarks" error={formState.errors.remarks?.message}>
          <Textarea className="min-h-14" {...register('remarks')} />
        </FormField>
      </div>
    </FormDialog>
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
  const icon = 'rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30';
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
                    className={icon}
                    disabled={i === 0}
                    onClick={() => move(i, i - 1)}
                    aria-label={`Move ${s.name} earlier`}
                  >
                    <ArrowLeft className="size-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={icon}
                    disabled={i >= route.length - 2}
                    onClick={() => move(i, i + 1)}
                    aria-label={`Move ${s.name} later`}
                  >
                    <ArrowRight className="size-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={icon}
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
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground">Add:</span>
        {STAGE_TYPES.filter((t) => t !== 'dispatch').map((t) => (
          <Button
            key={t}
            variant="outline"
            size="sm"
            type="button"
            disabled={route.length >= MAX_ROUTE_STAGES}
            onClick={() => add(t)}
          >
            {STAGE_TYPE_LABELS[t]}
          </Button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
