import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { subscriptionState, type ApiToken, type ApiTokenInput } from '@akshar/shared';
import { companyById } from '../../database/companies.js';
import { currentCompany, db, enterCompany, enterReadOnly, withTransaction } from '../../database/db.js';
import { admins, apiTokens } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { randomToken, sha256 } from '../../utils/crypto.js';
import { errors } from '../../utils/errors.js';
import { rowsOf, shopToday } from '../../utils/query.js';
import { loadPrincipal } from '../rbac/principal.js';

/** `akshar_<company>_<secret>`. The company says whose tables to look in; only a digest of the whole is stored. */
const TOKEN = /^akshar_([0-9a-f]{32})_[\w-]{40,80}$/;
const NOT_ACCEPTED = 'This access key is not valid, has expired or was removed';

const asUuid = (hex: string) => hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

export const tokensService = {
  list(): Promise<ApiToken[]> {
    const iso = (c: string) => sql.raw(`to_char(t.${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`);
    return rowsOf<ApiToken>(
      sql`select t.id, t.name, t.hint, a.full_name as "ownerName", ${iso('created_at')} as "createdAt",
            ${iso('expires_at')} as "expiresAt", ${iso('last_used_at')} as "lastUsedAt"
          from api_tokens t join admins a on a.id = t.admin_id
          where t.revoked_at is null and a.deleted_at is null order by t.created_at desc`,
    );
  },

  /** The only time the key itself is shown. */
  async create({ name, days }: ApiTokenInput, req: Request): Promise<{ token: string }> {
    const token = `akshar_${currentCompany().id.replaceAll('-', '')}_${randomToken(32)}`;
    const adminId = req.auth!.adminId;
    await withTransaction(async (tx) => {
      const [row] = await tx
        .insert(apiTokens)
        .values({
          adminId,
          name,
          tokenHash: sha256(token),
          hint: token.slice(-4),
          expiresAt: days ? new Date(Date.now() + days * 86_400_000) : null,
        })
        .returning({ id: apiTokens.id });
      await logActivity(
        tx,
        {
          actorId: adminId,
          action: 'ai_access.created',
          entityType: 'ai_access',
          entityId: row!.id,
          metadata: { name },
        },
        req,
      );
    });
    return { token };
  },

  async revoke(id: string, req: Request): Promise<void> {
    await withTransaction(async (tx) => {
      const [row] = await tx
        .update(apiTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(apiTokens.id, id), isNull(apiTokens.revokedAt)))
        .returning({ name: apiTokens.name });
      if (!row) throw errors.notFound('Access key');
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: 'ai_access.removed',
          entityType: 'ai_access',
          entityId: id,
          metadata: { name: row.name },
        },
        req,
      );
    });
  },
};

/**
 * Signs in with an access key. Checked against the database on every request, like a session: the company, the
 * key, its owner and the owner's permissions. From here on the database itself refuses any change.
 */
export async function authenticateToken(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') ?? '')?.[1] ?? '';
  const companyId = TOKEN.exec(token)?.[1];
  res.setHeader('WWW-Authenticate', 'Bearer');
  if (!companyId) throw errors.unauthenticated('Send an access key from Settings as "Authorization: Bearer <key>"');
  const company = await companyById(asUuid(companyId));
  if (!company || company.status !== 'active') throw errors.unauthenticated(NOT_ACCEPTED);
  enterCompany(company);

  const [row] = await db
    .select({ id: apiTokens.id, adminId: apiTokens.adminId })
    .from(apiTokens)
    .innerJoin(admins, eq(admins.id, apiTokens.adminId))
    .where(
      and(
        eq(apiTokens.tokenHash, sha256(token)),
        isNull(apiTokens.revokedAt),
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, new Date())),
        eq(admins.status, 'active'),
        isNull(admins.deletedAt),
      ),
    )
    .limit(1);
  if (!row) throw errors.unauthenticated(NOT_ACCEPTED);
  if (company.endsOn && subscriptionState(company.endsOn, company.graceDays, await shopToday()).status === 'expired') {
    throw errors.subscriptionEnded();
  }
  await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.id));

  const principal = await loadPrincipal(row.adminId);
  req.auth = {
    adminId: row.adminId,
    sessionId: row.id,
    isSuperAdmin: principal.isSuperAdmin,
    roleSlugs: principal.roles.filter((r) => r.isActive).map((r) => r.slug),
    permissions: new Set(principal.permissions),
  };
  enterReadOnly();
  res.removeHeader('WWW-Authenticate');
  next();
}
