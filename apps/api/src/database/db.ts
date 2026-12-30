import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { env } from '../config/env.js';
import type { Company } from './companies.js';
import { schema } from './schema.js';

/**
 * One database, several companies. Every company has its own PostgreSQL schema holding a full set of
 * the ERP tables, so no query can reach another company's rows even when it forgets a filter.
 * The first company lives in `public`; the master admin's tables live in `platform`.
 */
export const FIRST_COMPANY_SCHEMA = 'public';

export type Database = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

interface Connection {
  pool: pg.Pool;
  db: Database;
}
const connections = new Map<string, Connection>();

function connect(schemaName: string, readOnly = false): Connection {
  const key = readOnly ? `${schemaName}:read-only` : schemaName;
  let found = connections.get(key);
  if (!found) {
    const pool = new pg.Pool({
      connectionString: env.DATABASE_URL,
      // Sessions keep Indian time, so no date depends on how the server is set up.
      options: `-c TimeZone=Asia/Kolkata -c search_path=${quoted(schemaName)}${readOnly ? ' -c default_transaction_read_only=on' : ''}`,
      max: readOnly ? 3 : schemaName === FIRST_COMPANY_SCHEMA ? 10 : 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      // Never leak the connection string into logs; errors are logged by the error handler without it.
    });
    pool.on('error', (err) => {
      // Idle client errors (e.g. server restart) must not crash the process.
      console.error('[db] idle client error', err.message);
    });
    found = { pool, db: drizzle(pool, { schema }) };
    connections.set(key, found);
  }
  return found;
}

function quoted(schemaName: string): string {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schemaName)) throw new Error('Invalid company schema name');
  return schemaName;
}

interface Scope {
  company: Company | null;
  readOnly?: boolean;
}
const scope = new AsyncLocalStorage<Scope>();
let requestsOnly = false;

/** Called by the server: from then on a query made without a known company fails instead of reading the first one. */
export function requireCompanyScope(): void {
  requestsOnly = true;
}

/** Gives a request its own scope. The company is filled in once the user is known. */
export function withEmptyScope<T>(fn: () => T): T {
  return scope.run({ company: null }, fn);
}

/** Runs `fn` against the data of one company. */
export function runInCompany<T>(company: Company, fn: () => Promise<T>): Promise<T> {
  return scope.run({ company }, fn);
}

/** Sets the company for the rest of the current request. */
export function enterCompany(company: Company): void {
  const current = scope.getStore();
  if (!current) throw new Error('enterCompany was called outside a request');
  current.company = company;
}

/** From here on PostgreSQL refuses every change made through `db` in this request. */
export function enterReadOnly(): void {
  const current = scope.getStore();
  if (!current?.company) throw new Error('enterReadOnly was called before the company was known');
  current.readOnly = true;
}

export function currentCompany(): Company {
  const company = scope.getStore()?.company;
  if (!company) throw new Error('No company is known for this request');
  return company;
}

function currentDatabase(): Database {
  const current = scope.getStore();
  if (current?.company) return connect(current.company.schemaName, current.readOnly).db;
  // Command-line scripts work on the first company. A request must never fall back to it.
  if (current || requestsOnly) throw new Error('Database used before the company of the request was known');
  return connect(FIRST_COMPANY_SCHEMA).db;
}

/** The ERP tables of the current company. */
export const db: Database = new Proxy({} as Database, {
  get(_target, property) {
    const database = currentDatabase();
    const value: unknown = Reflect.get(database, property);
    return typeof value === 'function' ? value.bind(database) : value;
  },
});

/** For the master admin's tables, which name their schema themselves and so work on any connection. */
export const platformDb: Database = connect(FIRST_COMPANY_SCHEMA).db;

/** The connections of the first company, for scripts to close when they finish. */
export const pool = connect(FIRST_COMPANY_SCHEMA).pool;

export async function closeDatabase(): Promise<void> {
  await Promise.all([...connections.values()].map((c) => c.pool.end()));
  connections.clear();
}

/** Points the rest of a transaction at one company's tables. */
export async function useSchema(tx: Tx, schemaName: string): Promise<void> {
  await tx.execute(sql.raw(`set local search_path to ${quoted(schemaName)}`));
}

/** Runs `fn` inside a transaction. Use for every multi-row write. */
export function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}
