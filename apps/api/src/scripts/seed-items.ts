/**
 * Fills Akshar's Parts & Materials list from the client's own documents. Safe to run again: an item
 * already saved with the same name, metal and size is left alone.
 *
 *   npm run db:seed-items
 *
 * Details a document does not give are left blank, not guessed. The only corrections are "GLNAD" to
 * "GLAND", and "32RP" and "40 rp" to "32 RP" and "40 RP".
 */
import { db, pool } from '../database/db.js';
import { items } from '../database/schema.js';

type Row = typeof items.$inferInsert;

const PARTS: Row[] = [
  // Customer Order Monitoring Register (F/MKT/03)
  {
    type: 'other',
    name: '20 FB/25 RP/25 FB/32 RP 800/150/300 GLAND',
    metal: 'SS410',
    size: 'Ø18XØ12.50X6',
    rawWeight: 0.022,
  },
  { type: 'other', name: '32 FB/40 RP 150/300/800 GLAND', metal: 'CP5800', size: 'Ø25XØ18.50X7', rawWeight: 0.042 },
  // Process Route Cards S-1269 and SR-0261 (F/PRD/04)
  {
    type: 'stem',
    code: '05910003',
    name: '4" FB DOUBLE ANTISTATIC STEM',
    metal: 'SS316',
    size: 'Ø34 X 115',
    rawWeight: 0.969,
    drawingNo: 'FL.XXX.X.M.82.0701.0100.3.0.0.I.04',
    drawingRev: '00',
  },
  { type: 'stem', name: 'GM400-150 MM BV ANTISTATIC STEM', metal: 'SS304', size: 'Ø48.50 X 127.50' },
  // Order Acceptance 1498 (F/MKT/08)
  { type: 'stem', code: '06810049', name: '25 MM DOUBLE ANTISTATIC STEM', metal: 'SS304', size: 'Ø17X52.30' },
  { type: 'stem', code: '06810050', name: '40 MM DOUBLE ANTISTATIC STEM', metal: 'SS304', size: 'Ø21X69.50' },
  // Monthly Rejection Register, Oct-26 (F/QC/07), which gives no sizes
  { type: 'stem', name: 'ACTUATOR STEM-140-57T', metal: 'SS410' },
  { type: 'stem', name: '25 MM ABV ANTISTATIC STEM', metal: 'SS316' },
  { type: 'stem', name: '100 MM ABV ANTISTATIC STEM', metal: 'S31803' },
  { type: 'stem', name: 'ACTUATOR STEM DIRECT-57T', metal: 'SS410' },
  { type: 'other', name: '15/20 MM HAND LEAVER', metal: 'SS316' },
  { type: 'ball', name: '15 MM BV SOLID BALL', metal: 'CF8M' },
  { type: 'ball', name: '1" BV SOLID BALL', metal: 'CF8M' },
  { type: 'ball', name: '1" BV SOLID BALL', metal: 'SS316' },
  { type: 'ball', name: '25 MM BV SOLID BALL', metal: 'SS316' },
];

const bar = (mm: number, metal = 'SS316L', size = `Ø${mm}`): Row => ({
  type: 'material',
  name: `${mm} MM BLACK`,
  metal,
  size,
});
const BOUGHT: Row[] = [
  // PO/26-27/268 (F/PUR/01) and GRN/26-27/469
  { type: 'material', code: 'C28SE065', name: '65 MM Solid Ball [GS7][0967]', metal: 'CF8', size: 'Ø102XØ60X77' },
  { type: 'material', code: 'C29SE065', name: '65 MM Solid Ball [GS7][0967]', metal: 'CF8M', size: 'Ø102XØ60X77' },
  { type: 'material', code: 'C29SA100', name: '100 MM Solid Ball [IS1][1095]', metal: 'CF8M', size: 'Ø152.50XØ98X110' },
  // Purchase Order Monitoring Register (F/PUR/02)
  { type: 'material', name: '25 MM SOLID BALL', metal: 'CF8', size: 'Ø40.5 X Ø23.5 X 30.2' },
  { type: 'material', name: 'DN80 BFV BOTTOM STEM', metal: 'SS410', size: 'Ø15.9 X 54.2' },
  { type: 'material', name: 'HEX 27 X 8 (M18 X 1.5)', metal: 'SS304', size: 'HEX 27 X 8' },
  { type: 'material', name: 'HEX 27 X 8 (M18 X 1.5)', metal: 'MS', size: 'HEX 27 X 8' },
  bar(30, 'SS304'),
  ...[20, 22, 25, 28, 36, 45, 56].map((mm) => bar(mm)),
  {
    ...bar(66, 'SS316L', 'Ø65'),
    note: 'The purchase register says 66 MM in the name and Ø65 in the size. Please check.',
  },
  bar(85),
];

const all = [...PARTS, ...BOUGHT];
db.insert(items)
  .values(all)
  .onConflictDoNothing()
  .returning({ id: items.id })
  .then((added) => console.log(`[items] ${added.length} added, ${all.length - added.length} already there`))
  .catch((err: unknown) => {
    console.error(`[items] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
