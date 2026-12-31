import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { salesOrderSchema, type SalesOrderDetail, type SalesOrderInput } from '@akshar/shared';
import { FieldGrid, RecordDialog, type FieldDef } from '../../components/common/record-dialog';
import { shopToday } from '../../lib/format';
import { partyService, salesService } from '../../services/erp.service';
import { LineItems, TotalsPreview, type LineColumn } from '../orders/line-items';

const COLUMNS: LineColumn[] = [
  { name: 'partCode', label: 'Part code', width: 'w-24' },
  { name: 'partName', label: 'Part name', width: 'w-56', required: true },
  { name: 'size', label: 'RM size', width: 'w-28' },
  { name: 'metal', label: 'Metal', width: 'w-20', required: true },
  { name: 'unitWeight', label: 'Wt./pc (kg)', type: 'number', step: '0.001', width: 'w-20' },
  { name: 'deliveryDate', label: 'Delivery', type: 'date', width: 'w-32' },
  { name: 'qty', label: 'Qty', type: 'number', width: 'w-20', required: true },
  { name: 'rate', label: 'Rate (₹)', type: 'number', step: '0.01', width: 'w-24', required: true },
  { name: 'remark', label: 'Remark', width: 'w-40' },
];
const blankLine = () => ({ ...Object.fromEntries(COLUMNS.map((c) => [c.name, ''])), id: '' });

export function SalesOrderForm({ order, onClose }: { order?: SalesOrderDetail; onClose: () => void }) {
  const navigate = useNavigate();
  const customers = useQuery({ queryKey: ['customers', 'options'], queryFn: () => partyService.options('customers') });
  // An order keeps its customer even after that customer is made inactive.
  const options = [...(customers.data ?? [])];
  if (order && !options.some((c) => c.id === order.customer.id)) options.unshift(order.customer);

  const fields: FieldDef[] = [
    { name: 'orderNo', label: 'Order No.', placeholder: 'Automatic' },
    { name: 'orderDate', label: 'Order date', type: 'date', required: true },
    {
      name: 'customerId',
      label: 'Customer',
      type: 'select',
      required: true,
      wide: true,
      placeholder: customers.isPending ? 'Loading…' : 'Choose a customer',
      options: options.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
    },
    { name: 'poNo', label: 'Customer PO No.' },
    { name: 'poDate', label: 'PO date', type: 'date' },
    { name: 'deliveryTerms', label: 'Delivery terms' },
    { name: 'paymentTerms', label: 'Payment terms', placeholder: 'Within 30 Days' },
    { name: 'gstRate', label: 'GST %', type: 'number', step: '0.01', required: true },
  ];
  return (
    <RecordDialog<SalesOrderInput>
      schema={salesOrderSchema}
      defaults={
        order
          ? { ...order, customerId: order.customer.id }
          : {
              orderNo: '',
              orderDate: shopToday(),
              customerId: '',
              poNo: '',
              poDate: '',
              deliveryTerms: '',
              paymentTerms: '',
              gstRate: 18,
              remarks: '',
              lines: [blankLine()],
            }
      }
      title={order ? `Edit sales order ${order.orderNo}` : 'New sales order'}
      description="The same details as the Sales Order (F/MKT/09)."
      submitLabel={order ? 'Save changes' : 'Save order'}
      size="xl"
      onClose={onClose}
      onSave={async (input) => {
        const { data } = await salesService.save(order?.id ?? null, input);
        toast.success(`Sales order ${data.orderNo} saved`);
        if (!order) navigate(`/sales-orders/${data.id}`);
      }}
    >
      {(form) => {
        const lines = form.watch('lines') as Array<{ qty: string; rate: string }>;
        return (
          <div className="space-y-4">
            <FieldGrid fields={fields} form={form} />
            <LineItems
              form={form}
              columns={COLUMNS}
              blank={blankLine}
              fromItem={(i) => ({
                partCode: i.code ?? '',
                partName: i.name,
                size: i.size ?? '',
                metal: i.metal,
                unitWeight: String(i.rawWeight ?? ''),
              })}
              amountOf={(l) => Number(l.qty) * Number(l.rate)}
            />
            <TotalsPreview
              amounts={lines.map((l) => Number(l.qty) * Number(l.rate))}
              gstRate={Number(form.watch('gstRate'))}
              stateCode={options.find((c) => c.id === form.watch('customerId'))?.stateCode}
            />
            <FieldGrid fields={[{ name: 'remarks', label: 'Remarks', type: 'textarea' }]} form={form} />
          </div>
        );
      }}
    </RecordDialog>
  );
}
