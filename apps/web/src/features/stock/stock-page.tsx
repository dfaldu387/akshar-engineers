import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PackageMinus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { openingStockSchema, type OpeningStockInput, type StockLot } from '@akshar/shared';
import { ItemPicker } from '../../components/common/item-picker';
import { DataTable, type Column } from '../../components/common/data-table';
import { PageHeader } from '../../components/common/page-header';
import { Pagination } from '../../components/common/pagination';
import { PermissionGuard } from '../../components/common/permission-guard';
import { FieldGrid, RecordDialog } from '../../components/common/record-dialog';
import { SearchInput } from '../../components/common/search-input';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { useLinkedSearch } from '../../hooks/use-linked-search';
import { useTable } from '../../hooks/use-table';
import { formatDay, formatMoney, formatNumber, shopToday } from '../../lib/format';
import { stockService } from '../../services/erp.service';
import { MaterialIssueForm } from './material-issue-form';

export function StockPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useLinkedSearch();
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [dialog, setDialog] = useState<'opening' | 'issue' | null>(null);
  const debounced = useDebouncedValue(search.trim(), 300);
  const table = useTable([debounced, includeEmpty]);
  const params = { ...table.params, search: debounced, includeEmpty };
  const list = useQuery({
    queryKey: ['stock', params],
    queryFn: () => stockService.list(params),
    placeholderData: keepPreviousData,
  });
  const totals = list.data?.data.totals;
  // The value is only sent to people who may see buying rates.
  const showValue = totals !== undefined && totals.value !== null;
  const columns: Column<StockLot>[] = [
    {
      key: 'material',
      sort: true,
      header: 'Material',
      cell: (l) => (
        <div className="min-w-44">
          <Link
            to={`/stock/${l.id}`}
            onClick={(e) => e.stopPropagation()}
            className="font-semibold text-primary hover:underline"
          >
            {l.description}
          </Link>
          <p className="text-xs text-muted-foreground">{[l.itemCode, l.size].filter(Boolean).join(' · ')}</p>
        </div>
      ),
    },
    { key: 'metal', sort: true, header: 'Metal', cell: (l) => l.metal },
    ...(list.data?.data.items.some((l) => l.batchNo)
      ? [{ key: 'batch', sort: true as const, header: 'Batch', cell: (l: StockLot) => l.batchNo ?? '—' }]
      : []),
    { key: 'heat', sort: true, header: 'Heat No.', cell: (l) => l.heatNo ?? '—' },
    {
      key: 'source',
      sort: true,
      header: 'Received',
      hideBelow: 'md',
      cell: (l) => (
        <>
          <p className="whitespace-nowrap tabular-nums">{formatDay(l.receivedOn)}</p>
          <p className="text-xs text-muted-foreground">
            {l.receipt ? `${l.receipt.grnNo} · ${l.receipt.supplierName}` : 'Opening stock'}
          </p>
        </>
      ),
    },
    {
      key: 'kg',
      sort: true,
      header: 'In stock (kg)',
      className: 'text-right font-semibold tabular-nums',
      cell: (l) => l.balanceKg?.toFixed(3) ?? '—',
    },
    {
      key: 'nos',
      sort: true,
      header: 'In stock (nos)',
      className: 'text-right font-semibold tabular-nums',
      cell: (l) => (l.balanceNos === null ? '—' : formatNumber(l.balanceNos)),
    },
    ...(showValue
      ? [
          {
            key: 'value',
            sort: true as const,
            header: 'Value (₹)',
            className: 'text-right tabular-nums',
            hideBelow: 'lg' as const,
            cell: (l: StockLot) => (l.value === null ? '—' : formatMoney(l.value)),
          },
        ]
      : []),
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Material Stock"
        description="What is in the store, by batch and heat. Goods receipts add to it, material issues take from it."
        actions={
          <>
            <PermissionGuard allOf={['stock.edit']}>
              <Button variant="outline" onClick={() => setDialog('opening')}>
                <Plus aria-hidden="true" /> Add opening stock
              </Button>
            </PermissionGuard>
            <PermissionGuard allOf={['stock.record']}>
              <Button onClick={() => setDialog('issue')}>
                <PackageMinus aria-hidden="true" /> Issue material
              </Button>
            </PermissionGuard>
          </>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Material, metal, size, heat, batch, GRN"
            label="Search stock"
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={includeEmpty}
              onChange={(e) => setIncludeEmpty(e.target.checked)}
            />
            Show used up
          </label>
          {totals ? (
            <p className="ml-auto text-sm tabular-nums text-muted-foreground" aria-live="polite">
              {formatNumber(totals.lots)} {totals.lots === 1 ? 'lot' : 'lots'} ·{' '}
              <span className="font-semibold text-foreground">{formatNumber(totals.kg)} kg</span> ·{' '}
              <span className="font-semibold text-foreground">{formatNumber(totals.nos)} nos</span>
              {totals.value !== null ? ` · ₹ ${formatMoney(totals.value)}` : ''}
            </p>
          ) : null}
        </div>
        {list.isError ? (
          <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
        ) : (
          <DataTable
            caption="Material in stock"
            columns={columns}
            rows={list.data?.data.items ?? []}
            rowKey={(l) => l.id}
            isLoading={list.isPending}
            sorting={table.sorting}
            onRowClick={(l) => navigate(`/stock/${l.id}`)}
            emptyState={
              <EmptyState
                title={debounced ? 'No material matches' : 'No material in stock'}
                description={debounced ? undefined : 'Add opening stock, or record a goods receipt.'}
              />
            }
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} {...table.paging} /> : null}
      </Card>
      {dialog === 'issue' ? <MaterialIssueForm kind="issue" onClose={() => setDialog(null)} /> : null}
      {dialog === 'opening' ? <OpeningStockForm onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

function OpeningStockForm({ onClose }: { onClose: () => void }) {
  return (
    <RecordDialog<OpeningStockInput>
      schema={openingStockSchema}
      defaults={{
        receivedOn: shopToday(),
        itemCode: '',
        description: '',
        size: '',
        metal: '',
        batchNo: '',
        heatNo: '',
        qtyKg: '',
        qtyNos: '',
        rate: '',
        rateBasis: 'kg',
        note: '',
      }}
      title="Add opening stock"
      description="For material already in the store. New purchases come in through goods receipts."
      submitLabel="Add to stock"
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        await stockService.addOpening(input);
        toast.success('Added to stock');
      }}
    >
      {(form) => (
        <div className="space-y-3">
          <ItemPicker
            group="material"
            onPick={(i) => {
              const values = { itemCode: i.code ?? '', description: i.name, size: i.size ?? '', metal: i.metal };
              for (const [name, value] of Object.entries(values)) form.setValue(name, value, { shouldDirty: true });
            }}
          />
          <FieldGrid
            form={form}
            fields={[
              { name: 'description', label: 'Description', required: true, wide: true, placeholder: 'e.g. Round bar' },
              { name: 'size', label: 'Size', placeholder: 'e.g. Ø36' },
              { name: 'metal', label: 'Metal', required: true, placeholder: 'e.g. SS316L' },
              { name: 'batchNo', label: 'Batch No.' },
              { name: 'heatNo', label: 'Heat No.' },
              { name: 'itemCode', label: 'Item code' },
              { name: 'receivedOn', label: 'In stock from', type: 'date', required: true },
              { name: 'qtyKg', label: 'Weight (kg)', type: 'number', step: '0.001', hint: 'Blank if not weighed' },
              { name: 'qtyNos', label: 'Pieces (nos)', type: 'number', hint: 'Blank for bar kept by weight' },
              { name: 'rate', label: 'Rate (₹)', type: 'number', step: '0.01' },
              {
                name: 'rateBasis',
                label: 'Rate per',
                type: 'select',
                options: [
                  { value: 'kg', label: 'Kg' },
                  { value: 'nos', label: 'Piece' },
                ],
              },
              { name: 'note', label: 'Note', type: 'textarea' },
            ]}
          />
        </div>
      )}
    </RecordDialog>
  );
}
