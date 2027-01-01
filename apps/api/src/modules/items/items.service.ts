import type { Request } from 'express';
import { and, asc, count, eq, ne, sql } from 'drizzle-orm';
import {
  ITEM_TYPES,
  ITEM_TYPE_LABELS,
  MATERIAL_KIND_KEYS,
  type Item,
  type ItemInput,
  type ItemListQuery,
} from '@akshar/shared';
import { db, withTransaction } from '../../database/db.js';
import { items } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { natural, ranked, sortOrder, matches } from '../../utils/query.js';
import { paginationMeta } from '../../utils/response.js';

function toItem(row: typeof items.$inferSelect): Item {
  const { createdAt: _createdAt, updatedAt: _updatedAt, ...item } = row;
  return item;
}
const ORDER = [asc(sql`lower(${items.name})`), asc(items.metal), asc(items.size)];

const TYPES_BY_LABEL = [...ITEM_TYPES].sort((a, b) => ITEM_TYPE_LABELS[a].localeCompare(ITEM_TYPE_LABELS[b]));
const SORT = {
  name: natural(items.name),
  metal: natural(items.metal),
  size: natural(items.size),
  type: ranked(items.type, TYPES_BY_LABEL),
  kind: ranked(items.materialKind, MATERIAL_KIND_KEYS),
  hsn: natural(items.hsnCode),
  code: natural(items.code),
  weight: sql`${items.rawWeight}`,
  drawing: natural(items.drawingNo),
};

export const itemsService = {
  async list(q: ItemListQuery) {
    const where = and(
      q.includeInactive ? undefined : eq(items.isActive, true),
      q.type ? eq(items.type, q.type) : undefined,
      q.materialKind ? eq(items.materialKind, q.materialKind) : undefined,
      q.group ? (q.group === 'material' ? eq : ne)(items.type, 'material') : undefined,
      matches(
        q.search,
        sql`${items.name}`,
        sql`${items.code}`,
        sql`${items.metal}`,
        sql`${items.size}`,
        sql`${items.drawingNo}`,
        sql`${items.hsnCode}`,
      ),
    );
    const [rows, [total]] = await Promise.all([
      db
        .select()
        .from(items)
        .where(where)
        .orderBy(sortOrder(q, SORT, sql.join([...ORDER, sql`${items.id}`], sql`, `)))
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
