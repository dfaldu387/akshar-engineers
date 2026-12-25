import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { invoiceSchema, type InvoiceInput, type UnbilledDispatch } from '@akshar/shared';
import { FieldGrid, RecordDialog, errorAt, type FieldDef } from '../../components/common/record-dialog';
import { Input } from '../../components/ui/input';
import { formatDay, formatMoney, formatNumber, shopToday } from '../../lib/format';
import { invoiceService, partyService } from '../../services/erp.service';
import { TotalsPreview } from '../orders/line-items';

type Pick = { dispatchId: string; hsnCode: string };
const pick = (d: UnbilledDispatch): Pick => ({ dispatchId: d.id, hsnCode: d.hsnCode ?? '' });

const FIELDS: FieldDef[] = [
  { name: 'invoiceNo', label: 'Invoice No.', placeholder: 'Automatic', hint: 'Continues from the last one' },
  { name: 'invoiceDate', label: 'Invoice date', type: 'date', required: true },
  { name: 'paymentTerms', label: 'Payment terms' },
  { name: 'transport', label: 'Transport' },
  { name: 'vehicleNo', label: 'Vehicle No.' },
  { name: 'ewayBillNo', label: 'E-way bill No.' },
];

/** Bills dispatches of one customer. `dispatches` are all of that customer's that are not invoiced yet. */
export function InvoiceForm({ dispatches, onClose }: { dispatches: UnbilledDispatch[]; onClose: () => void }) {
  const navigate = useNavigate();
  const first = dispatches[0]!;
  return (
    <RecordDialog<InvoiceInput>
      schema={invoiceSchema}
      defaults={{
        invoiceNo: '',
        invoiceDate: shopToday(),
        customerId: first.customerId,
        shipTo: '',
        paymentTerms: '',
        transport: '',
        vehicleNo: '',
        ewayBillNo: '',
        remarks: '',
        // One invoice carries one GST rate, so only orders with the same rate are ticked to begin with.
        lines: dispatches.filter((d) => d.gstRate === first.gstRate).map(pick),
      }}
      title={`Tax invoice for ${first.customerName}`}
      description="Check it before saving: an invoice cannot be edited afterwards, only cancelled."
      submitLabel="Create invoice"
      size="xl"
      onClose={onClose}
      onSave={async (input) => {
        const { data } = await invoiceService.create(input);
        toast.success(`Invoice ${data.invoiceNo} created`);
        navigate(`/invoices/${data.id}`);
      }}
    >
      {(form) => (
        <div className="space-y-4">
          <FieldGrid fields={FIELDS} form={form} />
          <DispatchPicker form={form} dispatches={dispatches} />
          <FieldGrid
            form={form}
            fields={[
              { name: 'shipTo', label: 'Deliver to (if not the billing address)', type: 'textarea' },
              { name: 'remarks', label: 'Remarks', type: 'textarea' },
            ]}
          />
        </div>
      )}
    </RecordDialog>
  );
}

function DispatchPicker({ form, dispatches }: { form: UseFormReturn<FieldValues>; dispatches: UnbilledDispatch[] }) {
  const customers = useQuery({
    queryKey: ['customers', 'options'],
    queryFn: () => partyService.options('customers'),
    retry: false,
  });
  const lines = (form.watch('lines') ?? []) as Pick[];
  const errors = form.formState.errors;
  const chosen = dispatches.filter((d) => lines.some((l) => l.dispatchId === d.id));
  const set = (next: Pick[]) => {
    form.clearErrors('lines');
    form.setValue('lines', next, { shouldDirty: true });
  };
  const toggle = (d: UnbilledDispatch, on: boolean) =>
    set(
      on
        ? dispatches
            .filter((x) => x.id === d.id || lines.some((l) => l.dispatchId === x.id))
            .map((x) => lines.find((l) => l.dispatchId === x.id) ?? pick(x))
        : lines.filter((l) => l.dispatchId !== d.id),
    );
  const setHsn = (id: string, hsnCode: string) => set(lines.map((l) => (l.dispatchId === id ? { ...l, hsnCode } : l)));
  /** The parts usually share a code, so the first one typed is copied to rows that have none. */
  const fillBlanks = (hsnCode: string) => {
    if (hsnCode && lines.some((l) => !l.hsnCode)) set(lines.map((l) => (l.hsnCode ? l : { ...l, hsnCode })));
  };
  const listError = errorAt(errors, 'lines') ?? errorAt(errors, 'lines.root');
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-heading text-sm font-semibold text-primary">Dispatches to invoice</legend>
      <div className="relative overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted/70 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-8 px-2 py-1.5">
                <span className="sr-only">Include</span>
              </th>
              {['Dispatched', 'Order', 'Part'].map((h) => (
                <th key={h} scope="col" className="px-2 py-1.5 font-semibold">
                  {h}
                </th>
              ))}
              <th scope="col" className="px-2 py-1.5 font-semibold">
                HSN code<span className="text-destructive"> *</span>
              </th>
              {['Qty', 'Rate', 'Amount', 'GST %'].map((h) => (
                <th key={h} scope="col" className="px-2 py-1.5 text-right font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {dispatches.map((d) => {
              const i = lines.findIndex((l) => l.dispatchId === d.id);
              const error =
                i < 0 ? null : (errorAt(errors, `lines.${i}.dispatchId`) ?? errorAt(errors, `lines.${i}.hsnCode`));
              const name = `${d.partName}, ${d.qty} pcs`;
              return (
                <tr key={d.id} className="align-top">
                  <td className="px-2 py-2.5">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      aria-label={`Include ${name}`}
                      checked={i >= 0}
                      onChange={(e) => toggle(d, e.target.checked)}
                    />
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 tabular-nums">{formatDay(d.dispatchedOn)}</td>
                  <td className="whitespace-nowrap px-2 py-2.5">
                    {d.orderNo}
                    {d.poNo ? <p className="text-xs text-muted-foreground">PO {d.poNo}</p> : null}
                  </td>
                  <td className="min-w-44 px-2 py-2.5">
                    <p className="font-medium">{d.partName}</p>
                    <p className="text-xs text-muted-foreground">
                      {[d.partCode, d.size, d.metal].filter(Boolean).join(' · ')}
                    </p>
                  </td>
                  <td className="px-2 py-1.5">
                    <div className="w-28">
                      <Input
                        inputMode="numeric"
                        autoComplete="off"
                        aria-label={`HSN code, ${name}`}
                        disabled={i < 0}
                        value={i < 0 ? '' : lines[i]!.hsnCode}
                        onChange={(e) => setHsn(d.id, e.target.value)}
                        onBlur={(e) => fillBlanks(e.target.value.trim())}
                      />
                      {error ? (
                        <p role="alert" className="mt-0.5 text-xs text-destructive">
                          {error}
                        </p>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{formatNumber(d.qty)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{formatMoney(d.rate)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{formatMoney(d.qty * d.rate)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{d.gstRate}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {listError ? (
        <p role="alert" className="mt-2 text-xs font-medium text-destructive">
          {listError}
        </p>
      ) : null}
      <div className="mt-3">
        <TotalsPreview
          amounts={chosen.map((d) => d.qty * d.rate)}
          gstRate={chosen[0]?.gstRate ?? 0}
          stateCode={customers.data?.find((c) => c.id === dispatches[0]!.customerId)?.stateCode}
        />
      </div>
    </fieldset>
  );
}
