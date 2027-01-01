/**
 * Loads sales, purchase and production records for a demonstration. Safe to run again: whatever
 * already exists is left alone.
 *
 *   npm run db:seed-demo          work orders (run this first; the production log refers to them)
 *   npm run db:seed-demo-orders   everything below
 *
 * Transcribed from the client's own documents: sales order 1498, PO/26-27/268 and GRN/26-27/469.
 * PO/26-27/203 is rebuilt from that GRN, so its ordered quantities equal what was received.
 * The opening stock, its material issue, the production log and machine plan are invented and only refer to DEMO- work orders, so
 * `npm run db:seed-demo -- --remove` deletes them together with those work orders.
 */
import { eq, inArray } from 'drizzle-orm';
import type { MachineProcess } from '@akshar/shared';
import { db, pool, withTransaction } from '../database/db.js';
import { stockFromReceipt, syncRouteCard } from '../modules/stock/stock.service.js';
import {
  goodsReceiptLines,
  goodsReceipts,
  machinePlans,
  machines,
  materialIssueLines,
  materialIssues,
  parties,
  productionLogs,
  purchaseOrderLines,
  purchaseOrders,
  salesOrderLines,
  salesOrders,
  stockLots,
  workOrders,
} from '../database/schema.js';

const day = (offset: number) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

type PartyInsert = typeof parties.$inferInsert;
async function party(values: PartyInsert): Promise<string> {
  await db.insert(parties).values(values).onConflictDoNothing();
  const rows = await db.select().from(parties).where(eq(parties.name, values.name));
  const found = rows.find((p) => p.kind === values.kind);
  if (!found) throw new Error(`${values.name} could not be added: its code is used by another ${values.kind}`);
  return found.id;
}

async function salesOrder(): Promise<void> {
  const customerId = await party({
    kind: 'customer',
    code: 'P1',
    name: 'Pneucon Automation Pvt. Ltd.',
    gstin: '27AADCV7316G1Z9',
    stateCode: '27',
    address: 'Plot No.-1/235 B, Off. Blossom High School,\nKolshet Balkum Road, Thane (West) - 400607',
  });
  await withTransaction(async (tx) => {
    const [order] = await tx
      .insert(salesOrders)
      .values({ orderNo: '1498', orderDate: '2026-12-22', customerId, gstRate: 18, stateCode: '27' })
      .onConflictDoNothing()
      .returning({ id: salesOrders.id });
    if (!order) return console.log('[demo] sales order 1498: already exists, skipped');
    const line = { orderId: order.id, metal: 'SS304', qty: 100 };
    await tx.insert(salesOrderLines).values([
      {
        ...line,
        sequence: 1,
        partCode: '06810049',
        partName: '25 MM DOUBLE ANTISTATIC STEM',
        size: 'Ø17X52.30',
        rate: 56,
      },
      {
        ...line,
        sequence: 2,
        partCode: '06810050',
        partName: '40 MM DOUBLE ANTISTATIC STEM',
        size: 'Ø21X69.50',
        rate: 77,
      },
    ]);
    console.log('[demo] sales order 1498 added');
  });
}

const BALL_65 = { itemCode: 'C28SE065', description: '65 MM Solid Ball [GS7][0967]', size: 'Ø102XØ60X77' };
const BATCHES: Array<[line: 0 | 1, batch: string, kg: number, nos: number]> = [
  [0, 'BK-114', 159.936, 68],
  [0, 'BK-115', 37.632, 16],
  [1, 'BK-110', 146.982, 22],
  [1, 'BK-111', 160.344, 24],
  [1, 'BK-112', 173.706, 26],
  [1, 'BK-113', 146.982, 22],
];

