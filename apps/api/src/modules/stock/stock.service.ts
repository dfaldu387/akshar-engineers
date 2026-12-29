import type { Request } from 'express';
import { eq, sql, type SQL } from 'drizzle-orm';
import {
  financialYear,
  type IssueJob,
  type MaterialIssueDetail,
  type MaterialIssueInput,
  type MaterialIssueListItem,
  type OpeningStockInput,
  type ReceiptListQuery,
  type StockCountInput,
  type StockList,
  type StockListQuery,
  type StockLot,
  type StockLotDetail,
  type StockMove,
  type WorkOrderChoice,
} from '@akshar/shared';
import { db, withTransaction, type Tx } from '../../database/db.js';
import { materialIssueLines, materialIssues, stockCounts, stockLots } from '../../database/schema.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import {
  natural,
  sortOrder,
  fieldError,
  matches,
  nextNumber,
  refuseFutureDate,
  rowsOf,
  type Executor,
} from '../../utils/query.js';
import { paginationMeta } from '../../utils/response.js';

/** Issue lines that count, with returns as negative quantities. */
const ISSUED = sql`
  select l.lot_id, h.work_order_id, l.qty_kg * f.sign as kg, l.qty_nos * f.sign as nos
  from material_issue_lines l join material_issues h on h.id = l.issue_id and h.cancelled_at is null
  cross join lateral (select case h.kind when 'issue' then 1 else -1 end as sign) f`;

/** Material of a cancelled goods receipt was never in stock. */
const IN_FORCE = sql`not exists (
    select 1 from goods_receipt_lines gl join goods_receipts gr on gr.id = gl.receipt_id
    where gl.id = s.receipt_line_id and gr.cancelled_at is not null
  )`;

/** Every lot with what is left of it. The only place the balance is worked out. */
const LOTS = sql`
  select s.*, s.qty_kg + c.kg - u.kg as balance_kg, s.qty_nos + c.nos - u.nos as balance_nos
  from stock_lots s
  cross join lateral (
    select coalesce(sum(x.diff_kg), 0) as kg, coalesce(sum(x.diff_nos), 0)::int as nos
    from stock_counts x where x.lot_id = s.id
  ) c
  cross join lateral (
    select coalesce(sum(i.kg), 0) as kg, coalesce(sum(i.nos), 0)::int as nos from (${ISSUED}) i where i.lot_id = s.id
  ) u
  where ${IN_FORCE}`;

const VALUE = sql`round((case when s.rate_basis = 'kg' then s.balance_kg else s.balance_nos end) * s.rate, 2)`;
const LOT_COLUMNS = sql`
  s.id, s.received_on::text as "receivedOn", s.item_code as "itemCode", s.description, s.size, s.metal,
  s.batch_no as "batchNo", s.heat_no as "heatNo", s.qty_kg::float8 as "qtyKg", s.qty_nos as "qtyNos",
  s.balance_kg::float8 as "balanceKg", s.balance_nos as "balanceNos", ${VALUE}::float8 as value,
  case when h.id is null then null
    else json_build_object('id', h.id, 'grnNo', h.grn_no, 'supplierName', p.name) end as receipt`;
const LOT_SOURCE = sql`
  (${LOTS}) s left join goods_receipt_lines g on g.id = s.receipt_line_id left join goods_receipts h on h.id = g.receipt_id
  left join parties p on p.id = h.supplier_id`;

/** Buying rates are only for people who may see purchase orders. */
const seesRates = (req: Request) => req.auth!.permissions.has('purchase.view');
const listOf = (ids: string[]) =>
  sql.join(
    ids.map((x) => sql`${x}`),
    sql`, `,
  );
const amount = (kg: number | null, nos: number | null) =>
  [kg === null ? '' : `${kg} kg`, nos === null ? '' : `${nos} nos`].filter(Boolean).join(' / ');

async function audit(
  tx: Tx,
  req: Request,
  entity: 'stock' | 'material_issue' | 'work_order',
  action: string,
  id: string,
  metadata: Record<string, unknown>,
) {
  await logActivity(tx, { actorId: req.auth!.adminId, action, entityType: entity, entityId: id, metadata }, req);
}

