import { RENEWAL_REMINDER_DAYS, type SubscriptionStatus } from '../constants/platform.js';

const DAY_MS = 86_400_000;
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Calendar arithmetic on YYYY-MM-DD strings, so no time zone can shift a subscription by a day. */
export const addDays = (day: string, days: number): string => iso(new Date(utc(day).getTime() + days * DAY_MS));

/** 31 January + 1 month is the last day of February, not 3 March. */
export function addMonths(day: string, months: number): string {
  const d = utc(day);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0));
  target.setUTCDate(Math.min(d.getUTCDate(), target.getUTCDate()));
  return iso(target);
}

/** Last day covered by a period of whole months: 26-12-2026 for 12 months runs to 25-12-2027. */
export const periodEnd = (from: string, months: number): string => addDays(addMonths(from, months), -1);

/** Where the next paid period starts: the day after the current one, or today once access has lapsed. */
export function nextPeriodStart(endsOn: string | null, today: string): string {
  return endsOn && endsOn >= today ? addDays(endsOn, 1) : today;
}

export interface SubscriptionState {
  status: SubscriptionStatus;
  /** Last day of the subscription itself. Null = no end date has been set. */
  endsOn: string | null;
  /** Last day the ERP can be used, including the grace days. */
  accessUntil: string | null;
  /** Days from today to `endsOn`; negative once it has passed. */
  daysLeft: number | null;
}

export function subscriptionState(endsOn: string | null, graceDays: number, today: string): SubscriptionState {
  if (!endsOn) return { status: 'open', endsOn: null, accessUntil: null, daysLeft: null };
  const daysLeft = Math.round((utc(endsOn).getTime() - utc(today).getTime()) / DAY_MS);
  const accessUntil = addDays(endsOn, graceDays);
  const status =
    daysLeft > RENEWAL_REMINDER_DAYS ? 'active' : daysLeft >= 0 ? 'ending' : today <= accessUntil ? 'grace' : 'expired';
  return { status, endsOn, accessUntil, daysLeft };
}
