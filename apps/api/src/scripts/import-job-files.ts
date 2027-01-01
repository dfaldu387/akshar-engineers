/**
 * Loads the finished jobs R-2140 and R-2971 from the client's own documents: sales order, purchase order,
 * goods receipt note and process route card of each (files received on 29-12-2026).
 *
 *   npm run db:import-jobs               checks everything and saves nothing
 *   npm run db:import-jobs -- --apply    saves it
 *
 * All or nothing. A job whose work order already exists is skipped, so it is safe to run again.
 *
 * Figures are entered as printed. The documents do not give these, so they are assumed:
 *   - the customers' state: Gujarat
 *   - the selling rate: 0, to be filled in on the sales order
 *   - the sales order number: the work order number, as in the client's sales order sheet
 *   - the date of the route card: the order date; the date material was issued: the day cutting started
 */
import { and, eq, sql } from 'drizzle-orm';
import {
  customerSchema,
  financialYear,
  goodsReceiptSchema,
  itemSchema,
  nameRoute,
  purchaseOrderSchema,
  salesOrderSchema,
  supplierSchema,
  type ItemInput,
  type PartyInput,
  type StageType,
} from '@akshar/shared';
import { pool, withTransaction, type Tx } from '../database/db.js';
import {
  dispatches,
  goodsReceiptLines,
  goodsReceipts,
  items,
  materialIssueLines,
  materialIssues,
  parties,
  purchaseOrderLines,
  purchaseOrders,
  salesOrderLines,
  salesOrders,
  stockLots,
  workOrders,
  workOrderStages,
} from '../database/schema.js';
import { stockFromReceipt, syncRouteCard } from '../modules/stock/stock.service.js';
import { logActivity } from '../utils/audit.js';
import { nextNumber } from '../utils/query.js';

const GUJARAT = '24';
const GST_RATE = 18;

/** Machine, cycle seconds, started, received, rejected, minutes, completed, operator, note. */
type Operation = [
  type: StageType,
  machineNo: string | null,
  cycleTimeSec: number | null,
  startedOn: string,
  receivedQty: number,
  rejectedQty: number,
  totalTimeMin: number | null,
  completedOn: string,
  operatorName: string,
  note?: string,
];

interface Job {
  woNo: string;
  customer: string;
  poNo: string;
  orderDate: string;
  deliveryDate: string;
  paymentTerms: string;
  part: {
    type: ItemInput['type'];
    code: string;
    name: string;
    metal: string;
    size: string;
    raw: number;
    finish: number;
  };
  orderQty: number;
  jobQty: number;
  supplier: { name: string; gstin: string; address: string };
  material: { code: string; name: string; metal: string; size: string };
  purchase: {
    poNo: string;
    orderDate: string;
    reference: string;
    deliveryDate: string;
    deliveryPeriod: string;
    qtyKg: number;
    rate: number;
    terms: string;
  };
  receipt: { grnNo: string; grnDate: string; challanNo: string; challanDate: string; heatNo: string; qtyKg: number };
  /** "Issued Material Details" as printed on the route card. */
  issued: { materialDescription: string; batchNo: string | null; heatNo: string; kg: number; nos: number };
  /** What the card says differently from the other documents; kept as a note on the Inspection stage. */
  cardNote: string;
  route: Operation[];
}

