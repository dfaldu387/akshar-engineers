import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Plus, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { RATE_BASES, type GoodsReceiptDetail, type GoodsReceiptListItem } from '@akshar/shared';
import { ConfirmDialog } from '../../components/common/confirm-dialog';
import { DataTable, type Column } from '../../components/common/data-table';
import { PageHeader } from '../../components/common/page-header';
import { Pagination } from '../../components/common/pagination';
import { PermissionGuard } from '../../components/common/permission-guard';
import { SearchInput } from '../../components/common/search-input';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { useLinkedSearch } from '../../hooks/use-linked-search';
import { useTable } from '../../hooks/use-table';
import { formatDay, formatMoney, formatNumber } from '../../lib/format';
import { purchaseService } from '../../services/erp.service';
import { InfoGrid, Section } from '../orders/order-parts';
import { GoodsReceiptPrint } from '../orders/order-prints';
import { GoodsReceiptForm } from './goods-receipt-form';

const COLUMNS: Column<GoodsReceiptListItem>[] = [
  {
    key: 'no',
    sort: true,
    header: 'GRN No.',
    className: 'whitespace-nowrap',
    cell: (g) => (
      <Link
        to={`/goods-receipts/${g.id}`}
        onClick={(e) => e.stopPropagation()}
        className="font-semibold tabular-nums text-primary hover:underline"
      >
        {g.grnNo}
      </Link>
    ),
  },
  {
    key: 'date',
    sort: true,
    header: 'Date',
    className: 'whitespace-nowrap tabular-nums',
    cell: (g) => formatDay(g.grnDate),
  },
  {
    key: 'supplier',
    sort: true,
    header: 'Supplier',
    cell: (g) => (
      <span className="font-medium">
        {g.supplierName} {g.isCancelled ? <Badge tone="neutral">Cancelled</Badge> : null}
      </span>
    ),
  },
  { key: 'po', sort: true, header: 'PO No.', cell: (g) => g.poNos },
  { key: 'invoice', sort: true, header: 'Invoice', hideBelow: 'md', cell: (g) => g.invoiceNo ?? '—' },
  { key: 'nos', sort: true, header: 'Nos', className: 'text-right tabular-nums', cell: (g) => formatNumber(g.qtyNos) },
  { key: 'kg', sort: true, header: 'Kg', className: 'text-right tabular-nums', cell: (g) => formatNumber(g.qtyKg) },
];

export function GoodsReceiptsPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useLinkedSearch();
  const [formOpen, setFormOpen] = useState(false);
  const debounced = useDebouncedValue(search.trim(), 300);
  const table = useTable([debounced]);
  const params = { ...table.params, search: debounced };
  const list = useQuery({
    queryKey: ['goods-receipts', params],
    queryFn: () => purchaseService.receipts(params),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Goods Receipts"
        description="Material received against purchase orders, traceable by heat"
        actions={
          <PermissionGuard allOf={['purchase.record']}>
            <Button onClick={() => setFormOpen(true)}>
              <Plus aria-hidden="true" /> New goods receipt
            </Button>
          </PermissionGuard>
        }
      />
      <Card className="overflow-hidden">
        <div className="border-b border-border px-3 py-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="GRN, PO, heat, invoice"
            label="Search goods receipts"
          />
        </div>
        {list.isError ? (
          <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
        ) : (
          <DataTable
            caption="Goods receipts, newest first"
            columns={COLUMNS}
            rows={list.data?.data ?? []}
            rowKey={(g) => g.id}
            isLoading={list.isPending}
            sorting={table.sorting}
            onRowClick={(g) => navigate(`/goods-receipts/${g.id}`)}
            emptyState={<EmptyState title={debounced ? 'No receipts match' : 'No goods received yet'} />}
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} {...table.paging} /> : null}
      </Card>
      {formOpen ? <GoodsReceiptForm onClose={() => setFormOpen(false)} /> : null}
    </div>
  );
}

