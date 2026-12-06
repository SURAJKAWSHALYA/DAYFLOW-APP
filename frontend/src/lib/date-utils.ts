export function detectBrowserTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim().length > 0 ? tz : 'UTC';
  } catch {
    return 'UTC';
  }
}

export function isValidIanaTimeZone(tz: string): boolean {
  if (!tz || !tz.trim()) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

export function toLocalDateStr(
  date: Date = new Date(),
  timezone: string = detectBrowserTimeZone(),
): string {
  const safeTz = isValidIanaTimeZone(timezone) ? timezone : 'UTC';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function addMonthsToDateStr(dateStr: string, months: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const targetMonthIndex = month - 1 + months;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  return new Date(Date.UTC(targetYear, normalizedMonth, clampedDay)).toISOString().slice(0, 10);
}

export function getWeekStartDateStr(
  dateStr: string,
  weekStartsOn: string = 'MONDAY',
): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const offset = weekStartsOn === 'SUNDAY' ? -dow : dow === 0 ? -6 : 1 - dow;
  return addDaysToDateStr(dateStr, offset);
}

function getTimezoneOffsetMs(date: Date, timezone: string): number {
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

export function localDateTimeToUtcIso(
  localDateStr: string,
  localTimeStr: string,
  timezone: string = detectBrowserTimeZone(),
): string {
  const safeTz = isValidIanaTimeZone(timezone) ? timezone : 'UTC';
  const [year, month, day] = localDateStr.split('-').map(Number);
  const [hour, minute] = localTimeStr.split(':').map(Number);
  const guessUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  const firstOffset = getTimezoneOffsetMs(guessUtc, safeTz);
  const firstPass = new Date(guessUtc.getTime() - firstOffset);
  const secondOffset = getTimezoneOffsetMs(firstPass, safeTz);
  return new Date(guessUtc.getTime() - secondOffset).toISOString();
}

export function formatTimeInZone(
  isoOrDate: string | Date,
  timezone: string = detectBrowserTimeZone(),
  timeFormat: string = '24H',
): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  const safeTz = isValidIanaTimeZone(timezone) ? timezone : 'UTC';
  return new Intl.DateTimeFormat(undefined, {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: timeFormat === '12H',
  }).format(d);
}

export function formatDateInZone(
  isoOrDate: string | Date,
  timezone: string = detectBrowserTimeZone(),
): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  const safeTz = isValidIanaTimeZone(timezone) ? timezone : 'UTC';
  return new Intl.DateTimeFormat(undefined, {
    timeZone: safeTz,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d);
}
