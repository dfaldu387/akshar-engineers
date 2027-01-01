/**
 * Loads the client's Excel data sheets: customers, suppliers, purchase items, sales orders, purchase orders and GRNs.
 *
 *   npm run db:import-sheets -- "<folder>"            checks everything and saves nothing
 *   npm run db:import-sheets -- "<folder>" --apply    saves it
 *
 * All or nothing: one bad row stops the whole import, and every bad row is listed. Records that already exist
 * (by name, number or part) are left as they are, so it is safe to run again with a longer sheet.
 */
import { readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { readSheet as readRows } from 'read-excel-file/node';
import type { z } from 'zod';
import {
  GST_STATES,
  MATERIAL_KINDS,
  MATERIAL_KIND_KEYS,
  customerSchema,
  goodsReceiptSchema,
  itemSchema,
  purchaseOrderSchema,
  salesOrderSchema,
  supplierSchema,
  type ItemInput,
  type OrderMode,
} from '@akshar/shared';
import { pool, withTransaction, type Tx } from '../database/db.js';
import {
  goodsReceiptLines,
  goodsReceipts,
  items,
  parties,
  purchaseOrderLines,
  purchaseOrders,
  salesOrderLines,
  salesOrders,
} from '../database/schema.js';
import { stockFromReceipt } from '../modules/stock/stock.service.js';
import { logActivity } from '../utils/audit.js';
import { shopToday } from '../utils/query.js';

/** The sheets do not give a GST rate; every order document from the client so far is at 18%. */
const GST_RATE = 18;

/** State names as they are spelled in the sheets. */
const STATE_SPELLINGS: Record<string, string> = {
  maharastra: '27',
  gujrat: '24',
  madhyapradesh: '23',
  hyderabad: '36',
  uk: '96',
};
const ORDER_MODES: Record<string, OrderMode> = { whatsapp: 'whatsapp', mail: 'email', email: 'email', phone: 'phone' };

const problems: string[] = [];
const report: string[] = [];

/** One line of a sheet, read by column heading. */
class Row {
  constructor(
    readonly at: string,
    private readonly cells: Map<string, unknown>,
  ) {}
  private raw(column: string): unknown {
    const key = column.toLowerCase();
    if (!this.cells.has(key)) throw new Error(`${this.at.split(' row')[0]} has no column "${column}"`);
    return this.cells.get(key) ?? null;
  }
  text(column: string): string {
    return String(this.raw(column) ?? '').trim();
  }
  day(column: string): string {
    const v = this.raw(column);
    return v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '');
  }
  /** The sheets write 0 where a quantity is not counted in that unit. */
  quantity(column: string): string {
    const v = this.text(column);
    return Number(v) === 0 ? '' : v;
  }
}

async function readSheet(folder: string, name: string): Promise<Row[]> {
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' });
  const file = files.find((f) => basename(f).toLowerCase() === `${name.toLowerCase()}.xlsx`);
  if (!file) {
    report.push(`${name}: no such file, skipped`);
    return [];
  }
  const [head = [], ...body] = (await readRows(join(folder, file))) as unknown[][];
  const headings = head.map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase(),
  );
  return body.flatMap((cells, i) =>
    cells.every((c) => c === null || c === '')
      ? []
      : [new Row(`${name} row ${i + 2}`, new Map(headings.map((h, k) => [h, cells[k]])))],
  );
}

function check<S extends z.ZodType>(at: string, schema: S, value: unknown): z.output<S> | null {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  for (const issue of result.error.issues) problems.push(`${at}: ${issue.path.join('.')}: ${issue.message}`);
  return null;
}

/** Rows of one document, which must agree on everything but the items. */
function documents(rows: Row[], number: string, header: string[]): Map<string, Row[]> {
  const found = new Map<string, Row[]>();
  for (const r of rows) {
    const no = r.text(number).toUpperCase();
    if (!no) problems.push(`${r.at}: ${number} is blank`);
    const same = found.get(no);
    if (!same) found.set(no, [r]);
    else {
      const differs = header.find((h) => same[0]!.text(h) !== r.text(h));
      if (differs) problems.push(`${r.at}: ${differs} differs from the other lines of ${no}`);
      same.push(r);
    }
  }
  return found;
}

function stateCode(r: Row): string {
  const name = r.text('State').toLowerCase();
  const known = Object.entries(GST_STATES).find(([, label]) => label.toLowerCase() === name)?.[0];
  const code = known ?? STATE_SPELLINGS[name];
  if (!code) problems.push(`${r.at}: state "${r.text('State')}" is not known`);
  return code ?? '';
}

