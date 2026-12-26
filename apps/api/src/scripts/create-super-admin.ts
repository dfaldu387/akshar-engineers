/**
 * One-time bootstrap for the first Super Admin of the first company. Owners of other companies are
 * added in the master admin panel.
 *
 *   npm run admin:create-super -- --email ops@example.com --name "Ops Lead"
 *
 * The password is taken from (in order):
 *   1. the SUPER_ADMIN_PASSWORD environment variable (unset after reading),
 *   2. piped stdin:  echo "$PW" | npm run admin:create-super -- --email ...
 *   3. a hidden interactive prompt.
 *
 * Refuses to run when an active Super Admin already exists. Nothing secret is
 * committed to source control.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { SUPER_ADMIN_ROLE_SLUG, emailSchema, passwordSchema } from '@akshar/shared';
import { db, pool } from '../database/db.js';
import { ensureCatalogAndDefaultRoles, findSuperAdminRoleId } from '../database/bootstrap.js';
import { adminRoles, admins, roles, activityLogs } from '../database/schema.js';
import { hashPassword } from '../utils/crypto.js';
import { arg, readPassword } from './read-password.js';

async function main(): Promise<void> {
  const emailResult = emailSchema.safeParse(arg('email') ?? process.env.SUPER_ADMIN_EMAIL ?? '');
  if (!emailResult.success) throw new Error('Provide a valid --email');
  const email = emailResult.data;
  const fullName = (arg('name') ?? 'Super Administrator').trim();
  if (fullName.length < 2) throw new Error('--name must be at least 2 characters');

  const password = await readPassword('SUPER_ADMIN_PASSWORD');
  const pwResult = passwordSchema.safeParse(password);
  if (!pwResult.success) {
    throw new Error(`Password rejected: ${pwResult.error.issues.map((i) => i.message).join('; ')}`);
  }

  const passwordHash = await hashPassword(password);

  await db.transaction(async (tx) => {
    await ensureCatalogAndDefaultRoles(tx);

    const roleId = await findSuperAdminRoleId(tx);
    if (!roleId) throw new Error('Super Admin role is missing; run `npm run db:seed` first');

    const [existing] = await tx
      .select({ id: admins.id })
      .from(admins)
      .innerJoin(adminRoles, eq(adminRoles.adminId, admins.id))
      .innerJoin(roles, eq(roles.id, adminRoles.roleId))
      .where(and(eq(roles.slug, SUPER_ADMIN_ROLE_SLUG), eq(admins.status, 'active'), isNull(admins.deletedAt)))
      .limit(1);
    if (existing) throw new Error('An active Super Admin already exists. Refusing to create another.');

    const [admin] = await tx
      .insert(admins)
      .values({ email, passwordHash, fullName, status: 'active', passwordChangedAt: new Date() })
      .onConflictDoNothing()
      .returning({ id: admins.id });
    if (!admin) throw new Error(`An admin with email ${email} already exists. Choose a different email.`);

    await tx.insert(adminRoles).values({ adminId: admin.id, roleId, assignedBy: null });
    await tx.insert(activityLogs).values({
      actorId: null,
      action: 'admin.super_admin_bootstrapped',
      entityType: 'admin',
      entityId: admin.id,
      metadata: { email },
    });
    console.log(`[bootstrap] Super Admin created: ${email}`);
  });
}

main()
  .catch((err: unknown) => {
    console.error(`[bootstrap] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
