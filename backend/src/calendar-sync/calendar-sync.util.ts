import { BadGatewayException } from '@nestjs/common';
import * as crypto from 'crypto';
import { localDateTimeToUtc } from '../common/domain/timezone.util';
import { isValidIanaTimeZone } from '../common/validators/is-iana-timezone.validator';

export interface DiscoveredExternalCalendar {
  externalCalendarId: string;
  name: string;
  timezone: string;
  isPrimary: boolean;
}

export interface RawExternalCalendarEvent {
  providerEventId: string;
  iCalUid?: string;
  etag?: string;
  title: string;
  description?: string;
  location?: string;
  startAt: Date;
  endAt: Date;
  isAllDay: boolean;
  sourceTimezone: string;
  recurrenceRule?: string;
  recurringSeriesId?: string;
  status: 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED';
  isDeletedRemote: boolean;
  remoteSyncHash?: string;
  lastExternalUpdatedAt?: Date;
}

export interface IncrementalCalendarPullResult {
  events: RawExternalCalendarEvent[];
  deletedEventIds: string[];
  nextCursor: string | null;
  resetCursorRequired?: boolean;
}

const WINDOWS_TO_IANA: Record<string, string> = {
  UTC: 'UTC',
  'Sri Lanka Standard Time': 'Asia/Colombo',
  'India Standard Time': 'Asia/Kolkata',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
  'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'Singapore Standard Time': 'Asia/Singapore',
  'AUS Eastern Standard Time': 'Australia/Sydney',
};

export function normalizeExternalTimezone(rawTz?: string | null, fallbackTz = 'UTC'): string {
  const candidate = rawTz?.trim();
  if (!candidate) return isValidIanaTimeZone(fallbackTz) ? fallbackTz : 'UTC';
  if (isValidIanaTimeZone(candidate)) return candidate;
  const mapped = WINDOWS_TO_IANA[candidate];
  if (mapped && isValidIanaTimeZone(mapped)) return mapped;
  return isValidIanaTimeZone(fallbackTz) ? fallbackTz : 'UTC';
}

export function computeEventSyncHash(params: {
  title: string;
  startAt: Date;
  endAt: Date;
  location?: string | null;
  status: string;
}): string {
  const normalized = [
    params.title.trim(),
    params.startAt.toISOString(),
    params.endAt.toISOString(),
    (params.location ?? '').trim(),
    params.status.toUpperCase(),
  ].join('|');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function parseProviderEventTimestamp(
  dtObj: { dateTime?: string; date?: string; timeZone?: string } | undefined,
  fallbackTz: string,
  isEndAllDay = false,
): { utc: Date; isAllDay: boolean; sourceTimezone: string } {
  if (!dtObj) {
    return { utc: new Date(), isAllDay: false, sourceTimezone: fallbackTz };
  }
  const safeTz = normalizeExternalTimezone(dtObj.timeZone, fallbackTz);
  if (dtObj.date && !dtObj.dateTime) {
    const dateStr = dtObj.date.slice(0, 10);
    const utc = localDateTimeToUtc(dateStr, '00:00', safeTz);
    return {
      utc: isEndAllDay ? new Date(utc.getTime() - 1) : utc,
      isAllDay: true,
      sourceTimezone: safeTz,
    };
  }

  const rawDt = dtObj.dateTime ?? '';
  // If explicit offset or Z present, Date parses exact instant directly
  if (/(Z|[+-]\d{2}:\d{2})$/i.test(rawDt)) {
    return { utc: new Date(rawDt), isAllDay: false, sourceTimezone: safeTz };
  }

  // Otherwise local wall clock in safeTz
  const datePart = rawDt.slice(0, 10);
  const timePart = rawDt.slice(11, 16) || '00:00';
  return {
    utc: localDateTimeToUtc(datePart, timePart, safeTz),
    isAllDay: false,
    sourceTimezone: safeTz,
  };
}

export async function fetchGoogleCalendars(
  accessToken: string,
): Promise<DiscoveredExternalCalendar[]> {
  const resp = await fetch(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=50',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!resp.ok) {
    throw new BadGatewayException(`Google Calendar list failed (${resp.status})`);
  }
  const data = (await resp.json()) as {
    items?: Array<{ id: string; summary?: string; timeZone?: string; primary?: boolean }>;
  };
  return (data.items ?? []).map((c) => ({
    externalCalendarId: c.id,
    name: c.summary || c.id,
    timezone: normalizeExternalTimezone(c.timeZone, 'UTC'),
    isPrimary: Boolean(c.primary),
  }));
}

export async function fetchGoogleEventsIncremental(params: {
  accessToken: string;
  calendarId: string;
  calendarTimezone: string;
  syncToken: string | null;
}): Promise<IncrementalCalendarPullResult> {
  const baseUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
    params.calendarId,
  )}/events`;
  const url = new URL(baseUrl);
  url.searchParams.set('singleEvents', 'true');
  url.searchParams.set('showDeleted', 'true');
  url.searchParams.set('maxResults', '100');

  if (params.syncToken) {
    url.searchParams.set('syncToken', params.syncToken);
  } else {
    const past = new Date(Date.now() - 14 * 86400_000).toISOString();
    const future = new Date(Date.now() + 90 * 86400_000).toISOString();
    url.searchParams.set('timeMin', past);
    url.searchParams.set('timeMax', future);
  }

  const resp = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${params.accessToken}` },
    signal: AbortSignal.timeout(12000),
  });

  if (resp.status === 410) {
    return { events: [], deletedEventIds: [], nextCursor: null, resetCursorRequired: true };
  }
  if (!resp.ok) {
    throw new BadGatewayException(`Google Calendar sync failed (${resp.status})`);
  }

  const data = (await resp.json()) as { items?: Array<any>; nextSyncToken?: string };
  const events: RawExternalCalendarEvent[] = [];
  const deletedEventIds: string[] = [];

  for (const item of data.items ?? []) {
    if (!item.id) continue;
    if (item.status === 'cancelled') {
      deletedEventIds.push(item.id);
      continue;
    }

    const startParsed = parseProviderEventTimestamp(item.start, params.calendarTimezone, false);
    const endParsed = parseProviderEventTimestamp(item.end, params.calendarTimezone, true);

    events.push({
      providerEventId: item.id,
      iCalUid: item.iCalUID,
      etag: item.etag,
      title: item.summary || '(Untitled Event)',
      description: item.description,
      location: item.location,
      startAt: startParsed.utc,
      endAt: endParsed.utc > startParsed.utc ? endParsed.utc : new Date(startParsed.utc.getTime() + 30 * 60_000),
      isAllDay: startParsed.isAllDay,
      sourceTimezone: startParsed.sourceTimezone,
      recurrenceRule: Array.isArray(item.recurrence) ? item.recurrence.join(';') : undefined,
      recurringSeriesId: item.recurringEventId,
      status: item.status === 'tentative' ? 'TENTATIVE' : 'CONFIRMED',
      isDeletedRemote: false,
      remoteSyncHash: item.extendedProperties?.private?.dayflowSyncHash,
      lastExternalUpdatedAt: item.updated ? new Date(item.updated) : undefined,
    });
  }

  return {
    events,
    deletedEventIds,
    nextCursor: data.nextSyncToken ?? params.syncToken,
  };
}

