/**
 * Loads work orders for demonstrating the planning board.
 *
 *   npm run db:seed-demo              add missing demo work orders
 *   npm run db:seed-demo -- --remove  delete the DEMO- work orders
 *
 * S-1269 and SR-0261 are transcribed from the client's own route cards. Everything numbered
 * DEMO-xx is invented, with dates relative to today so the board always shows a realistic mix.
 */
import { and, eq, like, notExists } from 'drizzle-orm';
import { nameRoute, type HoldReason, type StageType } from '@akshar/shared';
import { db, pool } from '../database/db.js';
import { materialIssueLines, stockCounts, stockLots, workOrders, workOrderStages } from '../database/schema.js';

type Header = typeof workOrders.$inferInsert;
type StageInsert = Partial<typeof workOrderStages.$inferInsert>;

const day = (offset: number) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

const MACHINES: Partial<Record<StageType, [string, string, number]>> = {
  cutting: ['BS1', 'NANKU', 65],
  turning: ['T-2', 'VIKASH', 90],
  milling: ['M-3', 'NANDAN', 110],
};

interface Demo {
  no: string;
  customer: string;
  part: string;
  metal: string;
  size: string;
  qty: number;
  due: number;
  route: StageType[];
  /** Day offsets on which each finished stage completed. */
  done: number[];
  /** Day offset on which the current stage started, if it has. */
  started?: number;
  hold?: [HoldReason, string];
  /** Card date offset; needed when nothing is done yet. */
  card: number;
}

const FULL: StageType[] = ['cutting', 'turning', 'turning', 'milling', 'milling', 'inspection', 'dispatch'];
const SHORT: StageType[] = ['cutting', 'turning', 'milling', 'inspection', 'dispatch'];
const OUT: StageType[] = ['cutting', 'turning', 'outsource', 'milling', 'inspection', 'dispatch'];

const DEMOS: Demo[] = [
  {
    no: 'DEMO-01',
    customer: 'C1',
    part: '25 MM BV SOLID BALL',
    metal: 'SS316',
    size: 'Ø40.5',
    qty: 400,
    due: 6,
    card: -9,
    route: FULL,
    done: [-8, -7],
    started: -6,
  },
  {
    no: 'DEMO-02',
    customer: 'C2',
    part: '40 MM DOUBLE ANTISTATIC STEM',
    metal: 'SS304',
    size: 'Ø21 X 69.5',
    qty: 100,
    due: 12,
    card: -4,
    route: FULL,
    done: [-3],
    started: -1,
  },
  {
    no: 'DEMO-03',
    customer: 'C3',
    part: '32 FB / 40 RP GLAND',
    metal: 'SS410',
    size: 'Ø25 X 18.5 X 7',
    qty: 180,
    due: -2,
    card: -26,
    route: OUT,
    done: [-24, -21],
    started: -19,
  },
  {
    no: 'DEMO-04',
    customer: 'C1',
    part: '100 MM ABV ANTISTATIC STEM',
    metal: 'S31803',
    size: 'Ø48 X 160',
    qty: 24,
    due: 15,
    card: -6,
    route: OUT,
    done: [-5, -4],
    started: -3,
  },
  {
    no: 'DEMO-05',
    customer: 'C4',
    part: '15 MM BV SOLID BALL',
    metal: 'CF8M',
    size: 'Ø25',
    qty: 550,
    due: 3,
    card: -12,
    route: SHORT,
    done: [-10, -8, -6],
  },
  {
    no: 'DEMO-06',
    customer: 'C2',
    part: 'STEM ACTUATOR 140-57T',
    metal: 'SS410',
    size: 'Ø57',
    qty: 104,
    due: 9,
    card: -8,
    route: FULL,
    done: [-7, -6, -5],
    started: -4,
    hold: ['machine', 'M-3 spindle under repair'],
  },
  {
    no: 'DEMO-07',
    customer: 'C5',
    part: '80 MM BFV BOTTOM STEM',
    metal: 'SS410',
    size: 'Ø15.9 X 54.2',
    qty: 300,
    due: 20,
    card: -1,
    route: SHORT,
    done: [],
  },
  {
    no: 'DEMO-08',
    customer: 'C3',
    part: '20 MM HAND LEVER',
    metal: 'SS316',
    size: '-',
    qty: 400,
    due: 1,
    card: -11,
    route: SHORT,
    done: [-9, -7, -5, -4],
  },
  {
    no: 'DEMO-09',
    customer: 'C5',
    part: '50 MM BV SOLID BALL',
    metal: 'SS316',
    size: 'Ø76',
    qty: 60,
    due: 5,
    card: -7,
    route: SHORT,
    done: [-6, -4, -1],
    started: 0,
  },
  {
    no: 'DEMO-10',
    customer: 'C4',
    part: '25 MM ABV ANTISTATIC STEM',
    metal: 'SS316',
    size: 'Ø17 X 52.3',
    qty: 540,
    due: 8,
    card: -5,
    route: FULL,
    done: [-4, -3, -2],
    started: -1,
  },
  {
    no: 'DEMO-11',
    customer: 'C1',
    part: 'HEX 27 X 8 (M18 X 1.5)',
    metal: 'SS304',
    size: 'HEX 27',
    qty: 1200,
    due: 25,
    card: -4,
    route: SHORT,
    done: [],
    hold: ['material', 'Waiting for bar stock'],
  },
  {
    no: 'DEMO-12',
    customer: 'C2',
    part: '1" BV SOLID BALL',
    metal: 'SS316',
    size: 'Ø40.5',
    qty: 75,
    due: -3,
    card: -16,
    route: SHORT,
    done: [-14, -11, -8, -6, -5],
  },
];

