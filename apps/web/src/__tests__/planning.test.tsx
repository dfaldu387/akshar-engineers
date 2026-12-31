import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_STAGE_LIMITS,
  STAGE_TYPES,
  type PlanningBoard,
  type WorkOrderDetail,
  type WorkOrderListItem,
} from '@akshar/shared';
import { AuthContext, type AuthContextValue } from '../contexts/auth-context';
import { PlanningPage } from '../features/planning/planning-page';
import { StageActionDialog } from '../features/planning/stage-action-dialog';
import { WorkOrderFormDialog } from '../features/planning/work-order-form-dialog';

const job = (woNo: string, type: 'turning' | 'inspection', days: number): WorkOrderListItem => ({
  id: woNo,
  woNo,
  customerCode: 'M6',
  partName: `Part ${woNo}`,
  metal: 'SS316',
  poNo: null,
  orderQty: 70,
  jobQty: 75,
  deliveryDate: null,
  isOverdue: false,
  state: days > 3 ? 'stuck' : 'waiting',
  stagesTotal: 4,
  stagesDone: 1,
  current: {
    stageId: 's',
    type,
    name: type === 'turning' ? 'Turning-1' : 'Inspection',
    status: 'pending',
    machineNo: null,
    operatorName: null,
    vendorName: null,
    since: '2026-12-01',
    days,
    allowedDays: 3,
    qty: 70,
    holdReason: null,
    holdNote: null,
  },
});
const jobs = [job('S-1', 'inspection', 9), job('S-2', 'turning', 1)];
const BOARD: PlanningBoard = {
  asOf: '2026-12-25',
  summary: { open: 2, stuck: 1, onHold: 0, running: 0, waiting: 1, overdue: 0 },
  stages: STAGE_TYPES.map((type) => {
    const here = jobs.filter((j) => j.current!.type === type);
    return {
      type,
      allowedDays: DEFAULT_STAGE_LIMITS[type],
      jobs: here.length,
      stuck: 0,
      onHold: 0,
      pieces: 0,
      oldestDays: 0,
    };
  }),
  jobs,
};

function show(ui: React.ReactNode, permissions: string[]) {
  const auth = { can: (...p: string[]) => p.every((x) => permissions.includes(x)) } as unknown as AuthContextValue;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AuthContext.Provider value={auth}>{ui}</AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockFetch(data: unknown) {
  const fetchMock = vi.fn(
    // The parts list, which the work order form offers to pick from, is empty here.
    async (url: string, _init?: RequestInit) =>
      new Response(JSON.stringify({ success: true, data: url.includes('/items/') ? [] : data }), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
afterEach(() => vi.unstubAllGlobals());

describe('planning board', () => {
  it('narrows the jobs to the chosen stage and back', async () => {
    mockFetch(BOARD);
    const user = userEvent.setup();
    show(<PlanningPage />, ['planning.view']);
    expect(await screen.findByRole('link', { name: 'S-1' })).toBeInTheDocument();
    const inspection = within(screen.getByRole('group', { name: 'Filter by stage' })).getByRole('button', {
      name: /Inspection/,
    });
    await user.click(inspection);
    expect(screen.queryByRole('link', { name: 'S-2' })).not.toBeInTheDocument();
    await user.click(inspection);
    expect(screen.getByRole('link', { name: 'S-2' })).toBeInTheDocument();
  });

  it('hides controls the user has no permission for', async () => {
    mockFetch(BOARD);
    show(<PlanningPage />, ['planning.view']);
    await screen.findByRole('link', { name: 'S-1' });
    expect(screen.queryByRole('button', { name: /New work order/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Stage limits/ })).not.toBeInTheDocument();
  });
});

describe('raising a work order', () => {
  it('sends numbers, nulls for blanks, and the edited route', async () => {
    const fetchMock = mockFetch({ id: 'new', woNo: 'S-9' });
    const posted = () => fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    const user = userEvent.setup();
    show(<WorkOrderFormDialog onClose={() => {}} />, ['planning.create']);
    await user.click(screen.getByRole('button', { name: 'Raise work order' }));
    expect(await screen.findByText('Work order number is required')).toBeInTheDocument();
    expect(screen.getByText('Order quantity is required')).toBeInTheDocument();
    expect(posted()).toBeUndefined();

    for (const [label, value] of [
      [/WO No/, 's-9'],
      [/Customer code/, 'M6'],
      [/Part name/, 'Stem'],
      [/^Metal/, 'SS316'],
      [/Order qty/, '70'],
      [/Job qty/, '75'],
    ] as const)
      await user.type(screen.getByLabelText(label), value);
    await user.click(screen.getByRole('button', { name: 'Remove Milling-2' }));
    await user.click(screen.getByRole('button', { name: 'Outsource' }));
    await user.click(screen.getByRole('button', { name: 'Raise work order' }));
    await vi.waitFor(() => expect(posted()).toBeDefined());
    expect(JSON.parse(posted()![1]!.body as string)).toMatchObject({
      woNo: 'S-9',
      orderQty: 70,
      jobQty: 75,
      rawWeight: null,
      poNo: null,
      route: ['cutting', 'turning', 'turning', 'milling', 'outsource', 'inspection', 'dispatch'],
    });
  });
});

describe('completing a stage', () => {
  it('prefills the good quantity from the previous stage and blocks rejecting more than received', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => {});
    const stage = { id: 's', type: 'turning', name: 'Turning-1', status: 'pending' } as never;
    show(
      <StageActionDialog
        workOrder={jobs[1] as WorkOrderDetail}
        stage={stage}
        action="complete"
        onSubmit={onSubmit}
        onClose={() => {}}
      />,
      [],
    );
    expect(screen.getByLabelText(/Received qty/)).toHaveValue(70);
    const rejected = screen.getByLabelText(/Rejected qty/);
    await user.clear(rejected);
    await user.type(rejected, '71');
    await user.click(screen.getByRole('button', { name: 'Complete stage' }));
    expect(await screen.findByText('Rejected quantity cannot exceed received quantity')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    await user.clear(rejected);
    await user.type(rejected, '2');
    await user.click(screen.getByRole('button', { name: 'Complete stage' }));
    await vi.waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'complete', receivedQty: 70, rejectedQty: 2 }),
      ),
    );
  });
});

