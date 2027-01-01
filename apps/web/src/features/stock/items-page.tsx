import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  ITEM_TYPE_LABELS,
  MATERIAL_KINDS,
  PART_CATEGORIES,
  itemSchema,
  type Item,
  type ItemGroup,
  type ItemInput,
  type MaterialKind,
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
import { Select } from '../../components/ui/input';
import { useDebouncedValue } from '../../hooks/use-debounced-value';
import { useLinkedSearch } from '../../hooks/use-linked-search';
import { useTable } from '../../hooks/use-table';
import { itemService } from '../../services/erp.service';

const TYPES = PART_CATEGORIES.map((value) => ({ value, label: ITEM_TYPE_LABELS[value] }));
const KINDS = Object.entries(MATERIAL_KINDS).map(([value, label]) => ({ value, label }));
const TEXT = {
  product: {
    title: 'Finish Product',
    description: 'Parts made and sold. Save each one once, then pick it on sales orders and work orders',
    one: 'finish product',
    many: 'finish products',
    fields: [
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
    ],
  },
  material: {
    title: 'Item Master',
    description: 'Raw material that is bought. Save each one once, then pick it on purchase orders and material issues',
    one: 'raw material',
    many: 'raw materials',
    fields: [
      {
        name: 'materialKind',
        label: 'Type',
        type: 'select',
        options: KINDS,
        required: true,
        wide: true,
        placeholder: 'Choose a type',
      },
      { name: 'code', label: 'Item code', wide: true },
      { name: 'name', label: 'Item name', required: true, wide: true, placeholder: 'e.g. Ø48 MM BLACK BAR' },
      { name: 'size', label: 'Size', placeholder: 'e.g. Ø102XØ60X77' },
      { name: 'metal', label: 'Metal', required: true, placeholder: 'e.g. SS316L' },
      { name: 'hsnCode', label: 'HSN code', placeholder: 'e.g. 722220' },
      { name: 'rawWeight', label: 'Weight (kg/pc)', type: 'number', step: '0.001' },
      { name: 'note', label: 'Note', type: 'textarea' },
    ],
  },
} satisfies Record<ItemGroup, { title: string; description: string; one: string; many: string; fields: FieldDef[] }>;
const ALL_FIELDS = [...new Set([...TEXT.product.fields, ...TEXT.material.fields].map((f) => f.name))];

/** Kinds with a size of their own. The size of a bar is part of its name. */
const SIZED: MaterialKind[] = ['casting', 'ready_made'];
/** Fields asked for. One that is not asked for still shows when the saved item has it, so nothing is hidden. */
function shownFields(group: ItemGroup, kind: unknown, item: Item | null): FieldDef[] {
  if (group === 'product') return TEXT.product.fields;
  return TEXT.material.fields.filter(({ name }) => {
    if (item && item[name as keyof Item]) return true;
    if (name === 'size') return SIZED.includes(kind as MaterialKind);
    return name !== 'rawWeight' && name !== 'note';
  });
}

function ItemForm({ group, item, onClose }: { group: ItemGroup; item: Item | null; onClose: () => void }) {
  const text = TEXT[group];
  return (
    <RecordDialog<ItemInput>
      schema={itemSchema}
      defaults={
        item ?? {
          ...Object.fromEntries(ALL_FIELDS.map((name) => [name, ''])),
          type: group === 'material' ? 'material' : 'ball',
          isActive: true,
        }
      }
      title={item ? `Edit ${item.name}` : `New ${text.one}`}
      description={item ? 'Orders already made keep the details they were saved with.' : undefined}
      submitLabel={item ? 'Save changes' : 'Add to list'}
      size="lg"
      onClose={onClose}
      onSave={async (input) => {
        // A size typed before the type was changed is not on the form any more, so it is not saved.
        const size = shownFields(group, input.materialKind, item).some((f) => f.name === 'size') ? input.size : null;
        await itemService.save(item?.id ?? null, { ...input, size });
        toast.success(`${input.name} saved`);
      }}
    >
      {(form) => (
        <div className="space-y-3">
          <FieldGrid fields={shownFields(group, form.watch('materialKind'), item)} form={form} />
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

const TYPE_COLUMN: Column<Item> = {
  key: 'type',
  sort: true,
  header: 'Type',
  className: 'whitespace-nowrap',
  cell: (i) => ITEM_TYPE_LABELS[i.type],
};
const KIND_COLUMN: Column<Item> = {
  key: 'kind',
  sort: true,
  header: 'Type',
  className: 'whitespace-nowrap',
  cell: (i) => (i.materialKind ? MATERIAL_KINDS[i.materialKind] : '—'),
};
const HSN_COLUMN: Column<Item> = {
  key: 'hsn',
  sort: true,
  header: 'HSN code',
  className: 'tabular-nums',
  hideBelow: 'md',
  cell: (i) => i.hsnCode ?? '—',
};
const DRAWING_COLUMN: Column<Item> = {
  key: 'drawing',
  sort: true,
  header: 'Drawing No.',
  hideBelow: 'lg',
  cell: (i) => i.drawingNo ?? '—',
};

const WEIGHT_COLUMN: Column<Item> = {
  key: 'weight',
  sort: true,
  header: 'Raw wt. (kg/pc)',
  className: 'text-right tabular-nums',
  hideBelow: 'lg',
  cell: (i) => i.rawWeight?.toFixed(3) ?? '—',
};

function ItemsPage({ group }: { group: ItemGroup }) {
  const text = TEXT[group];
  const isProduct = group === 'product';
  const [search, setSearch] = useLinkedSearch();
  const [type, setType] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const debounced = useDebouncedValue(search.trim(), 300);
  const table = useTable([debounced, type, includeInactive]);
  const params = {
    ...table.params,
    search: debounced,
    group,
    [isProduct ? 'type' : 'materialKind']: type || undefined,
    includeInactive,
  };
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
      header: isProduct ? 'RM size' : 'Size',
      className: 'whitespace-nowrap',
      hideBelow: 'md',
      cell: (i) => i.size ?? '—',
    },
    isProduct ? TYPE_COLUMN : KIND_COLUMN,
    { key: 'code', sort: true, header: isProduct ? 'Code' : 'Item code', hideBelow: 'md', cell: (i) => i.code ?? '—' },
    ...(isProduct ? [WEIGHT_COLUMN, DRAWING_COLUMN] : [HSN_COLUMN]),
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
        title={text.title}
        description={text.description}
        actions={
          <PermissionGuard allOf={['stock.edit']}>
            <Button onClick={() => setEditing('new')}>
              <Plus aria-hidden="true" /> New {text.one}
            </Button>
          </PermissionGuard>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={isProduct ? 'Name, code, metal, size, drawing' : 'Name, code, metal, size, HSN'}
            label={`Search ${text.many}`}
          />
          <div className="w-44">
            <Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {(isProduct ? TYPES : KINDS).map((t) => (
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
            caption={text.title}
            columns={columns}
            rows={list.data?.data ?? []}
            rowKey={(i) => i.id}
            isLoading={list.isPending}
            sorting={table.sorting}
            emptyState={<EmptyState title={debounced || type ? 'Nothing matches' : `No ${text.many} yet`} />}
          />
        )}
        {list.data ? <Pagination meta={list.data.meta} {...table.paging} /> : null}
      </Card>
      {editing ? (
        <ItemForm group={group} item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
}

export const FinishProductPage = () => <ItemsPage group="product" />;
export const ItemMasterPage = () => <ItemsPage group="material" />;
