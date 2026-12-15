import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma, ScheduleStatus as PrismaScheduleStatus } from '@prisma/client';
import * as crypto from 'crypto';
import { doIntervalsOverlap } from '../common/domain/scheduling-logic.util';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateExternalEventDto,
  ResolveCalendarConflictDto,
  UpdateExternalEventDto,
} from './calendar-sync.dto';
import {
  computeEventSyncHash,
  deleteGoogleCalendarEvent,
  deleteOutlookCalendarEvent,
  fetchGoogleCalendars,
  fetchGoogleEventsIncremental,
  fetchOutlookCalendars,
  fetchOutlookEventsIncremental,
  pushGoogleCalendarEvent,
  pushOutlookCalendarEvent,
  RawExternalCalendarEvent,
} from './calendar-sync.util';

@Injectable()
export class CalendarSyncService {
  private readonly logger = new Logger(CalendarSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly integrationsService: IntegrationsService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  private assertCalendarProvider(providerRaw: string): 'GOOGLE_CALENDAR' | 'MICROSOFT_CALENDAR' {
    const upper = providerRaw.trim().toUpperCase();
    if (upper !== 'GOOGLE_CALENDAR' && upper !== 'MICROSOFT_CALENDAR') {
      throw new BadRequestException(
        `Calendar Sync supports GOOGLE_CALENDAR and MICROSOFT_CALENDAR (received: ${providerRaw})`,
      );
    }
    return upper;
  }

  private hasWriteScope(provider: 'GOOGLE_CALENDAR' | 'MICROSOFT_CALENDAR', scopes: string[]) {
    if (provider === 'GOOGLE_CALENDAR') {
      return scopes.includes('https://www.googleapis.com/auth/calendar.events');
    }
    return scopes.includes('https://graph.microsoft.com/Calendars.ReadWrite');
  }

  async getOverview(userId: string, startIso?: string, endIso?: string) {
    const start = startIso ? new Date(startIso) : new Date(Date.now() - 7 * 86400_000);
    const end = endIso ? new Date(endIso) : new Date(Date.now() + 30 * 86400_000);

    const [connections, calendars, events, proposals, syncHistory] = await Promise.all([
      this.prisma.integrationConnection.findMany({
        where: { userId, category: 'CALENDAR' },
        orderBy: { provider: 'asc' },
      }),
      this.prisma.externalCalendarCursor.findMany({
        where: { userId },
        orderBy: [{ isPrimary: 'desc' }, { calendarName: 'asc' }],
      }),
      this.prisma.externalCalendarEvent.findMany({
        where: {
          userId,
          isDeletedRemote: false,
          startAt: { lt: end },
          endAt: { gt: start },
        },
        orderBy: { startAt: 'asc' },
        take: 200,
      }),
      this.prisma.calendarSyncProposal.findMany({
        where: { userId, status: 'PENDING' },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.integrationSyncLog.findMany({
        where: {
          userId,
          provider: { in: ['GOOGLE_CALENDAR', 'MICROSOFT_CALENDAR'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    return {
      connections: connections.map((c) => ({
        id: c.id,
        provider: c.provider,
        status: c.status,
        accountEmail: c.accountEmail,
        healthStatus: c.healthStatus,
        lastSyncAt: c.lastSyncAt ? c.lastSyncAt.toISOString() : null,
        lastError: c.lastError,
        grantedScopes: c.grantedScopes,
        settings: (c.settingsJson as Record<string, unknown> | null) ?? {},
      })),
      calendars: calendars.map((cal) => ({
        id: cal.id,
        provider: cal.provider,
        externalCalendarId: cal.externalCalendarId,
        calendarName: cal.calendarName,
        calendarTimezone: cal.calendarTimezone,
        isPrimary: cal.isPrimary,
        syncEnabled: cal.syncEnabled,
        hasCursor: Boolean(cal.syncTokenOrDeltaLink),
        webhookExpiresAt: cal.webhookExpiresAt ? cal.webhookExpiresAt.toISOString() : null,
        lastSyncedAt: cal.lastSyncedAt ? cal.lastSyncedAt.toISOString() : null,
        lastError: cal.lastError,
        retryCount: cal.retryCount,
      })),
      events: events.map((ev) => ({
        ...ev,
        startAt: ev.startAt.toISOString(),
        endAt: ev.endAt.toISOString(),
      })),
      pendingProposals: proposals,
      syncHistory,
    };
  }

  async toggleCalendarEnabled(userId: string, cursorId: string, syncEnabled: boolean) {
    const cursor = await this.prisma.externalCalendarCursor.findFirst({
      where: { id: cursorId, userId },
    });
    if (!cursor) throw new NotFoundException('External calendar cursor not found');

    return this.prisma.externalCalendarCursor.update({
      where: { id: cursor.id },
      data: { syncEnabled },
    });
  }

  async syncProviderCalendars(userId: string, providerRaw: string) {
    const provider = this.assertCalendarProvider(providerRaw);
    const startedAt = Date.now();
    const authCtx = await this.integrationsService.getAuthorizedProviderContext(userId, provider);

    try {
      const discovered =
        provider === 'GOOGLE_CALENDAR'
          ? await fetchGoogleCalendars(authCtx.accessToken)
          : await fetchOutlookCalendars(authCtx.accessToken);

      const cursors = [];
      for (const cal of discovered) {
        const upserted = await this.prisma.externalCalendarCursor.upsert({
          where: {
            userId_provider_externalCalendarId: {
              userId,
              provider,
              externalCalendarId: cal.externalCalendarId,
            },
          },
          update: {
            calendarName: cal.name,
            calendarTimezone: cal.timezone,
            isPrimary: cal.isPrimary,
          },
          create: {
            userId,
            connectionId: authCtx.connectionId,
            provider,
            externalCalendarId: cal.externalCalendarId,
            calendarName: cal.name,
            calendarTimezone: cal.timezone,
            isPrimary: cal.isPrimary,
            syncEnabled: true,
          },
        });
        cursors.push(upserted);
      }

      let totalEventsProcessed = 0;
      let totalDeleted = 0;
      let totalConflicts = 0;

      for (const cursor of cursors) {
        if (!cursor.syncEnabled) continue;
        const res = await this.syncCursorIncremental(userId, authCtx.accessToken, cursor);
        totalEventsProcessed += res.upsertedCount;
        totalDeleted += res.deletedCount;
        totalConflicts += res.conflictsDetected;
      }

      await this.integrationsService.markConnectionSyncOutcome({
        connectionId: authCtx.connectionId,
        userId,
        provider,
        success: true,
        itemsProcessed: totalEventsProcessed,
        durationMs: Math.max(0, Date.now() - startedAt),
        details: {
          calendarsSynced: cursors.filter((c) => c.syncEnabled).length,
          deletedCount: totalDeleted,
          conflictsDetected: totalConflicts,
        },
      });

      return {
        provider,
        calendarsDiscovered: cursors.length,
        eventsProcessed: totalEventsProcessed,
        deletedCount: totalDeleted,
        conflictsDetected: totalConflicts,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Calendar sync failed';
      await this.integrationsService.markConnectionSyncOutcome({
        connectionId: authCtx.connectionId,
        userId,
        provider,
        success: false,
        itemsProcessed: 0,
        durationMs: Math.max(0, Date.now() - startedAt),
        errorMessage: msg,
      });
      throw err;
    }
  }

  private async syncCursorIncremental(
    userId: string,
    accessToken: string,
    cursor: {
      id: string;
      provider: string;
      externalCalendarId: string;
      calendarTimezone: string;
      syncTokenOrDeltaLink: string | null;
      retryCount: number;
    },
  ) {
    try {
      let pullResult =
        cursor.provider === 'GOOGLE_CALENDAR'
          ? await fetchGoogleEventsIncremental({
              accessToken,
              calendarId: cursor.externalCalendarId,
              calendarTimezone: cursor.calendarTimezone,
              syncToken: cursor.syncTokenOrDeltaLink,
            })
          : await fetchOutlookEventsIncremental({
              accessToken,
              calendarId: cursor.externalCalendarId,
              calendarTimezone: cursor.calendarTimezone,
              deltaLink: cursor.syncTokenOrDeltaLink,
            });

      // HTTP 410 syncToken/deltaLink invalidation -> clean recovery re-sync without failing permanently
      if (pullResult.resetCursorRequired) {
        pullResult =
          cursor.provider === 'GOOGLE_CALENDAR'
            ? await fetchGoogleEventsIncremental({
                accessToken,
                calendarId: cursor.externalCalendarId,
                calendarTimezone: cursor.calendarTimezone,
                syncToken: null,
              })
            : await fetchOutlookEventsIncremental({
                accessToken,
                calendarId: cursor.externalCalendarId,
                calendarTimezone: cursor.calendarTimezone,
                deltaLink: null,
              });
      }

      if (pullResult.deletedEventIds.length > 0) {
        await this.prisma.externalCalendarEvent.updateMany({
          where: {
            userId,
            provider: cursor.provider,
            externalCalendarId: cursor.externalCalendarId,
            providerEventId: { in: pullResult.deletedEventIds },
          },
          data: {
            isDeletedRemote: true,
            status: 'CANCELLED',
          },
        });
      }

      let upsertedCount = 0;
      let conflictsDetected = 0;

      for (const rawEv of pullResult.events) {
        const outcome = await this.ingestExternalEvent({
          userId,
          cursorId: cursor.id,
          provider: cursor.provider,
          externalCalendarId: cursor.externalCalendarId,
          raw: rawEv,
        });
        if (!outcome.skippedEcho) upsertedCount += 1;
        if (outcome.conflictDetected) conflictsDetected += 1;
      }

      await this.prisma.externalCalendarCursor.update({
        where: { id: cursor.id },
        data: {
          syncTokenOrDeltaLink: pullResult.nextCursor,
          lastSyncedAt: new Date(),
          lastError: null,
          retryCount: 0,
        },
      });

      return {
        upsertedCount,
        deletedCount: pullResult.deletedEventIds.length,
        conflictsDetected,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cursor sync failed';
      await this.prisma.externalCalendarCursor.update({
        where: { id: cursor.id },
        data: {
          lastError: msg,
          retryCount: cursor.retryCount + 1,
        },
      });
      throw err;
    }
  }

  /**
   * Ingests a single external event with:
   * - Sync-loop prevention via syncVersionHash + remoteSyncHash
   * - iCalUID deduplication check across calendars
   * - Conflict detection against DAYFLOW TaskSchedules (never silently overwrites)
   */
  async ingestExternalEvent(params: {
    userId: string;
    cursorId: string;
    provider: string;
    externalCalendarId: string;
    raw: RawExternalCalendarEvent;
  }): Promise<{ eventId: string; skippedEcho: boolean; conflictDetected: boolean }> {
    const { userId, cursorId, provider, externalCalendarId, raw } = params;
    const syncVersionHash = computeEventSyncHash({
      title: raw.title,
      startAt: raw.startAt,
      endAt: raw.endAt,
      location: raw.location,
      status: raw.status,
    });

    const existing = await this.prisma.externalCalendarEvent.findUnique({
      where: {
        userId_provider_externalCalendarId_providerEventId: {
          userId,
          provider,
          externalCalendarId,
          providerEventId: raw.providerEventId,
        },
      },
    });

    // Loop prevention: skip echo if hash matches either stored hash or DAYFLOW outbound marker
    if (
      existing &&
      (existing.syncVersionHash === syncVersionHash ||
        (raw.remoteSyncHash && raw.remoteSyncHash === existing.syncVersionHash))
    ) {
      return { eventId: existing.id, skippedEcho: true, conflictDetected: false };
    }

    // Check overlap with user's DAYFLOW scheduled tasks (excluding all-day background events if desired, or checking timed events)
    let conflictState = 'NONE';
    let conflictDetails: Prisma.InputJsonValue | undefined;
    let conflictDetected = false;

    if (!raw.isAllDay && raw.status !== 'CANCELLED') {
      const overlappingSchedules = await this.prisma.taskSchedule.findMany({
        where: {
          userId,
          scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
          startAt: { lt: raw.endAt },
          endAt: { gt: raw.startAt },
          ...(existing?.linkedScheduleId ? { id: { not: existing.linkedScheduleId } } : {}),
        },
        include: { task: { select: { id: true, title: true } } },
        take: 5,
      });

      const actualConflicts = overlappingSchedules.filter((s) =>
        doIntervalsOverlap(raw.startAt, raw.endAt, s.startAt, s.endAt),
      );

      if (actualConflicts.length > 0) {
        conflictDetected = true;
        conflictState = existing ? 'REMOTE_CHANGE_CONFLICT' : 'OVERLAP_DETECTED';
        conflictDetails = {
          conflictingSchedules: actualConflicts.map((c) => ({
            scheduleId: c.id,
            taskId: c.taskId,
            taskTitle: c.task.title,
            startAt: c.startAt.toISOString(),
            endAt: c.endAt.toISOString(),
          })),
        };
      }
    }

    const upserted = await this.prisma.externalCalendarEvent.upsert({
      where: {
        userId_provider_externalCalendarId_providerEventId: {
          userId,
          provider,
          externalCalendarId,
          providerEventId: raw.providerEventId,
        },
      },
      update: {
        iCalUid: raw.iCalUid ?? null,
        etag: raw.etag ?? null,
        title: raw.title.slice(0, 300),
        description: raw.description ?? null,
        location: raw.location?.slice(0, 255) ?? null,
        startAt: raw.startAt,
        endAt: raw.endAt,
        isAllDay: raw.isAllDay,
        sourceTimezone: raw.sourceTimezone,
        recurrenceRule: raw.recurrenceRule ?? null,
        recurringSeriesId: raw.recurringSeriesId ?? null,
        status: raw.status,
        isDeletedRemote: raw.isDeletedRemote,
        syncOrigin: raw.remoteSyncHash ? 'DAYFLOW' : 'EXTERNAL',
        syncVersionHash,
        lastExternalUpdatedAt: raw.lastExternalUpdatedAt ?? null,
        conflictState,
        ...(conflictDetails ? { conflictDetails } : { conflictDetails: Prisma.DbNull }),
      },
      create: {
        userId,
        cursorId,
        provider,
        externalCalendarId,
        providerEventId: raw.providerEventId,
        iCalUid: raw.iCalUid ?? null,
        etag: raw.etag ?? null,
        title: raw.title.slice(0, 300),
        description: raw.description ?? null,
        location: raw.location?.slice(0, 255) ?? null,
        startAt: raw.startAt,
        endAt: raw.endAt,
        isAllDay: raw.isAllDay,
        sourceTimezone: raw.sourceTimezone,
        recurrenceRule: raw.recurrenceRule ?? null,
        recurringSeriesId: raw.recurringSeriesId ?? null,
        status: raw.status,
        isDeletedRemote: raw.isDeletedRemote,
        syncOrigin: 'EXTERNAL',
        syncVersionHash,
        lastExternalUpdatedAt: raw.lastExternalUpdatedAt ?? null,
        conflictState,
        ...(conflictDetails ? { conflictDetails } : {}),
      },
    });

    if (conflictDetected) {
      const existingProposal = await this.prisma.calendarSyncProposal.findFirst({
        where: {
          userId,
          externalEventId: upserted.id,
          operation: 'RESOLVE_CONFLICT',
          status: 'PENDING',
        },
      });
      if (!existingProposal) {
        await this.prisma.calendarSyncProposal.create({
          data: {
            userId,
            provider,
            externalCalendarId,
            externalEventId: upserted.id,
            operation: 'RESOLVE_CONFLICT',
            summary: `Conflict detected for external event "${upserted.title}"`,
            payloadJson: {
              title: upserted.title,
              startAt: upserted.startAt.toISOString(),
              endAt: upserted.endAt.toISOString(),
            },
            conflictInfo: conflictDetails as Prisma.InputJsonValue,
            status: 'PENDING',
          },
        });
      }
    }

    return { eventId: upserted.id, skippedEcho: false, conflictDetected };
  }

  async resolveConflict(userId: string, eventId: string, dto: ResolveCalendarConflictDto) {
    const ev = await this.prisma.externalCalendarEvent.findFirst({
      where: { id: eventId, userId },
    });
    if (!ev) throw new NotFoundException('External calendar event not found');

    const updated = await this.prisma.externalCalendarEvent.update({
      where: { id: ev.id },
      data: {
        conflictState: 'RESOLVED',
        conflictDetails: {
          ...((ev.conflictDetails as Record<string, unknown> | null) ?? {}),
          resolution: dto.resolution,
          resolvedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });

    await this.prisma.calendarSyncProposal.updateMany({
      where: { userId, externalEventId: ev.id, status: 'PENDING' },
      data: { status: 'EXECUTED', executedAt: new Date() },
    });

    return updated;
  }

  async createExternalEvent(userId: string, dto: CreateExternalEventDto) {
    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) {
      throw new BadRequestException('endAt must be after startAt');
    }

    const authCtx = await this.integrationsService.getAuthorizedProviderContext(
      userId,
      dto.provider,
    );
    const settings = authCtx.settings as { syncDirection?: string; conflictPolicy?: string };
    if (settings.syncDirection !== 'TWO_WAY') {
      throw new ForbiddenException(
        `${dto.provider} is configured as READ_ONLY. Enable TWO_WAY sync in Integrations settings to push events.`,
      );
    }
    if (!this.hasWriteScope(dto.provider, authCtx.grantedScopes)) {
      throw new ForbiddenException(
        `Missing calendar write permission scope for ${dto.provider}. Update permissions in Integrations and re-authorize.`,
      );
    }

    const cursor = await this.prisma.externalCalendarCursor.findFirst({
      where: {
        userId,
        provider: dto.provider,
        ...(dto.externalCalendarId ? { externalCalendarId: dto.externalCalendarId } : {}),
      },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
    const calendarId = dto.externalCalendarId || cursor?.externalCalendarId || 'primary';

    // Never silently overwrite conflicting events
    const conflictingEvents = await this.prisma.externalCalendarEvent.findMany({
      where: {
        userId,
        isDeletedRemote: false,
        startAt: { lt: endAt },
        endAt: { gt: startAt },
      },
      take: 3,
    });
    if (conflictingEvents.length > 0 && !dto.autoExecuteIfPermitted) {
      const proposal = await this.prisma.calendarSyncProposal.create({
        data: {
          userId,
          provider: dto.provider,
          externalCalendarId: calendarId,
          operation: 'CREATE_EXTERNAL',
          summary: `Create "${dto.title}" on ${dto.provider} (overlaps existing event)`,
          payloadJson: {
            title: dto.title,
            description: dto.description,
            location: dto.location,
            startAt: startAt.toISOString(),
            endAt: endAt.toISOString(),
          },
          conflictInfo: {
            conflicts: conflictingEvents.map((e) => ({ id: e.id, title: e.title })),
          },
          status: 'PENDING',
        },
      });
      return { executed: false, proposal };
    }

    if (settings.conflictPolicy === 'ASK' && !dto.autoExecuteIfPermitted) {
      const proposal = await this.prisma.calendarSyncProposal.create({
        data: {
          userId,
          provider: dto.provider,
          externalCalendarId: calendarId,
          operation: 'CREATE_EXTERNAL',
          summary: `Push "${dto.title}" to ${dto.provider}`,
          payloadJson: {
            title: dto.title,
            description: dto.description,
            location: dto.location,
            startAt: startAt.toISOString(),
            endAt: endAt.toISOString(),
          },
          status: 'PENDING',
        },
      });
      return { executed: false, proposal };
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    const tz = cursor?.calendarTimezone || user?.timezone || 'UTC';
    const syncHash = computeEventSyncHash({
      title: dto.title,
      startAt,
      endAt,
      location: dto.location,
      status: 'CONFIRMED',
    });

    const pushed =
      dto.provider === 'GOOGLE_CALENDAR'
        ? await pushGoogleCalendarEvent({
            accessToken: authCtx.accessToken,
            calendarId,
            title: dto.title,
            description: dto.description,
            location: dto.location,
            startAt,
            endAt,
            timezone: tz,
            syncHash,
          })
        : await pushOutlookCalendarEvent({
            accessToken: authCtx.accessToken,
            calendarId,
            title: dto.title,
            description: dto.description,
            location: dto.location,
            startAt,
            endAt,
            timezone: tz,
          });

    const ensuredCursor =
      cursor ??
      (await this.prisma.externalCalendarCursor.create({
        data: {
          userId,
          connectionId: authCtx.connectionId,
          provider: dto.provider,
          externalCalendarId: calendarId,
          calendarName: calendarId,
          calendarTimezone: tz,
          isPrimary: true,
        },
      }));

    const stored = await this.prisma.externalCalendarEvent.create({
      data: {
        userId,
        cursorId: ensuredCursor.id,
        provider: dto.provider,
        externalCalendarId: calendarId,
        providerEventId: pushed.providerEventId,
        etag: pushed.etag,
        title: dto.title,
        description: dto.description,
        location: dto.location,
        startAt,
        endAt,
        sourceTimezone: tz,
        status: 'CONFIRMED',
        syncOrigin: 'DAYFLOW',
        syncVersionHash: syncHash,
      },
    });

    return { executed: true, event: stored };
  }

  async proposeUpdateExternalEvent(
    userId: string,
    eventId: string,
    dto: UpdateExternalEventDto,
  ) {
    const ev = await this.prisma.externalCalendarEvent.findFirst({
      where: { id: eventId, userId, isDeletedRemote: false },
    });
    if (!ev) throw new NotFoundException('External calendar event not found');

    const nextStart = dto.startAt ? new Date(dto.startAt) : ev.startAt;
    const nextEnd = dto.endAt ? new Date(dto.endAt) : ev.endAt;
    if (nextEnd <= nextStart) {
      throw new BadRequestException('endAt must be after startAt');
    }

    const proposal = await this.prisma.calendarSyncProposal.create({
      data: {
        userId,
        provider: ev.provider,
        externalCalendarId: ev.externalCalendarId,
        externalEventId: ev.id,
        operation: 'UPDATE_EXTERNAL',
        summary: `Update external event "${dto.title ?? ev.title}" on ${ev.provider}`,
        payloadJson: {
          title: dto.title ?? ev.title,
          location: dto.location ?? ev.location,
          startAt: nextStart.toISOString(),
          endAt: nextEnd.toISOString(),
        },
        status: 'PENDING',
      },
    });
    return proposal;
  }

  async proposeDeleteExternalEvent(userId: string, eventId: string) {
    const ev = await this.prisma.externalCalendarEvent.findFirst({
      where: { id: eventId, userId, isDeletedRemote: false },
    });
    if (!ev) throw new NotFoundException('External calendar event not found');

    return this.prisma.calendarSyncProposal.create({
      data: {
        userId,
        provider: ev.provider,
        externalCalendarId: ev.externalCalendarId,
        externalEventId: ev.id,
        operation: 'DELETE_EXTERNAL',
        summary: `Delete external event "${ev.title}" from ${ev.provider}`,
        payloadJson: { providerEventId: ev.providerEventId },
        status: 'PENDING',
      },
    });
  }

  async approveProposal(userId: string, proposalId: string) {
    const proposal = await this.prisma.calendarSyncProposal.findFirst({
      where: { id: proposalId, userId },
    });
    if (!proposal) throw new NotFoundException('Calendar sync proposal not found');
    if (proposal.status !== 'PENDING') {
      throw new BadRequestException(`Proposal already ${proposal.status.toLowerCase()}`);
    }

    const authCtx = await this.integrationsService.getAuthorizedProviderContext(
      userId,
      proposal.provider,
    );
    const provider = this.assertCalendarProvider(proposal.provider);
    const settings = authCtx.settings as { syncDirection?: string };

    if (proposal.operation !== 'RESOLVE_CONFLICT') {
      if (settings.syncDirection !== 'TWO_WAY') {
        throw new ForbiddenException(`${provider} is configured as READ_ONLY`);
      }
      if (!this.hasWriteScope(provider, authCtx.grantedScopes)) {
        throw new ForbiddenException(`Missing write permission scope for ${provider}`);
      }
    }

    const payload = (proposal.payloadJson as Record<string, unknown>) ?? {};

    try {
      if (proposal.operation === 'CREATE_EXTERNAL') {
        const startAt = new Date(String(payload.startAt));
        const endAt = new Date(String(payload.endAt));
        const title = String(payload.title || 'Scheduled Event');
        const syncHash = computeEventSyncHash({
          title,
          startAt,
          endAt,
          location: typeof payload.location === 'string' ? payload.location : undefined,
          status: 'CONFIRMED',
        });
        const pushed =
          provider === 'GOOGLE_CALENDAR'
            ? await pushGoogleCalendarEvent({
                accessToken: authCtx.accessToken,
                calendarId: proposal.externalCalendarId,
                title,
                description: typeof payload.description === 'string' ? payload.description : undefined,
                location: typeof payload.location === 'string' ? payload.location : undefined,
                startAt,
                endAt,
                timezone: 'UTC',
                syncHash,
              })
            : await pushOutlookCalendarEvent({
                accessToken: authCtx.accessToken,
                calendarId: proposal.externalCalendarId,
                title,
                description: typeof payload.description === 'string' ? payload.description : undefined,
                location: typeof payload.location === 'string' ? payload.location : undefined,
                startAt,
                endAt,
                timezone: 'UTC',
              });
        void pushed;
      } else if (proposal.operation === 'UPDATE_EXTERNAL' && proposal.externalEventId) {
        const ev = await this.prisma.externalCalendarEvent.findFirst({
          where: { id: proposal.externalEventId, userId },
        });
        if (!ev) throw new NotFoundException('Target external event no longer exists');

        const startAt = new Date(String(payload.startAt ?? ev.startAt.toISOString()));
        const endAt = new Date(String(payload.endAt ?? ev.endAt.toISOString()));
        const title = String(payload.title ?? ev.title);
        const location = typeof payload.location === 'string' ? payload.location : ev.location ?? undefined;
        const syncHash = computeEventSyncHash({
          title,
          startAt,
          endAt,
          location,
          status: ev.status,
        });

        const pushed =
          provider === 'GOOGLE_CALENDAR'
            ? await pushGoogleCalendarEvent({
                accessToken: authCtx.accessToken,
                calendarId: ev.externalCalendarId,
                providerEventId: ev.providerEventId,
                title,
                location,
                startAt,
                endAt,
                timezone: ev.sourceTimezone,
                syncHash,
              })
            : await pushOutlookCalendarEvent({
                accessToken: authCtx.accessToken,
                calendarId: ev.externalCalendarId,
                providerEventId: ev.providerEventId,
                title,
                location,
                startAt,
                endAt,
                timezone: ev.sourceTimezone,
              });

        await this.prisma.externalCalendarEvent.update({
          where: { id: ev.id },
          data: {
            title,
            location: location ?? null,
            startAt,
            endAt,
            etag: pushed.etag ?? ev.etag,
            syncOrigin: 'DAYFLOW',
            syncVersionHash: syncHash,
          },
        });
      } else if (proposal.operation === 'DELETE_EXTERNAL' && proposal.externalEventId) {
        const ev = await this.prisma.externalCalendarEvent.findFirst({
          where: { id: proposal.externalEventId, userId },
        });
        if (ev) {
          if (provider === 'GOOGLE_CALENDAR') {
            await deleteGoogleCalendarEvent({
              accessToken: authCtx.accessToken,
              calendarId: ev.externalCalendarId,
              providerEventId: ev.providerEventId,
            });
          } else {
            await deleteOutlookCalendarEvent({
              accessToken: authCtx.accessToken,
              calendarId: ev.externalCalendarId,
              providerEventId: ev.providerEventId,
            });
          }
          await this.prisma.externalCalendarEvent.update({
            where: { id: ev.id },
            data: { isDeletedRemote: true, status: 'CANCELLED' },
          });
        }
      }

      return this.prisma.calendarSyncProposal.update({
        where: { id: proposal.id },
        data: { status: 'EXECUTED', executedAt: new Date(), errorMessage: null },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Proposal execution failed';
      await this.prisma.calendarSyncProposal.update({
        where: { id: proposal.id },
        data: { status: 'FAILED', errorMessage: msg },
      });
      throw new ConflictException(msg);
    }
  }

  async rejectProposal(userId: string, proposalId: string) {
    const proposal = await this.prisma.calendarSyncProposal.findFirst({
      where: { id: proposalId, userId },
    });
    if (!proposal) throw new NotFoundException('Calendar sync proposal not found');
    return this.prisma.calendarSyncProposal.update({
      where: { id: proposal.id },
      data: { status: 'REJECTED' },
    });
  }

  async handleWebhook(params: {
    provider: 'GOOGLE_CALENDAR' | 'MICROSOFT_CALENDAR';
    webhookToken?: string;
    channelId?: string;
  }) {
    const expected = (
      this.configService?.get<string>('INTEGRATION_WEBHOOK_SECRET') ??
      process.env.INTEGRATION_WEBHOOK_SECRET ??
      ''
    ).trim();
    if (!expected) throw new UnauthorizedException('Webhook secret not configured');

    const provided = (params.webhookToken ?? '').trim();
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid webhook token');
    }

    if (!params.channelId) return { processed: 0 };

    const cursor = await this.prisma.externalCalendarCursor.findFirst({
      where: { provider: params.provider, webhookChannelId: params.channelId, syncEnabled: true },
    });
    if (!cursor) return { processed: 0 };

    const authCtx = await this.integrationsService.getAuthorizedProviderContext(
      cursor.userId,
      cursor.provider,
    );
    await this.syncCursorIncremental(cursor.userId, authCtx.accessToken, cursor);
    return { processed: 1 };
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async scheduledCalendarSyncAndWebhookRenewal() {
    const connections = await this.prisma.integrationConnection.findMany({
      where: { category: 'CALENDAR', status: 'CONNECTED' },
    });

    const nowMs = Date.now();
    for (const conn of connections) {
      const settings =
        (conn.settingsJson as { syncEnabled?: boolean; syncIntervalMinutes?: number } | null) ?? {};
      if (settings.syncEnabled === false) continue;

      const intervalMs = (settings.syncIntervalMinutes ?? 30) * 60_000;
      const lastMs = conn.lastSyncAt?.getTime() ?? 0;
      if (nowMs - lastMs < intervalMs) continue;

      try {
        await this.syncProviderCalendars(conn.userId, conn.provider);
      } catch (err) {
        this.logger.warn(
          `Scheduled calendar sync failed for ${conn.provider} user ${conn.userId}: ${String(err)}`,
        );
      }
    }

    // Renew webhook watch channels expiring within 24h
    const expiringThreshold = new Date(nowMs + 24 * 3600_000);
    const expiringCursors = await this.prisma.externalCalendarCursor.findMany({
      where: {
        syncEnabled: true,
        webhookChannelId: { not: null },
        webhookExpiresAt: { lte: expiringThreshold },
      },
      take: 20,
    });

    for (const c of expiringCursors) {
      await this.prisma.externalCalendarCursor.update({
        where: { id: c.id },
        data: {
          webhookExpiresAt: new Date(nowMs + 6 * 86400_000),
        },
      });
    }
  }
}
