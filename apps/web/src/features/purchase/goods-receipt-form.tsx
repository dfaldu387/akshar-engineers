import { useEffect, useRef } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { goodsReceiptSchema, type GoodsReceiptInput, type OpenPurchaseLine } from '@akshar/shared';
import { FieldGrid, RecordDialog, type FieldDef } from '../../components/common/record-dialog';
import { shopToday } from '../../lib/format';
import { partyService, purchaseService } from '../../services/erp.service';
import { LineItems, type LineColumn } from '../orders/line-items';

function balance(l: OpenPurchaseLine): string {
  return l.rateBasis === 'kg'
    ? `${Number(((l.qtyKg ?? 0) - l.receivedKg).toFixed(3))} kg due`
    : `${(l.qtyNos ?? 0) - l.receivedNos} nos due`;
}
const blankLine = () => ({ poLineId: '', batchNo: '', heatNo: '', qtyNos: '', challanKg: '', qtyKg: '' });

export function GoodsReceiptForm({ supplierId = '', onClose }: { supplierId?: string; onClose: () => void }) {
  const navigate = useNavigate();
  return (
    <RecordDialog<GoodsReceiptInput>
      schema={goodsReceiptSchema}
      defaults={{
        grnNo: '',
        grnDate: shopToday(),
        supplierId,
        challanNo: '',
        challanDate: '',
        invoiceNo: '',
        note: '',
        lines: [blankLine()],
      }}
      title="New goods receipt"
      description="Add one row per batch or heat. A delivery may cover several purchase orders."
      submitLabel="Save receipt"
      size="xl"
      onClose={onClose}
      onSave={async (input) => {
        const { data } = await purchaseService.receive(input);
        toast.success(`${data.grnNo} saved`);
        navigate(`/goods-receipts/${data.id}`);
      }}
    >
      {(form) => <ReceiptFields form={form} />}
    </RecordDialog>
  );
}

function ReceiptFields({ form }: { form: UseFormReturn<FieldValues> }) {
  const supplier = String(form.watch('supplierId') ?? '');
  const shown = useRef(supplier);
  const { setValue } = form;
  useEffect(() => {
    // Items belong to a supplier, so the rows start again when it changes.
    if (shown.current !== supplier) setValue('lines', [blankLine()]);
    shown.current = supplier;
  }, [supplier, setValue]);
  const suppliers = useQuery({ queryKey: ['suppliers', 'options'], queryFn: () => partyService.options('suppliers') });
  const open = useQuery({
    queryKey: ['purchase-orders', 'open-lines', supplier],
    queryFn: () => purchaseService.openLines(supplier),
    enabled: supplier !== '',
  });
  const fields: FieldDef[] = [
    { name: 'grnNo', label: 'GRN No.', placeholder: 'Automatic' },
    { name: 'grnDate', label: 'GRN date', type: 'date', required: true },
    {
      name: 'supplierId',
      label: 'Supplier',
      type: 'select',
      required: true,
      wide: true,
      placeholder: suppliers.isPending ? 'Loading…' : 'Choose a supplier',
      options: (suppliers.data ?? []).map((s) => ({ value: s.id, label: s.name })),
    },
    { name: 'challanNo', label: 'Challan No.' },
    { name: 'challanDate', label: 'Challan date', type: 'date' },
    { name: 'invoiceNo', label: 'Invoice No.' },
  ];
  const columns: LineColumn[] = [
    {
      name: 'poLineId',
      label: 'Item on order',
      type: 'select',
      width: 'w-[30rem]',
      required: true,
      placeholder: 'Choose an item',
      options: (open.data ?? []).map((l) => ({
        value: l.id,
        label: [l.poNo, l.description, l.size, l.metal, balance(l)].filter(Boolean).join(' · '),
      })),
    },
    { name: 'batchNo', label: 'Batch', width: 'w-24' },
    { name: 'heatNo', label: 'Heat No.', width: 'w-24' },
    { name: 'qtyNos', label: 'Nos', type: 'number', width: 'w-20' },
    { name: 'challanKg', label: 'Challan kg', type: 'number', step: '0.001', width: 'w-24' },
    { name: 'qtyKg', label: 'Received kg', type: 'number', step: '0.001', width: 'w-24' },
  ];
  return (
    <div className="space-y-4">
      <FieldGrid fields={fields} form={form} />
      {supplier && open.data?.length === 0 ? (
        <p className="rounded-md border border-border bg-muted/60 px-3 py-2 text-sm">
          Nothing is on order from this supplier. For goods ordered by WhatsApp or phone, add a purchase order first and
          set “Ordered by”.
        </p>
      ) : (
        <LineItems form={form} columns={columns} blank={blankLine} title="Goods received" />
      )}
      <FieldGrid fields={[{ name: 'note', label: 'Note', type: 'textarea' }]} form={form} />
    </div>
  );
}
