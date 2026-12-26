import { pool } from './db.js';
import { ensureCatalogAndDefaultRoles } from './bootstrap.js';
import { forEachCompany } from './companies.js';

/**
 * Seeds the permission catalogue and default roles of every company. Idempotent: run as often as needed.
 * It does NOT create any admin account; use `npm run admin:create-super` for that.
 * Run with: npm run db:seed
 */
async function main() {
  await forEachCompany(async (tx, _schemaName, name) => {
    const result = await ensureCatalogAndDefaultRoles(tx);
    console.log(`[seed] ${name}: ${result.permissions} permissions, ${result.roles} default roles created this run`);
  });
}

main()
  .catch((err: unknown) => {
    console.error('[seed] failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
