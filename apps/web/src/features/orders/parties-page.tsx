import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  GST_STATES,
  customerSchema,
  supplierSchema,
  type Party,
  type PartyInput,
  type PermissionKey,
} from '@akshar/shared';
import { DataTable, type Column } from '../../components/common/data-table';
import { PageHeader } from '../../components/common/page-header';
import { Pagination } from '../../components/common/pagination';
import { PermissionGuard } from '../../components/common/permission-guard';
import { FieldGrid, RecordDialog, type FieldDef } from '../../components/common/record-dialog';
import { SearchInput } from '../../components/common/search-input';
import { EmptyState, ErrorState } from '../../components/common/state-views';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { useAuth } from '../../hooks/use-auth';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { useLinkedSearch } from '../../hooks/use-linked-search';
import { useTable } from '../../hooks/use-table';
import { partyService, type PartyPath } from '../../services/erp.service';

const TEXT = {
  customers: {
    one: 'customer',
    title: 'Customers',
    module: 'sales',
    description: 'Codes, states and cities used on sales orders',
    search: 'Name, code or city',
  },
  suppliers: {
    one: 'supplier',
    title: 'Suppliers',
    module: 'purchase',
    description: 'External providers used on purchase orders',
    search: 'Name, code or GSTIN',
  },
};
const STATES = Object.entries(GST_STATES).map(([value, label]) => ({ value, label: `${value} · ${label}` }));

const SUPPLIER_CONTACT: FieldDef[] = [
  { name: 'contactPerson', label: 'Contact person' },
  { name: 'phone', label: 'Phone' },
  { name: 'email', label: 'Email', type: 'email', wide: true },
  { name: 'address', label: 'Address', type: 'textarea' },
];

/** Details a customer already has but the form does not show (GSTIN, phone, address) are sent back unchanged. */
function PartyForm({ path, party, onClose }: { path: PartyPath; party: Party | null; onClose: () => void }) {
  const { one } = TEXT[path];
  const isCustomer = path === 'customers';
  const homeState = useAuth().admin?.company.stateCode;
  const fields: FieldDef[] = [
    { name: 'name', label: 'Name', required: true, wide: true },
    { name: 'code', label: `${isCustomer ? 'Customer' : 'Supplier'} code`, required: isCustomer, wide: isCustomer },
    ...(isCustomer ? [] : [{ name: 'gstin', label: 'GSTIN' }]),
    {
      name: 'stateCode',
      label: 'State (place of supply)',
      type: 'select',
      options: STATES,
      required: true,
      wide: true,
    },
    ...(isCustomer ? [{ name: 'city', label: 'City', wide: true }] : SUPPLIER_CONTACT),
  ];
  return (
    <RecordDialog<PartyInput>
      schema={isCustomer ? customerSchema : supplierSchema}
      defaults={
        party ??
        Object.assign(Object.fromEntries(fields.map((f) => [f.name, ''])), {
          stateCode: homeState ?? '24',
          isActive: true,
        })
      }
      title={party ? `Edit ${party.name}` : `New ${one}`}
      submitLabel={party ? 'Save changes' : `Add ${one}`}
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        await partyService.save(path, party?.id ?? null, input);
        toast.success(`${input.name} saved`);
      }}
    >
      {(form) => (
        <div className="space-y-3">
          <FieldGrid fields={fields} form={form} />
          {party ? (
            <label className="flex w-fit items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" {...form.register('isActive')} />
              Active (offered on new orders)
            </label>
          ) : null}
        </div>
      )}
    </RecordDialog>
  );
}

const STATE_COLUMN: Column<Party> = {
  key: 'state',
  sort: true,
  header: 'State',
  hideBelow: 'md',
  cell: (p) => GST_STATES[p.stateCode],
};
const CUSTOMER_COLUMNS: Column<Party>[] = [
  STATE_COLUMN,
  { key: 'city', sort: true, header: 'City', cell: (p) => p.city ?? '—' },
];
const SUPPLIER_COLUMNS: Column<Party>[] = [
  { key: 'gstin', sort: true, header: 'GSTIN', className: 'tabular-nums', cell: (p) => p.gstin ?? '—' },
  STATE_COLUMN,
  {
    key: 'contact',
    sort: true,
    header: 'Contact',
    hideBelow: 'md',
    cell: (p) => [p.contactPerson, p.phone].filter(Boolean).join(' · ') || '—',
  },
];

function PartiesPage({ path }: { path: PartyPath }) {
  const text = TEXT[path];
  const [search, setSearch] = useLinkedSearch();
  const [includeInactive, setIncludeInactive] = useState(false);
  const [editing, setEditing] = useState<Party | 'new' | null>(null);
  const debounced = useDebouncedValue(search.trim(), 300);
  const table = useTable([debounced, includeInactive]);
  const params = { ...table.params, search: debounced, includeInactive };
  const list = useQuery({
    queryKey: [path, params],
    queryFn: () => partyService.list(path, params),
    placeholderData: keepPreviousData,
  });
  const columns: Column<Party>[] = [
    {
      key: 'code',
      sort: true,
      header: 'Code',
      className: 'whitespace-nowrap font-semibold',
      cell: (p) => p.code ?? '—',
    },
    {
      key: 'name',
      sort: true,
      header: 'Name',
      cell: (p) => (
        <span className="font-medium">
          {p.name} {p.isActive ? null : <Badge tone="neutral">Inactive</Badge>}
        </span>
      ),
    },
    ...(path === 'customers' ? CUSTOMER_COLUMNS : SUPPLIER_COLUMNS),
    {
      key: 'edit',
      header: <span className="sr-only">Actions</span>,
      className: 'w-10 text-right',
      cell: (p) => (
        <PermissionGuard allOf={[`${text.module}.edit` as PermissionKey]}>
          <Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
            <Pencil aria-hidden="true" />
          </Button>
        </PermissionGuard>
      ),
    },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title={text.title}
        description={text.description}
        actions={
          <PermissionGuard allOf={[`${text.module}.create` as PermissionKey]}>
            <Button onClick={() => setEditing('new')}>
              <Plus aria-hidden="true" /> New {text.one}
            </Button>
          </PermissionGuard>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-2">
          <SearchInput value={search} onChange={setSearch} placeholder={text.search} label={`Search ${text.title}`} />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
            />
            Show inactive
          </label>
        </div>
        {list.isError ? (
          <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
        ) : (
          <DataTable
            caption={text.title}
            columns={columns}
            rows={list.data?.data ?? []}
            rowKey={(p) => p.id}
            isLoading={list.isPending}
            sorting={table.sorting}
            emptyState={<EmptyState title={debounced ? `No ${text.one} matches` : `No ${path} yet`} />}
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} {...table.paging} /> : null}
      </Card>
      {editing ? (
        <PartyForm path={path} party={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
}

export const CustomersPage = () => <PartiesPage path="customers" />;
export const SuppliersPage = () => <PartiesPage path="suppliers" />;