/** Locks lots in a fixed order so two people issuing at once wait for each other instead of overdrawing. */
async function lockLots(ids: string[], tx: Tx) {
  await tx.execute(sql`select id from stock_lots where id in (${listOf(ids)}) order by id for update`);
  // Read after the wait, so a receipt cancelled meanwhile is noticed.
  return rowsOf<{ id: string; receivedOn: string; hasKg: boolean; hasNos: boolean }>(
    sql`select s.id, s.received_on::text as "receivedOn", s.qty_kg is not null as "hasKg", s.qty_nos is not null as "hasNos"
        from stock_lots s where s.id in (${listOf(ids)}) and ${IN_FORCE}`,
    tx,
  );
}

/** Run after a change: no lot may go below zero, and a job cannot give back more than it was given. */
async function findShortfall(
  lotIds: string[],
  tx: Tx,
): Promise<{ lotId: string; message: string; unit: 'kg' | 'nos' } | null> {
  const [short] = await rowsOf<{ id: string; description: string; kg: number | null; nos: number | null }>(
    sql`select id, description, balance_kg::float8 as kg, balance_nos as nos from (${LOTS}) s
        where id in (${listOf(lotIds)}) and (balance_kg < 0 or balance_nos < 0) limit 1`,
    tx,
  );
  if (short) {
    const unit = (short.kg ?? 0) < 0 ? 'kg' : 'nos';
    return {
      lotId: short.id,
      unit,
      message: `${Number(Math.abs(short[unit]!).toFixed(3))} ${unit} more than there is in stock`,
    };
  }
  const [over] = await rowsOf<{ lotId: string; woNo: string; kg: number; nos: number }>(
    sql`select i.lot_id as "lotId", w.wo_no as "woNo", coalesce(sum(i.kg), 0)::float8 as kg, coalesce(sum(i.nos), 0)::int as nos
        from (${ISSUED}) i join work_orders w on w.id = i.work_order_id
        where i.lot_id in (${listOf(lotIds)}) group by 1, 2 having sum(i.kg) < 0 or sum(i.nos) < 0 limit 1`,
    tx,
  );
  if (!over) return null;
  const unit = over.kg < 0 ? 'kg' : 'nos';
  return {
    lotId: over.lotId,
    unit,
    message: `${Number(Math.abs(over[unit]).toFixed(3))} ${unit} more than ${over.woNo} was given`,
  };
}

/** Keeps "Issued Material Details" on the route card equal to what the store has recorded. */
export async function syncRouteCard(workOrderId: string, tx: Tx): Promise<void> {
  await tx.execute(sql`
    update work_orders w set updated_at = now(), material_description = left(t.material, 160), batch_no = left(t.batch, 60),
      heat_no = left(t.heat, 60), issued_kg = t.kg, issued_nos = t.nos
    from (
      select string_agg(distinct s.description || coalesce(' ' || s.size, '') || ' ' || s.metal, ', ') as material,
        string_agg(distinct s.batch_no, ', ') as batch, string_agg(distinct s.heat_no, ', ') as heat,
        sum(u.kg) as kg, sum(u.nos)::int as nos
      from (select i.lot_id, sum(i.kg) as kg, sum(i.nos) as nos from (${ISSUED}) i
            where i.work_order_id = ${workOrderId} group by 1) u
      join stock_lots s on s.id = u.lot_id where u.kg > 0 or u.nos > 0
    ) t
    where w.id = ${workOrderId}`);
}

const ISSUE_ORDER = sql`h.issued_on desc, h.created_at desc`;
const ISSUE_SORT = {
  no: natural(sql`h.issue_no`),
  date: sql`h.issued_on`,
  wo: natural(sql`w.wo_no`),
  material: natural(sql`t.materials`),
  kg: sql`t.kg`,
  nos: sql`t.nos`,
};
const LOT_SORT = {
  material: natural(sql`s.description`),
  metal: natural(sql`s.metal`),
  batch: natural(sql`s.batch_no`),
  heat: natural(sql`s.heat_no`),
  source: sql`s.received_on`,
  kg: sql`s.balance_kg`,
  nos: sql`s.balance_nos`,
};

