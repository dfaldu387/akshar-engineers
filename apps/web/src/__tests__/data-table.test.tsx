import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { DataTable, type Column } from '../components/common/data-table';

interface Row {
  no: string;
  kg: number | null;
}
const COLUMNS: Column<Row>[] = [
  { key: 'no', header: 'PO No.', sort: (r) => r.no, cell: (r) => r.no },
  { key: 'kg', header: 'Kg', sort: (r) => r.kg, cell: (r) => r.kg ?? '—' },
  { key: 'actions', header: 'Actions', cell: () => null },
];
const ROWS: Row[] = [
  { no: 'PO/154', kg: 9 },
  { no: 'PO/8', kg: null },
  { no: 'PO/21', kg: 100 },
];
const table = (rows = ROWS, more = {}) => (
  <DataTable caption="Orders" columns={COLUMNS} rows={rows} rowKey={(r) => r.no} {...more} />
);
const numbers = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0]!.textContent);

beforeEach(() => window.localStorage.clear());

it('sorts up, down and back to the first order, with blanks last', async () => {
  const user = userEvent.setup();
  render(table());
  const heading = screen.getByRole('button', { name: 'PO No.' });
  await user.click(heading);
  expect(numbers()).toEqual(['PO/8', 'PO/21', 'PO/154']);
  expect(screen.getByRole('columnheader', { name: 'PO No.' })).toHaveAttribute('aria-sort', 'ascending');
  await user.click(heading);
  expect(numbers()).toEqual(['PO/154', 'PO/21', 'PO/8']);
  await user.click(heading);
  expect(numbers()).toEqual(['PO/154', 'PO/8', 'PO/21']);
  await user.click(screen.getByRole('button', { name: 'Kg' }));
  await user.click(screen.getByRole('button', { name: 'Kg' }));
  expect(numbers()).toEqual(['PO/21', 'PO/154', 'PO/8']);
  expect(screen.queryByRole('button', { name: 'Actions' })).not.toBeInTheDocument();
});

it('offers rows per page on a long table and remembers the choice', async () => {
  const user = userEvent.setup();
  const rows = Array.from({ length: 30 }, (_, i) => ({ no: `PO/${i + 1}`, kg: i }));
  const { unmount } = render(table(rows));
  expect(numbers()).toHaveLength(25);
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(numbers()).toHaveLength(5);
  await user.selectOptions(screen.getByLabelText('Rows per page'), '10');
  expect(numbers()).toHaveLength(10);
  unmount();
  render(table(rows));
  expect(numbers()).toHaveLength(10);
});

it('leaves sorting to the server when the list comes page by page', async () => {
  const onSort = vi.fn();
  render(table(ROWS, { sorting: { sort: null, onSort } }));
  await userEvent.click(screen.getByRole('button', { name: 'Kg' }));
  expect(onSort).toHaveBeenCalledWith('kg');
  expect(numbers()).toEqual(['PO/154', 'PO/8', 'PO/21']);
});
