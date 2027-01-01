import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SalesOrderLine, WorkOrderDetail } from '@akshar/shared';
import { RouteCardPrint } from '../features/planning/route-card-print';
import { WorkOrderFormDialog } from '../features/planning/work-order-form-dialog';
import { WorkOrdersPage } from '../features/planning/work-orders-page';
import { PurchaseOrderForm } from '../features/purchase/purchase-order-form';
import { GoodsReceiptForm } from '../features/purchase/goods-receipt-form';
import { RemarkBox } from '../features/sales/remark-box';
import { ItemMasterPage } from '../features/stock/items-page';

vi.mock('../hooks/use-auth', () => ({
  useAuth: () => ({ admin: { company: { name: 'Akshar Engineers', stateCode: '24' } }, can: () => true }),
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

describe('purchase order form', () => {
  const party = (id: string, name: string, contactPerson: string | null) => ({
    id,
    name,
    contactPerson,
    stateCode: '24',
  });
  const BAR = { id: 'b', type: 'material', materialKind: 'bar', name: 'Ø48 BAR', metal: 'SS316L', size: null };

  it('fills the reference from the supplier and the HSN code from the material', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const data = url.includes('/items/')
          ? [{ ...BAR, hsnCode: '722220', code: 'R04' }]
          : [party('a', 'Alfa', 'Mr. Ashok'), party('b', 'Beta', 'Mr. Bhavin'), party('c', 'Ceta', null)];
        return new Response(JSON.stringify({ success: true, data }), { status: 200 });
      }),
    );
    const user = userEvent.setup();
    show(<PurchaseOrderForm onClose={() => {}} />);
    await screen.findByRole('option', { name: 'Alfa' });
    const supplier = screen.getByLabelText(/^Supplier/);
    const reference = screen.getByLabelText('Your reference');
    await user.selectOptions(supplier, 'Alfa');
    expect(reference).toHaveValue('Mr. Ashok');
    await user.selectOptions(supplier, 'Beta');
    expect(reference).toHaveValue('Mr. Bhavin');
    await user.selectOptions(supplier, 'Ceta');
    expect(reference).toHaveValue('');
    // What somebody typed is left alone.
    await user.type(reference, 'Quotation 12');
    await user.selectOptions(supplier, 'Alfa');
    expect(reference).toHaveValue('Quotation 12');

    await user.click(screen.getByRole('combobox', { name: 'Pick from Item Master' }));
    await user.click(screen.getByRole('option', { name: /Ø48 BAR/ }));
    expect(screen.getByLabelText('HSN code, item 1')).toHaveValue('722220');
  });
});

describe('Item Master form', () => {
  it('asks for the fields of the chosen type', async () => {
    const fetchMock = mockFetch();
    const user = userEvent.setup();
    show(<ItemMasterPage />);
    await user.click(screen.getByRole('button', { name: /New raw material/ }));
    const form = within(await screen.findByRole('dialog'));
    const kind = form.getByLabelText(/^Type/);
    const size = () => form.queryByLabelText('Size');
    expect(form.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Choose a type',
      'RM-Bar',
      'RM-Casting',
      'Ready Made',
      'Other',
    ]);
    for (const [name, sized] of [
      ['RM-Bar', false],
      ['Ready Made', true],
      ['Other', false],
      ['RM-Casting', true],
    ] as const) {
      await user.selectOptions(kind, name);
      expect(Boolean(size()), name).toBe(sized);
      for (const label of [/^Item code/, /^Item name/, /^Metal/, /^HSN code/]) form.getByLabelText(label);
    }
    await user.type(size()!, 'Ø102');
    await user.selectOptions(kind, 'RM-Bar');
    await user.type(form.getByLabelText(/^Item name/), 'Ø20 BAR');
    await user.type(form.getByLabelText(/^Metal/), 'SS304');
    await user.type(form.getByLabelText(/^HSN code/), '722220');
    await user.click(form.getByRole('button', { name: 'Add to list' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.body)).toBe(true));
    const sent = fetchMock.mock.calls.find(([, i]) => i?.body)![1]!;
    expect(JSON.parse(String(sent.body))).toMatchObject({
      type: 'material',
      materialKind: 'bar',
      hsnCode: '722220',
      size: null,
    });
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

describe('process route card', () => {
  const ids = ['c', 'd', 'e', 'f'].map((c) => `0190f1a0-0000-4000-8000-00000000000${c}`);
  const stage = (name: string, type: string, status = 'pending') =>
    ({
      id: ids[['cutting', 'turning', 'milling', 'dispatch'].indexOf(type)],
      name,
      type,
      status,
      startedOn: status === 'done' ? '2026-12-06' : null,
    }) as never;
  const wo = {
    id: 'w',
    woNo: 'R-2814',
    customerCode: '068',
    partName: 'STEM',
    category: 'stem',
    metal: 'SS304',
    heatNo: '265042',
    cardDate: '2026-12-01',
    orderQty: 100,
    jobQty: 107,
    rawWeight: null,
    issuedKg: null,
    marking: null,
    materialIssues: [],
    stages: [
      stage('Cutting', 'cutting', 'done'),
      stage('Turning-1', 'turning', 'done'),
      stage('Milling-1', 'milling'),
      stage('Dispatch', 'dispatch'),
    ],
  } as unknown as WorkOrderDetail;
  const print = (over: object) => {
    render(<RouteCardPrint wo={{ ...wo, ...over } as WorkOrderDetail} />);
    return document.querySelector('.route-card')!;
  };

  it('prints the chosen processes only, and the marking as it was typed', () => {
    const steps = [...print({ marking: 'ae-265042' }).querySelectorAll('.route-step')];
    expect(steps.map((s) => s.firstElementChild!.textContent)).toEqual([
      'Cutting',
      'Turning-1',
      'Milling-1',
      'Dispatch',
    ]);
    expect(screen.getByText('ae-265042')).toBeInTheDocument();
  });

  it('leaves the marking box empty when nothing was typed', () => {
    expect(print({}).textContent).not.toMatch(/ae-/);
  });

  it('adds a missed process after the finished ones', async () => {
    const fetchMock = mockFetch({ id: 'w', woNo: 'R-2814' });
    show(<WorkOrderFormDialog workOrder={wo} onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cutting' }));
    await userEvent.click(screen.getByRole('button', { name: 'Turning' }));
    expect(screen.getByRole('button', { name: 'Move new Turning earlier' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Remove new Cutting' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move new Turning later' }));
    expect(screen.getByRole('button', { name: 'Move new Turning later' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Marking details'), 'ae-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.body)).toBe(true));
    const sent = fetchMock.mock.calls.find(([, i]) => i?.body)![1]!;
    expect(JSON.parse(String(sent.body))).toMatchObject({
      marking: 'ae-1',
      newStages: [{ type: 'turning', before: ids[3] }],
    });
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
      stages: [{ id: 's1', name: 'Dispatch', type: 'dispatch', status: 'pending', startedOn: null }],
    } as unknown as WorkOrderDetail;
    show(<WorkOrderFormDialog workOrder={old} onClose={() => {}} />);
    expect(screen.queryByLabelText(/Batch/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.body)).toBe(true));
    const sent = fetchMock.mock.calls.find(([, i]) => i?.body)![1]!;
    expect(JSON.parse(String(sent.body))).toMatchObject({ batchNo: 'G40L' });
  });
});