async function findIssues(where: SQL, page: { limit: number; offset: number }, order = ISSUE_ORDER) {
  return rowsOf<MaterialIssueListItem & { total: number }>(sql`
    select h.id, h.issue_no as "issueNo", h.issued_on::text as "issuedOn", h.kind, w.id as "workOrderId", w.wo_no as "woNo",
      w.part_name as "partName", t.materials, t.kg::float8 as kg, t.nos, (h.cancelled_at is not null) as "isCancelled",
      (count(*) over ())::int as total
    from material_issues h join work_orders w on w.id = h.work_order_id
    cross join lateral (
      select string_agg(distinct s.description || ' ' || s.metal || coalesce(' [' || coalesce(s.heat_no, s.batch_no) || ']', ''), ', ') as materials,
        coalesce(sum(l.qty_kg), 0) as kg, coalesce(sum(l.qty_nos), 0)::int as nos
      from material_issue_lines l join stock_lots s on s.id = l.lot_id where l.issue_id = h.id
    ) t
    where ${where} order by ${order} limit ${page.limit} offset ${page.offset}`);
}

export const stockService = {
  async list(q: StockListQuery, req: Request) {
    // Each word must appear somewhere, so "ss316 36" finds SS316 bar of 36 mm.
    const words = q.search.split(/\s+/).filter(Boolean);
    const where = sql.join(
      [
        q.includeEmpty ? sql`true` : sql`(s.balance_kg > 0 or s.balance_nos > 0)`,
        ...words.map((w) =>
          matches(
            w,
            sql`s.description`,
            sql`s.item_code`,
            sql`s.size`,
            sql`s.metal`,
            sql`s.batch_no`,
            sql`s.heat_no`,
            sql`h.grn_no`,
            sql`p.name`,
          ),
        ),
      ],
      sql` and `,
    );
    const order = sortOrder(
      q,
      seesRates(req) ? { ...LOT_SORT, value: VALUE } : LOT_SORT,
      sql`s.metal, s.description, s.received_on, s.batch_no, s.id`,
    );
    const [items, [totals]] = await Promise.all([
      rowsOf<StockLot>(sql`select ${LOT_COLUMNS} from ${LOT_SOURCE} where ${where}
        order by ${order} limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`),
      rowsOf<StockList['totals']>(sql`select count(*)::int as lots, coalesce(sum(s.balance_kg), 0)::float8 as kg,
        coalesce(sum(s.balance_nos), 0)::int as nos, coalesce(sum(${VALUE}), 0)::float8 as value from ${LOT_SOURCE} where ${where}`),
    ]);
    const data: StockList = seesRates(req)
      ? { items, totals: totals! }
      : { items: items.map((l) => ({ ...l, value: null })), totals: { ...totals!, value: null } };
    return { data, meta: paginationMeta(q.page, q.pageSize, totals!.lots) };
  },

  async get(id: string, req: Request): Promise<StockLotDetail> {
    const [lot] = await rowsOf<Omit<StockLotDetail, 'moves'>>(
      sql`select ${LOT_COLUMNS}, s.note from ${LOT_SOURCE} where s.id = ${id}`,
    );
    if (!lot) throw errors.notFound('Stock lot');
    const moves = await rowsOf<StockMove>(sql`
      select m.id, m.date::text as date, m.kind, m.reference, m.wo as "workOrderNo", m.kg::float8 as kg, m.nos, a.full_name as by
      from (
        select s.id, s.received_on as date, case when h.id is null then 'opening' else 'received' end as kind, h.grn_no as reference,
          null as wo, s.qty_kg as kg, s.qty_nos as nos, coalesce(h.created_by, s.created_by) as actor, s.created_at, 0 as step
        from stock_lots s left join goods_receipt_lines g on g.id = s.receipt_line_id left join goods_receipts h on h.id = g.receipt_id
        where s.id = ${id}
        union all
        select l.id, h.issued_on, h.kind, h.issue_no, w.wo_no, l.qty_kg * case h.kind when 'issue' then -1 else 1 end,
          l.qty_nos * case h.kind when 'issue' then -1 else 1 end, h.created_by, h.created_at, 1
        from material_issue_lines l join material_issues h on h.id = l.issue_id join work_orders w on w.id = h.work_order_id
        where l.lot_id = ${id} and h.cancelled_at is null
        union all
        select c.id, c.counted_on, 'count', c.reason, null, c.diff_kg, c.diff_nos, c.created_by, c.created_at, 1
        from stock_counts c where c.lot_id = ${id}
      ) m left join admins a on a.id = m.actor order by m.step, m.date, m.created_at`);
    return { ...lot, value: seesRates(req) ? lot.value : null, moves };
  },

  async addOpening(input: OpeningStockInput, req: Request): Promise<StockLotDetail> {
    await refuseFutureDate(input.receivedOn, 'receivedOn', 'Date');
    const id = await withTransaction(async (tx) => {
      const [lot] = await tx
        .insert(stockLots)
        // A blank or zero quantity means the lot is not counted in that unit.
        .values({ ...input, qtyKg: input.qtyKg || null, qtyNos: input.qtyNos || null, createdBy: req.auth!.adminId })
        .returning({ id: stockLots.id });
      await audit(tx, req, 'stock', 'stock.opening_added', lot!.id, { ref: `${input.description} ${input.metal}` });
      return lot!.id;
    });
    return this.get(id, req);
  },

  /** Records the difference between a physical count and the balance on record. */
  async count(id: string, input: StockCountInput, req: Request): Promise<StockLotDetail> {
    await withTransaction(async (tx) => {
      const [lot] = await lockLots([id], tx);
      if (!lot) throw errors.notFound('Stock lot');
      await refuseFutureDate(input.countedOn, 'countedOn', 'Date', tx);
      if (input.countedOn < lot.receivedOn) throw fieldError('countedOn', 'This is before the material was received');
      if (lot.hasKg && input.countedKg === null) throw fieldError('countedKg', 'Enter the counted weight');
      if (lot.hasNos && input.countedNos === null) throw fieldError('countedNos', 'Enter the counted pieces');
      const [now] = await rowsOf<{ description: string; kg: number | null; nos: number | null }>(
        sql`select description, balance_kg::float8 as kg, balance_nos as nos from (${LOTS}) s where id = ${id}`,
        tx,
      );
      const diffKg = lot.hasKg ? Number((input.countedKg! - now!.kg!).toFixed(3)) : 0;
      const diffNos = lot.hasNos ? input.countedNos! - now!.nos! : 0;
      if (!diffKg && !diffNos)
        throw errors.conflict('The count matches the stock on record, so nothing needs correcting');
      await tx.insert(stockCounts).values({
        lotId: id,
        countedOn: input.countedOn,
        diffKg,
        diffNos,
        reason: input.reason,
        createdBy: req.auth!.adminId,
      });
      await audit(tx, req, 'stock', 'stock.counted', id, {
        ref: now!.description,
        diffKg,
        diffNos,
        reason: input.reason,
      });
    });
    return this.get(id, req);
  },

  async listIssues(q: ReceiptListQuery) {
    const rows = await findIssues(
      matches(q.search, sql`h.issue_no`, sql`w.wo_no`, sql`w.part_name`, sql`t.materials`),
      { limit: q.pageSize, offset: (q.page - 1) * q.pageSize },
      sortOrder(q, ISSUE_SORT, ISSUE_ORDER),
    );
    return {
      items: rows.map(({ total: _t, ...r }) => r),
      meta: paginationMeta(q.page, q.pageSize, rows[0]?.total ?? 0),
    };
  },

  async getIssue(id: string): Promise<MaterialIssueDetail> {
    const [head] = await rowsOf<Omit<MaterialIssueDetail, 'lines'>>(sql`
      select h.id, h.issue_no as "issueNo", h.issued_on::text as "issuedOn", h.kind, w.id as "workOrderId", w.wo_no as "woNo",
        w.part_name as "partName", w.metal as "jobMetal", w.job_qty as "jobQty", h.issued_to as "issuedTo", h.note,
        (h.cancelled_at is not null) as "isCancelled", a.full_name as "createdBy"
      from material_issues h join work_orders w on w.id = h.work_order_id left join admins a on a.id = h.created_by
      where h.id = ${id}`);
    if (!head) throw errors.notFound('Material issue');
    const lines = await rowsOf<MaterialIssueDetail['lines'][number]>(sql`
      select l.id, s.id as "lotId", s.description, s.size, s.metal, s.batch_no as "batchNo", s.heat_no as "heatNo",
        l.qty_kg::float8 as "qtyKg", l.qty_nos as "qtyNos"
      from material_issue_lines l join stock_lots s on s.id = l.lot_id where l.issue_id = ${id} order by l.sequence`);
    return { ...head, lines };
  },

  /** Work orders that can be given material, or that still hold some to bring back. */
  async issueJobs(kind: 'issue' | 'return'): Promise<WorkOrderChoice[]> {
    const isOpen = sql`(w.cancelled_at is null
      and exists (select 1 from work_order_stages s where s.work_order_id = w.id and s.status <> 'done'))`;
    const holdsMaterial = sql`w.id in (select x.work_order_id from (
      select i.work_order_id from (${ISSUED}) i group by i.work_order_id, i.lot_id having sum(i.kg) > 0 or sum(i.nos) > 0) x)`;
    return rowsOf<WorkOrderChoice>(sql`
      select w.wo_no as "woNo", w.part_name as "partName", w.metal, w.job_qty as "jobQty", ${isOpen} as "isOpen"
      from work_orders w where ${kind === 'issue' ? isOpen : holdsMaterial}
      order by "isOpen" desc, ${natural(sql`w.wo_no`)}`);
  },

  /** What a job needs, what it has been given, and what could come back. */
  async issueJob(woNo: string, executor: Executor = db): Promise<IssueJob> {
    const [job] = await rowsOf<Omit<IssueJob, 'out' | 'issuedKg'>>(
      sql`select w.id, w.wo_no as "woNo", w.part_name as "partName", w.metal, w.rm_size as size, w.job_qty as "jobQty",
            (w.raw_weight * w.job_qty)::float8 as "requiredKg",
            (w.cancelled_at is null and exists (select 1 from work_order_stages s where s.work_order_id = w.id and s.status <> 'done')) as "canIssue"
          from work_orders w where w.wo_no = ${woNo}`,
      executor,
    );
    if (!job) throw fieldError('woNo', 'Work order not found');
    const out = await rowsOf<IssueJob['out'][number]>(
      sql`select s.id as "lotId", concat_ws(' · ', s.description, s.size, s.metal, s.batch_no, s.heat_no) as label,
            coalesce(sum(i.kg), 0)::float8 as kg, coalesce(sum(i.nos), 0)::int as nos
          from (${ISSUED}) i join stock_lots s on s.id = i.lot_id where i.work_order_id = ${job.id}
          group by s.id, s.description, s.size, s.metal, s.batch_no, s.heat_no having sum(i.kg) > 0 or sum(i.nos) > 0 order by 2`,
      executor,
    );
    return { ...job, out, issuedKg: Number(out.reduce((n, o) => n + o.kg, 0).toFixed(3)) };
  },

  async createIssue(input: MaterialIssueInput, req: Request): Promise<MaterialIssueDetail> {
    const id = await withTransaction(async (tx) => {
      const { lines, woNo, ...header } = input;
      await refuseFutureDate(header.issuedOn, 'issuedOn', 'Date', tx);
      await tx.execute(sql`select id from work_orders where wo_no = ${woNo} for update`);
      const job = await this.issueJob(woNo, tx);
      if (header.kind === 'issue' && !job.canIssue) throw fieldError('woNo', `${woNo} is finished or cancelled`);
      const lots = await lockLots([...new Set(lines.map((l) => l.lotId))], tx);
      const values = lines.map((l, i) => {
        const lot = lots.find((x) => x.id === l.lotId);
        if (!lot) throw fieldError(`lines.${i}.lotId`, 'This material is not in stock');
        if (header.issuedOn < lot.receivedOn) throw fieldError('issuedOn', 'This is before the material was received');
        if (lot.hasKg && !l.qtyKg) throw fieldError(`lines.${i}.qtyKg`, 'Enter the weight');
        if (lot.hasNos && !l.qtyNos) throw fieldError(`lines.${i}.qtyNos`, 'Enter the pieces');
        // Bar is kept by weight only; the pieces cut from it still belong on the route card.
        return { sequence: i + 1, lotId: l.lotId, qtyKg: lot.hasKg ? l.qtyKg : null, qtyNos: l.qtyNos || null };
      });
      const issueNo =
        header.issueNo ?? (await nextNumber(tx, 'material_issues', `MI/${financialYear(header.issuedOn)}/`));
      const [issue] = await tx
        .insert(materialIssues)
        .values({ ...header, issueNo, workOrderId: job.id, createdBy: req.auth!.adminId })
        .returning({ id: materialIssues.id });
      await tx.insert(materialIssueLines).values(values.map((v) => ({ ...v, issueId: issue!.id })));
      const short = await findShortfall(
        lots.map((l) => l.id),
        tx,
      );
      if (short) {
        const at = lines.findIndex((l) => l.lotId === short.lotId);
        throw fieldError(`lines.${at}.${short.unit === 'kg' ? 'qtyKg' : 'qtyNos'}`, short.message);
      }
      await syncRouteCard(job.id, tx);
      const done = header.kind === 'issue' ? 'issued' : 'returned';
      const what = values.map((v) => amount(v.qtyKg ?? null, v.qtyNos)).join(', ');
      await audit(tx, req, 'material_issue', `material.${done}`, issue!.id, { ref: `${issueNo} · ${woNo}` });
      await audit(tx, req, 'work_order', `work_order.material_${done}`, job.id, { woNo, note: `${issueNo}: ${what}` });
      return issue!.id;
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw errors.conflict(`Material issue ${input.issueNo} already exists`);
      throw err;
    });
    return this.getIssue(id);
  },

  async cancelIssue(id: string, req: Request): Promise<MaterialIssueDetail> {
    await withTransaction(async (tx) => {
      const [row] = await tx.select().from(materialIssues).where(eq(materialIssues.id, id)).for('update');
      if (!row) throw errors.notFound('Material issue');
      if (row.cancelledAt) throw errors.conflict('This entry is already cancelled');
      const lines = await tx.select().from(materialIssueLines).where(eq(materialIssueLines.issueId, id));
      const ids = [...new Set(lines.map((l) => l.lotId))];
      await lockLots(ids, tx);
      await tx.update(materialIssues).set({ cancelledAt: new Date() }).where(eq(materialIssues.id, id));
      if (await findShortfall(ids, tx)) {
        throw errors.conflict(
          row.kind === 'issue'
            ? 'Some of this material has been returned to stock. Cancel the return first.'
            : 'The returned material has been issued again, so this return cannot be cancelled.',
        );
      }
      await syncRouteCard(row.workOrderId, tx);
      const [job] = await rowsOf<{ woNo: string }>(
        sql`select wo_no as "woNo" from work_orders where id = ${row.workOrderId}`,
        tx,
      );
      await audit(tx, req, 'material_issue', 'material.cancelled', id, { ref: row.issueNo });
      await audit(tx, req, 'work_order', 'work_order.material_cancelled', row.workOrderId, {
        woNo: job!.woNo,
        note: row.issueNo,
      });
    });
    return this.getIssue(id);
  },
};

