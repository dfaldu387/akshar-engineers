import { beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { KpiDashboard } from '@akshar/shared';
import { db } from '../../database/db.js';
import {
  createUser,
  resetDatabase,
  roleIdBySlug,
  STRONG_PW,
  superAdminClient,
  TestClient,
} from '../../test/helpers.js';

const URL = '/api/v1/dashboard/kpis';
let boss: TestClient;
let days: { today: string; yesterday: string; before: string; tomorrow: string; month: string; lastYear: string };

const ok = async (res: Promise<{ status: number; body: { data: never } }>, status = 200) => {
  const r = await res;
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  return r.body.data as any;
};
const kpis = async (c: TestClient, period = 'quarter'): Promise<KpiDashboard> => ok(c.get(`${URL}?period=${period}`));

beforeAll(async () => {
  await resetDatabase();
  boss = await superAdminClient();
  const { rows } = await db.execute<typeof days>(sql`
    select t::text as today, (t - 1)::text as yesterday, (t - 2)::text as before, (t + 1)::text as tomorrow,
      date_trunc('month', t)::date::text as month, (t - interval '3 months')::date::text as "lastYear"
    from (select (now() at time zone 'Asia/Kolkata')::date as t) x`);
  days = rows[0]!;
});

describe('key figures', () => {
  it('are empty, not wrong, without data', async () => {
    const k = await kpis(boss);
    expect(k.sales).toMatchObject({
      orders: { value: 0, previous: 0 },
      onTime: { value: null },
      pendingQty: 0,
      late: [],
    });
    expect(k.sales!.trend).toHaveLength(3);
    expect(k.quality).toMatchObject({
      jobsDispatched: { value: 0 },
      leadDays: { value: null },
      rejection: { value: null },
    });
    expect(k.machines).toMatchObject({ efficiency: { value: null }, byMachine: [] });
    expect(k).toMatchObject({
      to: days.today,
      stock: { kg: 0 },
      purchase: { lateOrders: 0 },
      invoices: { unbilledDispatches: 0 },
    });
  });

  it('count orders, delivery in time and what is still to be sent', async () => {
    const customer = await ok(boss.post('/api/v1/customers', { name: 'Pneucon', code: 'P1', stateCode: '24' }), 201);
    const line = { partName: 'STEM', metal: 'SS304', qty: 100, rate: 5 };
    const order = (orderNo: string, orderDate: string, lines: object[]) =>
      ok(boss.post('/api/v1/sales-orders', { orderNo, orderDate, customerId: customer.id, gstRate: 18, lines }), 201);
    // Both were due yesterday: one left in time, one is still here. The third is due tomorrow and has no real rate.
    const a = await order('A', days.before, [
      { ...line, deliveryDate: days.yesterday },
      { ...line, partName: 'SEAT', deliveryDate: days.yesterday },
      { ...line, partName: 'BALL', rate: 1, deliveryDate: days.tomorrow },
    ]);
    await ok(
      boss.post(`/api/v1/sales-orders/${a.id}/dispatches`, {
        lineId: a.lines[0].id,
        qty: 100,
        dispatchedOn: days.before,
      }),
      201,
    );
    await ok(
      boss.post(`/api/v1/sales-orders/${a.id}/dispatches`, {
        lineId: a.lines[1].id,
        qty: 40,
        dispatchedOn: days.today,
      }),
      201,
    );
    await order('OLD', days.lastYear, [line]);
    const cancelled = await order('GONE', days.today, [{ ...line, deliveryDate: days.yesterday }]);
    await ok(boss.post(`/api/v1/sales-orders/${cancelled.id}/cancel`));

    const { sales, invoices } = await kpis(boss);
    expect(sales).toMatchObject({
      orders: { value: 1, previous: 1 },
      value: { value: 1100, previous: 500 },
      dispatchedQty: { value: 140, previous: 0 },
      onTime: { value: 50, previous: null },
      linesDue: 2,
      pendingQty: 260,
      pendingValue: 60 * 5 + 100 + 500,
      pendingOrders: 2,
      lateLines: 1,
      unpricedLines: 1,
      customers: [{ name: 'Pneucon', pendingQty: 260, lateQty: 60 }],
    });
    expect(sales!.late).toEqual([
      expect.objectContaining({ orderNo: 'A', partName: 'SEAT', pendingQty: 60, daysLate: 1 }),
    ]);
    expect(sales!.trend.reduce((n, t) => n + t.ordered, 0)).toBe(300);
    expect(sales!.trend.reduce((n, t) => n + t.dispatched, 0)).toBe(140);
    expect(invoices!.unbilledDispatches).toBe(2);
    for (const period of ['month', 'half', 'year']) {
      const k = await kpis(boss, period);
      expect(k.sales!.trendBy).toBe(period === 'month' ? 'week' : 'month');
      expect(k.sales!.trend[0]!.start).toBe(k.from);
    }
    expect((await kpis(boss, 'month')).from).toBe(days.month);
    expect((await kpis(boss, 'year')).from).toMatch(/-04-01$/);
    expect((await boss.get(`${URL}?period=week`)).status).toBe(400);
  });

  it('leave out what the reader may not open', async () => {
    await createUser(boss, { email: 'staff@test.local', roleIds: [await roleIdBySlug('staff')] });
    const staff = new TestClient();
    await staff.login('staff@test.local', STRONG_PW);
    const mine = new Set((await ok(staff.get('/api/v1/auth/me'))).permissions as string[]);
    const k = await kpis(staff);
    expect(mine.has('sales.view')).toBe(false);
    expect(k.sales).toBeNull();
    expect(k.quality).not.toBeNull();
    for (const [part, key] of [
      ['machines', 'production.view'],
      ['purchase', 'purchase.view'],
      ['stock', 'stock.view'],
      ['invoices', 'invoices.view'],
    ] as const) {
      expect([part, k[part] !== null]).toEqual([part, mine.has(key)]);
    }
  });
});
