import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SearchGroup } from '@akshar/shared';
import { GlobalSearch } from '../components/layout/global-search';
import { searchService } from '../services/search.service';

const access = vi.hoisted(() => ({ can: (_: string): boolean => true }));
vi.mock('../hooks/use-auth', () => ({ useAuth: () => access }));

const GROUPS: SearchGroup[] = [
  { kind: 'work_orders', total: 1, hits: [{ id: 'w1', title: 'R-2140', detail: 'A11' }] },
  { kind: 'customers', total: 9, hits: [{ id: 'c1', title: 'A&B Valves', detail: 'AB' }] },
];
const Where = () => {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
};
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <GlobalSearch />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const box = () => screen.getByRole('combobox', { name: 'Search the ERP' });

describe('search of the top bar', () => {
  beforeEach(() => {
    access.can = () => true;
    vi.restoreAllMocks();
  });

  it('opens the first result on Enter, even when pressed before it arrived', async () => {
    const find = vi.spyOn(searchService, 'find').mockResolvedValue(GROUPS);
    show();
    await userEvent.type(box(), 'r-2140{Enter}');
    await waitFor(() => expect(screen.getByText('/work-orders/w1')).toBeInTheDocument());
    expect(find).toHaveBeenCalledTimes(1);
    expect(box()).toHaveValue('');
  });

  it('moves with the arrow keys and opens a customer or a whole list filtered', async () => {
    vi.spyOn(searchService, 'find').mockResolvedValue(GROUPS);
    show();
    await userEvent.type(box(), 'valve');
    await screen.findByRole('option', { name: /A&B Valves/ });
    await waitFor(() => expect(screen.queryByText('Searching…')).toBeNull());
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(screen.getByText('/customers?q=A%26B+Valves')).toBeInTheDocument();
    await userEvent.type(box(), 'valve');
    await userEvent.click(await screen.findByRole('option', { name: 'See all 9' }));
    expect(screen.getByText('/customers?q=valve')).toBeInTheDocument();
  });

  it('says when nothing is found, and does not ask for one letter', async () => {
    const find = vi.spyOn(searchService, 'find').mockResolvedValue([]);
    show();
    await userEvent.type(box(), 'z');
    await new Promise((r) => setTimeout(r, 350));
    expect(find).not.toHaveBeenCalled();
    await userEvent.type(box(), 'z');
    expect(await screen.findByText('Nothing found for “zz”')).toBeInTheDocument();
  });

  it('is not there for someone who may see no records', () => {
    access.can = () => false;
    show();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
