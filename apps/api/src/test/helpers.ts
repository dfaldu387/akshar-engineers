import request, { type Response } from 'supertest';
import { sql } from 'drizzle-orm';
import { createApp } from '../app.js';
import { db } from '../database/db.js';
import { ensureCatalogAndDefaultRoles } from '../database/bootstrap.js';
import { runMigrations } from '../database/migrate.js';
import { adminRoles, admins, roles } from '../database/schema.js';
import { hashPassword } from '../utils/crypto.js';

export const app = createApp();

export const SUPER_ADMIN = { email: 'super@test.local', password: 'Sup3r-Secure-Passw0rd!' };
export const STRONG_PW = 'Str0ng-Test-Passw0rd!';

/** Drops all data, re-applies migrations, seeds the catalogue and creates one Super Admin. */
export async function resetDatabase(): Promise<{ superAdminId: string }> {
  await runMigrations();
  // Back to the first company alone, without a plan. The name pattern leaves `public` and `platform` be.
  const extra = await db.execute<{ name: string }>(
    sql`select nspname as name from pg_namespace where nspname ~ '^company_'`,
  );
  for (const { name } of extra.rows) await db.execute(sql`drop schema ${sql.identifier(name)} cascade`);
  await db.execute(
    sql`truncate platform.subscription_invoices, platform.subscription_records, platform.activity, platform.billing_contact, platform.sessions, platform.login_attempts, platform.admins, platform.logins cascade`,
  );
  await db.execute(sql`delete from platform.companies where schema_name <> 'public'`);
  await db.execute(
    sql`update platform.companies set plan_id = null, ends_on = null, status = 'active', grace_days = 7, logo_url = '/akshar-logo.png'`,
  );
  await db.execute(sql`delete from platform.plans`);
  // Every ERP table, so nothing a previous suite left can show up in the next one.
  const tables = await db.execute<{ name: string }>(
    sql`select tablename as name from pg_tables where schemaname = 'public'`,
  );
  await db.execute(
    sql`truncate ${sql.join(
      tables.rows.map((t) => sql.identifier(t.name)),
      sql`, `,
    )} restart identity cascade`,
  );
  await db.transaction((tx) => ensureCatalogAndDefaultRoles(tx));
  const [sa] = await db
    .insert(admins)
    .values({
      email: SUPER_ADMIN.email,
      passwordHash: await hashPassword(SUPER_ADMIN.password),
      fullName: 'Super Test',
    })
    .returning({ id: admins.id });
  const [superRole] = await db
    .select({ id: roles.id })
    .from(roles)
    .where(sql`slug = 'super-admin'`);
  await db.insert(adminRoles).values({ adminId: sa!.id, roleId: superRole!.id });
  return { superAdminId: sa!.id };
}

export async function roleIdBySlug(slug: string): Promise<string> {
  const [row] = await db
    .select({ id: roles.id })
    .from(roles)
    .where(sql`slug = ${slug} and deleted_at is null`);
  if (!row) throw new Error(`role ${slug} missing`);
  return row.id;
}

export async function permissionIds(keys: string[]): Promise<string[]> {
  const rows = await db.execute<{ id: string }>(
    sql`select id from permissions where key in (${sql.join(
      keys.map((k) => sql`${k}`),
      sql`, `,
    )})`,
  );
  return rows.rows.map((r) => r.id);
}

/**
 * A cookie-aware client that behaves like the browser: it stores Set-Cookie
 * values and echoes the CSRF header on unsafe methods.
 */
export class TestClient {
  private cookies = new Map<string, string>();

  private absorb(res: Response): void {
    const setCookie = res.headers['set-cookie'] as unknown as string[] | undefined;
    for (const raw of setCookie ?? []) {
      const [pair] = raw.split(';');
      const idx = pair!.indexOf('=');
      const name = pair!.slice(0, idx);
      const value = pair!.slice(idx + 1);
      if (value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  get cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  get csrf(): string | undefined {
    return this.cookies.get('csrf_token');
  }

  private csrfFor(path: string): string | undefined {
    return path.startsWith('/api/v1/master') ? this.cookies.get('master_csrf_token') : this.csrf;
  }

  hasCookie(name: string): boolean {
    return this.cookies.has(name);
  }

  private async send(
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    body?: unknown,
    opts: { csrf?: boolean } = {},
  ) {
    let req = request(app)[method](path);
    if (this.cookies.size) req = req.set('Cookie', this.cookieHeader);
    const csrf = this.csrfFor(path);
    if (opts.csrf !== false && method !== 'get' && csrf) req = req.set('X-CSRF-Token', csrf);
    if (body !== undefined) req = req.send(body as object);
    const res = await req;
    this.absorb(res);
    return res;
  }

  get(path: string) {
    return this.send('get', path);
  }
  post(path: string, body?: unknown, opts?: { csrf?: boolean }) {
    return this.send('post', path, body ?? {}, opts);
  }
  patch(path: string, body?: unknown) {
    return this.send('patch', path, body ?? {});
  }
  put(path: string, body?: unknown) {
    return this.send('put', path, body ?? {});
  }
  delete(path: string) {
    return this.send('delete', path);
  }

  login(email: string, password: string) {
    return this.post('/api/v1/auth/login', { email, password });
  }

  /** Attach a raw multipart upload (used for avatar tests). */
  async upload(path: string, field: string, buffer: Buffer, filename: string, mime: string) {
    let req = request(app).post(path);
    if (this.cookies.size) req = req.set('Cookie', this.cookieHeader);
    if (this.csrf) req = req.set('X-CSRF-Token', this.csrf);
    req = req.attach(field, buffer, { filename, contentType: mime });
    const res = await req;
    this.absorb(res);
    return res;
  }
}

/** Logs in as the seeded Super Admin and returns the authenticated client. */
export async function superAdminClient(): Promise<TestClient> {
  const c = new TestClient();
  const res = await c.login(SUPER_ADMIN.email, SUPER_ADMIN.password);
  if (res.status !== 200) throw new Error(`super admin login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return c;
}

/** Creates an admin through the API as the given actor and returns the created user's id. */
export async function createUser(
  actor: TestClient,
  data: { email: string; roleIds?: string[]; password?: string; status?: 'active' | 'inactive' },
) {
  const res = await actor.post('/api/v1/users', {
    fullName: data.email.split('@')[0]!.replace(/\W/g, ' ') || 'Test User',
    email: data.email,
    password: data.password ?? STRONG_PW,
    roleIds: data.roleIds ?? [],
    status: data.status ?? 'active',
  });
  if (res.status !== 201) throw new Error(`createUser failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; email: string };
}