/** "SS304-HEX 6 MM BRIGHT BAR" and "80 MM SOLID BALL [HS10]-Ø118XØ70X90~CF8M" hold the name, metal and size in one. */
function splitItem(full: string): { name: string; metal: string; size: string } | null {
  const casting = /^(.+)-(Ø[^~]+)~(.+)$/.exec(full);
  if (casting) return { name: casting[1]!.trim(), size: casting[2]!.trim(), metal: casting[3]!.trim() };
  const bar = /^([^-]+)-((Ø|HEX )[\d.]+ MM) (.+)$/.exec(full);
  if (!bar) return null;
  return { metal: bar[1]!.trim(), name: `${bar[2]} ${bar[4]!.trim()}`, size: bar[2]!.replace(/ MM$/, '') };
}

const log = (tx: Tx, action: string, entityType: string, entityId: string, ref: string) =>
  logActivity(tx, { action, entityType, entityId, metadata: { ref, note: 'Imported from the data sheets' } });

function tally(label: string, added: number, total: number, extra = ''): void {
  report.push(`${label}: ${added} added${total > added ? `, ${total - added} already there` : ''}${extra}`);
}

async function importParties(tx: Tx, kind: 'customer' | 'supplier', rows: Row[]): Promise<void> {
  const customer = kind === 'customer';
  let added = 0;
  for (const r of rows) {
    const name = r.text(customer ? 'Customer Name' : 'NAME');
    const number = r.text(customer ? 'Cus. Code' : 'SUPPLIER CODE');
    const input = check(r.at, customer ? customerSchema : supplierSchema, {
      name,
      // Route cards print a customer as "M6 [059]", so the shop floor sees the same here.
      code: customer ? `${name} [${number}]` : number,
      gstin: r.text(customer ? 'Gst In' : 'GSTIN'),
      stateCode: stateCode(r),
      contactPerson: r.text('Contact Person'),
      phone: r.text(customer ? 'Phone' : 'PHON'),
      email: r.text('Email'),
      address: r.text('Address'),
    });
    if (!input) continue;
    const [row] = await tx
      .insert(parties)
      .values({ ...input, kind })
      .onConflictDoNothing()
      .returning({ id: parties.id });
    if (row) {
      added += 1;
      await log(tx, `${kind}.created`, kind, row.id, name);
    } else if (!(await findByName(tx, kind, name))) {
      problems.push(`${r.at}: code ${number} is used by another ${kind}`);
    }
  }
  tally(customer ? 'Customers' : 'Suppliers', added, rows.length);
}

async function findByName(tx: Tx, kind: string, name: string) {
  const [row] = await tx
    .select({ id: parties.id, stateCode: parties.stateCode })
    .from(parties)
    .where(and(eq(parties.kind, kind), sql`lower(${parties.name}) = lower(${name})`));
  return row;
}

async function party(tx: Tx, kind: 'customer' | 'supplier', r: Row, column: string) {
  const found = await findByName(tx, kind, r.text(column));
  if (!found) problems.push(`${r.at}: ${kind} "${r.text(column)}" is not in the ${kind} list`);
  return found ?? null;
}

async function importItems(tx: Tx, label: string, rows: Row[], read: (r: Row) => Partial<ItemInput> | null) {
  let added = 0;
  for (const r of rows) {
    const values = read(r);
    if (!values) continue;
    const input = check(r.at, itemSchema, values);
    if (!input) continue;
    const [row] = await tx.insert(items).values(input).onConflictDoNothing().returning({ id: items.id });
    if (!row) continue;
    added += 1;
    await log(tx, 'item.created', 'item', row.id, input.name);
  }
  tally(label, added, rows.length);
}

async function importSalesOrders(tx: Tx, rows: Row[], today: string): Promise<void> {
  const orders = documents(rows, 'Order No', ['Order Date', 'Customer', 'Customer PO No', 'Cus PO Date']);
  let [added, value] = [0, 0];
  for (const [orderNo, lines] of orders) {
    const r = lines[0]!;
    const customer = await party(tx, 'customer', r, 'Customer');
    if (!customer) continue;
    const input = check(r.at, salesOrderSchema, {
      orderNo,
      orderDate: r.day('Order Date'),
      customerId: customer.id,
      poNo: r.text('Customer PO No'),
      poDate: r.day('Cus PO Date'),
      deliveryTerms: r.text('Delivery terms'),
      gstRate: GST_RATE,
      lines: lines.map((l) => ({
        partCode: l.text('Part Code'),
        partName: l.text('Part Name'),
        size: l.text('RM size'),
        metal: l.text('Metal'),
        qty: l.text('Qty'),
        rate: l.text('Rate'),
        unitWeight: l.text('WT Per Pc'),
        deliveryDate: l.day('Delivery Date'),
      })),
    });
    if (!input) continue;
    if (input.orderDate > today) problems.push(`${r.at}: the order date is in the future`);
    const { lines: parts, ...header } = input;
    const [order] = await tx
      .insert(salesOrders)
      .values({ ...header, orderNo, stateCode: customer.stateCode })
      .onConflictDoNothing()
      .returning({ id: salesOrders.id });
    if (!order) continue;
    await tx
      .insert(salesOrderLines)
      .values(parts.map(({ id: _id, ...l }, i) => ({ ...l, orderId: order.id, sequence: i + 1 })));
    await log(tx, 'sales_order.created', 'sales_order', order.id, orderNo);
    added += 1;
    value += parts.reduce((n, l) => n + l.qty * l.rate, 0);
  }
  tally('Sales orders', added, orders.size, added ? `, worth ${value.toFixed(2)} before GST` : '');
}

