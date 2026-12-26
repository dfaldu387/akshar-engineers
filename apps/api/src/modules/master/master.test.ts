import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  addDays,
  addMonths,
  financialYear,
  inclusiveTotals,
  nextPeriodStart,
  periodEnd,
  rupeesInWords,
  subscriptionState,
  type CompanyDetail,
  type Plan,
} from '@akshar/shared';
import { currentCompany, db, platformDb, withEmptyScope } from '../../database/db.js';
import { runMigrations } from '../../database/migrate.js';
import { companies, masterAdmins } from '../../database/platform-schema.js';
import { roles } from '../../database/schema.js';
import {
  STRONG_PW,
  SUPER_ADMIN,
  TestClient,
  createUser,
  resetDatabase,
  roleIdBySlug,
  superAdminClient,
} from '../../test/helpers.js';
import { hashPassword } from '../../utils/crypto.js';
import { shopToday } from '../../utils/query.js';

const M = '/api/v1/master';
const MASTER = { email: 'master@test.local', password: 'M4ster-Secure-Passw0rd!' };
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0f01f0005000201a7b5f5a40000000049454e44ae426082',
  'hex',
);

type Reply = Awaited<ReturnType<TestClient['get']>>;
async function ok<T>(reply: Promise<Reply> | Reply): Promise<T> {
  const res = await reply;
  if (res.status >= 300) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as T;
}
const paths = (res: Reply) => (res.body.error?.details ?? []).map((d: { path: string }) => d.path);

describe('subscription dates', () => {
  it('counts whole months by the calendar', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2026-11-15', 14)).toBe('2028-01-15');
    expect(periodEnd('2026-12-26', 12)).toBe('2027-12-25');
    expect(periodEnd('2027-01-01', 1)).toBe('2027-01-31');
  });

  it('starts the next period after the paid one, or today once it has lapsed', () => {
    expect(nextPeriodStart('2026-12-31', '2026-12-26')).toBe('2027-01-01');
    expect(nextPeriodStart('2026-12-26', '2026-12-26')).toBe('2026-12-27');
    expect(nextPeriodStart('2026-12-01', '2026-12-26')).toBe('2026-12-26');
    expect(nextPeriodStart(null, '2026-12-26')).toBe('2026-12-26');
  });

  it('moves through reminder, grace and end on the exact days', () => {
    const at = (today: string) => subscriptionState('2027-01-31', 7, today).status;
    expect(at('2027-01-15')).toBe('active');
    expect(at('2027-01-16')).toBe('ending');
    expect(at('2027-01-31')).toBe('ending');
    expect(at('2027-02-01')).toBe('grace');
    expect(at('2027-02-07')).toBe('grace');
    expect(at('2027-02-08')).toBe('expired');
    expect(subscriptionState(null, 7, '2027-02-08').status).toBe('open');
    expect(subscriptionState('2027-01-31', 0, '2027-02-01').status).toBe('expired');
  });
});

describe('invoice amounts', () => {
  it('splits a price that includes GST so the invoice comes to exactly what was paid', () => {
    expect(inclusiveTotals(11800, 18, '24', '24')).toMatchObject({ subTotal: 10000, cgst: 900, sgst: 900, igst: 0 });
    expect(inclusiveTotals(11800, 18, '27', '24')).toMatchObject({ subTotal: 10000, cgst: 0, igst: 1800, roundOff: 0 });
    expect(inclusiveTotals(500, 0, '24', '')).toMatchObject({ subTotal: 500, igst: 0, roundOff: 0, grandTotal: 500 });
    for (const total of [1, 99.99, 12000, 12345.67]) {
      const t = inclusiveTotals(total, 18, '24', '24');
      expect(t.subTotal + t.cgst + t.sgst + t.roundOff).toBeCloseTo(total, 6);
      expect(Math.abs(t.roundOff)).toBeLessThanOrEqual(0.02);
    }
    expect(rupeesInWords(100.5)).toBe('One Hundred and Fifty Paise Only');
  });
});