export async function pushGoogleCalendarEvent(params: {
  accessToken: string;
  calendarId: string;
  providerEventId?: string;
  title: string;
  description?: string;
  location?: string;
  startAt: Date;
  endAt: Date;
  timezone: string;
  syncHash: string;
}): Promise<{ providerEventId: string; etag?: string }> {
  const isUpdate = Boolean(params.providerEventId);
  const url = isUpdate
    ? `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        params.calendarId,
      )}/events/${encodeURIComponent(params.providerEventId!)}`
    : `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        params.calendarId,
      )}/events`;

  const resp = await fetch(url, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      summary: params.title,
      description: params.description,
      location: params.location,
      start: { dateTime: params.startAt.toISOString(), timeZone: params.timezone },
      end: { dateTime: params.endAt.toISOString(), timeZone: params.timezone },
      extendedProperties: {
        private: { dayflowSyncHash: params.syncHash, dayflowOrigin: 'DAYFLOW' },
      },
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!resp.ok) {
    throw new BadGatewayException(`Google Calendar event push failed (${resp.status})`);
  }
  const created = (await resp.json()) as { id: string; etag?: string };
  return { providerEventId: created.id, etag: created.etag };
}

export async function deleteGoogleCalendarEvent(params: {
  accessToken: string;
  calendarId: string;
  providerEventId: string;
}): Promise<void> {
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
    params.calendarId,
  )}/events/${encodeURIComponent(params.providerEventId)}`;
  const resp = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${params.accessToken}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok && resp.status !== 404 && resp.status !== 410) {
    throw new BadGatewayException(`Google Calendar delete failed (${resp.status})`);
  }
}

export async function fetchOutlookCalendars(
  accessToken: string,
): Promise<DiscoveredExternalCalendar[]> {
  const resp = await fetch(
    'https://graph.microsoft.com/v1.0/me/calendars?$top=50&$select=id,name,isDefaultCalendar',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!resp.ok) {
    throw new BadGatewayException(`Microsoft Calendar list failed (${resp.status})`);
  }
  const data = (await resp.json()) as {
    value?: Array<{ id: string; name: string; isDefaultCalendar?: boolean }>;
  };
  return (data.value ?? []).map((c) => ({
    externalCalendarId: c.id,
    name: c.name,
    timezone: 'UTC',
    isPrimary: Boolean(c.isDefaultCalendar),
  }));
}

export async function fetchOutlookEventsIncremental(params: {
  accessToken: string;
  calendarId: string;
  calendarTimezone: string;
  deltaLink: string | null;
}): Promise<IncrementalCalendarPullResult> {
  const past = new Date(Date.now() - 14 * 86400_000).toISOString();
  const future = new Date(Date.now() + 90 * 86400_000).toISOString();
  const initialUrl = `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(
    params.calendarId,
  )}/calendarView/delta?startDateTime=${encodeURIComponent(past)}&endDateTime=${encodeURIComponent(
    future,
  )}`;
  const targetUrl = params.deltaLink || initialUrl;

  const resp = await fetch(targetUrl, {
    headers: { Authorization: `Bearer ${params.accessToken}` },
    signal: AbortSignal.timeout(12000),
  });
  if (resp.status === 410) {
    return { events: [], deletedEventIds: [], nextCursor: null, resetCursorRequired: true };
  }
  if (!resp.ok) {
    throw new BadGatewayException(`Microsoft Calendar delta sync failed (${resp.status})`);
  }

  const data = (await resp.json()) as {
    value?: Array<any>;
    '@odata.deltaLink'?: string;
    '@odata.nextLink'?: string;
  };

  const events: RawExternalCalendarEvent[] = [];
  const deletedEventIds: string[] = [];

  for (const item of data.value ?? []) {
    if (!item.id) continue;
    if (item['@removed'] || item.isCancelled) {
      deletedEventIds.push(item.id);
      continue;
    }
    const startParsed = parseProviderEventTimestamp(item.start, params.calendarTimezone, Boolean(item.isAllDay));
    const endParsed = parseProviderEventTimestamp(item.end, params.calendarTimezone, Boolean(item.isAllDay));

    events.push({
      providerEventId: item.id,
      iCalUid: item.iCalUId,
      etag: item['@odata.etag'],
      title: item.subject || '(Untitled Event)',
      description: item.bodyPreview,
      location: item.location?.displayName,
      startAt: startParsed.utc,
      endAt: endParsed.utc > startParsed.utc ? endParsed.utc : new Date(startParsed.utc.getTime() + 30 * 60_000),
      isAllDay: Boolean(item.isAllDay),
      sourceTimezone: startParsed.sourceTimezone,
      recurrenceRule: item.recurrence ? JSON.stringify(item.recurrence) : undefined,
      recurringSeriesId: item.seriesMasterId,
      status: item.showAs === 'tentative' ? 'TENTATIVE' : 'CONFIRMED',
      isDeletedRemote: false,
      lastExternalUpdatedAt: item.lastModifiedDateTime
        ? new Date(item.lastModifiedDateTime)
        : undefined,
    });
  }

  return {
    events,
    deletedEventIds,
    nextCursor: data['@odata.deltaLink'] ?? data['@odata.nextLink'] ?? params.deltaLink,
  };
}

export async function pushOutlookCalendarEvent(params: {
  accessToken: string;
  calendarId: string;
  providerEventId?: string;
  title: string;
  description?: string;
  location?: string;
  startAt: Date;
  endAt: Date;
  timezone: string;
}): Promise<{ providerEventId: string; etag?: string }> {
  const isUpdate = Boolean(params.providerEventId);
  const url = isUpdate
    ? `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(
        params.calendarId,
      )}/events/${encodeURIComponent(params.providerEventId!)}`
    : `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(
        params.calendarId,
      )}/events`;

  const resp = await fetch(url, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      subject: params.title,
      body: params.description ? { contentType: 'Text', content: params.description } : undefined,
      location: params.location ? { displayName: params.location } : undefined,
      start: { dateTime: params.startAt.toISOString(), timeZone: 'UTC' },
      end: { dateTime: params.endAt.toISOString(), timeZone: 'UTC' },
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!resp.ok) {
    throw new BadGatewayException(`Microsoft Calendar push failed (${resp.status})`);
  }
  const data = (await resp.json()) as { id: string; '@odata.etag'?: string };
  return { providerEventId: data.id, etag: data['@odata.etag'] };
}

export async function deleteOutlookCalendarEvent(params: {
  accessToken: string;
  calendarId: string;
  providerEventId: string;
}): Promise<void> {
  const url = `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(
    params.calendarId,
  )}/events/${encodeURIComponent(params.providerEventId)}`;
  const resp = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${params.accessToken}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok && resp.status !== 404 && resp.status !== 410) {
    throw new BadGatewayException(`Microsoft Calendar delete failed (${resp.status})`);
  }
}
