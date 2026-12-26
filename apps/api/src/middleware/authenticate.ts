import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { subscriptionState } from '@akshar/shared';
import { companyById } from '../database/companies.js';
import { db, enterCompany } from '../database/db.js';
import { admins, sessions } from '../database/schema.js';
import { ACCESS_COOKIE } from '../utils/cookies.js';
import { verifyAccessToken } from '../utils/jwt.js';
import { errors } from '../utils/errors.js';
import { shopToday } from '../utils/query.js';
import { apiRoute } from '../utils/route-prefix.js';
import { loadPrincipal } from '../modules/rbac/principal.js';

function readAccessToken(req: Request): string | null {
  const bearer = req.get('authorization');
  if (bearer?.startsWith('Bearer ')) return bearer.slice(7).trim() || null;
  const cookie = req.cookies?.[ACCESS_COOKIE];
  return typeof cookie === 'string' && cookie.length > 0 ? cookie : null;
}

/** What stays open once a subscription has ended: signing out, the own account, and the billing page. */
const ALWAYS_OPEN = new Set(['/auth', '/profile', '/notifications', '/settings'].map(apiRoute));

/**
 * Authenticates every protected request against the database, not just the JWT:
 *  - the JWT must be valid (signature, issuer, audience, expiry);
 *  - its company must exist and not be suspended; from here on `db` reads that company's tables only;
 *  - its session must still exist, be unrevoked and unexpired (instant revocation);
 *  - the admin must still exist and be active;
 *  - permissions are resolved fresh from role assignments on every request;
 *  - the subscription must not have ended, except for the routes in ALWAYS_OPEN.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = readAccessToken(req);
  if (!token) throw errors.unauthenticated();

  const claims = verifyAccessToken(token);
  if (!claims) throw errors.unauthenticated('Your session is invalid or has expired');

  const company = await companyById(claims.cid);
  if (!company || company.status !== 'active') {
    throw errors.unauthenticated('Access for your company is stopped. Contact your ERP provider.');
  }
  enterCompany(company);

  const [row] = await db
    .select({ sessionId: sessions.id, adminId: admins.id, status: admins.status })
    .from(sessions)
    .innerJoin(admins, eq(admins.id, sessions.adminId))
    .where(
      and(
        eq(sessions.id, claims.sid),
        eq(sessions.adminId, claims.sub),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
        isNull(admins.deletedAt),
      ),
    )
    .limit(1);

  if (!row) throw errors.unauthenticated('Your session has ended. Please sign in again.');
  if (row.status !== 'active') throw errors.inactive();

  if (company.endsOn && !ALWAYS_OPEN.has(req.baseUrl)) {
    const { status } = subscriptionState(company.endsOn, company.graceDays, await shopToday());
    if (status === 'expired') throw errors.subscriptionEnded();
  }

  const principal = await loadPrincipal(row.adminId);
  req.auth = {
    adminId: row.adminId,
    sessionId: row.sessionId,
    isSuperAdmin: principal.isSuperAdmin,
    roleSlugs: principal.roles.filter((r) => r.isActive).map((r) => r.slug),
    permissions: new Set(principal.permissions),
  };
  next();
}
