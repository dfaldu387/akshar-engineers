/** The machine planning sheet (F/PRD/01) counts 57 working minutes, 3420 seconds, in every hour. */
export const PLAN_SECONDS_PER_HOUR = 3420;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Clock minutes between two HH:MM times. An end at or before the start means the shift ran past midnight. */
export function shiftMinutes(start: string, end: string): number {
  const diff = minutesOf(end) - minutesOf(start);
  return diff > 0 ? diff : diff + 1440;
}

export interface LogFigures {
  totalMin: number;
  /** Pieces the machine should have made in the time left after setting and downtime. */
  targetQty: number;
  efficiency: number | null;
}

export function logFigures(l: {
  startTime: string;
  endTime: string;
  settingMin: number;
  downtimeMin: number;
  cycleTimeSec: number;
  actualQty: number;
}): LogFigures {
  const totalMin = shiftMinutes(l.startTime, l.endTime);
  const running = Math.max(0, totalMin - l.settingMin - l.downtimeMin);
  const targetQty = l.cycleTimeSec > 0 ? Math.floor((running * 60) / l.cycleTimeSec) : 0;
  return { totalMin, targetQty, efficiency: targetQty ? Math.round((l.actualQty / targetQty) * 1000) / 10 : null };
}

export function planMinutes(p: { qty: number; cycleTimeSec: number; settingMin: number; downtimeMin: number }): number {
  return Math.ceil((p.qty * p.cycleTimeSec * 60) / PLAN_SECONDS_PER_HOUR) + p.settingMin + p.downtimeMin;
}

/** Adds minutes to a shop-local "YYYY-MM-DDTHH:MM" without involving any time zone. */
export function addMinutes(local: string, minutes: number): string {
  return new Date(Date.parse(`${local}:00Z`) + minutes * 60_000).toISOString().slice(0, 16);
}