async function purchases(): Promise<void> {
  const supplierId = await party({
    kind: 'supplier',
    name: 'Prozen Technocast Private Limited',
    gstin: '24AAOCP2031K1ZF',
    stateCode: '24',
    address: 'Survey No.224/P, Opp. PGVCL, 66 KV Sub Station,\nB/H. Sitlamataji Temple, Shapar (Veraval) - 360024',
  });
  const header = { supplierId, stateCode: '24', gstRate: 18 };
  await withTransaction(async (tx) => {
    const [po] = await tx
      .insert(purchaseOrders)
      .values({
        ...header,
        poNo: 'PO/26-27/268',
        orderDate: '2026-11-28',
        transport: 'LOCAL',
        paymentTerms: '90 Days',
        deliveryPeriod: 'Within 3 Weeks',
      })
      .onConflictDoNothing()
      .returning({ id: purchaseOrders.id });
    if (!po) return console.log('[demo] PO/26-27/268: already exists, skipped');
    await tx.insert(purchaseOrderLines).values({
      ...BALL_65,
      orderId: po.id,
      sequence: 1,
      metal: 'CF8',
      hsnCode: '73251000',
      woNo: 'R-3347',
      deliveryDate: '2026-12-28',
      qtyNos: 100,
      qtyKg: 224,
      rateBasis: 'kg',
      rate: 405,
    });
    console.log('[demo] PO/26-27/268 added');
  });
  await withTransaction(async (tx) => {
    const [po] = await tx
      .insert(purchaseOrders)
      .values({ ...header, poNo: 'PO/26-27/203', orderDate: '2026-10-05' })
      .onConflictDoNothing()
      .returning({ id: purchaseOrders.id });
    if (!po) return console.log('[demo] PO/26-27/203: already exists, skipped');
    const total = (line: number, at: 2 | 3) =>
      Number(BATCHES.reduce((n, b) => (b[0] === line ? n + b[at] : n), 0).toFixed(3));
    const common = { orderId: po.id, metal: 'CF8M', rateBasis: 'kg' as const, rate: 580 };
    const lines = await tx
      .insert(purchaseOrderLines)
      .values([
        { ...common, ...BALL_65, itemCode: 'C29SE065', sequence: 1, qtyKg: total(0, 2), qtyNos: total(0, 3) },
        {
          ...common,
          sequence: 2,
          itemCode: 'C29SA100',
          description: '100 MM Solid Ball [IS1][1095]',
          size: 'Ø152.50XØ98X110',
          qtyKg: total(1, 2),
          qtyNos: total(1, 3),
        },
      ])
      .returning({ id: purchaseOrderLines.id });
    const [grn] = await tx
      .insert(goodsReceipts)
      .values({
        grnNo: 'GRN/26-27/469',
        grnDate: '2026-11-30',
        supplierId,
        challanNo: 'PT00474',
        challanDate: '2026-11-30',
      })
      .returning({ id: goodsReceipts.id });
    const received = await tx
      .insert(goodsReceiptLines)
      .values(
        BATCHES.map(([line, batchNo, qtyKg, qtyNos], i) => ({
          receiptId: grn!.id,
          sequence: i + 1,
          poLineId: lines[line]!.id,
          batchNo,
          qtyKg,
          qtyNos,
        })),
      )
      .returning({ id: goodsReceiptLines.id });
    await stockFromReceipt(
      tx,
      received.map((l) => l.id),
    );
    console.log('[demo] PO/26-27/203 and GRN/26-27/469 added');
  });
}

const MACHINES: Array<[string, MachineProcess]> = [
  ['BS1', 'cutting'],
  ['T-2', 'turning'],
  ['T-11', 'turning'],
  ['T-17', 'turning'],
  ['M-3', 'milling'],
];
/** Work order, machine, operator, setup, cycle seconds, day offset, start, end, made, rejected, setting, downtime, reason. */
type LogRow = [string, string, string, string, number, number, string, string, number, number, number, number, string?];
const LOGS: LogRow[] = [
  ['DEMO-01', 'T-2', 'VIKASH', '2', 90, -1, '08:00', '20:00', 392, 4, 45, 60, 'Insert change'],
  ['DEMO-01', 'T-2', 'PAYAL', '2', 90, -1, '20:00', '08:00', 451, 2, 0, 20, 'Coolant top-up'],
  ['DEMO-10', 'M-3', 'NANDAN', '1', 110, -1, '08:00', '20:00', 228, 6, 60, 150, 'Power cut'],
  ['DEMO-02', 'T-11', 'RAKESH', '1', 120, -1, '08:00', '16:00', 98, 1, 90, 0],
  ['DEMO-07', 'BS1', 'NANKU', '1', 65, -1, '08:00', '14:00', 290, 0, 15, 0],
  ['DEMO-10', 'M-3', 'NANDAN', '1', 110, 0, '08:00', '12:00', 121, 1, 0, 0],
];
const PLANS: Array<
  [wo: string, machine: string, setup: string, qty: number, cycle: number, start: string, setting: number]
