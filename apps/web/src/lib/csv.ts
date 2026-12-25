export type CsvValue = string | number | null | undefined;

/**
 * Text starting with one of these would run as a formula when the file is opened in Excel, so it is
 * prefixed with an apostrophe. Real numbers, including negative ones, are left alone.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const toCsv = (rows: CsvValue[][]): string => rows.map((r) => r.map(cell).join(',')).join('\r\n');

/** The byte order mark makes Excel read the file as UTF-8, so symbols such as Ø survive. */
export function downloadCsv(filename: string, rows: CsvValue[][]): void {
  const url = URL.createObjectURL(new Blob(['\uFEFF', toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