type Line = GoodsReceiptDetail['lines'][number];
const LINE_COLUMNS: Column<Line>[] = [
  {
    key: 'item',
    sort: (l) => l.description,
    header: 'Product',
    cell: (l) => (
      <div className="min-w-44">
        <p className="font-medium">{l.description}</p>
        <p className="text-xs text-muted-foreground">{[l.itemCode, l.size, l.metal].filter(Boolean).join(' · ')}</p>
      </div>
    ),
  },
  { key: 'batch', sort: (l) => l.batchNo, header: 'Batch', cell: (l) => l.batchNo ?? '—' },
  { key: 'heat', sort: (l) => l.heatNo, header: 'Heat No.', cell: (l) => l.heatNo ?? '—' },
  {
    key: 'nos',
    sort: (l) => l.qtyNos,
    header: 'Nos',
    className: 'text-right tabular-nums',
    cell: (l) => l.qtyNos ?? '—',
  },
  {
    key: 'challan',
    sort: (l) => l.challanKg,
    header: 'Challan kg',
    className: 'text-right tabular-nums',
    cell: (l) => l.challanKg?.toFixed(3) ?? '—',
  },
  {
    key: 'kg',
    sort: (l) => l.qtyKg,
    header: 'Received kg',
    className: 'text-right tabular-nums',
    cell: (l) => l.qtyKg?.toFixed(3) ?? '—',
  },
  {
    key: 'rate',
    sort: (l) => l.rate,
    header: 'Rate',
    className: 'whitespace-nowrap text-right tabular-nums',
    cell: (l) => `${formatMoney(l.rate)} ${RATE_BASES[l.rateBasis]}`,
  },
  {
    key: 'po',
    sort: (l) => l.poNo,
    header: 'PO No.',
    cell: (l) => (
      <Link to={`/purchase-orders/${l.poId}`} className="whitespace-nowrap font-semibold text-primary hover:underline">
        {l.poNo}
      </Link>
    ),
  },
];

export function GoodsReceiptPage() {
  const { receiptId = '' } = useParams();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const query = useQuery({
    queryKey: ['goods-receipts', receiptId],
    queryFn: () => purchaseService.receipt(receiptId),
  });
  const cancel = useMutation({
    mutationFn: () => purchaseService.cancelReceipt(receiptId),
    onSuccess: () => {
      toast.success('Goods receipt cancelled');
      return queryClient.invalidateQueries();
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setConfirming(false),
  });
  if (query.isPending) return <LoadingSkeleton rows={8} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  const g = query.data;
  // Older receipts have these; new ones are entered without.
  const lineColumns = LINE_COLUMNS.filter(
    (c) =>
      (c.key !== 'batch' || g.lines.some((l) => l.batchNo)) &&
      (c.key !== 'challan' || g.lines.some((l) => l.challanKg !== null)),
  );
  const kg = g.lines.reduce((n, l) => n + (l.qtyKg ?? 0), 0);
  const nos = g.lines.reduce((n, l) => n + (l.qtyNos ?? 0), 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            {g.grnNo} {g.isCancelled ? <Badge tone="neutral">Cancelled</Badge> : null}
          </h1>
          <p className="text-sm text-muted-foreground">{g.supplier.name}</p>
        </div>
        {g.isCancelled ? null : (
          <PermissionGuard allOf={['purchase.delete']}>
            <Button variant="outline" onClick={() => setConfirming(true)}>
              <Ban aria-hidden="true" /> Cancel receipt
            </Button>
          </PermissionGuard>
        )}
        <Button variant="outline" onClick={() => window.print()}>
          <Printer aria-hidden="true" /> Print
        </Button>
      </div>
      <Section title="Goods received">
        <DataTable caption="Goods received" columns={lineColumns} rows={g.lines} rowKey={(l) => l.id} />
        <p className="border-t border-border px-4 py-2 text-right text-sm font-semibold tabular-nums">
          Total {formatNumber(nos)} nos · {kg.toFixed(3)} kg
        </p>
      </Section>
      <Section title="Receipt details">
        <InfoGrid
          items={[
            ['GRN date', formatDay(g.grnDate)],
            ...(g.challanNo || g.challanDate
              ? ([
                  ['Challan No.', g.challanNo],
                  ['Challan date', formatDay(g.challanDate)],
                ] satisfies Array<[string, string | null]>)
              : []),
            ['Invoice No.', g.invoiceNo],
            ['Invoice date', formatDay(g.invoiceDate)],
            ['Received by', g.createdBy],
            ['Note', g.note],
          ]}
        />
      </Section>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Cancel ${g.grnNo}?`}
        description="Use this to correct a wrong entry. The quantities go back to pending on the purchase order, and you can enter a new receipt. This cannot be undone."
        confirmLabel="Cancel this receipt"
        tone="destructive"
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
      />
      <GoodsReceiptPrint receipt={g} />
    </div>
  );
}
