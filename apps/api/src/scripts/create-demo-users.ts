/**
 * Creates the demo admin accounts (one per default role). Idempotent: an email that
 * already exists is skipped, so it is safe to run again.
 *
 *   npm run admin:create-demo
 *
 * Passwords are read from environment variables, never from this file:
 *   DEMO_SUPER_ADMIN_PASSWORD, DEMO_ADMIN_PASSWORD, DEMO_MANAGER_PASSWORD,
 *   DEMO_STAFF_PASSWORD, DEMO_VIEWER_PASSWORD
 * Put them in apps/api/.env (gitignored). A missing variable skips that account.
 */
import { eq } from 'drizzle-orm';
import { SUPER_ADMIN_ROLE_SLUG, passwordSchema } from '@akshar/shared';
import { db, pool } from '../database/db.js';
import { ensureCatalogAndDefaultRoles } from '../database/bootstrap.js';
import { adminRoles, admins, roles, activityLogs } from '../database/schema.js';
import { hashPassword } from '../utils/crypto.js';

const DEMO_USERS = [
  {
    role: SUPER_ADMIN_ROLE_SLUG,
    email: 'superadmin@akshar.dev-build.in',
    name: 'Super Admin',
    envVar: 'DEMO_SUPER_ADMIN_PASSWORD',
  },
  { role: 'admin', email: 'admin@akshar.dev-build.in', name: 'Admin', envVar: 'DEMO_ADMIN_PASSWORD' },
  { role: 'manager', email: 'manager@akshar.dev-build.in', name: 'Manager', envVar: 'DEMO_MANAGER_PASSWORD' },
  { role: 'staff', email: 'staff@akshar.dev-build.in', name: 'Staff', envVar: 'DEMO_STAFF_PASSWORD' },
  { role: 'viewer', email: 'viewer@akshar.dev-build.in', name: 'Viewer', envVar: 'DEMO_VIEWER_PASSWORD' },
] as const;

async function main(): Promise<void> {
  await db.transaction(async (tx) => {
    await ensureCatalogAndDefaultRoles(tx);

    for (const user of DEMO_USERS) {
      const password = process.env[user.envVar];
      if (!password) {
        console.log(`[demo] ${user.email}: ${user.envVar} is not set, skipped`);
        continue;
      }
      const pwResult = passwordSchema.safeParse(password);
      if (!pwResult.success) {
        throw new Error(`${user.envVar} rejected: ${pwResult.error.issues.map((i) => i.message).join('; ')}`);
      }

      const [existing] = await tx.select({ id: admins.id }).from(admins).where(eq(admins.email, user.email)).limit(1);
      if (existing) {
        console.log(`[demo] ${user.email}: already exists, skipped`);
        continue;
      }

      const [role] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.slug, user.role)).limit(1);
      if (!role) throw new Error(`Role "${user.role}" is missing from the catalogue`);

      const passwordHash = await hashPassword(password);
      const [admin] = await tx
        .insert(admins)
        .values({
          email: user.email,
          passwordHash,
          fullName: user.name,
          status: 'active',
          passwordChangedAt: new Date(),
        })
        .returning({ id: admins.id });
      if (!admin) throw new Error(`Could not insert ${user.email}`);

      await tx.insert(adminRoles).values({ adminId: admin.id, roleId: role.id, assignedBy: null });
      await tx.insert(activityLogs).values({
        actorId: null,
        action: 'admin.demo_user_created',
        entityType: 'admin',
        entityId: admin.id,
        metadata: { email: user.email, role: user.role },
      });
      console.log(`[demo] created ${user.email} (${user.role})`);
    }
  });
}

main()
  .catch((err: unknown) => {
    console.error(`[demo] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