async function importPurchaseOrders(tx: Tx, rows: Row[], today: string): Promise<void> {
  const orders = documents(rows, 'PO NO', ['DATE', 'SUPPLIER', 'ORDER BY', 'HSN CODE', 'PAYMENT TERMS']);
  let [added, value] = [0, 0];
  for (const [poNo, lines] of orders) {
    const r = lines[0]!;
    const supplier = await party(tx, 'supplier', r, 'SUPPLIER');
    if (!supplier) continue;
    const input = check(r.at, purchaseOrderSchema, {
      poNo,
      orderDate: r.day('DATE'),
      supplierId: supplier.id,
      orderMode: ORDER_MODES[r.text('ORDER BY').toLowerCase()],
      reference: r.text('YOUR REFRENCE'),
      transport: r.text('TRANSPORT'),
      paymentTerms: r.text('PAYMENT TERMS'),
      deliveryPeriod: r.text('DELIVERY PERIOD'),
      terms: r.text('TERMS CONDITION').replace(/^"([\s\S]*)"$/, '$1'),
      gstRate: GST_RATE,
      lines: lines.map((l) => {
        const item = splitItem(l.text('ITEM'));
        if (!item) problems.push(`${l.at}: cannot tell the metal and size from "${l.text('ITEM')}"`);
        return {
          itemCode: l.text('ITEM CODE'),
          description: item?.name,
          size: item?.size,
          metal: item?.metal,
          hsnCode: r.text('HSN CODE'),
          woNo: l.text('FOR WO.'),
          deliveryDate: l.day('DELIVERY DATE'),
          qtyNos: l.quantity('NOS'),
          qtyKg: l.quantity('KG'),
          rateBasis: l.text('RATE IS').toLowerCase(),
          rate: l.text('RATE'),
        };
      }),
    });
    if (!input) continue;
    if (input.orderDate > today) problems.push(`${r.at}: the order date is in the future`);
    const { lines: bought, ...header } = input;
    const [order] = await tx
      .insert(purchaseOrders)
      .values({ ...header, poNo, stateCode: supplier.stateCode })
      .onConflictDoNothing()
      .returning({ id: purchaseOrders.id });
    if (!order) continue;
    await tx
      .insert(purchaseOrderLines)
      .values(bought.map(({ id: _id, ...l }, i) => ({ ...l, orderId: order.id, sequence: i + 1 })));
    await log(tx, 'purchase_order.created', 'purchase_order', order.id, poNo);
    added += 1;
    value += bought.reduce((n, l) => n + l.rate * ((l.rateBasis === 'kg' ? l.qtyKg : l.qtyNos) ?? 0), 0);
  }
  tally('Purchase orders', added, orders.size, added ? `, worth ${value.toFixed(2)} before GST` : '');
}

/** The GRN sheet does not name the purchase order, so the item must be on exactly one open order to the supplier. */
async function orderLineFor(tx: Tx, r: Row, supplierId: string): Promise<string | null> {
  const item = splitItem(r.text('ITEM'));
  const found = item
    ? await tx
        .select({ id: purchaseOrderLines.id })
        .from(purchaseOrderLines)
        .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.orderId))
        .where(
          and(
            eq(purchaseOrders.supplierId, supplierId),
            sql`${purchaseOrders.cancelledAt} is null and ${purchaseOrders.closedAt} is null`,
            sql`${purchaseOrders.orderDate} <= ${r.day('GRN DATE')}`,
            eq(purchaseOrderLines.description, item.name),
            eq(purchaseOrderLines.metal, item.metal),
            eq(purchaseOrderLines.size, item.size),
          ),
        )
    : [];
  if (found.length === 1) return found[0]!.id;
  problems.push(
    `${r.at}: "${r.text('ITEM')}" is on ${found.length || 'no'} open purchase order${found.length > 1 ? 's' : ''} to this supplier`,
  );
  return null;
}

