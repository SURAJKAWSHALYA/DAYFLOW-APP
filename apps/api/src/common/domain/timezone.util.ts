import { DEFAULT_TIMEZONE } from '@dayflow/shared';

/**
 * Formats a UTC Date into YYYY-MM-DD in the specified IANA timezone.
 */
export function toLocalDateString(date: Date, timezone: string = DEFAULT_TIMEZONE): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/**
 * Returns the local HH:mm string (24-hour) for a UTC Date in the given timezone.
 */
export function toLocalTimeString(date: Date, timezone: string = DEFAULT_TIMEZONE): string {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return formatter.format(date);
}

/**
 * Returns the UTC start and end instants for a given YYYY-MM-DD local date in the specified timezone.
 * Uses offset probing to remain accurate across all IANA timezones.
 */
export function getLocalDayBoundsUtc(
  localDateStr: string,
  timezone: string = DEFAULT_TIMEZONE,
): { startUtc: Date; endUtc: Date } {
  const [year, month, day] = localDateStr.split('-').map(Number);
  const midnightGuessUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  const offsetMs = getTimezoneOffsetMs(midnightGuessUtc, timezone);
  const startUtc = new Date(midnightGuessUtc.getTime() - offsetMs);
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000 - 1);
  return { startUtc, endUtc };
}

/**
 * Converts a local YYYY-MM-DD and HH:mm into a UTC Date.
 */
export function localDateTimeToUtc(
  localDateStr: string,
  localTimeStr: string,
  timezone: string = DEFAULT_TIMEZONE,
): Date {
  const [year, month, day] = localDateStr.split('-').map(Number);
  const [hour, minute] = localTimeStr.split(':').map(Number);
  const guessUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  const offsetMs = getTimezoneOffsetMs(guessUtc, timezone);
  return new Date(guessUtc.getTime() - offsetMs);
}

/**
 * Computes timezone offset in milliseconds (local - UTC) at a given instant.
 */
export function getTimezoneOffsetMs(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second, 0);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Adds N calendar days to a YYYY-MM-DD string without timezone drift.
 */
export function addDaysToDateString(localDateStr: string, days: number): string {
  const [year, month, day] = localDateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return d.toISOString().slice(0, 10);
}

/**
 * Checks whether a local HH:mm time falls within quiet hours [start, end).
 * Supports overnight ranges (e.g., 22:00 to 07:00).
 */
export function isWithinQuietHours(
  localTimeHHmm: string,
  quietStart?: string | null,
  quietEnd?: string | null,
): boolean {
  if (!quietStart || !quietEnd) return false;
  if (quietStart === quietEnd) return false;
  if (quietStart < quietEnd) {
    return localTimeHHmm >= quietStart && localTimeHHmm < quietEnd;
  }
  // Overnight quiet hours (e.g., 22:00 -> 07:00)
  return localTimeHHmm >= quietStart || localTimeHHmm < quietEnd;
}
