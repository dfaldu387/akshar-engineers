/** Rounds to paise. Goes through a decimal string because 1.005 * 100 is 100.49999… in floating point. */
export function round2(n: number): number {
  return Number(`${Math.round(Number(`${n.toFixed(6)}e2`))}e-2`);
}

export interface OrderTotals {
  subTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  grandTotal: number;
}

/**
 * Tax and grand total as on the company's documents, rounded to the rupee. Within the company's own
 * state (`homeState`) GST is split into CGST + SGST; otherwise it is IGST.
 */
export function orderTotals(amounts: number[], gstRate: number, stateCode: string, homeState: string): OrderTotals {
  const subTotal = round2(amounts.reduce((n, a) => n + round2(a), 0));
  const local = stateCode === homeState;
  const half = local ? round2((subTotal * gstRate) / 200) : 0;
  const igst = local ? 0 : round2((subTotal * gstRate) / 100);
  const exact = round2(subTotal + half * 2 + igst);
  const grandTotal = Math.round(exact);
  return { subTotal, cgst: half, sgst: half, igst, roundOff: round2(grandTotal - exact), grandTotal };
}

/**
 * The other way round, for a price that already includes GST: splits what was received into its taxable
 * value and tax, so that the invoice comes to exactly the amount paid.
 */
export function inclusiveTotals(total: number, gstRate: number, stateCode: string, homeState: string): OrderTotals {
  const subTotal = round2((total * 100) / (100 + gstRate));
  const local = stateCode === homeState;
  const half = local ? round2((subTotal * gstRate) / 200) : 0;
  const igst = local ? 0 : round2((subTotal * gstRate) / 100);
  const roundOff = round2(total - subTotal - half * 2 - igst);
  return { subTotal, cgst: half, sgst: half, igst, roundOff, grandTotal: total };
}

export function lineAmount(l: {
  qtyNos: number | null;
  qtyKg: number | null;
  rateBasis: string;
  rate: number;
}): number {
  return round2(((l.rateBasis === 'kg' ? l.qtyKg : l.qtyNos) ?? 0) * l.rate);
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const SCALES: Array<[number, string]> = [
  [10_000_000, 'Crore'],
  [100_000, 'Lakh'],
  [1000, 'Thousand'],
  [100, 'Hundred'],
];

function words(n: number): string[] {
  for (const [size, name] of SCALES) {
    if (n >= size) return [...words(Math.floor(n / size)), name, ...words(n % size)];
  }
  if (n >= 20) return [TENS[Math.floor(n / 10)]!, ...words(n % 10)];
  return n ? [ONES[n]!] : [];
}

/** Rupees in the Indian system: 107050 → "One Lakh Seven Thousand Fifty Only". Paise are named when there are any. */
export function rupeesInWords(amount: number): string {
  const total = Math.round(round2(amount) * 100);
  const paise = total % 100;
  const rupees = words(Math.floor(total / 100)).join(' ') || 'Zero';
  return `${rupees}${paise ? ` and ${words(paise).join(' ')} Paise` : ''} Only`;
}

/** Indian financial year of a YYYY-MM-DD date, as used in document numbers: "26-27". */
export function financialYear(day: string): string {
  const year = Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 4 ? 1 : 0);
  return `${String(year % 100).padStart(2, '0')}-${String((year + 1) % 100).padStart(2, '0')}`;
}