> = [
  ['DEMO-01', 'T-2', '3', 400, 90, `${day(0)}T14:00`, 45],
  ['DEMO-02', 'T-2', '2', 100, 120, `${day(0)}T22:00`, 60],
  ['DEMO-04', 'T-11', '2', 24, 600, `${day(1)}T08:00`, 90],
  ['DEMO-06', 'T-17', '2', 104, 240, `${day(1)}T08:00`, 60],
  ['DEMO-10', 'M-3', '2', 540, 110, `${day(0)}T13:00`, 40],
];

async function production(): Promise<void> {
  await db
    .insert(machines)
    .values(MACHINES.map(([code, process]) => ({ code, process })))
    .onConflictDoNothing();
  const machineId = new Map((await db.select().from(machines)).map((m) => [m.code, m.id]));
  const names = [...new Set([...LOGS, ...PLANS].map((r) => r[0]))];
  const jobs = await db.select().from(workOrders).where(inArray(workOrders.woNo, names));
  const workOrderId = new Map(jobs.map((w) => [w.woNo, w.id]));
  if (jobs.length < names.length) {
    console.log('[demo] production log and plan skipped: run "npm run db:seed-demo" first');
    return;
  }
  const [used] = await db
    .select({ id: productionLogs.id })
    .from(productionLogs)
    .where(inArray(productionLogs.workOrderId, [...workOrderId.values()]))
    .limit(1);
  if (used) return console.log('[demo] production log: already exists, skipped');
  await withTransaction(async (tx) => {
    await tx.insert(productionLogs).values(
      LOGS.map(
        ([
          wo,
          m,
          operatorName,
          setup,
          cycleTimeSec,
          at,
          startTime,
          endTime,
          actualQty,
          rejectedQty,
          settingMin,
          downtimeMin,
          reason,
        ]) => ({
          logDate: day(at),
          machineId: machineId.get(m)!,
          workOrderId: workOrderId.get(wo)!,
          operatorName,
          setup,
          cycleTimeSec,
          startTime,
          endTime,
          actualQty,
          rejectedQty,
          settingMin,
          downtimeMin,
          downtimeReason: reason ?? null,
          remark: 'Sample data',
        }),
      ),
    );
    await tx.insert(machinePlans).values(
      PLANS.map(([wo, m, setup, qty, cycleTimeSec, startAt, settingMin]) => ({
        machineId: machineId.get(m)!,
        workOrderId: workOrderId.get(wo)!,
        setup,
        qty,
        cycleTimeSec,
        startAt,
        settingMin,
        remarks: 'Sample data',
      })),
    );
  });
  console.log('[demo] machines, production log and plan added');
}

/** Bar stock for DEMO-01, part of it issued. */
async function stock(): Promise<void> {
  const [job] = await db.select().from(workOrders).where(eq(workOrders.woNo, 'DEMO-01'));
  if (!job) return console.log('[demo] stock skipped: run "npm run db:seed-demo" first');
  await withTransaction(async (tx) => {
    const [issue] = await tx
      .insert(materialIssues)
      .values({ issueNo: 'DEMO-MI-1', kind: 'issue', issuedOn: day(-8), workOrderId: job.id, note: 'Sample data' })
      .onConflictDoNothing()
      .returning({ id: materialIssues.id });
    if (!issue) return console.log('[demo] stock: already exists, skipped');
    const [lot] = await tx
      .insert(stockLots)
      .values({
        receivedOn: day(-20),
        description: 'Round bar',
        size: 'Ø45',
        metal: 'SS316',
        heatNo: 'DEMO-H1',
        qtyKg: 250,
        rate: 310,
        rateBasis: 'kg',
        note: 'Sample data',
      })
      .returning({ id: stockLots.id });
    await tx
      .insert(materialIssueLines)
      .values({ issueId: issue.id, sequence: 1, lotId: lot!.id, qtyKg: 176, qtyNos: 400 });
    await syncRouteCard(job.id, tx);
    console.log('[demo] opening stock and a material issue added');
  });
}

salesOrder()
  .then(purchases)
  .then(production)
  .then(stock)
  .catch((err: unknown) => {
    console.error(`[demo] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
