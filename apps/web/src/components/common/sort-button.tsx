import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import type { TableSort } from '../../hooks/use-table';
import { cn } from '../../lib/utils';

export const ariaSort = (sort: TableSort | null, by: string) =>
  sort?.by !== by ? ('none' as const) : sort.dir === 'asc' ? ('ascending' as const) : ('descending' as const);

/** Column heading that sorts the table when clicked. */
export function SortButton({
  by,
  sort,
  onSort,
  children,
}: {
  by: string;
  sort: TableSort | null;
  onSort: (by: string) => void;
  children: ReactNode;
}) {
  const active = sort?.by === by;
  const Icon = !active ? ChevronsUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(by)}
      title="Sort by this column"
      className={cn(
        'inline-flex items-center gap-1 rounded font-semibold hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active && 'text-foreground',
      )}
    >
      {children}
      <Icon className={cn('size-3.5 shrink-0', active ? 'text-primary' : 'opacity-50')} aria-hidden="true" />
    </button>
  );
}
