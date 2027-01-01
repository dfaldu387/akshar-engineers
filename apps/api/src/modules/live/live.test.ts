import { beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { LiveDashboard, TvJob, TvScreen, WorkOrderDetail } from '@akshar/shared';
import { db } from '../../database/db.js';
import {
  createUser,
  resetDatabase,
  roleIdBySlug,
  STRONG_PW,
  superAdminClient,
  TestClient,
} from '../../test/helpers.js';

const LIVE = '/api/v1/dashboard/live';
const SCREENS = '/api/v1/dashboard/screens';
const day = (offset = 0) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

let boss: TestClient;
let staff: TestClient;
let wo: WorkOrderDetail;

const ok = async (res: Promise<{ status: number; body: any }>, status = 200) => {
  const r = await res;
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  return r.body.data;
};
const act = (i: number, body: object) =>
  ok(boss.post(`/api/v1/work-orders/${wo.id}/stages/${wo.stages[i]!.id}/actions`, body));
const live = (query = ''): Promise<LiveDashboard> => ok(boss.get(LIVE + query));

beforeAll(async () => {
  await resetDatabase();
  boss = await superAdminClient();
  await createUser(boss, { email: 'staff@test.local', password: STRONG_PW, roleIds: [await roleIdBySlug('staff')] });
  staff = new TestClient();
  await staff.login('staff@test.local', STRONG_PW);
});

describe('live dashboard', () => {
  it('is empty, not broken, without data', async () => {
    const l = await live();
    expect(l).toMatchObject({ day: day(), isToday: true, activity: [], activityTotal: 0, team: [] });
    expect(l.process).toMatchObject({ completed: { value: 0, before: 0 }, now: { summary: { open: 0 } } });
    expect(l.process!.trend.map((t) => t.day)).toEqual([-6, -5, -4, -3, -2, -1, 0].map(day));
    expect(l.production).toMatchObject({ madeQty: { value: 0 }, efficiency: null, machines: [] });
  });

  it('shows what was completed, what stands on each machine, and who entered it', async () => {
    for (const [code, process] of [
      ['T-10', 'turning'],
      ['T-2', 'turning'],
      ['BS1', 'cutting'],
    ])
      await ok(boss.post('/api/v1/production/machines', { code, process }), 201);
    wo = await ok(
      boss.post('/api/v1/work-orders', {
        woNo: 'R-1',
        customerCode: 'M6',
        partName: 'STEM',
        metal: 'SS316',
        orderQty: 70,
        jobQty: 75,
        cardDate: day(-3),
        route: ['cutting', 'turning', 'dispatch'],
      }),
      201,
    );
    await act(0, {
      action: 'complete',
      startedOn: day(-1),
      completedOn: day(-1),
      receivedQty: 75,
      rejectedQty: 5,
      machineNo: 'BS1',
    });
    // Typed by hand, in small letters: still the same machine.
    await act(1, { action: 'start', startedOn: day(), machineNo: 't-10', operatorName: 'VIKASH' });

    const l = await live();
    expect(l.process).toMatchObject({
      completed: { value: 0, before: 1 },
      goodQty: { value: 0, before: 70 },
      rejectedQty: { value: 0, before: 5 },
      newJobs: { value: 1, before: 0 },
      now: { summary: { open: 1, running: 1 }, jobs: [{ woNo: 'R-1' }] },
    });
    expect(l.process!.now!.stages.find((s) => s.type === 'turning')).toMatchObject({ jobs: 1, running: 1, pieces: 70 });
    // Busy machines first, the rest in the order people count.
    expect(l.production!.machines.map((m) => [m.code, m.jobs.length])).toEqual([
      ['T-10', 1],
      ['BS1', 0],
      ['T-2', 0],
    ]);
    expect(l.production!.machines[0]!.jobs[0]).toMatchObject({ woNo: 'R-1', operator: 'VIKASH', onHold: false });
    expect(l.activity[0]).toMatchObject({
      area: 'production',
      action: 'work_order.stage_start',
      metadata: { woNo: 'R-1', stage: 'Turning-1' },
    });
    expect(l.activity.find((a) => a.action === 'work_order.stage_complete')!.metadata).toMatchObject({ received: 75 });
    expect(l.team).toEqual([expect.objectContaining({ entries: l.activityTotal })]);
    expect(JSON.stringify(l)).not.toMatch(/ipAddress|"rate"|"value":\s*null/);
  });

  it('goes back to an earlier day, without the floor as it is now, and refuses tomorrow', async () => {
    const l = await live(`?day=${day(-1)}`);
    expect(l).toMatchObject({ isToday: false, activityTotal: 0 });
    expect(l.process).toMatchObject({ completed: { value: 1 }, goodQty: { value: 70 }, now: null });
    expect(l.production!.machines.every((m) => m.jobs.length === 0)).toBe(true);
    expect((await boss.get(`${LIVE}?day=${day(1)}`)).status).toBe(400);
    expect((await boss.get(`${LIVE}?day=x`)).status).toBe(400);
  });

  it('takes the day from Indian time', async () => {
    await db.execute(sql`update activity_logs set created_at = (${day()}::date::timestamp at time zone 'Asia/Kolkata') - interval '1 minute'
      where action = 'work_order.created'`);
    expect((await live()).activity.some((a) => a.action === 'work_order.created')).toBe(false);
    expect((await live(`?day=${day(-1)}`)).activity.map((a) => a.action)).toEqual(['work_order.created']);
  });

  it('needs the permission for reports', async () => {
    expect((await staff.get(LIVE)).status).toBe(403);
    expect((await new TestClient().get(LIVE)).status).toBe(401);
  });
});

describe('televisions', () => {
  const pair = async (tv: TestClient) =>
    ok(tv.post('/api/v1/tv/pair', {}), 201) as Promise<{ code: string; secret: string }>;
  const claim = async (tv: TestClient, secret: string) => (await ok(tv.post('/api/v1/tv/claim', { secret }))).status;

  it('show the day once someone typed their code, read nothing else, and go dark when removed', async () => {
    const tv = new TestClient();
    expect((await tv.get('/api/v1/tv/live')).status).toBe(401);
    const { code, secret } = await pair(tv);
    expect(code).toMatch(/^\d{6}$/);
    expect(await claim(tv, secret)).toBe('waiting');
    expect((await tv.get('/api/v1/tv/live')).status).toBe(401);

    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    expect((await boss.post(SCREENS, { code: wrong, name: 'Office' })).status).toBe(400);
    expect((await staff.post(SCREENS, { code, name: 'Office' })).status).toBe(403);
    await ok(boss.post(SCREENS, { code: `${code.slice(0, 3)} ${code.slice(3)}`, name: 'Office' }), 201);
    // A code connects one screen only.
    expect((await boss.post(SCREENS, { code, name: 'Other' })).status).toBe(400);

    // Another device cannot take the key by knowing the code.
    expect(await claim(new TestClient(), code.padEnd(20, '0'))).toBe('expired');
    expect(await claim(tv, secret)).toBe('connected');
    expect(await claim(tv, secret)).toBe('expired');

    const shown: LiveDashboard = await ok(tv.get('/api/v1/tv/live'));
    expect(shown).toMatchObject({ isToday: true, companyName: 'Akshar Engineers' });
    expect(shown.process!.now!.jobs).toHaveLength(1);
    for (const path of [LIVE, '/api/v1/planning/board', SCREENS]) expect((await tv.get(path)).status).toBe(401);

    const job: TvJob = await ok(tv.get(`/api/v1/tv/jobs/${wo.id}`));
    expect(job).toMatchObject({ woNo: 'R-1', state: 'running', stagesDone: 1, cardDate: day(-3) });
    expect(job.stages.map((s) => [s.name, s.status, s.days])).toEqual([
      ['Cutting', 'done', 0],
      ['Turning-1', 'in_progress', 0],
      ['Dispatch', 'pending', null],
    ]);
    expect(job.stages[0]!.allowedDays).toBeGreaterThan(0);
    expect(job.history.map((h) => h.action)).toContain('work_order.stage_complete');
    expect(Object.keys(job)).not.toEqual(expect.arrayContaining(['remarks']));
    expect(JSON.stringify(job)).not.toMatch(/"(rate|remarks|createdBy|salesOrder|note)"/);
    expect((await tv.get('/api/v1/tv/jobs/x')).status).toBe(400);
    expect((await tv.get(`/api/v1/tv/jobs/${shown.activity[0]!.id}`)).status).toBe(404);
    expect((await new TestClient().get(`/api/v1/tv/jobs/${wo.id}`)).status).toBe(401);

    const [screen]: TvScreen[] = await ok(boss.get(SCREENS));
    expect(screen).toMatchObject({ name: 'Office', connectedBy: 'Super Test', lastSeenAt: expect.any(String) });
    expect(JSON.stringify(screen)).not.toMatch(/hash|tv_/i);
    expect((await staff.delete(`${SCREENS}/${screen!.id}`)).status).toBe(403);
    await ok(boss.delete(`${SCREENS}/${screen!.id}`));
    expect((await tv.get(`/api/v1/tv/jobs/${wo.id}`)).status).toBe(401);
    expect((await tv.get('/api/v1/tv/live')).status).toBe(401);
  });
});
