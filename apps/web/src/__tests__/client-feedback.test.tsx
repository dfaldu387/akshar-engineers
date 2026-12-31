import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SalesOrderLine, WorkOrderDetail } from '@akshar/shared';
import { WorkOrderFormDialog } from '../features/planning/work-order-form-dialog';
import { WorkOrdersPage } from '../features/planning/work-orders-page';
import { GoodsReceiptForm } from '../features/purchase/goods-receipt-form';
import { RemarkBox } from '../features/sales/remark-box';

vi.mock('../hooks/use-auth', () => ({
  useAuth: () => ({ admin: null, can: () => true }),
  usePermission: () => true,
}));

function mockFetch(data: unknown = []) {
  const fetchMock = vi.fn(
    async (url: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          success: true,
          data: /options|open-lines/.test(url) ? [] : data,
          meta: { page: 1, pageSize: 25, total: 0, totalPages: 1 },
        }),
        { status: 200 },
      ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const show = (ui: React.ReactNode, at = '/') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
afterEach(() => vi.unstubAllGlobals());

describe('remark of an item', () => {
  const line = { id: 'l1', partName: 'STEM', remark: 'Old' } as SalesOrderLine;

  it('is saved once on Enter, and Escape brings the saved one back', async () => {
    const fetchMock = mockFetch({ lines: [] });
    show(<RemarkBox orderId="o1" line={line} />);
    const box = screen.getByLabelText('Remark for STEM');
    await userEvent.type(box, ' text{Escape}');
    expect(box).toHaveValue('Old');
    await userEvent.type(box, ', urgent{Enter}');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await userEvent.tab();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain('/sales-orders/o1/lines/l1');
    expect(JSON.parse(String(init!.body))).toEqual({ remark: 'Old, urgent' });
  });
});

describe('WIP', () => {
  const asked = (f: ReturnType<typeof mockFetch>) => f.mock.calls.map(([url]) => url).filter((u) => u.includes('?'));

  it('starts with work in progress, and shows every status when opened from the search', async () => {
    const plain = mockFetch();
    const first = show(<WorkOrdersPage />, '/work-orders');
    expect(await screen.findByText('No work in progress')).toBeInTheDocument();
    expect(asked(plain)[0]).toContain('state=open');
    first.unmount();
    const linked = mockFetch();
    show(<WorkOrdersPage />, '/work-orders?q=R-2140');
    await screen.findByText('No work orders match');
    expect(asked(linked).some((u) => u.includes('state=open'))).toBe(false);
  });
});

describe('fields the client asked to remove', () => {
  it('leaves challan and batch out of a goods receipt', () => {
    mockFetch();
    show(<GoodsReceiptForm onClose={() => {}} />);
    expect(screen.queryByLabelText(/Challan|Batch/)).toBeNull();
    for (const label of ['Invoice No.', 'Invoice date', 'Heat No., item 1', 'Received kg, item 1']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });

  it('leaves batch out of a work order, but keeps the number of an older card on saving', async () => {
    const fetchMock = mockFetch({ id: 'w', woNo: 'S-1' });
    const old = {
      id: 'w',
      woNo: 'S-1',
      customerCode: 'M6',
      partName: 'STEM',
      category: 'stem',
      metal: 'SS316',
      cardDate: '2026-12-01',
      orderQty: 10,
      jobQty: 10,
      batchNo: 'G40L',
      materialIssues: [],
    } as unknown as WorkOrderDetail;
    show(<WorkOrderFormDialog workOrder={old} onClose={() => {}} />);
    expect(screen.queryByLabelText(/Batch/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.body)).toBe(true));
    const sent = fetchMock.mock.calls.find(([, i]) => i?.body)![1]!;
    expect(JSON.parse(String(sent.body))).toMatchObject({ batchNo: 'G40L' });
  });
});
