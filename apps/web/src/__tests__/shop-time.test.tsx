import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, dayAndTime, dayLabel } from '../features/chat/chat-parts';
import { addDays, formatDate, formatDateTime, shopClock, shopMoment, shopToday } from '../lib/format';

/** A computer far from India, at a moment when it is already the next day at the shop. */
describe('Indian time on a computer set to another zone', () => {
  beforeEach(() => {
    vi.stubEnv('TZ', 'America/New_York');
    vi.useFakeTimers({ now: new Date('2026-12-30T19:00:00Z') });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('shows dates and times as they are at the shop', () => {
    expect(new Date().getHours()).toBe(14);
    expect([shopToday(), shopClock()]).toEqual(['2026-12-31', '00:30']);
    expect(formatDate('2026-12-30T19:00:00Z')).toBe('31 Dec 2026');
    expect(formatDateTime('2026-12-30T08:10:00Z')).toMatch(/^30 Dec 2026, 1:40\s?pm$/i);
    expect(clock('2026-12-30T08:10:00Z')).toMatch(/^1:40\s?pm$/i);
  });

  it('starts a new chat day at midnight in India', () => {
    expect(dayLabel('2026-12-30T18:31:00Z')).toBe('Today');
    expect(dayLabel('2026-12-30T18:29:00Z')).toBe('Yesterday');
    expect(dayAndTime('2027-01-01T03:30:00Z')).toMatch(/^Tomorrow, 9:00/);
  });

  it('takes a chosen time as Indian time', () => {
    expect(shopMoment('2027-01-01', '09:00').toISOString()).toBe('2027-01-01T03:30:00.000Z');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
