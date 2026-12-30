import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { sql } from 'drizzle-orm';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ApiToken } from '@akshar/shared';
import { allCompanies } from '../../database/companies.js';
import { db, enterCompany, enterReadOnly, withEmptyScope } from '../../database/db.js';
import {
  app,
  createUser,
  resetDatabase,
  roleIdBySlug,
  STRONG_PW,
  superAdminClient,
  TestClient,
} from '../../test/helpers.js';

const S = '/api/v1/settings/ai-access';
let boss: TestClient;
let server: Server;
let url: URL;

async function key(c: TestClient, body: object = { name: 'Claude' }): Promise<string> {
  const res = await c.post(S, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.token;
}
async function connect(token: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
  );
  return client;
}
async function call(client: Client, name: string, args: object = {}) {
  const r = await client.callTool({ name, arguments: args as Record<string, unknown> });
  const text = (r.content as Array<{ text: string }>)[0]!.text;
  return { isError: Boolean(r.isError), text, data: () => JSON.parse(text) };
}
const status = async (token: string) =>
  (await request(app).post('/api/v1/mcp').set('Authorization', `Bearer ${token}`).send({})).status;

beforeAll(async () => {
  await resetDatabase();
  boss = await superAdminClient();
  const customer = await boss.post('/api/v1/customers', { name: 'Pneucon', code: 'P1', stateCode: '24' });
  const { rows } = await db.execute<{ d: string }>(sql`select (now() at time zone 'Asia/Kolkata')::date::text as d`);
  const lines = [{ partName: 'STEM', metal: 'SS304', qty: 100, rate: 5 }];
  const order = { orderDate: rows[0]!.d, customerId: customer.body.data.id, gstRate: 18, lines };
  for (const orderNo of ['1498', '1499']) await boss.post('/api/v1/sales-orders', { ...order, orderNo });
  server = app.listen(0);
  url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/mcp`);
});
afterAll(() => new Promise((done) => server.close(done)));

describe('access for AI programs', () => {
  it('reads every kind of record, report and overview without an error', async () => {
    const client = await connect(await key(boss));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'day_summary',
      'get_record',
      'kpis',
      'list_records',
      'planning_board',
      'run_report',
    ]);
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    const enumOf = (tool: string, field: string) =>
      (tools.find((t) => t.name === tool)!.inputSchema.properties![field] as { enum: string[] }).enum;
    const kinds = enumOf('list_records', 'kind');
    expect(kinds).toHaveLength(15);
    for (const kind of kinds) {
      const r = await call(client, 'list_records', { kind });
      expect([kind, r.isError, r.text.slice(0, 80)]).toEqual([kind, false, expect.any(String)]);
    }
    for (const report of enumOf('run_report', 'report')) {
      const r = await call(client, 'run_report', { report, from: '2026-01-01', to: '2026-12-31' });
      expect([report, r.isError]).toEqual([report, false]);
    }
    expect((await call(client, 'planning_board')).data().summary.open).toBe(0);
    expect((await call(client, 'kpis')).data().sales.orders.value).toBe(2);
    expect((await call(client, 'day_summary')).text).toContain('1498, Pneucon');

    const found = await call(client, 'list_records', {
      kind: 'sales_orders',
      search: '1498',
      filters: { status: 'open' },
    });
    expect(found.data().items).toHaveLength(1);
    const one = await call(client, 'get_record', { kind: 'sales_orders', number: '1498' });
    expect(one.data()).toMatchObject({ orderNo: '1498', customer: { name: 'Pneucon' } });
    expect((await call(client, 'get_record', { kind: 'sales_orders', number: '9' })).text).toMatch(/no 9 in/);
    const wrong = await call(client, 'list_records', { kind: 'sales_orders', filters: { colour: 'red' } });
    expect(wrong).toMatchObject({ isError: true, text: expect.stringContaining('colour') });
    const users = await call(client, 'list_records', { kind: 'users' });
    expect(users.text).not.toMatch(/password|\$2[aby]\$/i);
  });

  it('shows only what the owner of the key may see', async () => {
    const role = await boss.post('/api/v1/roles', { name: 'Shop office', permissionIds: await ids() });
    await createUser(boss, { email: 'office@test.local', roleIds: [role.body.data.id] });
    const office = new TestClient();
    await office.login('office@test.local', STRONG_PW);
    const client = await connect(await key(office));
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([
      'get_record',
      'list_records',
      'planning_board',
    ]);
    expect((await call(client, 'list_records', { kind: 'work_orders' })).isError).toBe(false);
    expect((await call(client, 'list_records', { kind: 'sales_orders' })).isError).toBe(true);
    await createUser(boss, { email: 'staff@test.local', roleIds: [await roleIdBySlug('staff')] });
    const staff = new TestClient();
    await staff.login('staff@test.local', STRONG_PW);
    expect((await staff.post(S, { name: 'x' })).status).toBe(403);
    expect((await staff.get(S)).status).toBe(403);
  });
  const ids = async () => {
    const { rows } = await db.execute<{ id: string }>(
      sql`select id from permissions where key in ('planning.view', 'settings.edit')`,
    );
    return rows.map((r) => r.id);
  };

  it('refuses keys that are missing, wrong, expired, removed or whose owner is stopped', async () => {
    expect((await request(app).post('/api/v1/mcp').send({})).status).toBe(401);
    expect((await request(app).get('/api/v1/mcp')).status).toBe(405);
    const token = await key(boss, { name: 'Old', days: 30 });
    expect(await status(`${token.slice(0, -2)}xx`)).toBe(401);
    expect(await status(token)).not.toBe(401);
    const list: ApiToken[] = (await boss.get(S)).body.data;
    const mine = list.find((t) => t.name === 'Old')!;
    expect(mine).toMatchObject({ hint: token.slice(-4), lastUsedAt: expect.any(String) });
    expect(JSON.stringify(list)).not.toContain(token);
    await db.execute(sql`update api_tokens set expires_at = now() - interval '1 second' where id = ${mine.id}`);
    expect(await status(token)).toBe(401);
    const second = await key(boss);
    const { id } = ((await boss.get(S)).body.data as ApiToken[])[0]!;
    expect((await boss.delete(`${S}/${id}`)).status).toBe(200);
    expect(await status(second)).toBe(401);

    const user = await createUser(boss, { email: 'gone@test.local', roleIds: [await roleIdBySlug('admin')] });
    const gone = new TestClient();
    await gone.login('gone@test.local', STRONG_PW);
    const third = await key(gone);
    expect(await status(third)).not.toBe(401);
    await boss.patch(`/api/v1/users/${user.id}`, { status: 'inactive' });
    expect(await status(third)).toBe(401);
    // A key is for reading over MCP only, not for the rest of the API.
    const other = await key(boss);
    expect((await request(app).get('/api/v1/customers').set('Authorization', `Bearer ${other}`)).status).toBe(401);
  });

  it('works on a database connection that refuses every change', async () => {
    const [company] = await allCompanies();
    await withEmptyScope(async () => {
      enterCompany(company!);
      enterReadOnly();
      await expect(db.execute(sql`select count(*) from sales_orders`)).resolves.toBeDefined();
      const write = db.execute(sql`update sales_orders set remarks = 'x'`).catch((e: Error) => String(e.cause ?? e));
      expect(await write).toMatch(/read-only transaction/);
    });
  });
});
