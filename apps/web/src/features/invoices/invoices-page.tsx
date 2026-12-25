import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ReceiptText } from 'lucide-react';
import type { InvoiceListItem, UnbilledDispatch } from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { PageHeader } from '../../components/common/page-header';
import { Pagination } from '../../components/common/pagination';
import { SearchInput } from '../../components/common/search-input';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { usePermission } from '../../hooks/use-auth';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { formatDay, formatMoney, formatNumber } from '../../lib/format';
import { cn } from '../../lib/utils';
import { invoiceService } from '../../services/erp.service';
import { Section } from '../orders/order-parts';
import { ExternalInvoiceDialog } from './external-invoice-dialog';
import { InvoiceForm } from './invoice-form';

export function InvoicesPage() {
  const [params, setParams] = useSearchParams();
  const showIssued = params.get('view') === 'issued';
  const waiting = useQuery({ queryKey: ['invoices', 'unbilled'], queryFn: invoiceService.unbilled });
  const tabs = [
    { key: 'waiting', label: `To invoice${waiting.data ? ` (${waiting.data.length})` : ''}`, on: !showIssued },
    { key: 'issued', label: 'Invoices', on: showIssued },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Tax Invoices"
        description="Goods dispatched but not billed, and the invoices raised for them"
      />
      <nav aria-label="Invoice lists" className="flex w-fit rounded-lg border border-border bg-card p-0.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-current={t.on ? 'page' : undefined}
            onClick={() => setParams(t.key === 'issued' ? { view: 'issued' } : {}, { replace: true })}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm font-medium',
              t.on ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {showIssued ? (
        <InvoiceList />
      ) : waiting.isPending ? (
        <LoadingSkeleton rows={6} />
      ) : waiting.isError ? (
        <ErrorState message={waiting.error.message} onRetry={() => waiting.refetch()} />
      ) : (
        <Waiting dispatches={waiting.data} />
      )}
    </div>
  );
}

function Waiting({ dispatches }: { dispatches: UnbilledDispatch[] }) {
  const canCreate = usePermission('invoices.create');
  const canOpenOrders = usePermission('sales.view');
  const [billing, setBilling] = useState<UnbilledDispatch[] | null>(null);
  const [marking, setMarking] = useState<UnbilledDispatch | null>(null);
  const customers = [...new Set(dispatches.map((d) => d.customerId))];
  const columns: Column<UnbilledDispatch>[] = [
    {
      key: 'date',
      header: 'Dispatched',
      className: 'whitespace-nowrap tabular-nums',
      cell: (d) => formatDay(d.dispatchedOn),
    },
    {
      key: 'order',
      header: 'Order',
      className: 'whitespace-nowrap',
      cell: (d) =>
        canOpenOrders ? (
          <Link to={`/sales-orders/${d.orderId}`} className="font-semibold text-primary hover:underline">
            {d.orderNo}
          </Link>
        ) : (
          d.orderNo
        ),
    },
    {
      key: 'part',
      header: 'Part',
      cell: (d) => (
        <div className="min-w-44">
          <p className="font-medium">{d.partName}</p>
          <p className="text-xs text-muted-foreground">{[d.partCode, d.size, d.metal].filter(Boolean).join(' · ')}</p>
        </div>
      ),
    },
    { key: 'qty', header: 'Qty', className: 'text-right tabular-nums', cell: (d) => formatNumber(d.qty) },
    { key: 'rate', header: 'Rate', className: 'text-right tabular-nums', cell: (d) => formatMoney(d.rate) },
    {
      key: 'amount',
      header: 'Amount',
      className: 'text-right tabular-nums',
      cell: (d) => formatMoney(d.qty * d.rate),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (d) =>
        canCreate ? (
          <Button size="sm" variant="ghost" onClick={() => setMarking(d)}>
            Invoiced elsewhere
          </Button>
        ) : null,
    },
  ];
  if (!dispatches.length) {
    return (
      <Card>
        <EmptyState
          title="Nothing is waiting to be invoiced"
          description="Goods appear here as soon as they are dispatched on a sales order."
        />
      </Card>
    );
  }
  return (
    <>
      {customers.map((id) => {
        const rows = dispatches.filter((d) => d.customerId === id);
        return (
          <Section
            key={id}
            title={rows[0]!.customerName}
            actions={
              canCreate ? (
                <Button size="sm" onClick={() => setBilling(rows)}>
                  <ReceiptText aria-hidden="true" /> Create invoice
                </Button>
              ) : null
            }
          >
            <DataTable
              caption={`To invoice: ${rows[0]!.customerName}`}
              columns={columns}
              rows={rows}
              rowKey={(d) => d.id}
            />
          </Section>
        );
      })}
      {billing ? <InvoiceForm dispatches={billing} onClose={() => setBilling(null)} /> : null}
      {marking ? (
        <ExternalInvoiceDialog
          dispatchId={marking.id}
          invoiceNo={null}
          what={`${marking.partName} · ${formatNumber(marking.qty)} pcs`}
          onClose={() => setMarking(null)}
        />
      ) : null}
    </>
  );
}

const COLUMNS: Column<InvoiceListItem>[] = [
  {
    key: 'no',
    header: 'Invoice No.',
    className: 'whitespace-nowrap',
    cell: (i) => (
      <Link
        to={`/invoices/${i.id}`}
        onClick={(e) => e.stopPropagation()}
        className="font-semibold tabular-nums text-primary hover:underline"
      >
        {i.invoiceNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (i) => formatDay(i.invoiceDate) },
  {
    key: 'customer',
    header: 'Customer',
    cell: (i) => (
      <span className="font-medium">
        {i.customerName} {i.isCancelled ? <Badge tone="neutral">Cancelled</Badge> : null}
      </span>
    ),
  },
  { key: 'orders', header: 'Orders', cell: (i) => i.orderNos },
  {
    key: 'taxable',
    header: 'Taxable (₹)',
    className: 'text-right tabular-nums',
    hideBelow: 'md',
    cell: (i) => formatMoney(i.taxable),
  },
  {
    key: 'total',
    header: 'Total (₹)',
    className: 'text-right font-semibold tabular-nums',
    cell: (i) => formatMoney(i.grandTotal),
  },
];

function InvoiceList() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebouncedValue(search.trim(), 300);
  useEffect(() => setPage(1), [debounced]);
  const params = { page, pageSize: 25, search: debounced };
  const list = useQuery({
    queryKey: ['invoices', params],
    queryFn: () => invoiceService.list(params),
    placeholderData: keepPreviousData,
  });
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border px-3 py-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Invoice, customer or order no."
          label="Search invoices"
        />
      </div>
      {list.isError ? (
        <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
      ) : (
        <DataTable
          caption="Tax invoices, newest first"
          columns={COLUMNS}
          rows={list.data?.data ?? []}
          rowKey={(i) => i.id}
          isLoading={list.isPending}
          onRowClick={(i) => navigate(`/invoices/${i.id}`)}
          emptyState={<EmptyState title={debounced ? 'No invoices match' : 'No invoices yet'} />}
        />
      )}
      {list.data ? <Pagination meta={list.data.meta} onPageChange={setPage} /> : null}
    </Card>
  );
}
