import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import { toast } from 'sonner';
import { stockCountSchema, type StockCountInput, type StockLotDetail, type StockMove } from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { PermissionGuard } from '../../components/common/permission-guard';
import { FieldGrid, RecordDialog, type FieldDef } from '../../components/common/record-dialog';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { usePermission } from '../../hooks/use-auth';
import { formatDay, formatMoney, formatNumber, shopToday } from '../../lib/format';
import { stockService } from '../../services/erp.service';
import { InfoGrid, Section } from '../orders/order-parts';

const KINDS: Record<StockMove['kind'], string> = {
  received: 'Received',
  opening: 'Opening stock',
  issue: 'Issued',
  return: 'Returned',
  count: 'Count correction',
};
const signed = (n: number | null, digits = 0) =>
  n === null ? '—' : `${n > 0 ? '+' : ''}${digits ? n.toFixed(digits) : formatNumber(n)}`;

export function StockLotPage() {
  const { lotId = '' } = useParams();
  const canOpenReceipts = usePermission('purchase.view');
  const [counting, setCounting] = useState(false);
  const query = useQuery({ queryKey: ['stock', lotId], queryFn: () => stockService.get(lotId) });
  if (query.isPending) return <LoadingSkeleton rows={8} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  const lot = query.data;
  const columns: Column<StockMove>[] = [
    {
      key: 'date',
      sort: (m) => m.date,
      header: 'Date',
      className: 'whitespace-nowrap tabular-nums',
      cell: (m) => formatDay(m.date),
    },
    {
      key: 'kind',
      sort: (m) => KINDS[m.kind],
      header: 'Movement',
      cell: (m) => <span className="font-medium">{KINDS[m.kind]}</span>,
    },
    {
      key: 'reference',
      sort: (m) => m.reference ?? m.workOrderNo,
      header: 'Reference',
      cell: (m) => [m.reference, m.workOrderNo].filter(Boolean).join(' · ') || '—',
    },
    {
      key: 'kg',
      sort: (m) => m.kg,
      header: 'Kg',
      className: 'text-right tabular-nums',
      cell: (m) => signed(m.kind === 'count' && lot.balanceKg === null ? null : m.kg, 3),
    },
    {
      key: 'nos',
      sort: (m) => m.nos,
      header: 'Nos',
      className: 'text-right tabular-nums',
      cell: (m) => signed(m.kind === 'count' && lot.balanceNos === null ? null : m.nos),
    },
    { key: 'by', sort: (m) => m.by, header: 'Entered by', cell: (m) => m.by ?? '—' },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h1 className="text-2xl font-semibold">{lot.description}</h1>
          <p className="text-sm text-muted-foreground">
            {[lot.size, lot.metal, lot.heatNo && `Heat ${lot.heatNo}`, lot.batchNo && `Batch ${lot.batchNo}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <PermissionGuard allOf={['stock.edit']}>
          <Button variant="outline" onClick={() => setCounting(true)}>
            <ClipboardCheck aria-hidden="true" /> Correct to count
          </Button>
        </PermissionGuard>
      </div>
      <Section title="In stock">
        <InfoGrid
          items={[
            ['Weight', lot.balanceKg === null ? 'Not weighed' : `${lot.balanceKg.toFixed(3)} kg`],
            ['Pieces', lot.balanceNos === null ? 'Not counted' : `${formatNumber(lot.balanceNos)} nos`],
            ...(lot.value === null ? [] : ([['Value', `₹ ${formatMoney(lot.value)}`]] as Array<[string, string]>)),
            [
              'Received on',
              lot.receipt && canOpenReceipts ? (
                <Link to={`/goods-receipts/${lot.receipt.id}`} className="text-primary hover:underline">
                  {lot.receipt.grnNo}
                </Link>
              ) : (
                (lot.receipt?.grnNo ?? 'Opening stock')
              ),
            ],
            ['Supplier', lot.receipt?.supplierName],
            ['Item code', lot.itemCode],
            ['Note', lot.note],
          ]}
        />
      </Section>
      <Section title="Movements">
        <DataTable caption="Movements of this material" columns={columns} rows={lot.moves} rowKey={(m) => m.id} />
      </Section>
      {counting ? <CountForm lot={lot} onClose={() => setCounting(false)} /> : null}
    </div>
  );
}

function CountForm({ lot, onClose }: { lot: StockLotDetail; onClose: () => void }) {
  const fields: FieldDef[] = [
    { name: 'countedOn', label: 'Counted on', type: 'date', required: true, wide: true },
    ...(lot.balanceKg === null
      ? []
      : [
          {
            name: 'countedKg',
            label: 'Weight found (kg)',
            type: 'number' as const,
            step: '0.001',
            required: true,
            wide: true,
            hint: `On record: ${lot.balanceKg.toFixed(3)} kg`,
          },
        ]),
    ...(lot.balanceNos === null
      ? []
      : [
          {
            name: 'countedNos',
            label: 'Pieces found',
            type: 'number' as const,
            required: true,
            wide: true,
            hint: `On record: ${formatNumber(lot.balanceNos)}`,
          },
        ]),
    {
      name: 'reason',
      label: 'Reason',
      required: true,
      wide: true,
      suggestions: ['Stock taking', 'Cutting loss', 'Damaged', 'Wrong entry'].map((value) => ({ value })),
    },
  ];
  return (
    <RecordDialog<StockCountInput>
      schema={stockCountSchema}
      defaults={{ countedOn: shopToday(), countedKg: lot.balanceKg, countedNos: lot.balanceNos, reason: '' }}
      title="Correct stock to a count"
      description="Enter what is really there. The difference is recorded with your name."
      submitLabel="Save count"
      onClose={onClose}
      onSave={async (input) => {
        await stockService.count(lot.id, input);
        toast.success('Stock corrected');
      }}
    >
      {(form) => <FieldGrid form={form} fields={fields} />}
    </RecordDialog>
  );
}
