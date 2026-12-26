/**
 * Creates an account for the master admin panel (/master), where companies and subscriptions are managed.
 *
 *   npm run admin:create-master -- --email you@example.com --name "Your Name"
 *
 * Asks for the password without showing it (or reads MASTER_ADMIN_PASSWORD, or piped stdin).
 * Add --reset to set a new password for an account that exists; that also signs it out everywhere.
 */
import { eq } from 'drizzle-orm';
import { emailSchema, passwordSchema } from '@akshar/shared';
import { platformDb, pool } from '../database/db.js';
import { masterActivity, masterAdmins, masterSessions } from '../database/platform-schema.js';
import { hashPassword } from '../utils/crypto.js';
import { arg, readPassword } from './read-password.js';

async function main(): Promise<void> {
  const parsedEmail = emailSchema.safeParse(arg('email') ?? '');
  if (!parsedEmail.success) throw new Error('Provide a valid --email');
  const email = parsedEmail.data;
  const fullName = (arg('name') ?? 'Master Admin').trim();
  if (fullName.length < 2) throw new Error('--name must be at least 2 characters');
  const reset = process.argv.includes('--reset');

  const [existing] = await platformDb.select().from(masterAdmins).where(eq(masterAdmins.email, email)).limit(1);
  if (existing && !reset) throw new Error(`${email} already exists. Add --reset to set a new password.`);
  if (!existing && reset) throw new Error(`${email} does not exist`);

  const password = passwordSchema.safeParse(await readPassword('MASTER_ADMIN_PASSWORD'));
  if (!password.success) {
    throw new Error(`Password rejected: ${password.error.issues.map((i) => i.message).join('; ')}`);
  }
  const passwordHash = await hashPassword(password.data);

  await platformDb.transaction(async (tx) => {
    if (existing) {
      await tx
        .update(masterAdmins)
        .set({ passwordHash, updatedAt: new Date() })
        .where(eq(masterAdmins.id, existing.id));
      await tx.delete(masterSessions).where(eq(masterSessions.adminId, existing.id));
    } else {
      await tx.insert(masterAdmins).values({ email, fullName, passwordHash });
    }
    const action = `${existing ? 'Reset the password of' : 'Created'} master admin ${email} from the command line`;
    await tx.insert(masterActivity).values({ action });
  });
  console.log(`[master] ${existing ? 'password changed for' : 'created'} ${email}. Sign in at /master`);
}

main()
  .catch((err: unknown) => {
    console.error(`[master] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
