/** Every time in the system is Indian time, whatever the clock of the computer is set to. */
const SHOP_ZONE = 'Asia/Kolkata';
export const shopFormat = (options: Intl.DateTimeFormatOptions, locale = 'en-IN') =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: SHOP_ZONE });
const dateFormatter = shopFormat({ dateStyle: 'medium' });
const dateTimeFormatter = shopFormat({ dateStyle: 'medium', timeStyle: 'short' });
const dayFormatter = shopFormat({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA');
const clockFormatter = shopFormat({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 'en-GB');
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function formatDate(iso: string | null | undefined): string {
  return iso ? dateFormatter.format(new Date(iso)) : '—';
}

/** Formats a YYYY-MM-DD calendar date as DD-MM-YYYY, the way the shop writes it, with no time zone shift. */
export function formatDay(day: string | null | undefined): string {
  return day ? day.split('-').reverse().join('-') : '—';
}

/** The shop's calendar date (IST) of a moment, as YYYY-MM-DD. */
export const shopDay = (at: Date): string => dayFormatter.format(at);

/** Today's date at the shop as YYYY-MM-DD, for date inputs. */
export const shopToday = (): string => shopDay(new Date());

/** The shop's clock now, as HH:MM. */
export const shopClock = (): string => clockFormatter.format(new Date());

/** The moment meant by a date and a time (HH:MM) at the shop. India has no daylight saving time. */
export const shopMoment = (day: string, time: string): Date => new Date(`${day}T${time}:00+05:30`);

/** Whole days from one YYYY-MM-DD to another. */
export const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export const addDays = (day: string, n: number): string =>
  new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTimeFormatter.format(new Date(iso)) : '—';
}

/** "3 minutes ago" style text for recent activity; falls back to a date for older items. */
export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return relative.format(diffSec, 'second');
  if (abs < 3600) return relative.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(diffSec / 3600), 'hour');
  if (abs < 86400 * 30) return relative.format(Math.round(diffSec / 86400), 'day');
  return dateFormatter.format(new Date(iso));
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-IN').format(n);
}

const moneyFormatter = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Rupees in Indian grouping, e.g. 1,07,050.00. */
export function formatMoney(n: number): string {
  return moneyFormatter.format(n);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0]!.charAt(0) + (parts.length > 1 ? parts[parts.length - 1]!.charAt(0) : '')).toUpperCase();
}