async function insert(header: Header, route: StageType[], stages: StageInsert[]): Promise<void> {
  await db.transaction(async (tx) => {
    const [wo] = await tx.insert(workOrders).values(header).onConflictDoNothing().returning({ id: workOrders.id });
    if (!wo) {
      console.log(`[demo] ${header.woNo}: already exists, skipped`);
      return;
    }
    await tx
      .insert(workOrderStages)
      .values(nameRoute(route).map((s, i) => ({ workOrderId: wo.id, sequence: i + 1, ...s, ...stages[i] })));
    console.log(`[demo] added ${header.woNo}`);
  });
}

async function clientCards(): Promise<void> {
  const op = (
    machineNo: string,
    cycleTimeSec: number,
    startedOn: string,
    completedOn: string,
    totalTimeMin: number,
    weightAfter: number,
    operatorName: string,
    note?: string,
  ): StageInsert => ({
    status: 'done',
    machineNo,
    cycleTimeSec,
    startedOn,
    completedOn,
    totalTimeMin,
    weightAfter,
    operatorName,
    note,
    receivedQty: 75,
    rejectedQty: 0,
    reportNo: machineNo,
  });
  await insert(
    {
      woNo: 'S-1269',
      customerCode: 'M6 [059]',
      poNo: '212',
      poDate: '2025-03-24',
      cardDate: '2025-03-24',
      deliveryDate: '2025-08-18',
      partCode: '05910003',
      partName: '4" FB DOUBLE ANTISTATIC STEM',
      drawingNo: 'FL.XXX.X.M.82.0701.0100.3.0.0.I.04',
      drawingRev: '00',
      rmSize: 'Ø34 X 115',
      metal: 'SS316',
      rawWeight: 0.969,
      orderQty: 70,
      jobQty: 75,
      materialDescription: 'SS316L-Ø36 BL[JSC]',
      batchNo: 'G40L',
      heatNo: '772',
      issuedKg: 72.725,
      issuedNos: 75,
    },
    ['cutting', 'turning', 'turning', 'turning', 'milling', 'milling', 'inspection', 'dispatch'],
    [
      op('BS1', 65, '2025-07-22', '2025-07-24', 135, 0.969, 'NANKU', 'Card shows 72.725 kg received, 0.8 kg rejected'),
      op('T-2', 75, '2025-07-25', '2025-07-25', 120, 0.935, 'VIKASH'),
      op('T-2', 190, '2025-07-26', '2025-07-27', 275, 0.625, 'VIKASH'),
      op('T-11', 54, '2025-07-31', '2025-07-31', 130, 0.589, 'PAYAL'),
      op('M-3', 121, '2025-08-01', '2025-08-01', 170, 0.55, 'NANDAN'),
      op('M-3', 60, '2025-08-03', '2025-08-03', 100, 0.53, 'NANDAN'),
      { reportNo: 'S-1269' },
    ],
  );
  await insert(
    {
      woNo: 'SR-0261',
      customerCode: 'G1',
      poNo: 'ST-12',
      poDate: '2026-12-08',
      cardDate: '2026-12-25',
      deliveryDate: '2027-12-08',
      partName: 'GM400-150 MM BV ANTISTATIC STEM',
      rmSize: 'Ø48.50 X 127.50',
      metal: 'SS304',
      orderQty: 30,
      jobQty: 30,
      remarks: 'Card has no job quantity yet; order quantity used.',
    },
    [
      'cutting',
      'turning',
      'turning',
      'turning',
      'turning',
      'milling',
      'milling',
      'milling',
      'milling',
      'other',
      'inspection',
      'dispatch',
    ],
    [],
  );
}

