import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { toast } from 'sonner';
import {
  ORDER_MODES,
  RATE_BASES,
  lineAmount,
  purchaseOrderSchema,
  type PurchaseOrderDetail,
  type PurchaseOrderInput,
} from '@akshar/shared';
import { FieldGrid, RecordDialog, type FieldDef } from '../../components/common/record-dialog';
import { shopToday } from '../../lib/format';
import { partyService, purchaseService } from '../../services/erp.service';
import { LineItems, TotalsPreview, type LineColumn } from '../orders/line-items';

const toOptions = (map: Record<string, string>) => Object.entries(map).map(([value, label]) => ({ value, label }));

const COLUMNS: LineColumn[] = [
  { name: 'itemCode', label: 'Item code', width: 'w-20' },
  { name: 'description', label: 'Description', width: 'w-36', required: true },
  { name: 'size', label: 'Size', width: 'w-24' },
  { name: 'metal', label: 'Metal', width: 'w-16', required: true },
  { name: 'hsnCode', label: 'HSN code', width: 'w-[5.5rem]' },
  { name: 'woNo', label: 'For WO', width: 'w-16' },
  { name: 'deliveryDate', label: 'Delivery', type: 'date', width: 'w-32' },
  { name: 'qtyNos', label: 'Nos', type: 'number', width: 'w-14' },
  { name: 'qtyKg', label: 'Kg', type: 'number', step: '0.001', width: 'w-20' },
  { name: 'rate', label: 'Rate (₹)', type: 'number', step: '0.01', width: 'w-20', required: true },
  { name: 'rateBasis', label: 'Rate is', type: 'select', options: toOptions(RATE_BASES), width: 'w-28' },
];
const blankLine = () => ({ ...Object.fromEntries(COLUMNS.map((c) => [c.name, ''])), id: '', rateBasis: 'kg' });
const amountOf = (l: Record<string, unknown>) =>
  lineAmount({
    qtyNos: Number(l.qtyNos),
    qtyKg: Number(l.qtyKg),
    rate: Number(l.rate) || 0,
    rateBasis: String(l.rateBasis),
  });

/** Standing terms from the company's own purchase order, editable on each one. */
const DEFAULT_TERMS =
  'Please mention our PO No. in your invoice.\n1. Test certificate required [3.1] for chemical, physical / hardness.\n2. Dimensions as per our drawing.\n3. Dent mark, shrinkage, sand inclusion, black spots, metal impurity, over grinding, pin holes etc. not allowed.';

export function PurchaseOrderForm({ order, onClose }: { order?: PurchaseOrderDetail; onClose: () => void }) {
  const navigate = useNavigate();
  const suppliers = useQuery({ queryKey: ['suppliers', 'options'], queryFn: () => partyService.options('suppliers') });
  const options = [...(suppliers.data ?? [])];
  if (order && !options.some((s) => s.id === order.supplier.id)) options.unshift(order.supplier);
  const fields: FieldDef[] = [
    { name: 'poNo', label: 'PO No.', placeholder: 'Automatic' },
    { name: 'orderDate', label: 'Date', type: 'date', required: true },
    {
      name: 'supplierId',
      label: 'Supplier',
      type: 'select',
      required: true,
      wide: true,
      placeholder: suppliers.isPending ? 'Loading…' : 'Choose a supplier',
      options: options.map((s) => ({ value: s.id, label: s.name })),
    },
    { name: 'orderMode', label: 'Ordered by', type: 'select', options: toOptions(ORDER_MODES), required: true },
    { name: 'reference', label: 'Your reference' },
    { name: 'gstRate', label: 'GST %', type: 'number', step: '0.01', required: true },
    { name: 'transport', label: 'Transport' },
    { name: 'paymentTerms', label: 'Payment terms' },
    { name: 'deliveryPeriod', label: 'Delivery period' },
  ];
  const contactOf = (id: unknown) => options.find((s) => s.id === id)?.contactPerson ?? '';
  /** The reference follows the supplier's contact person, unless another one was typed. */
  const fillReference = (form: UseFormReturn<FieldValues>, supplierId: string) => {
    const typed = String(form.getValues('reference') ?? '').trim();
    if (typed && typed !== contactOf(form.getValues('supplierId'))) return;
    form.setValue('reference', contactOf(supplierId), { shouldDirty: true });
  };
  return (
    <RecordDialog<PurchaseOrderInput>
      schema={purchaseOrderSchema}
      defaults={
        order
          ? { ...order, supplierId: order.supplier.id }
          : {
              ...Object.fromEntries(fields.map((f) => [f.name, ''])),
              orderDate: shopToday(),
              orderMode: 'po',
              gstRate: 18,
              terms: DEFAULT_TERMS,
              lines: [blankLine()],
            }
      }
      title={order ? `Edit ${order.poNo}` : 'New purchase order'}
      description="The same details as the Purchase Order (F/PUR/01)."
      submitLabel={order ? 'Save changes' : 'Save order'}
      size="xl"
      onClose={onClose}
      onSave={async (input) => {
        const { data } = await purchaseService.save(order?.id ?? null, input);
        toast.success(`${data.poNo} saved`);
        if (!order) navigate(`/purchase-orders/${data.id}`);
      }}
    >
      {(form) => (
        <div className="space-y-4">
          <FieldGrid
            fields={fields.map((f) =>
              f.name === 'supplierId' ? { ...f, onChoose: (id) => fillReference(form, id) } : f,
            )}
            form={form}
          />
          <LineItems
            form={form}
            columns={COLUMNS}
            blank={blankLine}
            amountOf={amountOf}
            itemGroup="material"
            fromItem={(i) => ({
              itemCode: i.code ?? '',
              description: i.name,
              size: i.size ?? '',
              metal: i.metal,
              hsnCode: i.hsnCode ?? '',
            })}
          />
          <TotalsPreview
            amounts={(form.watch('lines') as Array<Record<string, unknown>>).map(amountOf)}
            gstRate={Number(form.watch('gstRate'))}
            stateCode={options.find((s) => s.id === form.watch('supplierId'))?.stateCode}
          />
          <FieldGrid fields={[{ name: 'terms', label: 'Terms & conditions', type: 'textarea' }]} form={form} />
        </div>
      )}
    </RecordDialog>
  );
}
