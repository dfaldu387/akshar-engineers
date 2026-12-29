import type { Request } from 'express';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { GST_STATES, type Party, type PartyInput, type PartyListQuery } from '@akshar/shared';
import { db, withTransaction } from '../../database/db.js';
import { parties } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { natural, ranked, sortOrder, fieldError, matches, type Executor } from '../../utils/query.js';
import { paginationMeta } from '../../utils/response.js';

export type PartyKind = 'customer' | 'supplier';
const LABEL = { customer: 'Customer', supplier: 'Supplier' } as const;

function toParty(row: typeof parties.$inferSelect): Party {
  const { kind: _kind, createdAt: _createdAt, updatedAt: _updatedAt, ...party } = row;
  return party;
}

export async function findParty(id: string, kind: PartyKind, executor: Executor = db): Promise<Party> {
  const [row] = await executor
    .select()
    .from(parties)
    .where(and(eq(parties.id, id), eq(parties.kind, kind)));
  if (!row) throw fieldError(`${kind}Id`, `${LABEL[kind]} not found`);
  return toParty(row);
}

const STATES_BY_NAME = Object.entries(GST_STATES)
  .sort(([, a], [, b]) => a.localeCompare(b))
  .map(([code]) => code);
const SORT = {
  code: natural(parties.code),
  name: natural(parties.name),
  state: ranked(parties.stateCode, STATES_BY_NAME),
  city: natural(parties.city),
  gstin: sql`${parties.gstin}`,
  contact: natural(sql`coalesce(${parties.contactPerson}, ${parties.phone})`),
};

export const partiesService = {
  async list(kind: PartyKind, q: PartyListQuery) {
    const where = and(
      eq(parties.kind, kind),
      q.includeInactive ? undefined : eq(parties.isActive, true),
      matches(
        q.search,
        sql`${parties.name}`,
        sql`${parties.code}`,
        ...(kind === 'customer' ? [sql`${parties.city}`] : [sql`${parties.gstin}`, sql`${parties.contactPerson}`]),
      ),
    );
    const [rows, [total]] = await Promise.all([
      db
        .select()
        .from(parties)
        .where(where)
        .orderBy(sortOrder(q, SORT, sql`lower(${parties.name}), ${parties.id}`))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ n: count() }).from(parties).where(where),
    ]);
    return { items: rows.map(toParty), meta: paginationMeta(q.page, q.pageSize, total!.n) };
  },

  /** Every active party, for the order form's drop-down. */
  async options(kind: PartyKind): Promise<Party[]> {
    const rows = await db
      .select()
      .from(parties)
      .where(and(eq(parties.kind, kind), eq(parties.isActive, true)))
      .orderBy(asc(sql`lower(${parties.name})`));
    return rows.map(toParty);
  },

  async save(kind: PartyKind, id: string | null, input: PartyInput, req: Request): Promise<Party> {
    return withTransaction(async (tx) => {
      const [row] = id
        ? await tx
            .update(parties)
            .set({ ...input, updatedAt: new Date() })
            .where(and(eq(parties.id, id), eq(parties.kind, kind)))
            .returning()
        : await tx
            .insert(parties)
            .values({ ...input, kind })
            .returning();
      if (!row) throw errors.notFound(LABEL[kind]);
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: `${kind}.${id ? 'updated' : 'created'}`,
          entityType: kind,
          entityId: row.id,
          metadata: { ref: row.name },
        },
        req,
      );
      return toParty(row);
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`A ${kind} with this name or code already exists`);
      throw err;
    });
  },
};
