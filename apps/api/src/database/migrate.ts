import path from 'node:path';
import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { forEachCompany } from './companies.js';
import { FIRST_COMPANY_SCHEMA, platformDb, type Tx } from './db.js';
import { companies } from './platform-schema.js';

const folder = (name: string) => path.resolve(process.cwd(), '../../database', name);
const COMPANY_MIGRATIONS = folder('migrations');

/** The company this ERP was built for. Its data was here before companies existed, and stays where it is. */
const FIRST_COMPANY: typeof companies.$inferInsert = {
  schemaName: FIRST_COMPANY_SCHEMA,
  name: 'Akshar Engineers',
  address:
    'Plot No.2 & 3, Survey No. : 374 P/2, Shreenathji Ind. Zone,\nRajkot-Gondal Highway, Ribda - 360311, Rajkot, Gujarat, India',
  phone: '+91 8488098198',
  email: 'info@aksharengineers.co.in',
  website: 'www.aksharengineers.co.in',
  gstin: '24ABIFA8867G1Z5',
  stateCode: '24',
  logoUrl: '/akshar-logo.png',
  showFormNumbers: true,
};

/**
 * Brings the tables of one company up to date inside `tx`, which must already point at its schema.
 * The generated SQL names "public" in its foreign keys; here they must stay within the company.
 */
export async function migrateCompany(tx: Tx, schemaName: string): Promise<void> {
  await tx.execute(
    sql`create table if not exists __migrations (hash text not null, created_at bigint primary key, applied_at timestamptz not null default now())`,
  );
  const { rows } = await tx.execute<{ last: string | null }>(sql`select max(created_at) as last from __migrations`);
  const last = Number(rows[0]?.last ?? 0);
  for (const migration of readMigrationFiles({ migrationsFolder: COMPANY_MIGRATIONS })) {
    if (migration.folderMillis <= last) continue;
    for (const statement of migration.sql) {
      await tx.execute(sql.raw(statement.replaceAll('"public".', `"${schemaName}".`)));
    }
    await tx.execute(
      sql`insert into __migrations (hash, created_at) values (${migration.hash}, ${migration.folderMillis})`,
    );
  }
}

/** Applies pending SQL migrations: the master tables first, then the ERP tables of every company. */
export async function runMigrations(): Promise<void> {
  await migrate(platformDb, {
    migrationsFolder: folder('platform-migrations'),
    migrationsTable: '__platform_migrations',
  });
  await migrate(platformDb, { migrationsFolder: COMPANY_MIGRATIONS });
  await platformDb.insert(companies).values(FIRST_COMPANY).onConflictDoNothing();
  await forEachCompany(async (tx, schemaName) => {
    if (schemaName !== FIRST_COMPANY_SCHEMA) await migrateCompany(tx, schemaName);
  });
}
