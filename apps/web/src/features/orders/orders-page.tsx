import { useState, type ComponentType } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { ORDER_STATUSES, type OrderListItem, type PermissionKey } from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { FilterDropdown } from '../../components/common/filter-dropdown';
import { PageHeader } from '../../components/common/page-header';
import { Pagination } from '../../components/common/pagination';
import { PermissionGuard } from '../../components/common/permission-guard';
import { SearchInput } from '../../components/common/search-input';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { useLinkedSearch } from '../../hooks/use-linked-search';
import { useTable } from '../../hooks/use-table';
import { formatDay, formatMoney } from '../../lib/format';
import { cn } from '../../lib/utils';
import { orderService, type OrderPath } from '../../services/erp.service';
import { PurchaseOrderForm } from '../purchase/purchase-order-form';
import { SalesOrderForm } from '../sales/sales-order-form';
import { OrderStatusBadge, statusLabel } from './order-parts';

const TEXT = {
  'sales-orders': {
    title: 'Sales Orders',
    description: 'Customer orders and how much of each has been dispatched',
    create: 'New sales order',
    permission: 'sales.create' as PermissionKey,
    party: 'Customer',
    number: 'Order No.',
    reference: 'Customer PO',
    search: 'Order, customer or PO no.',
  },
  'purchase-orders': {
    title: 'Purchase Orders',
    description: 'Material on order from suppliers and what is still to come',
    create: 'New purchase order',
    permission: 'purchase.create' as PermissionKey,
    party: 'Supplier',
    number: 'PO No.',
    reference: 'Reference',
    search: 'PO no. or supplier',
  },
};
const FORMS: Record<OrderPath, ComponentType<{ onClose: () => void }>> = {
  'sales-orders': SalesOrderForm,
  'purchase-orders': PurchaseOrderForm,
};

function OrdersPage({ path }: { path: OrderPath }) {
  const text = TEXT[path];
  const Form = FORMS[path];
  const navigate = useNavigate();
  const [search, setSearch] = useLinkedSearch();
  const [status, setStatus] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const debounced = useDebouncedValue(search.trim(), 300);
  const table = useTable([debounced, status]);
  const params = {
    ...table.params,
    search: debounced,
    ...(status === 'overdue' ? { overdue: true } : { status }),
  };
  const list = useQuery({
    queryKey: [path, params],
    queryFn: () => orderService.list(path, params),
    placeholderData: keepPreviousData,
  });

  const columns: Column<OrderListItem>[] = [
    {
      key: 'number',
      sort: true,
      header: text.number,
      className: 'whitespace-nowrap',
      cell: (o) => (
        <Link
          to={`/${path}/${o.id}`}
          onClick={(e) => e.stopPropagation()}
          className="font-semibold tabular-nums text-primary hover:underline"
        >
          {o.number}
        </Link>
      ),
    },
    {
      key: 'date',
      sort: true,
      header: 'Date',
      className: 'whitespace-nowrap tabular-nums',
      cell: (o) => formatDay(o.orderDate),
    },
    {
      key: 'party',
      sort: true,
      header: text.party,
      cell: (o) => (
        <>
          <p className="font-medium">{o.partyName}</p>
          {o.partyCode ? <p className="text-xs text-muted-foreground">{o.partyCode}</p> : null}
        </>
      ),
    },
    { key: 'reference', sort: true, header: text.reference, hideBelow: 'lg', cell: (o) => o.reference ?? '—' },
    {
      key: 'pending',
      sort: true,
      header: 'Items pending',
      className: 'text-right tabular-nums',
      cell: (o) => `${o.status === 'open' || o.status === 'partial' ? o.pendingLines : 0} of ${o.lines}`,
    },
    {
      key: 'due',
      sort: true,
      header: 'Next due',
      className: 'whitespace-nowrap tabular-nums',
      cell: (o) => (
        <span className={cn(o.isOverdue && 'font-semibold text-destructive')}>
          {formatDay(o.dueDate)}
          {o.isOverdue ? <span className="block text-xs font-normal">Overdue</span> : null}
        </span>
      ),
    },
    {
      key: 'value',
      sort: true,
      header: 'Value (₹, before tax)',
      className: 'text-right tabular-nums',
      hideBelow: 'md',
      cell: (o) => formatMoney(o.value),
    },
    { key: 'status', sort: true, header: 'Status', cell: (o) => <OrderStatusBadge status={o.status} path={path} /> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title={text.title}
        description={text.description}
        actions={
          <PermissionGuard allOf={[text.permission]}>
            <Button onClick={() => setFormOpen(true)}>
              <Plus aria-hidden="true" /> {text.create}
            </Button>
          </PermissionGuard>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <SearchInput value={search} onChange={setSearch} placeholder={text.search} label={`Search ${text.title}`} />
          <FilterDropdown
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { label: 'All statuses', value: '' },
              { label: 'Overdue', value: 'overdue' },
              ...ORDER_STATUSES.map((s) => ({ label: statusLabel(s, path), value: s })),
            ]}
          />
        </div>
        {list.isError ? (
          <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
        ) : (
          <DataTable
            caption={text.title}
            columns={columns}
            rows={list.data?.data ?? []}
            rowKey={(o) => o.id}
            isLoading={list.isPending}
            sorting={table.sorting}
            onRowClick={(o) => navigate(`/${path}/${o.id}`)}
            emptyState={<EmptyState title={debounced || status ? 'No orders match' : 'No orders yet'} />}
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} {...table.paging} /> : null}
      </Card>
      {formOpen ? <Form onClose={() => setFormOpen(false)} /> : null}
    </div>
  );
}

export const SalesOrdersPage = () => <OrdersPage path="sales-orders" />;
export const PurchaseOrdersPage = () => <OrdersPage path="purchase-orders" />;