/* Called by the purchase module, inside its transaction. */

export async function stockFromReceipt(tx: Tx, receiptLineIds: string[]): Promise<void> {
  await tx.execute(sql`
    insert into stock_lots (receipt_line_id, received_on, item_code, description, size, metal, batch_no, heat_no, qty_kg, qty_nos, rate, rate_basis, created_by)
    select g.id, h.grn_date, l.item_code, l.description, l.size, l.metal, g.batch_no, g.heat_no, nullif(g.qty_kg, 0), nullif(g.qty_nos, 0),
      l.rate, l.rate_basis, h.created_by
    from goods_receipt_lines g join goods_receipts h on h.id = g.receipt_id join purchase_order_lines l on l.id = g.po_line_id
    where g.id in (${listOf(receiptLineIds)})`);
}

/** Before a receipt is cancelled: refuses if any of its material has been issued or counted. */
export async function assertReceiptUnused(tx: Tx, receiptId: string): Promise<void> {
  const lots = sql`(select s.id from stock_lots s join goods_receipt_lines g on g.id = s.receipt_line_id where g.receipt_id = ${receiptId})`;
  await tx.execute(sql`select id from stock_lots where id in ${lots} order by id for update`);
  const [used] = await rowsOf<{ issueNo: string | null }>(
    sql`select h.issue_no as "issueNo" from material_issue_lines l join material_issues h on h.id = l.issue_id
        where l.lot_id in ${lots} and h.cancelled_at is null
        union all select null from stock_counts where lot_id in ${lots} limit 1`,
    tx,
  );
  if (!used) return;
  throw errors.conflict(
    used.issueNo
      ? `Material from this receipt was issued on ${used.issueNo}. Cancel that first.`
      : 'Stock from this receipt has been counted and corrected, so it cannot be cancelled',
  );
}
