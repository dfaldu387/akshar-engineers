import { beforeAll, describe, expect, it } from 'vitest';
import type { SearchGroup } from '@akshar/shared';
import {
  createUser,
  resetDatabase,
  roleIdBySlug,
  STRONG_PW,
  superAdminClient,
  TestClient,
} from '../../test/helpers.js';

let boss: TestClient;
let staff: TestClient;

const ok = async (res: Promise<{ status: number; body: { data: never } }>, status = 200) => {
  const r = await res;
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  return r.body.data as any;
};
const find = async (c: TestClient, q: string): Promise<SearchGroup[]> =>
  ok(c.get(`/api/v1/search?q=${encodeURIComponent(q)}`));
const titles = (groups: SearchGroup[], kind: string) => groups.find((g) => g.kind === kind)?.hits.map((h) => h.title);

beforeAll(async () => {
  await resetDatabase();
  boss = await superAdminClient();
  await createUser(boss, { email: 'staff@test.local', roleIds: [await roleIdBySlug('staff')] });
  staff = new TestClient();
  await staff.login('staff@test.local', STRONG_PW);
  for (let i = 1; i <= 6; i++) {
    await ok(boss.post('/api/v1/customers', { name: `Valve Maker ${i}`, code: `VM${i}0`, stateCode: '24' }), 201);
  }
  await ok(boss.post('/api/v1/customers', { name: 'VM', code: 'X1', stateCode: '24' }), 201);
  await ok(boss.post('/api/v1/suppliers', { name: 'Valve Steel', stateCode: '24' }), 201);
  await ok(boss.post('/api/v1/items', { name: '25 MM Valve Ball', type: 'ball', metal: 'SS316' }), 201);
});

describe('search of the top bar', () => {
  it('looks through all kinds and counts what it does not show', async () => {
    const groups = await find(boss, 'valve');
    expect(groups.map((g) => [g.kind, g.total, g.hits.length])).toEqual([
      ['customers', 6, 4],
      ['items', 1, 1],
      ['suppliers', 1, 1],
    ]);
    expect(groups[1]!.hits[0]).toMatchObject({ title: '25 MM Valve Ball', detail: expect.stringContaining('SS316') });
  });

  it('puts the exact name or code first', async () => {
    expect(titles(await find(boss, 'vm'), 'customers')![0]).toBe('VM');
    expect(titles(await find(boss, 'vm30'), 'customers')).toEqual(['Valve Maker 3']);
  });

  it('shows only what the person may see', async () => {
    const kinds = (await find(staff, 'valve')).map((g) => g.kind);
    expect(kinds).toEqual(['items']);
  });

  it('takes signs literally and refuses what is too short, too long or without sign-in', async () => {
    expect(await find(boss, '%%')).toEqual([]);
    expect(await find(boss, 'nothing like this')).toEqual([]);
    expect((await boss.get('/api/v1/search?q=a')).status).toBe(400);
    expect((await boss.get(`/api/v1/search?q=${'a'.repeat(101)}`)).status).toBe(400);
    expect((await new TestClient().get('/api/v1/search?q=valve')).status).toBe(401);
  });
});
