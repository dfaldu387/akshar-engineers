import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { ITEM_TYPES, ITEM_TYPE_LABELS, itemSchema, type Item, type ItemInput } from '@akshar/shared';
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
import { Select } from '../../components/ui/input';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { useLinkedSearch } from '../../hooks/use-linked-search';
import { useTable } from '../../hooks/use-table';
import { itemService } from '../../services/erp.service';

const TYPES = ITEM_TYPES.map((value) => ({ value, label: ITEM_TYPE_LABELS[value] }));
const FIELDS: FieldDef[] = [
  { name: 'name', label: 'Name', required: true, wide: true, placeholder: 'e.g. 25 MM BV SOLID BALL' },
  { name: 'type', label: 'Type', type: 'select', options: TYPES, required: true },
  { name: 'code', label: 'Code' },
  { name: 'metal', label: 'Metal', required: true, placeholder: 'e.g. SS316' },
  { name: 'size', label: 'RM size', placeholder: 'e.g. Ø34 X 115' },
  { name: 'rawWeight', label: 'Raw weight (kg/pc)', type: 'number', step: '0.001' },
  { name: 'finishWeight', label: 'Finish weight (kg/pc)', type: 'number', step: '0.001' },
  { name: 'drawingNo', label: 'Drawing No.', wide: true },
  { name: 'drawingRev', label: 'Drawing rev.' },
  { name: 'note', label: 'Note', type: 'textarea' },
];

function ItemForm({ item, onClose }: { item: Item | null; onClose: () => void }) {
  return (
    <RecordDialog<ItemInput>
      schema={itemSchema}
      defaults={item ?? { ...Object.fromEntries(FIELDS.map((f) => [f.name, ''])), type: 'ball', isActive: true }}
      title={item ? `Edit ${item.name}` : 'New part or material'}
      description={item ? 'Orders already made keep the details they were saved with.' : undefined}
      submitLabel={item ? 'Save changes' : 'Add to list'}
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        await itemService.save(item?.id ?? null, input);
        toast.success(`${input.name} saved`);
      }}
    >
      {(form) => (
        <div className="space-y-3">
          <FieldGrid fields={FIELDS} form={form} />
          {item ? (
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

export function ItemsPage() {
  const [search, setSearch] = useLinkedSearch();
  const [type, setType] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const debounced = useDebouncedValue(search.trim(), 300);
  const table = useTable([debounced, type, includeInactive]);
  const params = { ...table.params, search: debounced, type: type || undefined, includeInactive };
  const list = useQuery({
    queryKey: ['items', params],
    queryFn: () => itemService.list(params),
    placeholderData: keepPreviousData,
  });
  const columns: Column<Item>[] = [
    {
      key: 'name',
      sort: true,
      header: 'Name',
      cell: (i) => (
        <span className="font-medium">
          {i.name} {i.isActive ? null : <Badge tone="neutral">Inactive</Badge>}
        </span>
      ),
    },
    { key: 'metal', sort: true, header: 'Metal', className: 'whitespace-nowrap', cell: (i) => i.metal },
    {
      key: 'size',
      sort: true,
      header: 'RM size',
      className: 'whitespace-nowrap',
      hideBelow: 'md',
      cell: (i) => i.size ?? '—',
    },
    { key: 'type', sort: true, header: 'Type', className: 'whitespace-nowrap', cell: (i) => ITEM_TYPE_LABELS[i.type] },
    { key: 'code', sort: true, header: 'Code', hideBelow: 'md', cell: (i) => i.code ?? '—' },
    {
      key: 'weight',
      sort: true,
      header: 'Raw wt. (kg/pc)',
      className: 'text-right tabular-nums',
      hideBelow: 'lg',
      cell: (i) => i.rawWeight?.toFixed(3) ?? '—',
    },
    { key: 'drawing', sort: true, header: 'Drawing No.', hideBelow: 'lg', cell: (i) => i.drawingNo ?? '—' },
    {
      key: 'edit',
      header: <span className="sr-only">Actions</span>,
      className: 'w-10 text-right',
      cell: (i) => (
        <PermissionGuard allOf={['stock.edit']}>
          <Button variant="ghost" size="icon" aria-label={`Edit ${i.name}, ${i.metal}`} onClick={() => setEditing(i)}>
            <Pencil aria-hidden="true" />
          </Button>
        </PermissionGuard>
      ),
    },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Parts & Materials"
        description="Save each part or material once, then pick it on orders, work orders and stock entries"
        actions={
          <PermissionGuard allOf={['stock.edit']}>
            <Button onClick={() => setEditing('new')}>
              <Plus aria-hidden="true" /> New part or material
            </Button>
          </PermissionGuard>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Name, code, metal, size, drawing"
            label="Search parts and materials"
          />
          <div className="w-44">
            <Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </div>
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
            caption="Parts and materials"
            columns={columns}
            rows={list.data?.data ?? []}
            rowKey={(i) => i.id}
            isLoading={list.isPending}
            sorting={table.sorting}
            emptyState={<EmptyState title={debounced || type ? 'Nothing matches' : 'No parts or materials yet'} />}
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} {...table.paging} /> : null}
      </Card>
      {editing ? <ItemForm item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