async function demoCards(): Promise<void> {
  for (const d of DEMOS) {
    const stages = d.route.map((type, i): StageInsert => {
      const [machineNo, operatorName, cycleTimeSec] = MACHINES[type] ?? [];
      const vendorName = type === 'outsource' ? 'Sample heat-treatment vendor' : undefined;
      if (i < d.done.length) {
        const completed = d.done[i]!;
        const startedOn = day(i === 0 ? completed : Math.max(d.done[i - 1]!, completed - 1));
        return {
          status: 'done',
          machineNo,
          operatorName,
          vendorName,
          cycleTimeSec,
          startedOn,
          completedOn: day(completed),
          receivedQty: d.qty,
          rejectedQty: 0,
          totalTimeMin: cycleTimeSec ? Math.round((cycleTimeSec * d.qty) / 60 / 0.78) : undefined,
        };
      }
      if (i > d.done.length) return {};
      const start =
        d.started === undefined ? {} : { startedOn: day(d.started), machineNo, operatorName, vendorName, cycleTimeSec };
      if (d.hold) return { ...start, status: 'on_hold', holdReason: d.hold[0], holdNote: d.hold[1], heldOn: day(-1) };
      return d.started === undefined ? {} : { ...start, status: 'in_progress' };
    });
    await insert(
      {
        woNo: d.no,
        customerCode: d.customer,
        partName: d.part,
        metal: d.metal,
        rmSize: d.size,
        orderQty: d.qty,
        jobQty: d.qty,
        cardDate: day(d.card),
        poDate: day(d.card - 3),
        deliveryDate: day(d.due),
        remarks: 'Sample data',
      },
      d.route,
      stages,
    );
  }
}

async function main(): Promise<void> {
  if (process.argv.includes('--remove')) {
    const removed = await db.delete(workOrders).where(like(workOrders.woNo, 'DEMO-%')).returning({ id: workOrders.id });
    // Sample bar goes too, unless someone has since issued it to a real job.
    await db
      .delete(stockLots)
      .where(
        and(
          like(stockLots.heatNo, 'DEMO-%'),
          eq(stockLots.note, 'Sample data'),
          notExists(db.select().from(materialIssueLines).where(eq(materialIssueLines.lotId, stockLots.id))),
          notExists(db.select().from(stockCounts).where(eq(stockCounts.lotId, stockLots.id))),
        ),
      );
    console.log(`[demo] removed ${removed.length} DEMO- work orders`);
    return;
  }
  await clientCards();
  await demoCards();
}

main()
  .catch((err: unknown) => {
    console.error(`[demo] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
