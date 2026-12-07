import { describe, expect, it } from 'vitest';
import {
  addDaysToDateStr,
  addMonthsToDateStr,
  formatTimeInZone,
  getWeekStartDateStr,
  isValidIanaTimeZone,
  localDateTimeToUtcIso,
} from '@/lib/date-utils';

describe('Frontend date-utils', () => {
  it('validates IANA timezones accurately', () => {
    expect(isValidIanaTimeZone('America/New_York')).toBe(true);
    expect(isValidIanaTimeZone('Asia/Colombo')).toBe(true);
    expect(isValidIanaTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidIanaTimeZone('')).toBe(false);
  });

  it('performs pure YYYY-MM-DD day and month arithmetic without UTC shift', () => {
    expect(addDaysToDateStr('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDaysToDateStr('2026-03-08', -1)).toBe('2026-03-07');
    expect(addMonthsToDateStr('2026-01-31', 1)).toBe('2026-02-28');
  });

  it('computes week start for both MONDAY and SUNDAY preferences', () => {
    // 2026-12-06 is a Sunday
    expect(getWeekStartDateStr('2026-12-06', 'MONDAY')).toBe('2026-11-30');
    expect(getWeekStartDateStr('2026-12-06', 'SUNDAY')).toBe('2026-12-06');
  });

  it('converts local date/time to UTC ISO accurately across DST transitions', () => {
    expect(localDateTimeToUtcIso('2026-03-08', '21:00', 'America/New_York')).toBe(
      '2026-03-09T01:00:00.000Z',
    );
    expect(localDateTimeToUtcIso('2026-11-01', '21:00', 'America/New_York')).toBe(
      '2026-11-02T02:00:00.000Z',
    );
  });

  it('formats times in 12H and 24H modes', () => {
    const iso = '2026-12-06T14:30:00.000Z';
    const t24 = formatTimeInZone(iso, 'UTC', '24H');
    const t12 = formatTimeInZone(iso, 'UTC', '12H');
    expect(t24).toContain('14:30');
    expect(t12.toUpperCase()).toContain('PM');
  });
});
