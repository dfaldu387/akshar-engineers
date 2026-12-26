import type { Request } from 'express';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import type { Item, ItemInput, ItemListQuery } from '@akshar/shared';
import { db, withTransaction } from '../../database/db.js';
import { items } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { matches } from '../../utils/query.js';
import { paginationMeta } from '../../utils/response.js';

function toItem(row: typeof items.$inferSelect): Item {
  const { createdAt: _createdAt, updatedAt: _updatedAt, ...item } = row;
  return item;
}
const ORDER = [asc(sql`lower(${items.name})`), asc(items.metal), asc(items.size)];

export const itemsService = {
  async list(q: ItemListQuery) {
    const where = and(
      q.includeInactive ? undefined : eq(items.isActive, true),
      q.type ? eq(items.type, q.type) : undefined,
      matches(
        q.search,
        sql`${items.name}`,
        sql`${items.code}`,
        sql`${items.metal}`,
        sql`${items.size}`,
        sql`${items.drawingNo}`,
      ),
    );
    const [rows, [total]] = await Promise.all([
      db
        .select()
        .from(items)
        .where(where)
        .orderBy(...ORDER)
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ n: count() }).from(items).where(where),
    ]);
    return { items: rows.map(toItem), meta: paginationMeta(q.page, q.pageSize, total!.n) };
  },

  /** Every active item, for the picker on the order forms. */
  async options(): Promise<Item[]> {
    const rows = await db
      .select()
      .from(items)
      .where(eq(items.isActive, true))
      .orderBy(...ORDER);
    return rows.map(toItem);
  },

  async save(id: string | null, input: ItemInput, req: Request): Promise<Item> {
    return withTransaction(async (tx) => {
      const [row] = id
        ? await tx
            .update(items)
            .set({ ...input, updatedAt: new Date() })
            .where(eq(items.id, id))
            .returning()
        : await tx.insert(items).values(input).returning();
      if (!row) throw errors.notFound('Part or material');
      await logActivity(
        tx,
        {
          actorId: req.auth!.adminId,
          action: `item.${id ? 'updated' : 'created'}`,
          entityType: 'item',
          entityId: row.id,
          metadata: { ref: row.name },
        },
        req,
      );
      return toItem(row);
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict('This name is already saved with the same metal and size');
      throw err;
    });
  },
};