describe('companies, subscriptions and the master admin', () => {
  let master: TestClient;
  let akshar: TestClient;
  let today: string;
  let first: string;
  let yearly: Plan;

  const plan = (over = {}) =>
    ok<Plan>(master.post(`${M}/plans`, { name: 'Yearly', price: 12000, months: 12, isActive: true, ...over }));
  const newCompany = (over = {}) => ({
    name: 'Sample Valves',
    stateCode: '27',
    owner: { fullName: 'Sample Owner', email: 'owner@sample.local', password: STRONG_PW },
    ...over,
  });
  const create = (over = {}) => ok<CompanyDetail>(master.post(`${M}/companies`, newCompany(over)));
  const setEnd = (endsOn: string | null, id = first) =>
    platformDb.update(companies).set({ endsOn }).where(eq(companies.id, id));
  const payment = (over = {}) => ({
    planId: yearly.id,
    amount: 12000,
    paidOn: today,
    method: 'upi',
    reference: 'UTR 1',
    periodFrom: today,
    periodTo: periodEnd(today, 12),
    ...over,
  });
  const signIn = async (email: string, password = STRONG_PW) => {
    const c = new TestClient();
    await ok(c.login(email, password));
    return c;
  };

  beforeAll(async () => {
    await resetDatabase();
    today = await shopToday();
  });
  beforeEach(async () => {
    await resetDatabase();
    await platformDb
      .insert(masterAdmins)
      .values({ email: MASTER.email, fullName: 'Master', passwordHash: await hashPassword(MASTER.password) });
    master = new TestClient();
    await ok(master.post(`${M}/login`, MASTER));
    akshar = await superAdminClient();
    first = (await ok<CompanyDetail[]>(master.get(`${M}/companies`)))[0]!.id;
    yearly = await plan();
  });

  describe('master session', () => {
    it('refuses ERP accounts, ERP sessions and requests without a token', async () => {
      const c = new TestClient();
      expect((await c.post(`${M}/login`, SUPER_ADMIN)).status).toBe(401);
      expect((await akshar.get(`${M}/companies`)).status).toBe(401);
      expect((await master.get('/api/v1/users')).status).toBe(401);
      expect((await master.post(`${M}/plans`, {}, { csrf: false })).status).toBe(403);
      expect((await c.login(MASTER.email, MASTER.password)).status).toBe(401);
    });

    it('locks after repeated failures, and sign-out ends the session', async () => {
      const c = new TestClient();
      for (let i = 0; i < 5; i++) await c.post(`${M}/login`, { ...MASTER, password: 'wrong' });
      expect((await c.post(`${M}/login`, MASTER)).status).toBe(423);
      await ok(master.post(`${M}/logout`));
      expect((await master.get(`${M}/me`)).status).toBe(401);
    });

    it('changes the password and signs out other sessions', async () => {
      const other = new TestClient();
      await ok(other.post(`${M}/login`, MASTER));
      const body = { currentPassword: 'nope', newPassword: STRONG_PW, confirmPassword: STRONG_PW };
      expect(paths(await master.post(`${M}/password`, body))).toEqual(['currentPassword']);
      await ok(master.post(`${M}/password`, { ...body, currentPassword: MASTER.password }));
      expect((await other.get(`${M}/me`)).status).toBe(401);
      expect((await master.get(`${M}/me`)).status).toBe(200);
    });
  });

  describe('company isolation', () => {
    it('the company that was here first keeps its data and shows as the first company', async () => {
      const list = await ok<CompanyDetail[]>(master.get(`${M}/companies`));
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ name: 'Akshar Engineers', activeUsers: 1, subscription: { status: 'open' } });
      const me = await ok<{ company: unknown }>(akshar.get('/api/v1/auth/me'));
      expect(me.company).toMatchObject({ gstin: '24ABIFA8867G1Z5', stateCode: '24', showFormNumbers: true });
    });

    it('a new company starts empty and neither side can see or reach the other', async () => {
      const customer = { code: 'P1', name: 'Pneucon', stateCode: '27' };
      const theirs = await ok<{ id: string }>(akshar.post('/api/v1/customers', customer));
      const company = await create();
      expect(company).toMatchObject({ activeUsers: 1, owners: [{ email: 'owner@sample.local', status: 'active' }] });

      const owner = await signIn('owner@sample.local');
      expect(await ok(owner.get('/api/v1/customers'))).toEqual([]);
      expect((await owner.put(`/api/v1/customers/${theirs.id}`, customer)).status).toBe(404);
      expect(await ok<unknown[]>(owner.get('/api/v1/users'))).toHaveLength(1);
      // The same code is free in the new company, because numbering and uniqueness are its own.
      await ok(owner.post('/api/v1/customers', { ...customer, name: 'Same code' }));

      const names = (await ok<Array<{ name: string }>>(akshar.get('/api/v1/customers'))).map((c) => c.name);
      expect(names).toEqual(['Pneucon']);
      expect(await ok<unknown[]>(akshar.get('/api/v1/users'))).toHaveLength(1);
    });

    it('runs the sales flow with its own numbers and splits GST by its own state', async () => {
      const company = await create();
      const owner = await signIn('owner@sample.local');
      const line = { partName: 'Ball', metal: 'SS316', qty: 10, rate: 100 };
      const order = async (c: TestClient) => {
        const { id } = await ok<{ id: string }>(
          c.post('/api/v1/customers', { code: 'M1', name: 'Mumbai Valves', stateCode: '27' }),
        );
        return ok<{ totals: object }>(
          c.post('/api/v1/sales-orders', { orderDate: today, customerId: id, gstRate: 18, lines: [line] }),
        );
      };
      expect((await order(owner)).totals).toMatchObject({ cgst: 90, sgst: 90, igst: 0, grandTotal: 1180 });
      expect((await order(akshar)).totals).toMatchObject({ cgst: 0, sgst: 0, igst: 180, grandTotal: 1180 });
      expect(company.stateCode).toBe('27');
    });

    it('keeps the company through refresh, password reset and file uploads', async () => {
      await create();
      const owner = await signIn('owner@sample.local');
      await ok(owner.post('/api/v1/auth/refresh'));
      const me = await ok<{ company: { name: string } }>(owner.get('/api/v1/auth/me'));
      expect(me.company.name).toBe('Sample Valves');
      const sent = await owner.upload('/api/v1/profile/avatar', 'avatar', PNG, 'a.png', 'image/png');
      expect(sent.status).toBe(200);
      expect(sent.body.data.email).toBe('owner@sample.local');
      await owner.delete('/api/v1/profile/avatar');

      const log = console.info;
      let mail = '';
      console.info = (text: string) => void (mail += text);
      await new TestClient().post('/api/v1/auth/forgot-password', { email: 'owner@sample.local' });
      console.info = log;
      const token = decodeURIComponent(/token=(\S+)/.exec(mail)![1]!);
      const password = 'An0ther-Secure-Passw0rd!';
      const c = new TestClient();
      await ok(c.post('/api/v1/auth/reset-password', { token, password, confirmPassword: password }));
      await signIn('owner@sample.local', password);
    });

    it('an email belongs to one company only', async () => {
      const taken = await master.post(
        `${M}/companies`,
        newCompany({ owner: { fullName: 'X Y', email: SUPER_ADMIN.email, password: STRONG_PW } }),
      );
      expect(paths(taken)).toEqual(['owner.email']);
      await create();
      const user = { fullName: 'Copy Cat', email: 'owner@sample.local', password: STRONG_PW, roleIds: [] };
      expect((await akshar.post('/api/v1/users', { ...user, status: 'active' })).status).toBe(409);
      const mine = await createUser(akshar, { email: 'mine@test.local' });
      expect((await akshar.patch(`/api/v1/users/${mine.id}`, { email: 'owner@sample.local' })).status).toBe(409);
      // Deleting the user frees the email for use elsewhere.
      await ok(akshar.delete(`/api/v1/users/${mine.id}`));
      const company = (await ok<CompanyDetail[]>(master.get(`${M}/companies`))).find((x) => x.id !== first)!;
      await ok(master.post(`${M}/companies/${company.id}/owners`, { ...user, email: 'mine@test.local' }));
    });

    it('leaves nothing behind when creating a company fails', async () => {
      const count = async () =>
        (await platformDb.execute<{ n: number }>(sql`select count(*)::int as n from pg_namespace`)).rows[0]!.n;
      const before = await count();
      const res = await master.post(`${M}/companies`, newCompany({ planId: '7b0f3f39-6f5c-4a57-9c1e-111111111111' }));
      expect(paths(res)).toEqual(['planId']);
      // A failure at the very last step, after all the tables have been made.
      await platformDb.execute(sql`create unique index one_company on platform.companies ((true))`);
      expect((await master.post(`${M}/companies`, newCompany())).status).toBe(409);
      await platformDb.execute(sql`drop index platform.one_company`);
      expect(await count()).toBe(before);
      expect(paths(await master.post(`${M}/companies`, newCompany({ name: 'akshar engineers' })))).toEqual(['name']);
      await create();
    });

    it('refuses to touch ERP tables when a request has no company', () => {
      withEmptyScope(() => {
        expect(() => db.select().from(roles)).toThrow(/before the company/);
        expect(() => currentCompany()).toThrow();
      });
    });

    it('later migrations and re-runs reach every company', async () => {
      await create();
      await runMigrations();
      await runMigrations();
      await signIn('owner@sample.local');
    });
  });

  describe('subscription', () => {
    it('a payment sets the plan and date, and cancelling it puts them back', async () => {
      const paid = await ok<CompanyDetail>(master.post(`${M}/companies/${first}/payments`, payment()));
      expect(paid).toMatchObject({
        planName: 'Yearly',
        subscription: { status: 'active', endsOn: periodEnd(today, 12) },
      });
      const from = addDays(periodEnd(today, 12), 1);
      const renewed = await ok<CompanyDetail>(
        master.post(`${M}/companies/${first}/payments`, payment({ periodFrom: from, periodTo: periodEnd(from, 12) })),
      );
      expect(renewed.records.map((r) => r.canCancel)).toEqual([true, false]);

      const cancel = (i: number) =>
        master.post(`${M}/companies/${first}/records/${renewed.records[i]!.id}/cancel`, { reason: 'Entered twice' });
      expect((await cancel(1)).status).toBe(409);
      expect((await ok<CompanyDetail>(cancel(0))).subscription.endsOn).toBe(periodEnd(today, 12));
      const back = await ok<CompanyDetail>(cancel(1));
      expect(back).toMatchObject({ planName: null, subscription: { status: 'open', endsOn: null } });
      expect((await cancel(1)).status).toBe(409);
    });

    describe('invoices', () => {
      const SELLER = {
        businessName: 'Provider',
        address: 'Rajkot',
        gstin: '24abifa8867g1z5',
        gstRate: 18,
        sacCode: '9983',
      };
      const settings = (over = {}) => master.put(`${M}/invoice-settings`, { ...SELLER, ...over });
      const pay = (id: string, over = {}) =>
        ok<CompanyDetail>(master.post(`${M}/companies/${id}/payments`, payment({ amount: 11800, ...over })));

      it('numbers one per payment across companies and keeps it as it was made', async () => {
        await ok(settings());
        const other = await create();
        const no = (n: string) => `SUB/${financialYear(today)}/${n}`;
        expect((await pay(first)).records[0]!.invoice).toMatchObject({
          invoiceNo: no('001'),
          invoiceDate: today,
          seller: { name: 'Provider', gstin: '24ABIFA8867G1Z5' },
          billTo: { name: 'Akshar Engineers', stateCode: '24' },
          totals: { subTotal: 10000, cgst: 900, sgst: 900, igst: 0, grandTotal: 11800 },
        });
        expect((await pay(other.id)).records[0]!.invoice).toMatchObject({
          invoiceNo: no('002'),
          totals: { cgst: 0, igst: 1800 },
        });
        await ok(settings({ businessName: 'Renamed', gstin: '', gstRate: '', sacCode: '' }));
        const seen = await ok<{ payments: Array<{ invoice: object }> }>(akshar.get('/api/v1/settings/subscription'));
        expect(seen.payments.map((p) => p.invoice)).toMatchObject([
          { invoiceNo: no('001'), seller: { name: 'Provider' } },
        ]);

        // Without a GSTIN there is no tax; a cancelled payment keeps its number, which is not used again.
        const from = addDays(periodEnd(today, 12), 1);
        const next = { periodFrom: from, periodTo: periodEnd(from, 12) };
        const plain = (await pay(first, next)).records[0]!;
        expect(plain.invoice).toMatchObject({ invoiceNo: no('003'), gstRate: 0, totals: { subTotal: 11800, igst: 0 } });
        await ok(master.post(`${M}/companies/${first}/records/${plain.id}/cancel`, { reason: 'Wrong amount' }));
        const again = await pay(first, next);
        expect(again.records.map((r) => r.invoice?.invoiceNo)).toEqual([no('004'), no('003'), no('001')]);
      });

      it('gives different numbers to payments recorded at the same moment', async () => {
        await ok(settings());
        const other = await create();
        const both = await Promise.all([pay(first), pay(other.id)]);
        expect(new Set(both.map((c) => c.records[0]!.invoice!.invoiceNo)).size).toBe(2);
      });

      it('waits for the business details, then can be made for an earlier payment once', async () => {
        const record = (await pay(first)).records[0]!;
        expect(record.invoice).toBeNull();
        const make = (id = first) => master.post(`${M}/companies/${id}/records/${record.id}/invoice`);
        expect((await make()).status).toBe(409);
        await ok(settings());
        expect((await make((await create()).id)).status).toBe(404);
        expect((await ok<CompanyDetail>(make())).records[0]!.invoice!.invoiceNo).toMatch(/\/001$/);
        expect((await make()).status).toBe(409);
        expect((await akshar.get(`${M}/invoice-settings`)).status).toBe(401);
      });

      it('checks the business details, and leaves the payment contact alone', async () => {
        expect(paths(await settings({ gstin: '24XX' }))).toEqual(['gstin']);
        expect(paths(await settings({ gstRate: '', sacCode: '' }))).toEqual(['gstRate', 'sacCode']);
        expect(paths(await settings({ businessName: '', address: '' }))).toEqual(['businessName', 'address']);
        await ok(master.put(`${M}/billing-contact`, { name: 'Accounts', instructions: 'UPI' }));
        await ok(settings());
        await ok(master.put(`${M}/billing-contact`, { name: 'Accounts 2', instructions: 'UPI' }));
        expect(await ok(master.get(`${M}/invoice-settings`))).toMatchObject({ businessName: 'Provider', gstRate: 18 });
        expect(await ok(master.get(`${M}/billing-contact`))).toMatchObject({ name: 'Accounts 2', instructions: 'UPI' });
      });
    });

    it('allows a plan without a price, but not a negative one', async () => {
      const launch = await plan({ name: 'Launch Offer', price: '' });
      expect(launch.price).toBeNull();
      const body = { name: 'Wrong', price: -1, months: 1, isActive: true };
      expect(paths(await master.post(`${M}/plans`, body))).toEqual(['price']);
      await ok(
        master.post(`${M}/companies/${first}/subscription`, { planId: launch.id, endsOn: null, note: 'Launch' }),
      );
      const seen = await ok<{ plan: Plan }>(akshar.get('/api/v1/settings/subscription'));
      expect(seen.plan).toMatchObject({ name: 'Launch Offer', price: null });
    });

    it('checks the payment', async () => {
      const send = (over: object) => master.post(`${M}/companies/${first}/payments`, payment(over));
      expect(paths(await send({ paidOn: addDays(today, 1) }))).toEqual(['paidOn']);
      expect(paths(await send({ periodTo: addDays(today, -1) }))).toEqual(['periodTo']);
      expect(paths(await send({ method: 'card' }))).toEqual(['method']);
      await ok(send({}));
      expect(paths(await send({}))).toEqual(['periodTo']);
    });

    it('changes the date without a payment, but needs a reason', async () => {
      const send = (over: object) => master.post(`${M}/companies/${first}/subscription`, over);
      const endsOn = addDays(today, 30);
      expect(paths(await send({ planId: yearly.id, endsOn }))).toEqual(['note']);
      const changed = await ok<CompanyDetail>(send({ planId: yearly.id, endsOn, note: 'Free trial' }));
      expect(changed.records[0]).toMatchObject({ kind: 'change', amount: null, note: 'Free trial' });
      expect((await send({ planId: yearly.id, endsOn, note: 'Again' })).status).toBe(400);
    });

    it('works through the grace days, then closes the ERP but not billing, profile or sign-out', async () => {
      await setEnd(addDays(today, -7));
      expect((await akshar.get('/api/v1/customers')).status).toBe(200);
      await setEnd(addDays(today, -8));
      for (const path of ['customers', 'users', 'dashboard/summary', 'planning/board', 'roles']) {
        const res = await akshar.get(`/api/v1/${path}`);
        expect([res.status, res.body.error?.code], path).toEqual([402, 'SUBSCRIPTION_ENDED']);
      }
      expect((await akshar.post('/api/v1/customers', { code: 'X', name: 'X', stateCode: '24' })).status).toBe(402);
      for (const path of ['auth/me', 'profile', 'settings/subscription']) {
        expect((await akshar.get(`/api/v1/${path}`)).status, path).toBe(200);
      }
      const again = await signIn(SUPER_ADMIN.email, SUPER_ADMIN.password);
      await ok(master.post(`${M}/companies/${first}/payments`, payment()));
      expect((await again.get('/api/v1/customers')).status).toBe(200);
    });

    it('shows the company its plan and payments, without internal notes', async () => {
      await ok(master.put(`${M}/billing-contact`, { name: 'Accounts', instructions: 'Pay by UPI' }));
      await ok(master.post(`${M}/companies/${first}/payments`, payment({ note: 'Gave a discount' })));
      await plan({ name: 'Old plan', isActive: false });
      const res = await akshar.get('/api/v1/settings/subscription');
      expect(res.body.data).toMatchObject({
        plan: { name: 'Yearly', price: 12000 },
        users: { active: 1, max: null },
        payments: [{ amount: 12000, method: 'upi', reference: 'UTR 1' }],
        contact: { name: 'Accounts', instructions: 'Pay by UPI' },
      });
      expect(res.body.data.plans).toHaveLength(1);
      expect(JSON.stringify(res.body)).not.toContain('discount');

      const make = async (slug: string) => {
        await createUser(akshar, { email: `${slug}@test.local`, roleIds: [await roleIdBySlug(slug)] });
        return (await signIn(`${slug}@test.local`)).get('/api/v1/settings/subscription');
      };
      expect((await make('admin')).status).toBe(200);
      expect((await make('manager')).status).toBe(403);
    });

    it('holds the company to the user limit of its plan', async () => {
      const small = await plan({ name: 'Small', maxUsers: 2 });
      await ok(master.post(`${M}/companies/${first}/payments`, payment({ planId: small.id })));
      const second = await createUser(akshar, { email: 'second@test.local' });
      const body = { fullName: 'Third User', email: 'third@test.local', password: STRONG_PW, roleIds: [] };
      const refused = await akshar.post('/api/v1/users', { ...body, status: 'active' });
      expect([refused.status, refused.body.error.message]).toEqual([409, expect.stringContaining('2 active user')]);
      const third = await ok<{ id: string }>(akshar.post('/api/v1/users', { ...body, status: 'inactive' }));
      expect((await akshar.patch(`/api/v1/users/${third.id}`, { status: 'active' })).status).toBe(409);
      await ok(akshar.patch(`/api/v1/users/${second.id}`, { status: 'inactive' }));
      await ok(akshar.patch(`/api/v1/users/${third.id}`, { status: 'active' }));
    });
  });

  describe('access', () => {
    it('stops a whole company at once, and only that company', async () => {
      const company = await create();
      const owner = await signIn('owner@sample.local');
      const access = (status: string, reason?: string) =>
        master.post(`${M}/companies/${company.id}/access`, { status, reason });
      expect(paths(await access('suspended'))).toEqual(['reason']);
      await ok(access('suspended', 'Unpaid'));
      expect((await owner.get('/api/v1/customers')).status).toBe(401);
      expect((await owner.post('/api/v1/auth/refresh')).status).toBe(401);
      const login = await new TestClient().login('owner@sample.local', STRONG_PW);
      expect([login.status, login.body.error.code]).toEqual([403, 'COMPANY_SUSPENDED']);
      expect((await new TestClient().login('owner@sample.local', 'wrong')).status).toBe(401);
      expect((await akshar.get('/api/v1/customers')).status).toBe(200);
      await ok(access('active'));
      expect((await owner.get('/api/v1/customers')).status).toBe(200);
    });

    it('manages owners: add, block, new password; other users are out of reach', async () => {
      const company = await create();
      const at = `${M}/companies/${company.id}/owners`;
      const added = await ok<CompanyDetail>(
        master.post(at, { fullName: 'Second Owner', email: 'two@sample.local', password: STRONG_PW }),
      );
      expect(added.owners).toHaveLength(2);
      const two = added.owners.find((o) => o.email === 'two@sample.local')!;
      const session = await signIn(two.email);
      await ok(master.post(`${at}/${two.id}/status`, { status: 'inactive' }));
      expect((await session.get('/api/v1/customers')).status).toBe(401);
      await ok(master.post(`${at}/${two.id}/status`, { status: 'active' }));

      const password = 'Fr3sh-Secure-Passw0rd!';
      expect((await master.post(`${at}/${two.id}/password`, { password: 'short' })).status).toBe(400);
      await ok(master.post(`${at}/${two.id}/password`, { password }));
      expect((await new TestClient().login(two.email, STRONG_PW)).status).toBe(401);
      const owner = await signIn(two.email, password);

      const staff = await createUser(owner, { email: 'staff@sample.local' });
      expect((await master.post(`${at}/${staff.id}/status`, { status: 'inactive' })).status).toBe(404);
      const detail = await ok<CompanyDetail>(master.get(`${M}/companies/${company.id}`));
      expect(detail.activity.length).toBeGreaterThanOrEqual(5);
      expect(JSON.stringify(detail)).not.toMatch(/password_?hash|staff@sample/i);
    });

    it('lets a company keep its own details and logo, for those with settings.edit', async () => {
      await create();
      const owner = await signIn('owner@sample.local');
      const url = '/api/v1/settings/company';
      const details = { name: 'Sample Valves Ltd', phone: '98', gstin: '27aadcv7316g1z9', address: 'Plot 1' };
      type Me = { company: { name: string; logoUrl: string | null; gstin: string | null } };
      const company = async (c: TestClient) => (await ok<Me>(c.get('/api/v1/auth/me'))).company;

      // Fields that belong to the provider are ignored, not saved.
      await ok(owner.put(url, { ...details, stateCode: '24', graceDays: 90, endsOn: '2099-01-01', notes: 'x' }));
      expect(await company(owner)).toMatchObject({
        name: 'Sample Valves Ltd',
        gstin: '27AADCV7316G1Z9',
        stateCode: '27',
      });
      const mine = (await ok<CompanyDetail[]>(master.get(`${M}/companies`))).find((c) => c.id !== first)!;
      const seen = await ok<CompanyDetail>(master.get(`${M}/companies/${mine.id}`));
      expect(seen).toMatchObject({ graceDays: 7, notes: null, subscription: { endsOn: null } });
      expect(seen.activity[0]).toMatchObject({ by: null, action: expect.stringContaining('owner@sample.local') });
      expect(await company(akshar)).toMatchObject({ name: 'Akshar Engineers', logoUrl: '/akshar-logo.png' });

      expect(paths(await owner.put(url, { ...details, gstin: '24ABIFA8867G1Z5' }))).toEqual(['gstin']);
      expect(paths(await owner.put(url, { ...details, name: 'AKSHAR ENGINEERS' }))).toEqual(['name']);

      const upload = (file: Buffer) => owner.upload(`${url}/logo`, 'logo', file, 'l.png', 'image/png');
      expect((await upload(Buffer.from('<svg onload="x()"/>'))).status).toBe(415);
      const logo = (await ok<{ logoUrl: string }>(upload(PNG))).logoUrl;
      expect((await owner.get(logo)).status).toBe(200);
      const next = (await ok<{ logoUrl: string }>(upload(PNG))).logoUrl;
      expect((await owner.get(logo)).status).toBe(404);
      await ok(owner.delete(`${url}/logo`));
      expect((await owner.get(next)).status).toBe(404);
      expect((await company(owner)).logoUrl).toBeNull();

      await createUser(akshar, { email: 'manager@test.local', roleIds: [await roleIdBySlug('manager')] });
      const manager = await signIn('manager@test.local');
      expect((await manager.put(url, details)).status).toBe(403);
      expect((await manager.delete(`${url}/logo`)).status).toBe(403);
    });

    it('edits company details, keeping GSTIN and state in step', async () => {
      const company = await create();
      const save = (over: object) => master.put(`${M}/companies/${company.id}`, { name: 'Sample Valves', ...over });
      expect(paths(await save({ gstin: '24ABIFA8867G1Z5' }))).toEqual(['gstin']);
      expect(paths(await save({ name: 'Akshar Engineers' }))).toEqual(['name']);
      const saved = await ok<CompanyDetail>(save({ gstin: '27aadcv7316g1z9', phone: '123', graceDays: 3 }));
      expect(saved).toMatchObject({ gstin: '27AADCV7316G1Z9', phone: '123', graceDays: 3, showFormNumbers: false });
    });
  });
});
