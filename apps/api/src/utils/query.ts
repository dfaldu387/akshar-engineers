import type { Request } from 'express';
import { sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { PageQuery } from '@akshar/shared';
import { db, type Tx } from '../database/db.js';
import { parse } from '../middleware/validate.js';
import { errors } from './errors.js';

export type Executor = typeof db | Tx;

/** The shop's calendar date. Day counts must not depend on the server's time zone. */
export const SHOP_TODAY = sql`(now() at time zone 'Asia/Kolkata')::date`;

/** Runs hand-written SQL. Cast dates to text and numerics to float8 in the query: the driver returns neither usably. */
export async function rowsOf<T>(query: SQL, executor: Executor = db): Promise<T[]> {
  const { rows } = await executor.execute(query);
  return rows as T[];
}

export async function shopToday(executor: Executor = db): Promise<string> {
  const [row] = await rowsOf<{ today: string }>(sql`select ${SHOP_TODAY}::text as today`, executor);
  return row!.today;
}

export const fieldError = (path: string, message: string) => errors.validation(message, [{ path, message }]);

export async function refuseFutureDate(day: string, path: string, label: string, executor: Executor = db) {
  if (day > (await shopToday(executor))) throw fieldError(path, `${label} cannot be in the future`);
}

/** A case-insensitive "contains" test over several columns. */
export function matches(search: string, ...columns: SQL[]): SQL {
  if (!search) return sql`true`;
  const term = `%${search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  return sql`(${sql.join(
    columns.map((c) => sql`${c} ilike ${term}`),
    sql` or `,
  )})`;
}

/** Orders text the way people count: PO/26-27/8 before PO/26-27/154. */
export const natural = (column: SQL | AnyColumn) =>
  sql`regexp_replace(regexp_replace(lower(${column}::text), '([0-9]+)', ${'0'.repeat(19)} || '\\1', 'g'), '[0-9]*([0-9]{20})', '\\1', 'g')`;

/** Orders a code by its place in `values`, e.g. a status by its step and not by its spelling. */
export const ranked = (column: SQL | AnyColumn, values: readonly string[]) =>
  sql`array_position(string_to_array(${values.join(',')}, ','), ${column}::text)`;

/** "Order by" for the column the user clicked. `usual` is the list's own order, and settles ties. */
export function sortOrder(q: Pick<PageQuery, 'sortBy' | 'sortDir'>, columns: Record<string, SQL>, usual: SQL): SQL {
  if (!q.sortBy || !Object.hasOwn(columns, q.sortBy)) return usual;
  return sql`${columns[q.sortBy]!} ${sql.raw(q.sortDir === 'desc' ? 'desc' : 'asc')} nulls last, ${usual}`;
}

const NUMBER_COLUMNS = {
  sales_orders: 'order_no',
  purchase_orders: 'po_no',
  goods_receipts: 'grn_no',
  material_issues: 'issue_no',
  job_cards: 'card_no',
} as const;

/**
 * Next number in a document series, e.g. PO/26-27/269. Continues from the highest number already
 * used, so typing the first one by hand is enough to carry on from the paper records.
 */
export async function nextNumber(tx: Tx, table: keyof typeof NUMBER_COLUMNS, prefix: string) {
  const column = sql.identifier(NUMBER_COLUMNS[table]);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${table}))`);
  const [row] = await rowsOf<{ last: number | null }>(
    sql`select max(substring(${column} from ${prefix.length + 1}::int)::int) as last
        from ${sql.identifier(table)} where ${column} ~ ${`^${prefix}[0-9]{1,9}$`}`,
    tx,
  );
  return `${prefix}${(row?.last ?? 0) + 1}`;
}

export const uuidParam = (req: Request, name = 'id') => parse(z.uuid('Invalid id'), req.params[name]);
