import { beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { ChatHome, ChatMessage, ChatMessagePage, SalesOrderDetail, WorkOrderDetail } from '@akshar/shared';
import { allCompanies } from '../../database/companies.js';
import { db, runInCompany } from '../../database/db.js';
import {
  createUser,
  resetDatabase,
  roleIdBySlug,
  STRONG_PW,
  superAdminClient,
  TestClient,
} from '../../test/helpers.js';
import { dayEndText } from '../day-end/day-end.service.js';
import { runDueChatWork } from './chat.scheduler.js';

const C = '/api/v1/chat';
let boss: TestClient;
let bossId: string;
let mgr: TestClient;
let staff: TestClient;
let mgrId: string;
let staffId: string;
let customerId: string;
let today: string;

const ok = async (res: Promise<{ status: number; body: { data: never } }>, status = 200) => {
  const r = await res;
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  return r.body.data;
};
const home = async (c: TestClient): Promise<ChatHome> => ok(c.get(`${C}/home`));
const inList = async (c: TestClient, id: string) => (await home(c)).conversations.find((x) => x.id === id);
const page = async (c: TestClient, id: string): Promise<ChatMessagePage> => ok(c.get(`${C}/channels/${id}/messages`));
const say = async (c: TestClient, id: string, body: string): Promise<ChatMessage> =>
  ok(c.post(`${C}/channels/${id}/messages`, { body }), 201);
const line = { partName: 'STEM', metal: 'SS304', qty: 100, rate: 5 };
const salesOrder = async (orderNo: string, c = boss): Promise<SalesOrderDetail> =>
  ok(c.post('/api/v1/sales-orders', { orderNo, orderDate: today, customerId, gstRate: 18, lines: [line] }), 201);
const workOrder = async (woNo: string, c = boss): Promise<WorkOrderDetail> =>
  ok(
    c.post('/api/v1/work-orders', {
      woNo,
      cardDate: today,
      customerCode: 'M6',
      partName: 'STEM',
      metal: 'SS304',
      orderQty: 100,
      jobQty: 100,
      category: 'stem',
      route: ['cutting', 'dispatch'],
    }),
    201,
  );

beforeAll(async () => {
  bossId = (await resetDatabase()).superAdminId;
  boss = await superAdminClient();
  mgrId = (await createUser(boss, { email: 'mgr@test.local', roleIds: [await roleIdBySlug('manager')] })).id;
  staffId = (await createUser(boss, { email: 'staff@test.local', roleIds: [await roleIdBySlug('staff')] })).id;
  [mgr, staff] = [new TestClient(), new TestClient()];
  await mgr.login('mgr@test.local', STRONG_PW);
  await staff.login('staff@test.local', STRONG_PW);
  const now = await db.execute<{ d: string }>(sql`select (now() at time zone 'Asia/Kolkata')::date::text as d`);
  today = now.rows[0]!.d;
  customerId = (await ok(boss.post('/api/v1/customers', { name: 'Pneucon', code: 'P1', stateCode: '24' }), 201))['id'];
});

describe('the chat of an order', () => {
  it('is made with the order, with everyone inside who may see it', async () => {
    const so = await salesOrder('1498');
    const wo = await workOrder('R-1');
    const names = (await home(boss)).conversations.filter((c) => c.record).map((c) => [c.name, c.record]);
    expect(names).toEqual(
      expect.arrayContaining([
        ['so-1498', { type: 'sales_order', id: so.id }],
        ['wo-r-1', { type: 'work_order', id: wo.id }],
      ]),
    );
    expect((await home(mgr)).conversations.filter((c) => c.record)).toHaveLength(2);
    // Staff see work orders only.
    expect((await home(staff)).conversations.filter((c) => c.record).map((c) => c.name)).toEqual(['wo-r-1']);
    const { channelId } = await ok(boss.get(`${C}/orders/work_order/${wo.id}`));
    const detail = await ok(boss.get(`${C}/channels/${channelId}`));
    expect([...detail['memberIds']].sort()).toEqual([bossId, mgrId, staffId].sort());
    expect((await staff.delete(`${C}/channels/${channelId}/members/${staffId}`)).status).toBe(409);
    expect((await boss.delete(`${C}/channels/${channelId}/members/${staffId}`)).status).toBe(409);
  });

  it('takes in people who come later, with everything before them read', async () => {
    const id = (await createUser(boss, { email: 'later@test.local', roleIds: [await roleIdBySlug('staff')] })).id;
    const later = new TestClient();
    await later.login('later@test.local', STRONG_PW);
    const orders = async () => (await home(later)).conversations.filter((c) => c.record);
    expect((await orders()).map((c) => [c.name, c.unread])).toEqual([['wo-r-1', 0]]);
    await ok(boss.patch(`/api/v1/users/${id}`, { roleIds: [await roleIdBySlug('manager')] }));
    await later.login('later@test.local', STRONG_PW);
    expect((await orders()).map((c) => c.name).sort()).toEqual(['so-1498', 'wo-r-1']);
    await ok(boss.patch(`/api/v1/users/${id}`, { status: 'inactive' }));
  });

  it('is only for people who may see the order, everywhere in the chat', async () => {
    const so = await salesOrder('S/2');
    const { channelId } = await ok(boss.get(`${C}/orders/sales_order/${so.id}`));
    const said = await say(boss, channelId, 'margin is secret-word');
    // Staff see work orders but no sales orders.
    expect((await staff.get(`${C}/orders/sales_order/${so.id}`)).status).toBe(403);
    expect((await staff.get(`${C}/channels/${channelId}`)).status).toBe(404);
    expect((await staff.get(`${C}/channels/${channelId}/messages`)).status).toBe(404);
    expect((await staff.post(`${C}/channels/${channelId}/messages`, { body: 'hi' })).status).toBe(404);
    expect((await staff.post(`${C}/channels/${channelId}/join`)).status).toBe(404);
    expect((await staff.get(`${C}/messages/${said.id}`)).status).toBe(404);
    expect(await ok(staff.get(`${C}/search?q=secret-word`))).toEqual([]);
    const listed: Array<{ id: string }> = await ok(staff.get(`${C}/channels`));
    expect(listed.some((c) => c.id === channelId)).toBe(false);
    expect((await boss.post(`${C}/channels/${channelId}/members`, { memberIds: [staffId] })).status).toBe(400);
    expect(await ok(mgr.get(`${C}/search?q=secret-word`))).toHaveLength(1);
  });

  it('lets anyone who sees the order write, and tells whoever is mentioned', async () => {
    const wo = await workOrder('R-2');
    const { channelId } = await ok(staff.get(`${C}/orders/work_order/${wo.id}`));
    await ok(staff.post(`${C}/channels/${channelId}/typing`, { parentId: null }));
    const sent = await say(staff, channelId, `bar is short <@${mgrId}>`);
    expect(sent.mentions).toEqual([mgrId]);
    expect(await inList(staff, channelId)).toMatchObject({ unread: 0 });
    expect(await inList(mgr, channelId)).toMatchObject({ unread: 1, mentions: 1 });
    expect(await ok(boss.get(`${C}/orders/work_order/${wo.id}`))).toMatchObject({ messages: 1, unread: 1 });
    // Somebody without the permission is not brought in.
    const so = await salesOrder('S-3');
    const sales = (await ok(boss.get(`${C}/orders/sales_order/${so.id}`)))['channelId'];
    expect((await say(boss, sales, `<@${staffId}> look`)).mentions).toEqual([]);
    // Off the list until the next message.
    await ok(mgr.patch(`${C}/channels/${channelId}/prefs`, { hidden: true }));
    expect((await inList(mgr, channelId))?.hidden).toBe(true);
    await say(staff, channelId, 'solved');
    expect((await inList(mgr, channelId))?.hidden).toBe(false);
  });

  it('is closed to a member who loses the permission', async () => {
    const id = (await createUser(boss, { email: 'xavier@test.local', roleIds: [await roleIdBySlug('manager')] })).id;
    const x = new TestClient();
    await x.login('xavier@test.local', STRONG_PW);
    const so = await salesOrder('S-4', x);
    const { channelId } = await ok(x.get(`${C}/orders/sales_order/${so.id}`));
    const root = await say(x, channelId, 'question');
    await ok(boss.post(`${C}/channels/${channelId}/messages`, { body: 'answer', parentId: root.id }), 201);
    expect(await ok(x.get(`${C}/threads`))).toHaveLength(1);
    await ok(boss.patch(`/api/v1/users/${id}`, { roleIds: [await roleIdBySlug('staff')] }));
    await x.login('xavier@test.local', STRONG_PW);
    expect(await inList(x, channelId)).toBeUndefined();
    expect(await ok(x.get(`${C}/threads`))).toEqual([]);
    const detail = await ok(boss.get(`${C}/channels/${channelId}`));
    expect(detail['memberIds']).toEqual(expect.arrayContaining([bossId, mgrId]));
    expect(detail['memberIds']).not.toContain(id);
  });

  it('is made on first use for older orders, once, and follows a changed number', async () => {
    const wo = await workOrder('R-5');
    await db.execute(sql`delete from chat_channels where record_id = ${wo.id}`);
    expect(await ok(mgr.get(`${C}/orders/work_order/${wo.id}`))).toMatchObject({ channelId: null, messages: 0 });
    const opened = await Promise.all(
      [boss, mgr, staff].map((c) => ok(c.post(`${C}/orders/work_order/${wo.id}`)) as Promise<{ channelId: string }>),
    );
    expect(new Set(opened.map((o) => o.channelId)).size).toBe(1);
    const missing = '7b0f3f39-6f5c-4a57-9c1e-555555555555';
    expect((await boss.post(`${C}/orders/work_order/${missing}`)).status).toBe(404);
    expect((await boss.post(`${C}/orders/invoice/${missing}`)).status).toBe(400);

    const so = await salesOrder('A 7');
    const { id: lineId } = so.lines[0]!;
    const body = { orderNo: 'A 8', orderDate: today, customerId, gstRate: 18, lines: [{ ...line, id: lineId }] };
    await ok(boss.put(`/api/v1/sales-orders/${so.id}`, body));
    const { channelId } = await ok(boss.get(`${C}/orders/sales_order/${so.id}`));
    expect(await ok(boss.get(`${C}/channels/${channelId}`))).toMatchObject({ name: 'so-a-8' });
    // Another number that reads the same as a channel name still gets its own channel.
    const other = await salesOrder('A/8');
    const second = await ok(boss.get(`${C}/orders/sales_order/${other.id}`));
    expect(await ok(boss.get(`${C}/channels/${second['channelId']}`))).toMatchObject({ name: 'so-a-8-2' });
    expect((await boss.patch(`${C}/channels/${channelId}`, { name: 'mine' })).status).toBe(409);
    expect((await boss.patch(`${C}/channels/${channelId}`, { isArchived: true })).status).toBe(409);
  });
});

describe('the day-end report', () => {
  const S = '/api/v1/settings/day-end';
  const reports = async (c: TestClient) => {
    const channel = (await home(c)).conversations.find((x) => x.record?.type === 'day_end');
    return channel ? (await page(c, channel.id)).messages.filter((m) => m.kind === 'report') : null;
  };

  it('goes out once a day after its time, to everyone who sees the reports', async () => {
    expect(await ok(boss.get(S))).toEqual({ isEnabled: true, sendAt: '20:00', lastSentOn: null });
    expect((await staff.put(S, { isEnabled: true, sendAt: '00:00' })).status).toBe(403);
    await ok(boss.put(S, { isEnabled: false, sendAt: '00:00' }));
    await runDueChatWork();
    expect(await reports(boss)).toBeNull();
    await ok(boss.put(S, { isEnabled: true, sendAt: '00:00' }));
    await runDueChatWork();
    await runDueChatWork();
    for (const c of [boss, mgr]) expect(await reports(c)).toHaveLength(1);
    expect(await reports(staff)).toBeNull();
    const [report] = (await reports(mgr))!;
    expect(report).toMatchObject({ authorId: null });
    expect(report!.body).toContain('No production was logged');
    expect(report!.body).toContain('1498, Pneucon');
    expect(report!.body).not.toMatch(/₹|rate/i);
    expect(await ok(boss.get(S))).toMatchObject({ lastSentOn: today });
    const channel = (await home(mgr)).conversations.find((x) => x.record?.type === 'day_end')!;
    expect(channel).toMatchObject({ name: 'day-end', unread: 1, notify: 'all' });
    expect((await mgr.delete(`${C}/channels/${channel.id}/members/${mgrId}`)).status).toBe(409);
    await ok(mgr.post(`${C}/channels/${channel.id}/messages`, { body: 'why?', parentId: report!.id }), 201);
    await ok(boss.post(`${S}/send`));
    expect(await reports(boss)).toHaveLength(2);
  });

  it('counts what was made, finished and received', async () => {
    const wo = await workOrder('R-9');
    const machine = await ok(boss.post('/api/v1/production/machines', { code: 'T-1', process: 'turning' }), 201);
    const log = { logDate: today, machineId: machine['id'], woNo: 'R-9', operatorName: 'RAVI', cycleTimeSec: 60 };
    await ok(
      boss.post('/api/v1/production/logs', {
        ...log,
        startTime: '08:00',
        endTime: '10:00',
        actualQty: 90,
        rejectedQty: 9,
        downtimeMin: 20,
        downtimeReason: 'Tool change',
      }),
      201,
    );
    await ok(
      boss.post(`/api/v1/work-orders/${wo.id}/stages/${wo.stages[0]!.id}/actions`, {
        action: 'complete',
        completedOn: today,
        receivedQty: 100,
        rejectedQty: 4,
      }),
    );
    const [company] = await allCompanies();
    const text = await runInCompany(company!, () => dayEndText(today));
    expect(text).toContain('90 pieces made against a target of 100 (90%), 9 rejected (10%)');
    expect(text).toContain('T-1: 90 made, efficiency 90%, 20 min downtime');
    expect(text).toContain('R-9 Cutting: 96 good, 4 rejected');
  });
});
