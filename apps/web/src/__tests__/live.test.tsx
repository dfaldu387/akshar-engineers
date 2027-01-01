import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { STAGE_TYPES, type LiveActivity, type LiveDashboard, type LiveMachine } from '@akshar/shared';
import { LivePage } from '../features/live/live-page';
import { activityDetail, machineStatus } from '../features/live/live-parts';
import { TvPage } from '../features/live/tv-page';
import { ThemeProvider } from '../contexts/theme-context';
import { addDays, shopToday } from '../lib/format';

vi.mock('../hooks/use-auth', () => ({
  useAuth: () => ({ admin: null, can: () => true }),
  usePermission: () => true,
}));

const job = { workOrderId: 'w1', woNo: 'R-1', partName: 'STEM', stage: 'Turning-1', operator: 'VIKASH', onHold: false };
const machine = (code: string, jobs: object[] = [], log: LiveMachine['log'] = null) =>
  ({ code, process: 'turning', jobs, log }) as LiveMachine;
const entry = {
  id: 'a1',
  area: 'production',
  action: 'work_order.stage_complete',
  entityType: 'work_order',
  entityId: 'w1',
  actorName: 'Mehul',
  metadata: { woNo: 'R-1', stage: 'Cutting', received: 75, rejected: 5 },
  at: '2027-01-01T05:00:00.000Z',
} as LiveActivity;
const figure = (value: number, before = 0) => ({ value, before });

function dashboard(over: Partial<LiveDashboard> = {}): LiveDashboard {
  return {
    day: shopToday(),
    isToday: true,
    asOf: '2027-01-01T06:30:00.000Z',
    companyName: 'Akshar Engineers',
    process: {
      completed: figure(4, 2),
      goodQty: figure(1250, 700),
      rejectedQty: figure(5),
      newJobs: figure(3),
      trend: [],
      now: {
        summary: { open: 1, stuck: 0, onHold: 0, running: 1, waiting: 0, overdue: 0 },
        stages: STAGE_TYPES.map((type) => ({
          type,
          jobs: type === 'turning' ? 1 : 0,
          pieces: 70,
          stuck: 0,
          onHold: 0,
          running: type === 'turning' ? 1 : 0,
          doneOps: 0,
          doneQty: 0,
        })),
        jobs: [],
      },
    },
    production: {
      madeQty: figure(0),
      targetQty: 0,
      efficiency: null,
      machines: [machine('T-10', [job]), machine('T-2')],
    },
    sales: { newOrders: figure(2), dispatchedQty: figure(90) },
    purchase: null,
    store: null,
    activity: [entry],
    activityTotal: 1,
    team: [{ name: 'Mehul', entries: 1, lastAt: entry.at }],
    ...over,
  } as LiveDashboard;
}

const json = (status: number, body: object) => new Response(JSON.stringify(body), { status });
const good = (data: unknown) => json(200, { success: true, data });
const bad = (status: number) => json(status, { success: false, error: { code: 'X', message: 'No' } });
function serve(answer: (path: string, init?: RequestInit) => Response) {
  const mock = vi.fn(async (url: string, init?: RequestInit) => answer(url, init));
  vi.stubGlobal('fetch', mock);
  return mock;
}
const show = (ui: React.ReactNode, at = '/live') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
afterEach(() => vi.unstubAllGlobals());

describe('parts', () => {
  it('tells how a machine stands', () => {
    const on = (over: object) => machineStatus(machine('T', [{ ...job, ...over }]));
    expect([machineStatus(machine('T')), on({}), on({ onHold: true }), on({ isStuck: true })]).toEqual([
      'idle',
      'running',
      'hold',
      'stuck',
    ]);
  });
  it('tells what an entry was about', () => {
    expect(activityDetail(entry)).toBe('70 good, 5 rejected');
    expect(activityDetail({ ...entry, metadata: { qty: 1 } })).toBe('1 piece');
    expect(activityDetail({ ...entry, metadata: null })).toBe('');
  });
});