describe('starting a stage', () => {
  const T2 = { id: 'm1', code: 'T-2', process: 'turning', isActive: true };
  const M3 = { id: 'm2', code: 'M-3', process: 'milling', isActive: true };
  const start = (permissions: string[], over: object = {}) => {
    const onSubmit = vi.fn(async () => {});
    const stage = { id: 's', type: 'turning', name: 'Turning-1', status: 'pending', ...over } as never;
    show(
      <StageActionDialog
        workOrder={jobs[1] as WorkOrderDetail}
        stage={stage}
        action="start"
        onSubmit={onSubmit}
        onClose={() => {}}
      />,
      permissions,
    );
    return onSubmit;
  };
  const api = () =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const data =
          init?.method === 'POST'
            ? { ...T2, id: 'm9', code: 'T-9' }
            : { machines: [M3, T2], workOrders: [], operators: ['NANKU', 'VIKASH'], jobCards: [] };
        return new Response(JSON.stringify({ success: true, data }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
  const labels = (box: HTMLElement) =>
    within(box)
      .getAllByRole('option')
      .map((o) => o.textContent);

  it('offers machines and operators as drop-downs and adds new ones without leaving the form', async () => {
    api();
    const user = userEvent.setup();
    const onSubmit = start(['production.view', 'production.edit']);
    await screen.findByRole('option', { name: 'NANKU' });
    const machine = screen.getByLabelText('Machine No.');
    // Machines of the stage's own kind come first.
    expect(labels(machine)).toEqual(['Choose', 'T-2 · Turning', 'M-3 · Milling', '+ Add machine']);
    expect(labels(screen.getByLabelText('Operator'))).toEqual(['Choose', 'NANKU', 'VIKASH', '+ Add operator']);

    await user.selectOptions(screen.getByLabelText('Operator'), '+ Add operator');
    await user.type(await screen.findByLabelText(/Operator name/), 'ramesh');
    await user.click(screen.getByRole('button', { name: 'Add operator' }));
    await vi.waitFor(() => expect(screen.getByLabelText('Operator')).toHaveValue('RAMESH'));

    await user.selectOptions(screen.getByLabelText('Machine No.'), '+ Add machine');
    const dialog = await screen.findByRole('dialog', { name: 'New machine' });
    await user.type(within(dialog).getByLabelText(/Machine No/), 't-9');
    await user.click(within(dialog).getByRole('button', { name: 'Save machine' }));
    await vi.waitFor(() => expect(screen.getByLabelText('Machine No.')).toHaveValue('T-9'));

    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Start stage' }));
    await vi.waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ machineNo: 'T-9', operatorName: 'RAMESH' })),
    );
  });

  it('keeps a machine that is not on the list, and falls back to typing without access to the lists', async () => {
    api();
    start(['production.view'], { machineNo: 'T-24', operatorName: 'SUMAN' });
    await screen.findByRole('option', { name: 'NANKU' });
    expect(screen.getByLabelText('Machine No.')).toHaveValue('T-24');
    expect(screen.getByLabelText('Operator')).toHaveValue('SUMAN');
    expect(screen.queryByRole('option', { name: '+ Add machine' })).not.toBeInTheDocument();
    cleanup();
    start([]);
    expect(screen.getByLabelText('Machine No.').tagName).toBe('INPUT');
    expect(screen.getByLabelText('Operator').tagName).toBe('INPUT');
  });
});