async function importReceipts(tx: Tx, rows: Row[], today: string): Promise<void> {
  const receipts = documents(rows, 'GRN NO', ['GRN DATE', 'SUPPLIER', 'CHALLAN NO', 'CHALLAN DATE', 'INVOICE NO']);
  let [added, kg] = [0, 0];
  for (const [grnNo, lines] of receipts) {
    const [before] = await tx.select().from(goodsReceipts).where(eq(goodsReceipts.grnNo, grnNo));
    if (before) continue;
    const r = lines[0]!;
    const supplier = await party(tx, 'supplier', r, 'SUPPLIER');
    if (!supplier) continue;
    const poLines: Array<string | null> = [];
    for (const l of lines) poLines.push(await orderLineFor(tx, l, supplier.id));
    if (poLines.includes(null)) continue;
    const input = check(r.at, goodsReceiptSchema, {
      grnNo,
      grnDate: r.day('GRN DATE'),
      supplierId: supplier.id,
      challanNo: r.text('CHALLAN NO'),
      challanDate: r.day('CHALLAN DATE'),
      invoiceNo: r.text('INVOICE NO'),
      note: [...new Set(lines.map((l) => l.text('REMARKS')).filter(Boolean))].join('. '),
      lines: lines.map((l, i) => ({
        poLineId: poLines[i],
        heatNo: l.text('HEAT'),
        qtyNos: l.quantity('NOS'),
        qtyKg: l.quantity('KGS'),
      })),
    });
    if (!input) continue;
    if (input.grnDate > today) problems.push(`${r.at}: the GRN date is in the future`);
    if (input.lines.some((l) => !l.qtyKg)) {
      problems.push(`${r.at}: a weight is missing`);
      continue;
    }
    const { lines: got, ...header } = input;
    const [receipt] = await tx
      .insert(goodsReceipts)
      .values({ ...header, grnNo })
      .returning({ id: goodsReceipts.id });
    const saved = await tx
      .insert(goodsReceiptLines)
      .values(got.map((l, i) => ({ ...l, receiptId: receipt!.id, sequence: i + 1 })))
      .returning({ id: goodsReceiptLines.id });
    await stockFromReceipt(
      tx,
      saved.map((l) => l.id),
    );
    await log(tx, 'goods_receipt.created', 'goods_receipt', receipt!.id, grnNo);
    added += 1;
    kg += got.reduce((n, l) => n + (l.qtyKg ?? 0), 0);
  }
  tally('Goods receipts', added, receipts.size, added ? `, ${kg.toFixed(3)} kg into stock` : '');
}

const boughtItem = (r: Row): Partial<ItemInput> | null => {
  const item = splitItem(r.text('ITEM NAME'));
  if (!item) problems.push(`${r.at}: cannot tell the metal and size from "${r.text('ITEM NAME')}"`);
  return (
    item && {
      ...item,
      type: 'material',
      code: r.text('ITEM CODE'),
      materialKind: MATERIAL_KIND_KEYS.find((k) => MATERIAL_KINDS[k] === r.text('CATEGORY')) ?? 'other',
      hsnCode: r.text('HSN'),
    }
  );
};
const soldPart = (r: Row): Partial<ItemInput> => {
  const name = r.text('Part Name');
  return {
    type: /\bBALL\b/i.test(name) ? 'ball' : /\bSTEM\b/i.test(name) ? 'stem' : 'other',
    code: r.text('Part Code'),
    name,
    metal: r.text('Metal'),
    size: r.text('RM size'),
    rawWeight: r.text('WT Per Pc') as unknown as number,
  };
};

class TrialRun extends Error {}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const folder = args.find((a) => !a.startsWith('--'));
  if (!folder) throw new Error('Give the folder that holds the sheets');
  const [customers, suppliers, bought, sales, purchases, receipts] = await Promise.all(
    ['Customers Detail', 'SUPPLIER', 'Purchase Item Master', 'Sales Order', 'Purchase Order Detail', 'GRN'].map((n) =>
      readSheet(folder, n),
    ),
  );
  await withTransaction(async (tx) => {
    const today = await shopToday(tx);
    await importParties(tx, 'customer', customers!);
    await importParties(tx, 'supplier', suppliers!);
    await importItems(tx, 'Purchase items', bought!, boughtItem);
    await importItems(tx, 'Parts from sales orders', sales!, soldPart);
    await importSalesOrders(tx, sales!, today);
    await importPurchaseOrders(tx, purchases!, today);
    await importReceipts(tx, receipts!, today);
    if (problems.length || !apply) throw new TrialRun();
  }).catch((err: unknown) => {
    if (!(err instanceof TrialRun)) throw err;
  });
  if (problems.length) {
    for (const p of problems) console.error(`[import] ${p}`);
    throw new Error(`${problems.length} problem(s), nothing saved`);
  }
  for (const r of report) console.log(`[import] ${r}`);
  console.log(apply ? '[import] saved' : '[import] trial run, nothing saved. Add --apply to save.');
}

main()
  .catch((err: unknown) => {
    console.error(`[import] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
