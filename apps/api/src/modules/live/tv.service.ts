import { randomInt } from 'node:crypto';
import type { Request, Response } from 'express';
import { eq, sql } from 'drizzle-orm';
import {
  subscriptionState,
  type LiveDashboard,
  type TvConnectInput,
  type TvJob,
  type TvPairing,
  type TvScreen,
} from '@akshar/shared';
import { companyById } from '../../database/companies.js';
import { currentCompany, db, enterCompany, enterReadOnly, withTransaction } from '../../database/db.js';
import { stageLimits, tvScreens } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { TV_COOKIE, setTvCookie } from '../../utils/cookies.js';
import { randomToken, sha256 } from '../../utils/crypto.js';
import { errors } from '../../utils/errors.js';
import { fieldError, rowsOf, shopToday } from '../../utils/query.js';
import { planningService } from '../planning/planning.service.js';
import { liveService, shownOnly } from './live.service.js';

/** `tv_<company>_<secret>`. The company says whose tables to look in; only a digest of the whole is stored. */
const KEY = /^tv_([0-9a-f]{32})_[\w-]{40,80}$/;
const CODE_MS = 10 * 60_000;
const WAITING_MOST = 1000;
/** How often "last seen" is written down. */
const SEEN_MS = 60_000;

interface Waiting {
  code: string;
  until: number;
  /** Set once somebody has typed the code in the ERP. */
  key?: string;
}
/** Televisions that show a code. Kept in memory: after a restart they simply ask for another one. */
const waiting = new Map<string, Waiting>();

function dropExpired(): void {
  for (const [secret, w] of waiting) if (w.until < Date.now()) waiting.delete(secret);
}

/**
 * Opens the company of a connected television, for reading. The key is checked every time, so a removed screen goes
 * dark at once.
 */
async function open(req: Request, res: Response): Promise<void> {
  const key: unknown = req.cookies?.[TV_COOKIE];
  const companyId = typeof key === 'string' ? KEY.exec(key)?.[1] : undefined;
  if (typeof key !== 'string' || !companyId) throw errors.unauthenticated('This TV is not connected');
  const company = await companyById(companyId.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'));
  if (!company || company.status !== 'active') throw errors.unauthenticated('This TV is not connected');
  enterCompany(company);
  const [screen] = await db
    .select({ id: tvScreens.id, lastSeenAt: tvScreens.lastSeenAt })
    .from(tvScreens)
    .where(eq(tvScreens.tokenHash, sha256(key)));
  if (!screen) throw errors.unauthenticated('This TV is not connected');
  if (company.endsOn && subscriptionState(company.endsOn, company.graceDays, await shopToday()).status === 'expired') {
    throw errors.subscriptionEnded();
  }
  if (!screen.lastSeenAt || Date.now() - screen.lastSeenAt.getTime() > SEEN_MS) {
    await db.update(tvScreens).set({ lastSeenAt: new Date() }).where(eq(tvScreens.id, screen.id));
    setTvCookie(res, key);
  }
  enterReadOnly();
}

const daysBetween = (from: string, to: string) =>
  Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));

