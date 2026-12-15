import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CalendarSyncService } from './calendar-sync/calendar-sync.service';
import {
  computeEventSyncHash,
  normalizeExternalTimezone,
  parseProviderEventTimestamp,
} from './calendar-sync/calendar-sync.util';

describe('Phase 13 — External Calendar Synchronization', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Timezone Normalization & Recurring Timestamps', () => {
    it('maps Windows timezone names to IANA and converts local timestamps accurately', () => {
      expect(normalizeExternalTimezone('Sri Lanka Standard Time')).toBe('Asia/Colombo');
      expect(normalizeExternalTimezone('Eastern Standard Time')).toBe('America/New_York');

      // 2026-12-16 09:00 Asia/Colombo (+05:30) -> 2026-12-16T03:30:00.000Z
      const colombo = parseProviderEventTimestamp(
        { dateTime: '2026-12-16T09:00:00', timeZone: 'Sri Lanka Standard Time' },
        'UTC',
      );
      expect(colombo.utc.toISOString()).toBe('2026-12-16T03:30:00.000Z');
      expect(colombo.sourceTimezone).toBe('Asia/Colombo');

      // 2026-03-08 09:00 America/New_York (EDT UTC-4) -> 2026-12-16 EST (UTC-5) = 14:00Z
      const ny = parseProviderEventTimestamp(
        { dateTime: '2026-12-16T09:00:00', timeZone: 'America/New_York' },
        'UTC',
      );
      expect(ny.utc.toISOString()).toBe('2026-12-16T14:00:00.000Z');
    });
  });

  describe('CalendarSyncService Loop Prevention, Conflicts & Permissions', () => {
    it('prevents sync loops via syncVersionHash and flags overlapping DAYFLOW schedules without overwriting', async () => {
      const startAt = new Date('2026-12-18T09:00:00.000Z');
      const endAt = new Date('2026-12-18T10:00:00.000Z');
      const hash = computeEventSyncHash({
        title: 'CS301 Lecture',
        startAt,
        endAt,
        location: 'Room 101',
        status: 'CONFIRMED',
      });

      const prisma = {
        externalCalendarEvent: {
          findUnique: jest.fn().mockResolvedValueOnce({
            id: 'ext-ev-1',
            syncVersionHash: hash,
          }),
          upsert: jest.fn(),
        },
      } as any;

      const service = new CalendarSyncService(prisma, {} as any);

      // Matching sync hash -> skipped echo (no DB upsert / loop)
      const echoResult = await service.ingestExternalEvent({
        userId: 'u1',
        cursorId: 'cur-1',
        provider: 'GOOGLE_CALENDAR',
        externalCalendarId: 'primary',
        raw: {
          providerEventId: 'g-ev-1',
          title: 'CS301 Lecture',
          location: 'Room 101',
          startAt,
          endAt,
          isAllDay: false,
          sourceTimezone: 'Asia/Colombo',
          status: 'CONFIRMED',
          isDeletedRemote: false,
          remoteSyncHash: hash,
        },
      });
      expect(echoResult.skippedEcho).toBe(true);
      expect(prisma.externalCalendarEvent.upsert).not.toHaveBeenCalled();

      // Now simulate overlapping DAYFLOW schedule for a brand-new external event
      prisma.externalCalendarEvent.findUnique.mockResolvedValueOnce(null);
      prisma.taskSchedule = {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sched-1',
            taskId: 'task-1',
            startAt: new Date('2026-12-18T09:30:00.000Z'),
            endAt: new Date('2026-12-18T10:30:00.000Z'),
            task: { id: 'task-1', title: 'Exam Prep' },
          },
        ]),
      };
      prisma.externalCalendarEvent.upsert.mockResolvedValue({
        id: 'ext-ev-2',
        title: 'Faculty Meeting',
        startAt,
        endAt,
      });
      prisma.calendarSyncProposal = {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'prop-1' }),
      };

      const conflictRes = await service.ingestExternalEvent({
        userId: 'u1',
        cursorId: 'cur-1',
        provider: 'MICROSOFT_CALENDAR',
        externalCalendarId: 'work-cal',
        raw: {
          providerEventId: 'ms-ev-2',
          title: 'Faculty Meeting',
          startAt,
          endAt,
          isAllDay: false,
          sourceTimezone: 'America/New_York',
          recurrenceRule: '{"pattern":{"type":"weekly"}}',
          recurringSeriesId: 'series-1',
          status: 'CONFIRMED',
          isDeletedRemote: false,
        },
      });

      expect(conflictRes.conflictDetected).toBe(true);
      expect(prisma.calendarSyncProposal.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            operation: 'RESOLVE_CONFLICT',
            status: 'PENDING',
          }),
        }),
      );
    });

    it('enforces TWO_WAY sync setting and write scope permissions before pushing external events', async () => {
      const integrationsService = {
        getAuthorizedProviderContext: jest.fn().mockResolvedValue({
          connectionId: 'conn-1',
          provider: 'GOOGLE_CALENDAR',
          accessToken: 'tok',
          grantedScopes: ['https://www.googleapis.com/auth/calendar.readonly'],
          settings: { syncDirection: 'READ_ONLY' },
        }),
      } as any;

      const service = new CalendarSyncService({} as any, integrationsService);
      await expect(
        service.createExternalEvent('u1', {
          provider: 'GOOGLE_CALENDAR',
          title: 'Team Sync',
          startAt: '2026-12-18T10:00:00.000Z',
          endAt: '2026-12-18T11:00:00.000Z',
        }),
      ).rejects.toThrow(ForbiddenException);

      // Even if TWO_WAY enabled, missing write scope still throws ForbiddenException
      integrationsService.getAuthorizedProviderContext.mockResolvedValue({
        connectionId: 'conn-1',
        provider: 'GOOGLE_CALENDAR',
        accessToken: 'tok',
        grantedScopes: ['https://www.googleapis.com/auth/calendar.readonly'],
        settings: { syncDirection: 'TWO_WAY' },
      });

      await expect(
        service.createExternalEvent('u1', {
          provider: 'GOOGLE_CALENDAR',
          title: 'Team Sync',
          startAt: '2026-12-18T10:00:00.000Z',
          endAt: '2026-12-18T11:00:00.000Z',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('recovers cleanly from HTTP 410 syncToken expiration across multi-calendar discovery and verifies webhooks', async () => {
      const config = {
        get: jest.fn((k: string) =>
          k === 'INTEGRATION_WEBHOOK_SECRET' ? 'cal-webhook-secret' : undefined,
        ),
      } as unknown as ConfigService;

      const integrationsService = {
        getAuthorizedProviderContext: jest.fn().mockResolvedValue({
          connectionId: 'conn-1',
          provider: 'GOOGLE_CALENDAR',
          accessToken: 'tok-123',
          grantedScopes: ['https://www.googleapis.com/auth/calendar.readonly'],
          settings: { syncDirection: 'READ_ONLY' },
        }),
        markConnectionSyncOutcome: jest.fn().mockResolvedValue(undefined),
      } as any;

      const cursorUpdate = jest.fn().mockResolvedValue({});
      const prisma = {
        externalCalendarCursor: {
          upsert: jest.fn().mockResolvedValue({
            id: 'cur-primary',
            provider: 'GOOGLE_CALENDAR',
            externalCalendarId: 'primary',
            calendarTimezone: 'Asia/Colombo',
            syncEnabled: true,
            syncTokenOrDeltaLink: 'expired-sync-token',
            retryCount: 0,
          }),
          update: cursorUpdate,
        },
        externalCalendarEvent: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          findUnique: jest.fn().mockResolvedValue(null),
          upsert: jest.fn().mockResolvedValue({ id: 'ev-1', title: 'Lecture' }),
        },
        taskSchedule: { findMany: jest.fn().mockResolvedValue([]) },
      } as any;

      jest
        .spyOn(global, 'fetch')
        // 1. calendarList
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            items: [{ id: 'primary', summary: 'Alex Primary', timeZone: 'Asia/Colombo', primary: true }],
          }),
        } as Response)
        // 2. incremental events with expired syncToken -> 410 Gone
        .mockResolvedValueOnce({ ok: false, status: 410 } as Response)
        // 3. recovery full bounded pull
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            nextSyncToken: 'fresh-sync-token-999',
            items: [
              {
                id: 'g-1',
                summary: 'Recovered Lecture',
                start: { dateTime: '2026-12-18T10:00:00+05:30', timeZone: 'Asia/Colombo' },
                end: { dateTime: '2026-12-18T11:30:00+05:30', timeZone: 'Asia/Colombo' },
                status: 'confirmed',
              },
            ],
          }),
        } as Response);

      const service = new CalendarSyncService(prisma, integrationsService, config);
      const syncOutcome = await service.syncProviderCalendars('u1', 'GOOGLE_CALENDAR');

      expect(syncOutcome.eventsProcessed).toBe(1);
      expect(cursorUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            syncTokenOrDeltaLink: 'fresh-sync-token-999',
            retryCount: 0,
          }),
        }),
      );

      // Invalid webhook secret rejected
      await expect(
        service.handleWebhook({
          provider: 'GOOGLE_CALENDAR',
          webhookToken: 'bad-secret',
          channelId: 'ch-1',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
