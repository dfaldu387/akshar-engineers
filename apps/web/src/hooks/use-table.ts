import { useEffect, useState } from 'react';

export interface TableSort {
  by: string;
  dir: 'asc' | 'desc';
}

const SIZE_KEY = 'akshar-rows-per-page';
export const PAGE_SIZES = [10, 25, 50, 100];

function savedSize(): number {
  try {
    const size = Number(window.localStorage.getItem(SIZE_KEY));
    return PAGE_SIZES.includes(size) ? size : 25;
  } catch {
    return 25;
  }
}

/** Rows per page, remembered in this browser for every table that does not ask for a size of its own. */
export function usePageSize(own?: number) {
  const [size, setSize] = useState(() => own ?? savedSize());
  const change = (next: number) => {
    setSize(next);
    if (own !== undefined) return;
    try {
      window.localStorage.setItem(SIZE_KEY, String(next));
    } catch {
      /* Storage can be blocked; the choice then lasts until the page is left. */
    }
  };
  return [size, change] as const;
}

/** A header click sorts up, then down, then goes back to the list's own order. */
export function nextSort(sort: TableSort | null, by: string): TableSort | null {
  if (sort?.by !== by) return { by, dir: 'asc' };
  return sort.dir === 'asc' ? { by, dir: 'desc' } : null;
}

/** Page, rows per page and sorting of a list the server sends one page at a time. `resetOn`: its search and filters. */
export function useTable(resetOn: unknown[] = [], ownSize?: number) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize(ownSize);
  const [sort, setSort] = useState<TableSort | null>(null);
  const filters = JSON.stringify(resetOn);
  useEffect(() => setPage(1), [filters, pageSize, sort]);
  return {
    params: { page, pageSize, ...(sort ? { sortBy: sort.by, sortDir: sort.dir } : {}) },
    sorting: { sort, onSort: (by: string) => setSort(nextSort(sort, by)) },
    paging: { onPageChange: setPage, onPageSizeChange: setPageSize },
  };
}