const JOBS: Job[] = [
  {
    woNo: 'R-2140',
    customer: 'T6',
    poNo: '00066',
    orderDate: '2026-09-18',
    deliveryDate: '2026-10-15',
    paymentTerms: 'Within 30 Days',
    part: {
      type: 'ball',
      code: '23920006',
      name: '1" FB #150 SOLID BALL',
      metal: 'SS316',
      size: 'Ø46 X Ø25 X 37.70',
      raw: 0.596,
      finish: 0.231,
    },
    orderQty: 200,
    jobQty: 210,
    supplier: {
      name: 'Mangalam Worldwide Limited',
      gstin: '24AABCT3020F1Z0',
      address: 'Kapadvanj South Side, Survey No.1025/3,\nModasa Road, Kapadvanj, Kheda\nKheda - 387620',
    },
    material: { code: 'R04BA048', name: 'Ø48 MM BLACK BAR', metal: 'SS316L', size: 'Ø48' },
    purchase: {
      poNo: 'PO/26-27/154',
      orderDate: '2026-10-22',
      reference: 'Mr. Jatin Shah',
      deliveryDate: '2026-11-07',
      deliveryPeriod: 'Within 2 Weeks',
      qtyKg: 1000,
      rate: 285,
      terms: 'Notes: Before dispatch, following reports to be emailed for our review thereafter to dispatch.',
    },
    receipt: {
      grnNo: 'GRN/26-27/141',
      grnDate: '2026-10-28',
      challanNo: 'MWL-U2/2627/0306',
      challanDate: '2026-06-20',
      heatNo: '26SL0194',
      qtyKg: 1020,
    },
    issued: { materialDescription: 'SS316L-Ø48 BL [MWL]', batchNo: 'G14M', heatNo: '26SL0194', kg: 129.66, nos: 210 },
    cardNote: 'Marking: ae-26SL0194 SS316. Approved by QC: Faiz Shaikh. The card prints the PO date as 24-03-2025.',
    route: [
      ['cutting', 'BS1', 30, '2026-11-02', 210, 0, 120, '2026-11-02', 'NANKU', 'Card shows 129.66 kg received'],
      ['turning', 'T-24', 160, '2026-11-06', 210, 0, 627, '2026-11-07', 'SAGAR'],
      ['turning', 'T-23', 82, '2026-11-16', 210, 0, 318, '2026-11-16', 'CHITRANJAN'],
      ['milling', 'BS3', 80, '2026-11-19', 210, 0, 420, '2026-11-19', 'RAJIV'],
      ['inspection', null, null, '2026-11-27', 210, 0, null, '2026-11-27', 'HAPIN'],
      ['dispatch', null, null, '2026-11-30', 210, 0, null, '2026-11-30', 'SATISBHAI'],
    ],
  },
  {
    woNo: 'R-2971',
    customer: 'R2',
    poNo: 'BP0F0058',
    orderDate: '2026-10-30',
    deliveryDate: '2026-12-12',
    paymentTerms: 'Within 45 Days',
    part: {
      type: 'other',
      code: '07710013',
      name: '65/80 MM #150 1PFE/2PFE PIN',
      metal: 'SS304',
      size: 'Ø24.80 X 82',
      raw: 0.333,
      finish: 0.173,
    },
    orderQty: 200,
    jobQty: 203,
    supplier: {
      name: 'M P Steel (India) Limited',
      gstin: '24AAACR9219H1ZE',
      address: 'Survey No.900, Near Ashram Chokdi,\nVillage,Ranasan,Tal: Vijapur Dist: Mehsana\nVijapur - 382870',
    },
    material: { code: 'R01BA025', name: 'Ø25 MM BLACK BAR', metal: 'SS304', size: 'Ø25' },
    purchase: {
      poNo: 'PO/26-27/8',
      orderDate: '2026-10-25',
      reference: 'Mr. Champalal',
      deliveryDate: '2026-11-15',
      deliveryPeriod: 'Within 3 Weeks',
      qtyKg: 100,
      rate: 185,
      terms: [
        '1. Length - Std. (3-4 Mtr.)-With Straightning',
        '2. Both Ends Cut & Chamfer Will Properly.',
        '3. Line mark & crack not accepted.',
        '4. Colour Code - Red Colour',
        '5. TC Required ASTM A479/A276/A182',
        '6. All Document Required Hard Copy with Material and Soft Copy by Mail.',
        '7. Tolerance = +0.300 MM',
      ].join('\n'),
    },
    receipt: {
      grnNo: 'GRN/26-27/173',
      grnDate: '2026-11-18',
      challanNo: '26-27/S0671',
      challanDate: '2026-11-18',
      heatNo: '260967',
      qtyKg: 150,
    },
    issued: { materialDescription: 'SS304-Ø25 MM BL [MPS]', batchNo: null, heatNo: '260986', kg: 129.66, nos: 210 },
    cardNote:
      'Marking: ae-260968 SS304. Approved by QC: Faiz Shaikh. The card prints the part name as 1PPE/2PPE and heat 260986; the goods receipt has heat 260967.',
    route: [
      [
        'cutting',
        'B2',
        17,
        '2026-11-22',
        203,
        0,
        75,
        '2026-11-22',
        'NANKU',
        'Card shows 66.069 kg received, 0.6 kg rejected',
      ],
      ['turning', 'T-10', 79, '2026-11-30', 203, 0, 318, '2026-11-30', 'AKASH'],
      ['turning', 'T-5', 66, '2026-11-30', 203, 1, 258, '2026-11-30', 'MAHESH'],
      ['turning', 'T-13', 36, '2026-12-01', 202, 0, 129, '2026-12-01', 'SUMAN'],
      ['milling', 'M2', 80, '2026-12-05', 202, 0, 309, '2026-12-06', 'ARCHANA'],
      ['milling', 'M5', 40, '2026-12-20', 202, 0, 198, '2026-12-20', 'RAHUL'],
      ['inspection', null, null, '2026-11-27', 202, 0, null, '2026-11-27', 'HAPIN'],
      ['dispatch', null, null, '2026-11-27', 202, 0, null, '2026-11-27', 'SATISBHAI'],
    ],
  },
];

