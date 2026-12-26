import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  IssueJob,
  Item,
  Party,
  ProductionOptions,
  RejectionRegisterRow,
  StockList,
  UnbilledDispatch,
} from '@akshar/shared';
import { AuthContext, type AuthContextValue } from '../contexts/auth-context';
import { InvoiceForm } from '../features/invoices/invoice-form';
import { LogDialog } from '../features/production/production-log-page';
import { monthRange, ReportsPage } from '../features/reports/reports-page';
import { SalesOrderForm } from '../features/sales/sales-order-form';
import { MaterialIssueForm } from '../features/stock/material-issue-form';
import { buildCrumbs } from '../layouts/breadcrumbs';
import { NAV_ITEMS, visibleNav } from '../layouts/nav-config';
import { activitySummary } from '../lib/activity';
import { toCsv } from '../lib/csv';

const PNEUCON: Party = {
  id: '7b0f3f39-6f5c-4a57-9c1e-111111111111',
  code: 'P1',
  name: 'Pneucon',
  contactPerson: null,
  phone: null,
  email: null,
  gstin: null,
  stateCode: '27',
  address: null,
  isActive: true,
};

/** Answers GETs by path prefix and records everything sent. */
function mockApi(replies: Record<string, unknown>) {
  const sent: Array<{ url: string; method: string; body: unknown }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      sent.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null });
      const key = Object.keys(replies).find((k) => url.includes(k));
      return new Response(JSON.stringify({ success: true, data: key ? replies[key] : [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return sent;
}

function show(ui: React.ReactNode, permissions: string[] = [], at = '/') {
  const auth = {
    admin: { company: { name: 'Akshar Engineers', stateCode: '24' } },
    can: (...p: string[]) => p.every((x) => permissions.includes(x)),
  } as unknown as AuthContextValue;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>
        <AuthContext.Provider value={auth}>{ui}</AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
afterEach(() => vi.unstubAllGlobals());

describe('sales order form', () => {
  it('works out tax and total while typing and sends numbers, not text', async () => {
    const sent = mockApi({ '/customers/options': [PNEUCON], '/sales-orders': { id: 'x', orderNo: '1498' } });
    const user = userEvent.setup();
    const onClose = vi.fn();
    show(<SalesOrderForm onClose={onClose} />);
    await screen.findByRole('option', { name: 'P1 · Pneucon' });
    await user.selectOptions(screen.getByLabelText(/^Customer\b(?! PO)/), PNEUCON.id);
    const type = (label: string, text: string) => user.type(screen.getByLabelText(label), text);
    await type('Part name, item 1', '25 MM STEM');
    await type('Metal, item 1', 'SS304');
    await type('Qty, item 1', '100');
    await type('Rate (₹), item 1', '133');
    expect(screen.getByText('IGST 18%').nextSibling).toHaveTextContent('2,394.00');
    expect(screen.getByText('₹ 15,694.00')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const post = sent.find((s) => s.method === 'POST');
    expect(post?.body).toMatchObject({
      orderNo: null,
      customerId: PNEUCON.id,
      gstRate: 18,
      lines: [{ partName: '25 MM STEM', qty: 100, rate: 133, unitWeight: null }],
    });
  });

  it('fills an item from the parts list, using up the blank row first', async () => {
    const gland: Item = {
      id: 'g',
      type: 'other',
      code: null,
      name: '32 FB/40 RP GLAND',
      metal: 'SS410',
      size: 'Ø25',
      rawWeight: 0.042,
      finishWeight: null,
      drawingNo: null,
      drawingRev: null,
      note: null,
      isActive: true,
    };
    const bar: Item = { ...gland, id: 'b', type: 'material', name: '20 MM BLACK' };
    mockApi({ '/customers/options': [PNEUCON], '/items/options': [gland, bar] });
    show(<SalesOrderForm onClose={vi.fn()} />);
    const user = userEvent.setup();
    const picker = await screen.findByRole('combobox', { name: 'Pick a saved part' });
    await user.click(picker);
    // Bought material is not sold.
    expect(screen.getAllByRole('option', { name: /SS410/ })).toHaveLength(1);
    await user.click(screen.getByRole('option', { name: /GLAND/ }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Part name, item 1')).toHaveValue('32 FB/40 RP GLAND');
    expect(screen.getByLabelText('Wt./pc (kg), item 1')).toHaveValue(0.042);
    await user.type(picker, 'ball');
    expect(screen.getByText(/No saved part matches/)).toBeInTheDocument();
    await user.clear(picker);
    await user.type(picker, 'ss410 gland{Enter}');
    expect(picker).toHaveValue('');
    expect(screen.getByLabelText('Metal, item 2')).toHaveValue('SS410');
  });

  it('points at the item that is incomplete and sends nothing', async () => {
    const sent = mockApi({ '/customers/options': [PNEUCON] });
    const user = userEvent.setup();
    show(<SalesOrderForm onClose={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    await user.click(screen.getByRole('button', { name: 'Remove item 1' }));
    expect(screen.queryByLabelText('Qty, item 2')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save order' }));
    expect(await screen.findByText('Part name is required')).toBeInTheDocument();
    expect(sent.some((s) => s.method === 'POST')).toBe(false);
  });
});

it('production log entry shows target and efficiency before saving', async () => {
  mockApi({});
  const user = userEvent.setup();
  const options: ProductionOptions = {
    machines: [{ id: PNEUCON.id, code: 'T-2', process: 'turning', isActive: true }],
    workOrders: [{ woNo: 'S-1269', partName: 'BALL', metal: 'SS316', jobQty: 75 }],
    operators: [],
  };
  show(<LogDialog entry={null} draft={{}} options={options} onSaved={vi.fn()} onClose={vi.fn()} />);
  await user.type(screen.getByLabelText(/Work order/), 's-1269');
  await user.type(screen.getByLabelText(/Cycle time/), '90');
  await user.type(screen.getByLabelText(/Actual qty/), '360');
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent('BALL, SS316, job of 75.');
  expect(status).toHaveTextContent('720 min worked, target 480, efficiency 75.0%');
});

describe('tax invoice form', () => {
  const sent = (n: number, over = {}): UnbilledDispatch => ({
    id: `7b0f3f39-6f5c-4a57-9c1e-22222222222${n}`,
    customerId: PNEUCON.id,
    customerName: 'Pneucon',
    orderId: 'o',
    orderNo: '1498',
    poNo: null,
    partCode: null,
    partName: `STEM ${n}`,
    size: null,
    metal: 'SS304',
    dispatchedOn: '2026-12-20',
    qty: 100,
    rate: 56,
    gstRate: 18,
    hsnCode: null,
    ...over,
  });
  it('totals the ticked dispatches, copies the HSN code to blank rows and sends only what is ticked', async () => {
    const calls = mockApi({ '/customers/options': [PNEUCON], '/invoices': { id: 'i', invoiceNo: 'INV/26-27/1' } });
    const user = userEvent.setup();
    const onClose = vi.fn();
    // The last one has another GST rate, so it starts unticked
    show(
      <InvoiceForm
        dispatches={[sent(1), sent(2, { rate: 77 }), sent(3), sent(4, { gstRate: 12 })]}
        onClose={onClose}
      />,
    );
    expect(await screen.findByText('₹ 22,302.00')).toBeInTheDocument();
    expect(screen.getByLabelText('Include STEM 4, 100 pcs')).not.toBeChecked();
    await user.click(screen.getByLabelText('Include STEM 3, 100 pcs'));
    expect(screen.getByText('₹ 15,694.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create invoice' }));
    expect(await screen.findAllByText('HSN code has 4, 6 or 8 digits')).toHaveLength(2);
    await user.type(screen.getByLabelText('HSN code, STEM 1, 100 pcs'), '84819090');
    await user.click(screen.getByRole('button', { name: 'Create invoice' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      invoiceNo: null,
      customerId: PNEUCON.id,
      lines: [
        { dispatchId: sent(1).id, hsnCode: '84819090' },
        { dispatchId: sent(2).id, hsnCode: '84819090' },
      ],
    });
  });
});

it('material issue form starts from the metal of the job', async () => {
  const lotId = PNEUCON.id;
  const job: IssueJob = {
    id: 'w',
    woNo: 'R-1',
    partName: 'BALL',
    metal: 'CF8M',
    size: null,
    jobQty: 75,
    requiredKg: 150,
    issuedKg: 0,
    canIssue: true,
    out: [],
  };
  const stock: StockList = {
    items: [
      {
        id: lotId,
        receivedOn: '2026-12-01',
        receipt: null,
        itemCode: null,
        description: '65 MM Solid Ball',
        size: null,
        metal: 'CF8M',
        batchNo: null,
        heatNo: '772',
        qtyKg: 200,
        qtyNos: 100,
        balanceKg: 160.5,
        balanceNos: 80,
        value: null,
      },
    ],
    totals: { lots: 1, kg: 160.5, nos: 80, value: null },
  };
  const calls = mockApi({
    '/material-issues/job': job,
    '/stock': stock,
    '/material-issues': { id: 'm', issueNo: 'MI/1' },
  });
  const user = userEvent.setup();
  const onClose = vi.fn();
  show(<MaterialIssueForm kind="issue" woNo="R-1" onClose={onClose} />);
  expect(await screen.findByText(/Needs about 150 kg/)).toBeInTheDocument();
  await waitFor(() => expect(calls.some((c) => c.url.includes('/stock') && c.url.includes('search=CF8M'))).toBe(true));
  const label = '65 MM Solid Ball · CF8M · heat 772 · 160.5 kg / 80 nos left';
  await screen.findByRole('option', { name: label });
  await user.selectOptions(screen.getByLabelText('Material, item 1'), lotId);
  await user.type(screen.getByLabelText('Weight (kg), item 1'), '150');
  await user.type(screen.getByLabelText('Nos, item 1'), '75');
  await user.click(screen.getByRole('button', { name: 'Issue material' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
    kind: 'issue',
    woNo: 'R-1',
    lines: [{ lotId, qtyKg: 150, qtyNos: 75 }],
  });
});

describe('reports', () => {
  const row: RejectionRegisterRow = {
    workOrderId: 'w',
    woNo: 'S-1',
    dispatchedOn: '2026-12-20',
    category: 'ball',
    partName: '65 MM BALL',
    metal: 'CF8',
    totalQty: 200,
    okQty: 190,
    rejectedQty: 10,
    reasons: { sl: 2, crack: 0, turning: 8, milling: 0, other: 0, material: 0 },
  };
  it('offers only registers the role may see, with totals', async () => {
    const sent = mockApi({ '/reports/rejections': [row, { ...row, woNo: 'S-2' }] });
    show(<ReportsPage />, ['reports.view', 'planning.view'], '/reports?report=sales');
    const tabs = within(screen.getByRole('navigation', { name: 'Reports' }));
    expect(tabs.getAllByRole('button').map((b) => b.textContent)).toEqual(['Rejection']);
    expect(await screen.findByText('5.00%')).toBeInTheDocument();
    const table = screen.getAllByRole('table')[0]!;
    expect(within(table).getAllByRole('row').at(-1)).toHaveTextContent(/^Total40038020/);
    expect(sent.every((s) => !s.url.includes('/reports/sales'))).toBe(true);
  });
  it('knows month lengths across a year end', () => {
    expect(monthRange('2027-01-15', -1)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
  it('exports text safely', () => {
    expect(toCsv([['=1+1', 'a,"b"', -5, null, 'Ø17']])).toBe(`'=1+1,"a,""b""",-5,,Ø17`);
  });
});

it('puts the new pages in the menu and trail by permission', () => {
  const menu = (...held: string[]) =>
    visibleNav(NAV_ITEMS, (...p) => p.every((x) => held.includes(x))).map((i) => [i.id, i.children?.map((c) => c.id)]);
  expect(menu('production.view')).toEqual([['production', ['production-log', 'machine-plan']]]);
  expect(menu('sales.view', 'reports.view')).toEqual([
    ['sales', ['sales-orders', 'customers']],
    ['reports', undefined],
  ]);
  expect(menu('stock.view', 'invoices.view')).toEqual([
    ['sales', ['invoices']],
    ['store', ['items', 'stock', 'material-issues']],
  ]);
  expect(buildCrumbs('/goods-receipts/abc').map((c) => c.label)).toEqual(['Purchase', 'Goods Receipts', 'Details']);
  expect(activitySummary('goods_receipt.created', { ref: 'GRN/26-27/470' })).toBe('Received goods · GRN/26-27/470');
});