describe('live page', () => {
  it('shows the day, and leaves out what the person may not see', async () => {
    serve(() => good(dashboard()));
    show(<LivePage />);
    const today = await screen.findByRole('region', { name: 'Today' });
    expect(within(today).getByText('1,250')).toBeInTheDocument();
    expect(within(today).getByText('Yesterday 700')).toBeInTheDocument();
    expect(within(today).queryByText('Material received')).toBeNull();
    expect(screen.getByText('1 of 2 machines running', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Completed Cutting · R-1' })).toHaveAttribute('href', '/work-orders/w1');
    expect(screen.getByRole('status')).toHaveTextContent('Live · updated 12:00 pm');
  });

  it('opens the day before, but no day after today', async () => {
    const before = addDays(shopToday(), -1);
    const mock = serve((url) =>
      good(
        url.includes('day=') ? dashboard({ day: before, isToday: false, activity: [], activityTotal: 0 }) : dashboard(),
      ),
    );
    show(<LivePage />);
    await screen.findByRole('region', { name: 'Today' });
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Day before' }));
    await screen.findByText('No entries on this day');
    expect(mock.mock.calls.at(-1)![0]).toContain(`day=${before}`);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('connects a TV by its code', async () => {
    const mock = serve((url) => good(url.includes('screens') ? [] : dashboard()));
    show(<LivePage />);
    await userEvent.click(screen.getByRole('button', { name: 'Show on TV' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Code on the TV/), '123 456');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Office');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Connect TV' }));
    await waitFor(() => expect(mock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true));
    const sent = mock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(sent[0]).toContain('/dashboard/screens');
    expect(JSON.parse(String(sent[1]!.body))).toEqual({ code: '123456', name: 'Office' });
  });
});

describe('television', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('shows a code, then the day once it is connected', async () => {
    let connected = false;
    serve((url) => {
      if (url.endsWith('/pair')) return good({ code: '048213', secret: 's'.repeat(20) });
      if (url.endsWith('/claim')) {
        const status = connected ? 'connected' : 'waiting';
        return good({ status });
      }
      return connected ? good(dashboard()) : bad(401);
    });
    show(<TvPage />, '/tv');
    expect(await screen.findByText('048 213')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(3100);
    expect(screen.getByText('048 213')).toBeInTheDocument();
    connected = true;
    await vi.advanceTimersByTimeAsync(3100);
    expect(await screen.findByText('Latest entries')).toBeInTheDocument();
  });

  it('keeps the last figures and says so when the connection is lost', async () => {
    let down = false;
    serve(() => {
      if (down) throw new TypeError('network');
      return good(dashboard());
    });
    show(<TvPage />, '/tv');
    expect(await screen.findByText('1,250')).toBeInTheDocument();
    down = true;
    await vi.advanceTimersByTimeAsync(16_000);
    expect(await screen.findByText('No connection since 12:00 pm')).toBeInTheDocument();
    expect(screen.getByText('1,250')).toBeInTheDocument();
    down = false;
    await vi.advanceTimersByTimeAsync(16_000);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/^Live$/));
  });

  it('opens the whole process of a job, and goes back by itself', async () => {
    const stage = (sequence: number, name: string, over: object) => ({
      id: `s${sequence}`,
      sequence,
      name,
      type: 'turning',
      status: 'pending',
      receivedQty: null,
      rejectedQty: null,
      days: null,
      allowedDays: 3,
      ...over,
    });
    const current = {
      stageId: 's2',
      type: 'turning',
      name: 'Turning-1',
      status: 'in_progress',
      days: 9,
      allowedDays: 3,
      qty: 70,
    };
    const theJob = {
      id: 'w1',
      woNo: 'R-1',
      partName: 'STEM',
      customerCode: 'M6',
      metal: 'SS316',
      orderQty: 70,
      jobQty: 75,
      state: 'stuck',
      stagesDone: 1,
      stagesTotal: 3,
      cardDate: '2026-12-20',
      deliveryDate: null,
      current,
      asOf: '2027-01-01T06:30:00.000Z',
      stages: [
        stage(1, 'Cutting', { status: 'done', completedOn: '2026-12-21', receivedQty: 75, rejectedQty: 5, days: 1 }),
        stage(2, 'Turning-1', { status: 'in_progress', machineNo: 'T-10', startedOn: '2026-12-23', days: 9 }),
        stage(3, 'Dispatch', {}),
      ],
      history: [entry],
    };
    const mock = serve((url) => good(url.includes('/tv/jobs/w1') ? theJob : dashboard()));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/tv']}>
          <Routes>
            <Route path="/tv/:jobId?" element={<TvPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(await screen.findByRole('link', { name: 'R-1' }));
    const steps = within(await screen.findByRole('region', { name: 'Process' })).getAllByRole('listitem');
    expect(steps.map((s) => s.textContent)).toEqual([
      '1. CuttingDone 21-1270 good · 5 rej.',
      '2. Turning-1StuckT-10Since 23-12-2026',
      '3. DispatchTo come',
    ]);
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('9 days')).toHaveClass('text-destructive');
    expect(mock.mock.calls.some(([url]) => url.endsWith('/tv/jobs/w1'))).toBe(true);
    await vi.advanceTimersByTimeAsync(3 * 60_000 + 100);
    expect(await screen.findByText('Latest entries')).toBeInTheDocument();
  });

  it('says so when the subscription has ended', async () => {
    serve(() => bad(402));
    show(<TvPage />, '/tv');
    expect(await screen.findByText('The subscription has ended')).toBeInTheDocument();
  });
});