const log = (tx: Tx, entityType: string, entityId: string, ref: string) =>
  logActivity(tx, {
    action: `${entityType}.created`,
    entityType,
    entityId,
    metadata: { ref, woNo: ref, note: 'Imported from the job files' },
  });

async function party(tx: Tx, kind: 'customer' | 'supplier', input: PartyInput) {
  const find = () =>
    tx
      .select()
      .from(parties)
      .where(and(eq(parties.kind, kind), sql`lower(${parties.name}) = lower(${input.name})`));
  const [known] = await find();
  if (known) return known;
  const [row] = await tx
    .insert(parties)
    .values({ ...input, kind })
    .returning();
  await log(tx, kind, row!.id, input.name);
  return row!;
}

async function item(tx: Tx, input: ItemInput): Promise<void> {
  const [row] = await tx.insert(items).values(input).onConflictDoNothing().returning({ id: items.id });
  if (row) await log(tx, 'item', row.id, input.name);
}

async function importJob(tx: Tx, job: Job): Promise<boolean> {
  const [before] = await tx.select({ id: workOrders.id }).from(workOrders).where(eq(workOrders.woNo, job.woNo));
  if (before) return false;
  const { part, material, purchase, receipt, issued } = job;

  await item(
    tx,
    itemSchema.parse({ ...part, rawWeight: part.raw, finishWeight: part.finish, drawingRev: '00' }) as ItemInput,
  );
  await item(
    tx,
    itemSchema.parse({ ...material, type: 'material', materialKind: 'bar', hsnCode: '722220' }) as ItemInput,
  );

  // Sales order
  const customer = await party(
    tx,
    'customer',
    customerSchema.parse({ name: job.customer, code: job.customer, stateCode: GUJARAT }),
  );
  const { lines: sold, ...order } = salesOrderSchema.parse({
    orderNo: job.woNo,
    orderDate: job.orderDate,
    customerId: customer.id,
    poNo: job.poNo,
    poDate: job.orderDate,
    gstRate: GST_RATE,
    paymentTerms: job.paymentTerms,
    remarks: 'General Terms and conditions applied',
    lines: [
      {
        partCode: part.code,
        partName: part.name,
        size: part.size,
        metal: part.metal,
        qty: job.orderQty,
        rate: 0,
        deliveryDate: job.deliveryDate,
      },
    ],
  });
  const [so] = await tx
    .insert(salesOrders)
    .values({ ...order, orderNo: job.woNo, stateCode: customer.stateCode })
    .returning({ id: salesOrders.id });
  const { id: _soLine, ...soldLine } = sold[0]!;
  const [soLine] = await tx
    .insert(salesOrderLines)
    .values({ ...soldLine, orderId: so!.id, sequence: 1 })
    .returning({ id: salesOrderLines.id });
  await log(tx, 'sales_order', so!.id, job.woNo);

  // Purchase order
  const supplier = await party(tx, 'supplier', supplierSchema.parse({ ...job.supplier, stateCode: GUJARAT }));
  const { lines: bought, ...po } = purchaseOrderSchema.parse({
    poNo: purchase.poNo,
    orderDate: purchase.orderDate,
    supplierId: supplier.id,
    orderMode: 'po',
    reference: purchase.reference,
    transport: 'Local',
    paymentTerms: '30 Days',
    deliveryPeriod: purchase.deliveryPeriod,
    terms: purchase.terms,
    gstRate: GST_RATE,
    lines: [
      {
        itemCode: material.code,
        description: material.name,
        size: material.size,
        metal: material.metal,
        hsnCode: '722220',
        woNo: job.woNo,
        deliveryDate: purchase.deliveryDate,
        qtyKg: purchase.qtyKg,
        rateBasis: 'kg',
        rate: purchase.rate,
      },
    ],
  });
  const [poRow] = await tx
    .insert(purchaseOrders)
    .values({ ...po, poNo: purchase.poNo, stateCode: supplier.stateCode })
    .returning({ id: purchaseOrders.id });
  const { id: _poLine, ...boughtLine } = bought[0]!;
  const [poLine] = await tx
    .insert(purchaseOrderLines)
    .values({ ...boughtLine, orderId: poRow!.id, sequence: 1 })
    .returning({ id: purchaseOrderLines.id });
  await log(tx, 'purchase_order', poRow!.id, purchase.poNo);

  // Goods receipt, which puts the bar in stock
  const { lines: got, ...grn } = goodsReceiptSchema.parse({
    grnNo: receipt.grnNo,
    grnDate: receipt.grnDate,
    supplierId: supplier.id,
    challanNo: receipt.challanNo,
    challanDate: receipt.challanDate,
    lines: [{ poLineId: poLine!.id, heatNo: receipt.heatNo, qtyKg: receipt.qtyKg }],
  });
  const [grnRow] = await tx
    .insert(goodsReceipts)
    .values({ ...grn, grnNo: receipt.grnNo })
    .returning({ id: goodsReceipts.id });
  const [grnLine] = await tx
    .insert(goodsReceiptLines)
    .values({ ...got[0]!, receiptId: grnRow!.id, sequence: 1 })
    .returning({ id: goodsReceiptLines.id });
  await stockFromReceipt(tx, [grnLine!.id]);
  await log(tx, 'goods_receipt', grnRow!.id, receipt.grnNo);

  // Route card
  const [wo] = await tx
    .insert(workOrders)
    .values({
      woNo: job.woNo,
      category: part.type,
      salesOrderLineId: soLine!.id,
      customerCode: job.customer,
      poNo: job.poNo,
      poDate: job.orderDate,
      cardDate: job.orderDate,
      deliveryDate: job.deliveryDate,
      partCode: part.code,
      partName: part.name,
      drawingRev: '00',
      rmSize: part.size,
      metal: part.metal,
      rawWeight: part.raw,
      finishWeight: part.finish,
      orderQty: job.orderQty,
      jobQty: job.jobQty,
    })
    .returning({ id: workOrders.id });
  const names = nameRoute(job.route.map(([type]) => type));
  await tx.insert(workOrderStages).values(
    job.route.map(
      ([, machineNo, cycleTimeSec, startedOn, receivedQty, rejectedQty, min, completedOn, who, note], i) => ({
        ...names[i]!,
        workOrderId: wo!.id,
        sequence: i + 1,
        status: 'done',
        machineNo,
        cycleTimeSec,
        startedOn,
        receivedQty,
        rejectedQty,
        totalTimeMin: min,
        completedOn,
        operatorName: who,
        note: note ?? (names[i]!.type === 'inspection' ? job.cardNote : undefined),
      }),
    ),
  );
  await log(tx, 'work_order', wo!.id, job.woNo);

  // Material given to the job
  const issuedOn = job.route[0]![3];
  const issueNo = await nextNumber(tx, 'material_issues', `MI/${financialYear(issuedOn)}/`);
  const [lot] = await tx.select().from(stockLots).where(eq(stockLots.receiptLineId, grnLine!.id));
  const [issue] = await tx
    .insert(materialIssues)
    .values({ issueNo, kind: 'issue', issuedOn, workOrderId: wo!.id, note: 'From the process route card' })
    .returning({ id: materialIssues.id });
  await tx
    .insert(materialIssueLines)
    .values({ issueId: issue!.id, sequence: 1, lotId: lot!.id, qtyKg: issued.kg, qtyNos: issued.nos });
  await log(tx, 'material_issue', issue!.id, issueNo);
  await syncRouteCard(wo!.id, tx);
  const { materialDescription, batchNo, heatNo } = issued;
  await tx.update(workOrders).set({ materialDescription, batchNo, heatNo }).where(eq(workOrders.id, wo!.id));

  // Dispatch against the sales order
  const last = job.route.at(-1)!;
  await tx
    .insert(dispatches)
    .values({ lineId: soLine!.id, workOrderId: wo!.id, dispatchedOn: last[7], qty: last[4] - last[5] });
  return true;
}

class TrialRun extends Error {}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const done: string[] = [];
  await withTransaction(async (tx) => {
    for (const job of JOBS) {
      const added = await importJob(tx, job);
      done.push(
        added
          ? `${job.woNo}: sales order, ${job.purchase.poNo}, ${job.receipt.grnNo}, route card, material issue and dispatch added`
          : `${job.woNo}: already exists, skipped`,
      );
    }
    if (!apply) throw new TrialRun();
  }).catch((err: unknown) => {
    if (!(err instanceof TrialRun)) throw err;
  });
  for (const line of done) console.log(`[jobs] ${line}`);
  console.log(apply ? '[jobs] saved' : '[jobs] trial run, nothing saved. Add --apply to save.');
}

main()
  .catch((err: unknown) => {
    const cause = err instanceof Error && err.cause instanceof Error ? `: ${err.cause.message}` : '';
    console.error(`[jobs] ${err instanceof Error ? err.message : String(err)}${cause}. Nothing saved`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