export const tvService = {
  /** A television asks for a code to show. Nothing is opened by it until somebody types it in the ERP. */
  pair(): TvPairing {
    dropExpired();
    if (waiting.size >= WAITING_MOST) throw errors.rateLimited();
    const taken = new Set([...waiting.values()].map((w) => w.code));
    let code: string;
    do code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    while (taken.has(code));
    const secret = randomToken(32);
    waiting.set(sha256(secret), { code, until: Date.now() + CODE_MS });
    return { code, secret };
  },

  /** The television asks whether it has been connected. Its key travels once, in a cookie no script can read. */
  claim(secret: string, res: Response): { status: 'waiting' | 'connected' | 'expired' } {
    dropExpired();
    const id = sha256(secret);
    const found = waiting.get(id);
    if (!found) return { status: 'expired' };
    if (!found.key) return { status: 'waiting' };
    setTvCookie(res, found.key);
    waiting.delete(id);
    return { status: 'connected' };
  },

  async connect({ code, name }: TvConnectInput, req: Request): Promise<void> {
    dropExpired();
    const found = [...waiting.values()].find((w) => w.code === code && !w.key);
    if (!found) throw fieldError('code', 'No TV shows this code now. Check the digits, or use the new code on the TV.');
    const key = `tv_${currentCompany().id.replaceAll('-', '')}_${randomToken(32)}`;
    await withTransaction(async (tx) => {
      const [row] = await tx
        .insert(tvScreens)
        .values({ name, tokenHash: sha256(key), createdBy: req.auth!.adminId })
        .returning({ id: tvScreens.id });
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: 'tv_screen.connected',
          entityType: 'tv_screen',
          entityId: row!.id,
          metadata: { ref: name },
        },
        req,
      );
    });
    found.key = key;
  },

  list(): Promise<TvScreen[]> {
    const iso = (c: string) => sql.raw(`to_char(t.${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`);
    return rowsOf<TvScreen>(sql`
      select t.id, t.name, a.full_name as "connectedBy", ${iso('created_at')} as "createdAt",
        ${iso('last_seen_at')} as "lastSeenAt"
      from tv_screens t left join admins a on a.id = t.created_by order by t.created_at desc`);
  },

  async remove(id: string, req: Request): Promise<void> {
    await withTransaction(async (tx) => {
      const [row] = await tx.delete(tvScreens).where(eq(tvScreens.id, id)).returning({ name: tvScreens.name });
      if (!row) throw errors.notFound('TV');
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: 'tv_screen.removed',
          entityType: 'tv_screen',
          entityId: id,
          metadata: { ref: row.name },
        },
        req,
      );
    });
  },

  /** Today, for a connected television. */
  async live(req: Request, res: Response): Promise<LiveDashboard> {
    await open(req, res);
    return liveService.get(() => true);
  },

  /** The route of one job. Only the fields named here leave the server: no remarks, no dates or terms of the order. */
  async job(id: string, req: Request, res: Response): Promise<TvJob> {
    await open(req, res);
    const [job, limits] = await Promise.all([planningService.get(id), db.select().from(stageLimits)]);
    const { stages, history, salesOrder, cardDate, rmSize, heatNo, issuedKg } = job;
    const allowed = new Map(limits.map((l) => [l.stageType, l.allowedDays]));
    return {
      id: job.id,
      woNo: job.woNo,
      customerCode: job.customerCode,
      partName: job.partName,
      metal: job.metal,
      poNo: job.poNo,
      orderQty: job.orderQty,
      jobQty: job.jobQty,
      deliveryDate: job.deliveryDate,
      isOverdue: job.isOverdue,
      state: job.state,
      stagesTotal: job.stagesTotal,
      stagesDone: job.stagesDone,
      current: job.current,
      asOf: new Date().toISOString(),
      orderNo: salesOrder?.orderNo ?? null,
      cardDate,
      rmSize,
      heatNo,
      issuedKg,
      stages: stages.map((s, i) => {
        const since = s.startedOn ?? (i === 0 ? cardDate : stages[i - 1]!.completedOn);
        const isCurrent = s.id === job.current?.stageId && job.state !== 'cancelled';
        return {
          id: s.id,
          sequence: s.sequence,
          type: s.type,
          name: s.name,
          status: s.status,
          machineNo: s.machineNo,
          operatorName: s.operatorName,
          vendorName: s.vendorName,
          startedOn: s.startedOn,
          completedOn: s.completedOn,
          receivedQty: s.receivedQty,
          rejectedQty: s.rejectedQty,
          holdReason: s.holdReason,
          days: isCurrent ? job.current!.days : since && s.completedOn ? daysBetween(since, s.completedOn) : null,
          allowedDays: allowed.get(s.type) ?? 0,
        };
      }),
      history: history.map((h) => ({
        id: h.id,
        area: 'production',
        action: h.action,
        entityType: 'work_order',
        entityId: job.id,
        actorName: h.actorName,
        metadata: shownOnly(h.metadata),
        at: h.createdAt,
      })),
    };
  },
};
