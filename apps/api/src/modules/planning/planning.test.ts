import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import type { PlanningBoard, WorkOrderDetail } from '@akshar/shared';
import { db } from '../../database/db.js';
import { ensureCatalogAndDefaultRoles } from '../../database/bootstrap.js';
import { workOrders, workOrderStages } from '../../database/schema.js';
import {
  STRONG_PW,
  TestClient,
  createUser,
  resetDatabase,
  roleIdBySlug,
  superAdminClient,
} from '../../test/helpers.js';

/** Shop (IST) date, offset in days from today. */
const day = (offset = 0) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

const BASE = {
  customerCode: 'M6',
  partName: '4" FB DOUBLE ANTISTATIC STEM',
  metal: 'SS316',
  orderQty: 70,
  jobQty: 75,
  cardDate: day(),
  route: ['cutting', 'turning', 'inspection', 'dispatch'],
};

let sa: TestClient;
let n = 0;

async function raise(over: Record<string, unknown> = {}): Promise<WorkOrderDetail> {
  const res = await sa.post('/api/v1/work-orders', { ...BASE, woNo: `T-${++n}`, ...over });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data;
}
const act = (wo: WorkOrderDetail, index: number, body: object, as = sa) =>
  as.post(`/api/v1/work-orders/${wo.id}/stages/${wo.stages[index]!.id}/actions`, body);
const complete = (over: object = {}) => ({
  action: 'complete',
  completedOn: day(),
  receivedQty: 75,
  rejectedQty: 0,
  ...over,
});
const board = async () => (await sa.get('/api/v1/planning/board')).body.data as PlanningBoard;

