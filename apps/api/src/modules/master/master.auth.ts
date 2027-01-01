import type { NextFunction, Request, Response } from 'express';
import { and, count, eq, gt, lt, max, ne } from 'drizzle-orm';
import type { ChangePasswordInput, LoginInput, MasterAdmin } from '@akshar/shared';
import { env } from '../../config/env.js';
import { platformDb } from '../../database/db.js';
import { masterActivity, masterAdmins, masterLoginAttempts, masterSessions } from '../../database/platform-schema.js';
import { clientIp } from '../../utils/audit.js';
import { clearMasterCookies, MASTER_COOKIE, setMasterCookies } from '../../utils/cookies.js';
import { dummyPasswordHash, hashPassword, randomToken, sha256, verifyPassword } from '../../utils/crypto.js';
import { errors } from '../../utils/errors.js';
import { announceSignIn } from '../../utils/slack.js';

/** A working day. The master admin signs in again after that; the session is not extended by use. */
const SESSION_MS = 12 * 60 * 60_000;

async function assertNotLocked(email: string): Promise<void> {
  const windowStart = new Date(Date.now() - env.LOGIN_LOCKOUT_MINUTES * 60_000);
  const [last] = await platformDb
    .select({ success: max(masterLoginAttempts.createdAt) })
    .from(masterLoginAttempts)
    .where(and(eq(masterLoginAttempts.email, email), eq(masterLoginAttempts.success, true)));
  const since = last?.success && last.success > windowStart ? last.success : windowStart;
  const [failed] = await platformDb
    .select({ value: count() })
    .from(masterLoginAttempts)
    .where(
      and(
        eq(masterLoginAttempts.email, email),
        eq(masterLoginAttempts.success, false),
        gt(masterLoginAttempts.createdAt, since),
      ),
    );
  if (failed!.value >= env.LOGIN_MAX_FAILED_ATTEMPTS) throw errors.locked(env.LOGIN_LOCKOUT_MINUTES);
}

export async function masterLogin(input: LoginInput, req: Request, res: Response): Promise<MasterAdmin> {
  const { email, password } = input;
  const ipAddress = clientIp(req);
  await assertNotLocked(email);
  const [admin] = await platformDb.select().from(masterAdmins).where(eq(masterAdmins.email, email)).limit(1);
  // An unknown email takes as long as a wrong password, so the two cannot be told apart.
  const ok = await verifyPassword(password, admin?.passwordHash ?? (await dummyPasswordHash()));
  await platformDb.insert(masterLoginAttempts).values({ email, success: Boolean(admin && ok), ipAddress });
  if (!admin || !ok) {
    await assertNotLocked(email);
    throw errors.invalidCredentials();
  }

  const token = randomToken(48);
  await platformDb.transaction(async (tx) => {
    await tx.delete(masterSessions).where(lt(masterSessions.expiresAt, new Date()));
    await tx.insert(masterSessions).values({
      adminId: admin.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + SESSION_MS),
      ipAddress,
    });
    await tx.update(masterAdmins).set({ lastLoginAt: new Date() }).where(eq(masterAdmins.id, admin.id));
    await tx.insert(masterActivity).values({ adminId: admin.id, action: 'Signed in', ipAddress });
  });
  setMasterCookies(res, token, SESSION_MS);
  announceSignIn({ name: admin.fullName, role: 'Master admin', place: 'Master panel' }, req);
  return { id: admin.id, email: admin.email, fullName: admin.fullName };
}

/** Signed-in master admins only. An ERP session, whatever its role, is worth nothing here. */
export async function authenticateMaster(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token: unknown = req.cookies?.[MASTER_COOKIE];
  if (typeof token !== 'string' || !token) throw errors.unauthenticated();
  const [row] = await platformDb
    .select({
      id: masterAdmins.id,
      email: masterAdmins.email,
      fullName: masterAdmins.fullName,
      sessionId: masterSessions.id,
    })
    .from(masterSessions)
    .innerJoin(masterAdmins, eq(masterAdmins.id, masterSessions.adminId))
    .where(and(eq(masterSessions.tokenHash, sha256(token)), gt(masterSessions.expiresAt, new Date())))
    .limit(1);
  if (!row) throw errors.unauthenticated('Your session has ended. Please sign in again.');
  req.master = row;
  next();
}

export async function masterLogout(req: Request, res: Response): Promise<void> {
  await platformDb.delete(masterSessions).where(eq(masterSessions.id, req.master!.sessionId));
  clearMasterCookies(res);
}

export async function changeMasterPassword(input: ChangePasswordInput, req: Request): Promise<void> {
  const { id, sessionId } = req.master!;
  const [admin] = await platformDb.select().from(masterAdmins).where(eq(masterAdmins.id, id)).limit(1);
  if (!admin || !(await verifyPassword(input.currentPassword, admin.passwordHash))) {
    const message = 'Current password is incorrect';
    throw errors.validation(message, [{ path: 'currentPassword', message }]);
  }
  const passwordHash = await hashPassword(input.newPassword);
  await platformDb.transaction(async (tx) => {
    await tx.update(masterAdmins).set({ passwordHash, updatedAt: new Date() }).where(eq(masterAdmins.id, id));
    await tx.delete(masterSessions).where(and(eq(masterSessions.adminId, id), ne(masterSessions.id, sessionId)));
    await tx.insert(masterActivity).values({ adminId: id, action: 'Changed own password', ipAddress: clientIp(req) });
  });
}
