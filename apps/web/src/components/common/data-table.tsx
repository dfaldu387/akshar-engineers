import type { ReactNode } from 'react';
import { useLocalRows, type SortValue } from '../../hooks/use-local-rows';
import type { TableSort } from '../../hooks/use-table';
import { cn } from '../../lib/utils';
import { Pagination } from './pagination';
import { SortButton, ariaSort } from './sort-button';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  hideBelow?: 'md' | 'lg';
  /** Makes the heading sort. Give the value to compare, or `true` in a list that only the server sorts. */
  sort?: true | ((row: T) => SortValue);
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  caption: string;
  isLoading?: boolean;
  emptyState?: ReactNode;
  onRowClick?: (row: T) => void;
  /** Set when the server sorts and pages the list (useTable). Without it the table does both itself. */
  sorting?: { sort: TableSort | null; onSort: (by: string) => void };
}

/** A sortable column of a server list is sent as its `key`, so the API must know that key. Semantic table with sticky header, responsive column hiding and an accessible caption. */
export function DataTable<T>({
  columns,
  rows: allRows,
  rowKey,
  caption,
  isLoading,
  emptyState,
  onRowClick,
  sorting,
}: DataTableProps<T>) {
  const local = useLocalRows(allRows, (key) => {
    const sort = columns.find((c) => c.key === key)?.sort;
    return typeof sort === 'function' ? sort : undefined;
  });
  const rows = sorting ? allRows : local.rows;
  const { sort, onSort } = sorting ?? local;
  return (
    <>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="border-b border-border bg-muted/70 text-xs text-muted-foreground">
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={c.sort ? ariaSort(sort, c.key) : undefined}
                  className={cn(
                    'whitespace-nowrap px-3 py-2 font-semibold',
                    c.className,
                    c.hideBelow === 'md' && 'hidden md:table-cell',
                    c.hideBelow === 'lg' && 'hidden lg:table-cell',
                  )}
                >
                  {c.sort ? (
                    <SortButton by={c.key} sort={sort} onSort={onSort}>
                      {c.header}
                    </SortButton>
                  ) : (
                    c.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={columns.length} className="p-0">
                  <div className="space-y-3 p-5" role="status" aria-label="Loading">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="h-10 w-full animate-pulse rounded-md bg-muted" />
                    ))}
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length}>{emptyState}</td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className={cn('transition-colors hover:bg-muted/40', onRowClick && 'cursor-pointer')}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((c) => (
                    <td
                      key={c.key}
                      className={cn(
                        'px-3 py-2 align-middle text-foreground',
                        c.className,
                        c.hideBelow === 'md' && 'hidden md:table-cell',
                        c.hideBelow === 'lg' && 'hidden lg:table-cell',
                      )}
                    >
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {!sorting && !isLoading && local.meta ? <Pagination meta={local.meta} {...local.paging} /> : null}
    </>
  );
}