describe('production planning', () => {
  beforeAll(async () => {
    await resetDatabase();
    sa = await superAdminClient();
  });
  beforeEach(async () => {
    await db.delete(workOrders);
  });

  describe('raising a work order', () => {
    it('names repeated operations the way the route card does', async () => {
      const wo = await raise({
        route: ['cutting', 'turning', 'turning', 'milling', 'outsource', 'inspection', 'dispatch'],
      });
      expect(wo.stages.map((s) => s.name)).toEqual([
        'Cutting',
        'Turning-1',
        'Turning-2',
        'Milling-1',
        'Outsource',
        'Inspection',
        'Dispatch',
      ]);
      expect(wo.state).toBe('waiting');
      expect(wo.current).toMatchObject({ name: 'Cutting', days: 0, qty: 75 });
    });

    it('refuses duplicates, a route that does not end in dispatch, and missing quantities', async () => {
      await raise({ woNo: 'S-1' });
      expect((await sa.post('/api/v1/work-orders', { ...BASE, woNo: 's-1' })).status).toBe(409);
      const bad = await sa.post('/api/v1/work-orders', {
        ...BASE,
        woNo: 'S-2',
        route: ['dispatch', 'cutting'],
        orderQty: '',
      });
      expect(bad.status).toBe(400);
      expect(bad.body.error.details.map((d: { path: string }) => d.path)).toEqual(
        expect.arrayContaining(['route', 'orderQty']),
      );
    });

    it('edits the header, records what changed, and treats blanks as empty', async () => {
      const wo = await raise({ rawWeight: 0.969 });
      const { route: _route, ...header } = BASE;
      const res = await sa.put(`/api/v1/work-orders/${wo.id}`, {
        ...header,
        woNo: wo.woNo,
        metal: 'SS304',
        rawWeight: '',
      });
      expect(res.body.data).toMatchObject({ metal: 'SS304', rawWeight: null });
      expect(res.body.data.history[0].metadata.changed.sort()).toEqual(['metal', 'rawWeight']);
    });
  });

  describe('adding a process that was missed', () => {
    const { route: _route, ...header } = BASE;
    const add = (wo: WorkOrderDetail, newStages: object[], as = sa) =>
      as.put(`/api/v1/work-orders/${wo.id}`, { ...header, woNo: wo.woNo, newStages });

    it('puts it after finished work, without renaming or losing anything', async () => {
      const wo = await raise({ route: ['cutting', 'turning', 'turning', 'inspection', 'dispatch'] });
      for (const i of [0, 1]) await act(wo, i, complete({ rejectedQty: i, machineNo: 'T-1' }));
      const [, t1, t2, inspection, dispatch] = wo.stages;
      const res = await add(wo, [
        { type: 'turning', before: t2!.id },
        { type: 'milling', before: inspection!.id },
        { type: 'other', before: inspection!.id },
      ]);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const after = res.body.data as WorkOrderDetail;
      expect(after.stages.map((s) => `${s.sequence} ${s.name}`)).toEqual([
        '1 Cutting',
        '2 Turning-1',
        '3 Turning-3',
        '4 Turning-2',
        '5 Milling-1',
        '6 Other',
        '7 Inspection',
        '8 Dispatch',
      ]);
      expect(after.stages[1]).toMatchObject({ id: t1!.id, status: 'done', machineNo: 'T-1' });
      expect(after.stages.at(-1)!.id).toBe(dispatch!.id);
      expect(after.current).toMatchObject({ name: 'Turning-3', qty: 74 });
      expect(after.history.slice(0, 3).map((h) => h.action)).toEqual(Array(3).fill('work_order.stage_added'));
      expect((await act(after, 2, complete({ receivedQty: 74 }))).status).toBe(200);
    });

    it('refuses a place before work that has started, a second dispatch, and a stage of another card', async () => {
      const wo = await raise();
      const [cutting, turning] = wo.stages;
      await act(wo, 0, { action: 'start', startedOn: day() });
      expect((await add(wo, [{ type: 'other', before: cutting!.id }])).body.error.details[0]).toEqual({
        path: 'newStages',
        message: 'Cutting has already started, so a process cannot be added before it',
      });
      expect((await add(wo, [{ type: 'dispatch', before: turning!.id }])).status).toBe(400);
      expect((await add(await raise(), [{ type: 'other', before: turning!.id }])).status).toBe(409);
      expect((await add(wo, Array(17).fill({ type: 'other', before: turning!.id }))).status).toBe(400);
      expect((await sa.get(`/api/v1/work-orders/${wo.id}`)).body.data.stages).toHaveLength(4);
    });
  });

  it('keeps the marking as typed', async () => {
    const wo = await raise({ marking: 'ae-265042\nSS304' });
    expect(wo.marking).toBe('ae-265042\nSS304');
    expect((await raise()).marking).toBeNull();
  });

  describe('moving through stages', () => {
    it('runs strictly in order to dispatch', async () => {
      const wo = await raise();
      const early = await act(wo, 1, { action: 'start', startedOn: day() });
      expect(early.status).toBe(409);
      expect(early.body.error.message).toBe('Complete Cutting first');

      expect((await act(wo, 0, { action: 'start', startedOn: day(), machineNo: 'BS1' })).body.data.state).toBe(
        'running',
      );
      const cut = await act(wo, 0, complete({ rejectedQty: 5 }));
      expect(cut.body.data.stages[0]).toMatchObject({ status: 'done', receivedQty: 75, rejectedQty: 5 });
      expect(cut.body.data.current).toMatchObject({ name: 'Turning-1', qty: 70 });

      const tooMany = await act(wo, 1, complete());
      expect(tooMany.status).toBe(400);
      expect(tooMany.body.error.details[0]).toEqual({
        path: 'receivedQty',
        message: 'Only 70 good pieces came from Cutting',
      });

      for (const i of [1, 2, 3]) expect((await act(wo, i, complete({ receivedQty: 70 }))).status).toBe(200);
      const done = (await sa.get(`/api/v1/work-orders/${wo.id}`)).body.data as WorkOrderDetail;
      expect(done).toMatchObject({ state: 'completed', current: null, stagesDone: 4, isOverdue: false });
      expect((await board()).jobs).toHaveLength(0);
      expect((await sa.post(`/api/v1/work-orders/${wo.id}/cancel`)).status).toBe(409);
    });

    it('corrects the entry of a stage that has started, and only that', async () => {
      const wo = await raise({ cardDate: day(-5) });
      const edit = { action: 'edit', startedOn: day(-1), machineNo: 'BS3', operatorName: 'NANKU', cycleTimeSec: 90 };
      expect((await act(wo, 0, edit)).status).toBe(409);
      await act(wo, 0, { action: 'start', startedOn: day(), machineNo: 'BS1', cycleTimeSec: 160 });
      const res = await act(wo, 0, edit);
      const { action: _action, ...saved } = edit;
      expect(res.body.data.stages[0]).toMatchObject({ ...saved, status: 'in_progress' });
      expect(res.body.data.history[0].action).toBe('work_order.stage_edit');
      expect((await act(wo, 0, { ...edit, startedOn: day(1) })).status).toBe(400);
      // On hold it can still be corrected, and stays on hold.
      await act(wo, 0, { action: 'hold', reason: 'machine' });
      expect((await act(wo, 0, { ...edit, machineNo: 'BS1' })).body.data).toMatchObject({ state: 'on_hold' });
      await act(wo, 0, { action: 'resume' });
      await act(wo, 0, complete());
      expect((await act(wo, 0, edit)).status).toBe(409);
      expect((await act(wo, 1, edit)).status).toBe(409);
    });

    it('computes efficiency as the route card prints it', async () => {
      const wo = await raise();
      const res = await act(wo, 0, complete({ cycleTimeSec: 65, totalTimeMin: 135 }));
      expect(res.body.data.stages[0].efficiency).toBe(60.19);
    });

    it('rejects impossible dates and quantities', async () => {
      const wo = await raise({ cardDate: day(-5) });
      const path = async (body: object, i = 0) => (await act(wo, i, body)).body.error?.details?.[0]?.path;
      expect(await path({ action: 'start', startedOn: day(1) })).toBe('startedOn');
      expect(await path(complete({ completedOn: day(1) }))).toBe('completedOn');
      expect(await path(complete({ startedOn: day(-1), completedOn: day(-2) }))).toBe('completedOn');
      expect(await path(complete({ rejectedQty: 76 }))).toBe('rejectedQty');
      expect(await path(complete({ receivedQty: '' }))).toBe('receivedQty');
      await act(wo, 0, complete({ completedOn: day(-1) }));
      expect(await path({ action: 'start', startedOn: day(-2) }, 1)).toBe('startedOn');
    });

    it('holds with a reason, blocks completion until resumed, and restores the earlier status', async () => {
      const wo = await raise();
      expect((await act(wo, 0, { action: 'hold' })).status).toBe(400);
      const held = await act(wo, 0, { action: 'hold', reason: 'material', note: 'Bar stock due' });
      expect(held.body.data).toMatchObject({
        state: 'on_hold',
        current: { holdReason: 'material', holdNote: 'Bar stock due' },
      });
      expect((await act(wo, 0, complete())).status).toBe(409);
      expect((await act(wo, 0, { action: 'resume' })).body.data.state).toBe('waiting');
    });

    it('reopens the last finished stage only while the next one is untouched', async () => {
      const wo = await raise();
      await act(wo, 0, complete());
      expect((await act(wo, 0, { action: 'reopen' })).body.data.current).toMatchObject({
        name: 'Cutting',
        status: 'in_progress',
      });
      await act(wo, 0, complete());
      await act(wo, 1, { action: 'start', startedOn: day() });
      expect((await act(wo, 0, { action: 'reopen' })).status).toBe(409);
    });

    it('lets only one of two simultaneous completions through', async () => {
      const wo = await raise();
      const results = await Promise.all([act(wo, 0, complete()), act(wo, 0, complete())]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });
  });

  describe('finding stuck jobs', () => {
    it('flags a job only after its limit is exceeded', async () => {
      const atLimit = await raise({ cardDate: day(-2) });
      const over = await raise({ cardDate: day(-3) });
      const { jobs, stages } = await board();
      expect(jobs.map((j) => [j.id, j.state, j.current!.days])).toEqual([
        [over.id, 'stuck', 3],
        [atLimit.id, 'waiting', 2],
      ]);
      expect(stages.find((s) => s.type === 'cutting')).toMatchObject({ jobs: 2, stuck: 1, pieces: 150, oldestDays: 3 });
    });

    it('counts waiting time from when the previous stage finished', async () => {
      const wo = await raise({ cardDate: day(-30) });
      await act(wo, 0, complete({ completedOn: day(-10) }));
      expect((await board()).jobs[0]).toMatchObject({
        state: 'stuck',
        current: { name: 'Turning-1', since: day(-10), days: 10 },
      });
      const started = await act(wo, 1, { action: 'start', startedOn: day(-1) });
      expect(started.body.data).toMatchObject({ state: 'running', current: { days: 1 } });
    });

    it('applies changed limits at once', async () => {
      await raise({ cardDate: day(-3) });
      const set = (allowedDays: unknown) =>
        sa.put('/api/v1/planning/stage-limits', { limits: [{ stageType: 'cutting', allowedDays }] });
      expect((await set(-1)).status).toBe(400);
      expect((await set(5)).status).toBe(200);
      expect((await board()).summary).toMatchObject({ stuck: 0, waiting: 1 });
      await set(2);
      expect((await board()).summary.stuck).toBe(1);
    });

    it('filters the register by state, stage and search, and leaves cancelled jobs off the board', async () => {
      const a = await raise({ woNo: 'FIND-1', deliveryDate: day(-1) });
      await raise({ woNo: 'FIND-2', cardDate: day(-9) });
      const ids = async (q: string) =>
        (await sa.get(`/api/v1/work-orders?${q}`)).body.data.map((w: { woNo: string }) => w.woNo).sort();
      expect(await ids('search=find')).toEqual(['FIND-1', 'FIND-2']);
      expect(await ids('search=%25')).toEqual([]);
      expect(await ids('state=stuck')).toEqual(['FIND-2']);
      expect(await ids('stage=turning')).toEqual([]);
      expect((await board()).summary.overdue).toBe(1);
      await sa.post(`/api/v1/work-orders/${a.id}/cancel`);
      expect((await board()).summary).toMatchObject({ open: 1, overdue: 0 });
      expect(await ids('state=cancelled')).toEqual(['FIND-1']);
      expect(await ids('state=open')).toEqual(['FIND-2']);
      expect((await act(a, 0, complete())).status).toBe(409);
    });
  });

  describe('permissions', () => {
    it('viewers read, staff record, managers raise and edit, only admins cancel', async () => {
      const wo = await raise();
      const as = async (slug: string) => {
        const email = `${slug}@plan.local`;
        await createUser(sa, { email, roleIds: [await roleIdBySlug(slug)] });
        const c = new TestClient();
        await c.login(email, STRONG_PW);
        return c;
      };
      const [viewer, staff, manager, admin] = [
        await as('viewer'),
        await as('staff'),
        await as('manager'),
        await as('admin'),
      ];
      expect((await new TestClient().get('/api/v1/planning/board')).status).toBe(401);
      expect((await viewer.get('/api/v1/planning/board')).status).toBe(200);
      expect((await act(wo, 0, { action: 'start', startedOn: day() }, viewer)).status).toBe(403);
      expect((await act(wo, 0, { action: 'start', startedOn: day() }, staff)).status).toBe(200);
      expect((await staff.post('/api/v1/work-orders', { ...BASE, woNo: 'P-1' })).status).toBe(403);
      expect((await manager.post('/api/v1/work-orders', { ...BASE, woNo: 'P-1' })).status).toBe(201);
      expect((await manager.post(`/api/v1/work-orders/${wo.id}/cancel`)).status).toBe(403);
      expect((await admin.post(`/api/v1/work-orders/${wo.id}/cancel`)).status).toBe(200);
    });

    it('grants new catalogue permissions to existing default roles without undoing custom removals', async () => {
      const keys = async () =>
        (
          await db.execute<{ key: string }>(
            sql`select p.key from role_permissions rp join permissions p on p.id = rp.permission_id join roles r on r.id = rp.role_id where r.slug = 'staff'`,
          )
        ).rows.map((r) => r.key);
      await db.execute(sql`delete from permissions where key like 'planning.%'`);
      await db.execute(
        sql`delete from role_permissions using permissions p, roles r where p.id = permission_id and r.id = role_id and r.slug = 'staff' and p.key = 'users.view'`,
      );
      await ensureCatalogAndDefaultRoles();
      const after = await keys();
      expect(after).toEqual(expect.arrayContaining(['planning.view', 'planning.record']));
      expect(after).not.toContain('planning.edit');
      expect(after).not.toContain('users.view');
    });
  });

  it('removes stages with their work order', async () => {
    const wo = await raise();
    await db.delete(workOrders).where(eq(workOrders.id, wo.id));
    expect(await db.select().from(workOrderStages)).toHaveLength(0);
  });
});
