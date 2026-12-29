import { useMemo, useState } from 'react';
import { PAGE_SIZES, nextSort, usePageSize, type TableSort } from './use-table';

export type SortValue = string | number | null | undefined;

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const isBlank = (v: SortValue) => v === null || v === undefined || v === '';

/** PO/26-27/8 comes before PO/26-27/154, and blanks stay last whichever way the column is sorted. */
export function sortRows<T>(rows: T[], value: (row: T) => SortValue, dir: TableSort['dir']): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((row) => ({ row, v: value(row) }))
    .sort((a, b) => {
      if (isBlank(a.v) || isBlank(b.v)) return Number(isBlank(a.v)) - Number(isBlank(b.v));
      const order =
        typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : collator.compare(String(a.v), String(b.v));
      return sign * order;
    })
    .map(({ row }) => row);
}

/** Sorting and paging for a table that already has all its rows. `meta` is null while one short page is enough. */
export function useLocalRows<T>(rows: T[], valueOf: (key: string) => ((row: T) => SortValue) | undefined) {
  const [sort, setSort] = useState<TableSort | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const value = sort ? valueOf(sort.by) : undefined;
  const sorted = useMemo(
    () => (sort && value ? sortRows(rows, value, sort.dir) : rows),
    // `value` is a new function on every render but always means the same column.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, sort],
  );
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, totalPages);
  return {
    sort,
    onSort: (by: string) => {
      setSort(nextSort(sort, by));
      setPage(1);
    },
    rows: sorted.slice((current - 1) * pageSize, current * pageSize),
    meta: rows.length > PAGE_SIZES[0]! ? { page: current, pageSize, total: rows.length, totalPages } : null,
    paging: { onPageChange: setPage, onPageSizeChange: setPageSize },
  };
}
