import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import { localDateTimeToUtc } from '../common/domain/timezone.util';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { SchedulesService } from '../schedules/schedules.service';
import { TaskPriority } from '../shared';
import { TasksService } from '../tasks/tasks.service';
import {
  ApproveEmailCommitmentDto,
  ListEmailsQueryDto,
  UpdateEmailAutomationPrefsDto,
} from './email-intelligence.dto';
import {
  analyzeAndExtractEmail,
  computeEmailContentHash,
  sanitizeUntrustedEmailText,
} from './email-extractor.util';
import {
  fetchGmailIncrementalChanges,
  fetchOutlookIncrementalChanges,
  RawProviderEmail,
} from './email-provider-sync.util';

export interface EmailAutomationPrefs {
  autoCategorize: boolean;
  autoSummarize: boolean;
  autoDraftTasks: boolean;
  autoCreateTrustedEvents: boolean;
  askOnAmbiguous: boolean;
  trustedAutoScheduleRules: Array<{
    category: string;
    enabled: boolean;
    minConfidence: number;
  }>;
}

export const DEFAULT_EMAIL_AUTOMATION_PREFS: EmailAutomationPrefs = {
  autoCategorize: true,
  autoSummarize: true,
  autoDraftTasks: true,
  autoCreateTrustedEvents: false,
  askOnAmbiguous: true,
  trustedAutoScheduleRules: [
    { category: 'LECTURE', enabled: false, minConfidence: 0.85 },
    { category: 'EXAM', enabled: false, minConfidence: 0.9 },
    { category: 'MEETING', enabled: false, minConfidence: 0.85 },
  ],
};

function addMinutesToTimeString(hhmm: string, minutes: number): { hhmm: string; dayOffset: number } {
  const [h, m] = hhmm.split(':').map(Number);
  const total = h * 60 + m + minutes;
  const dayOffset = Math.floor(total / 1440);
  const rem = ((total % 1440) + 1440) % 1440;
  return {
    hhmm: `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`,
    dayOffset,
  };
}

@Injectable()
export class EmailIntelligenceService {
  private readonly logger = new Logger(EmailIntelligenceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly integrationsService: IntegrationsService,
    private readonly tasksService: TasksService,
    private readonly schedulesService: SchedulesService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  private normalizeAutomationPrefs(raw: unknown): EmailAutomationPrefs {
    const obj = (raw as Partial<EmailAutomationPrefs> | null) ?? {};
    return {
      autoCategorize: obj.autoCategorize ?? DEFAULT_EMAIL_AUTOMATION_PREFS.autoCategorize,
      autoSummarize: obj.autoSummarize ?? DEFAULT_EMAIL_AUTOMATION_PREFS.autoSummarize,
      autoDraftTasks: obj.autoDraftTasks ?? DEFAULT_EMAIL_AUTOMATION_PREFS.autoDraftTasks,
      autoCreateTrustedEvents:
        obj.autoCreateTrustedEvents ?? DEFAULT_EMAIL_AUTOMATION_PREFS.autoCreateTrustedEvents,
      askOnAmbiguous: obj.askOnAmbiguous ?? DEFAULT_EMAIL_AUTOMATION_PREFS.askOnAmbiguous,
      trustedAutoScheduleRules: Array.isArray(obj.trustedAutoScheduleRules)
        ? obj.trustedAutoScheduleRules
        : DEFAULT_EMAIL_AUTOMATION_PREFS.trustedAutoScheduleRules,
    };
  }

  private assertEmailProvider(providerRaw: string): 'GMAIL' | 'MICROSOFT_OUTLOOK' {
    const upper = providerRaw.trim().toUpperCase();
    if (upper !== 'GMAIL' && upper !== 'MICROSOFT_OUTLOOK') {
      throw new BadRequestException(
        `Email Intelligence supports GMAIL and MICROSOFT_OUTLOOK (received: ${providerRaw})`,
      );
    }
    return upper;
  }

  async getDashboard(userId: string, query: ListEmailsQueryDto) {
    const emailConnections = await this.prisma.integrationConnection.findMany({
      where: { userId, category: 'EMAIL' },
      include: { emailCursor: true },
      orderBy: { provider: 'asc' },
    });

    const whereMessages: Prisma.EmailMessageWhereInput = {
      userId,
      isDeletedRemote: false,
      ...(query.category ? { category: query.category.toUpperCase() } : {}),
      ...(query.view === 'important' ? { isImportant: true } : {}),
      ...(query.view === 'duplicates' ? { isDuplicate: true } : {}),
      ...(query.view === 'pending'
        ? { commitments: { some: { actionStatus: 'PENDING_APPROVAL' } } }
        : {}),
      ...(query.view === 'clarification'
        ? { commitments: { some: { actionStatus: 'CLARIFICATION_NEEDED' } } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { subject: { contains: query.search, mode: 'insensitive' } },
              { senderEmail: { contains: query.search, mode: 'insensitive' } },
              { summary: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [
      emails,
      pendingCommitments,
      totalEmails,
      importantCount,
      pendingCount,
      clarificationCount,
      draftTasksCount,
      autoScheduledCount,
      duplicateCount,
    ] = await Promise.all([
      this.prisma.emailMessage.findMany({
        where: whereMessages,
        orderBy: { receivedAt: 'desc' },
        take: 60,
        include: {
          commitments: { orderBy: { createdAt: 'asc' } },
        },
      }),
      this.prisma.emailCommitment.findMany({
        where: {
          userId,
          actionStatus: { in: ['PENDING_APPROVAL', 'CLARIFICATION_NEEDED'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
        include: {
          emailMessage: {
            select: { id: true, subject: true, senderEmail: true, receivedAt: true, provider: true },
          },
        },
      }),
      this.prisma.emailMessage.count({ where: { userId, isDeletedRemote: false } }),
      this.prisma.emailMessage.count({ where: { userId, isDeletedRemote: false, isImportant: true } }),
      this.prisma.emailCommitment.count({ where: { userId, actionStatus: 'PENDING_APPROVAL' } }),
      this.prisma.emailCommitment.count({ where: { userId, actionStatus: 'CLARIFICATION_NEEDED' } }),
      this.prisma.emailCommitment.count({ where: { userId, actionStatus: 'DRAFT_CREATED' } }),
      this.prisma.emailCommitment.count({ where: { userId, actionStatus: 'AUTO_SCHEDULED' } }),
      this.prisma.emailMessage.count({ where: { userId, isDeletedRemote: false, isDuplicate: true } }),
    ]);

    return {
      metrics: {
        totalEmails,
        importantCount,
        pendingActionsCount: pendingCount,
        clarificationCount,
        draftTasksCount,
        autoScheduledCount,
        duplicateCount,
      },
      connections: emailConnections.map((c) => ({
        id: c.id,
        provider: c.provider,
        status: c.status,
        accountEmail: c.accountEmail,
        healthStatus: c.healthStatus,
        lastSyncAt: c.lastSyncAt ? c.lastSyncAt.toISOString() : null,
        hasCursor: Boolean(c.emailCursor?.historyIdOrDeltaLink),
        watchExpiresAt: c.emailCursor?.watchExpiresAt
          ? c.emailCursor.watchExpiresAt.toISOString()
          : null,
        automationPrefs: this.normalizeAutomationPrefs(c.emailCursor?.automationPrefs),
      })),
      emails: emails.map((e) => ({
        ...e,
        receivedAt: e.receivedAt.toISOString(),
        processedAt: e.processedAt.toISOString(),
        commitments: e.commitments.map((c) => ({
          ...c,
          confidenceScore: Number(c.confidenceScore),
          deadlineAt: c.deadlineAt ? c.deadlineAt.toISOString() : null,
        })),
      })),
      pendingCommitments: pendingCommitments.map((c) => ({
        ...c,
        confidenceScore: Number(c.confidenceScore),
        deadlineAt: c.deadlineAt ? c.deadlineAt.toISOString() : null,
      })),
    };
  }

  async syncProviderInbox(userId: string, providerRaw: string) {
    const provider = this.assertEmailProvider(providerRaw);
    const startedAt = Date.now();
    const authCtx = await this.integrationsService.getAuthorizedProviderContext(userId, provider);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    const timezone = user?.timezone || 'Asia/Colombo';

    const cursorRow = await this.prisma.emailSyncCursor.upsert({
      where: { connectionId: authCtx.connectionId },
      update: {},
      create: {
        userId,
        connectionId: authCtx.connectionId,
        provider,
        automationPrefs: DEFAULT_EMAIL_AUTOMATION_PREFS as unknown as Prisma.InputJsonValue,
      },
    });
    const prefs = this.normalizeAutomationPrefs(cursorRow.automationPrefs);

    try {
      const incremental =
        provider === 'GMAIL'
          ? await fetchGmailIncrementalChanges({
              accessToken: authCtx.accessToken,
              cursor: cursorRow.historyIdOrDeltaLink,
            })
          : await fetchOutlookIncrementalChanges({
              accessToken: authCtx.accessToken,
              cursor: cursorRow.historyIdOrDeltaLink,
            });

      if (incremental.deletedMessageIds.length > 0) {
        await this.prisma.emailMessage.updateMany({
          where: {
            userId,
            provider,
            providerMessageId: { in: incremental.deletedMessageIds },
          },
          data: { isDeletedRemote: true },
        });
      }

      let ingestedCount = 0;
      for (const rawMsg of incremental.addedMessages) {
        await this.ingestSingleEmail({
          userId,
          connectionId: authCtx.connectionId,
          provider,
          timezone,
          prefs,
          raw: rawMsg,
        });
        ingestedCount += 1;
      }

      await this.prisma.emailSyncCursor.update({
        where: { id: cursorRow.id },
        data: {
          historyIdOrDeltaLink: incremental.nextCursor,
          lastSyncedAt: new Date(),
        },
      });

      await this.integrationsService.markConnectionSyncOutcome({
        connectionId: authCtx.connectionId,
        userId,
        provider,
        success: true,
        itemsProcessed: ingestedCount,
        durationMs: Math.max(0, Date.now() - startedAt),
        details: {
          deletedCount: incremental.deletedMessageIds.length,
          incrementalCursorUpdated: Boolean(incremental.nextCursor),
        },
      });

      return {
        provider,
        ingestedCount,
        deletedCount: incremental.deletedMessageIds.length,
        hasCursor: Boolean(incremental.nextCursor),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Incremental email sync failed';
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

  /**
   * Core ingestion pipeline: untrusted sanitization, prompt-injection stripping,
   * duplicate detection, structured commitment extraction, and hybrid automation.
   */
  async ingestSingleEmail(params: {
    userId: string;
    connectionId: string;
    provider: string;
    timezone: string;
    prefs: EmailAutomationPrefs;
    raw: RawProviderEmail;
  }) {
    const { userId, connectionId, provider, timezone, prefs, raw } = params;
    const sanitized = sanitizeUntrustedEmailText(raw.rawBody);
    const contentHash = computeEmailContentHash({
      senderEmail: raw.senderEmail,
      subject: raw.subject,
      sanitizedBody: sanitized.sanitizedBody,
    });

    const existingSameProviderMsg = await this.prisma.emailMessage.findUnique({
      where: {
        userId_provider_providerMessageId: {
          userId,
          provider,
          providerMessageId: raw.providerMessageId,
        },
      },
      include: { commitments: true },
    });

    // Cross-message duplicate detection
    const duplicateOrigin = await this.prisma.emailMessage.findFirst({
      where: {
        userId,
        contentHash,
        isDeletedRemote: false,
        NOT: {
          AND: [{ provider }, { providerMessageId: raw.providerMessageId }],
        },
      },
      select: { id: true },
    });

    const analyzed = analyzeAndExtractEmail({
      provider,
      providerMessageId: raw.providerMessageId,
      subject: raw.subject,
      senderName: raw.senderName,
      senderEmail: raw.senderEmail,
      sanitizedBody: sanitized.sanitizedBody,
      receivedAt: raw.receivedAt,
      userTimezone: timezone,
    });

    const category = prefs.autoCategorize ? analyzed.category : 'GENERAL';
    const summary = prefs.autoSummarize ? analyzed.summary : null;

    const emailRecord = await this.prisma.emailMessage.upsert({
      where: {
        userId_provider_providerMessageId: {
          userId,
          provider,
          providerMessageId: raw.providerMessageId,
        },
      },
      update: {
        subject: raw.subject.slice(0, 500),
        senderName: raw.senderName?.slice(0, 200) ?? null,
        sanitizedBody: sanitized.sanitizedBody,
        hasAttachments: raw.hasAttachments,
        attachmentNames: raw.attachmentNames,
        category,
        priority: analyzed.priority,
        isImportant: analyzed.isImportant,
        summary,
        contentHash,
        isDuplicate: Boolean(duplicateOrigin),
        duplicateOfId: duplicateOrigin?.id ?? null,
        isDeletedRemote: false,
        injectionFlagged: sanitized.injectionFlagged,
      },
      create: {
        userId,
        connectionId,
        provider,
        providerMessageId: raw.providerMessageId,
        threadId: raw.threadId,
        subject: raw.subject.slice(0, 500),
        senderName: raw.senderName?.slice(0, 200) ?? null,
        senderEmail: raw.senderEmail.slice(0, 255),
        receivedAt: raw.receivedAt,
        snippet: raw.snippet ?? null,
        sanitizedBody: sanitized.sanitizedBody,
        hasAttachments: raw.hasAttachments,
        attachmentNames: raw.attachmentNames,
        category,
        priority: analyzed.priority,
        isImportant: analyzed.isImportant,
        summary,
        contentHash,
        isDuplicate: Boolean(duplicateOrigin),
        duplicateOfId: duplicateOrigin?.id ?? null,
        injectionFlagged: sanitized.injectionFlagged,
      },
    });

    // Never duplicate commitments if message was already ingested and processed
    if (existingSameProviderMsg && existingSameProviderMsg.commitments.length > 0) {
      return emailRecord;
    }

    // Do not auto-create duplicate tasks/events if email is a detected duplicate notice
    if (duplicateOrigin) {
      return emailRecord;
    }

    for (const c of analyzed.commitments) {
      let actionStatus = c.needsClarification ? 'CLARIFICATION_NEEDED' : 'PENDING_APPROVAL';
      let linkedTaskId: string | null = null;
      let linkedScheduleId: string | null = null;
      let errorMessage: string | null = null;

      // Automatic low-risk draft task creation for deadlines, assignments & payments (never overwrites calendar)
      if (
        prefs.autoDraftTasks &&
        (c.kind === 'TASK_DRAFT' || c.kind === 'DEADLINE' || c.kind === 'PAYMENT_REMINDER')
      ) {
        const draftTask = await this.tasksService.create(
          userId,
          {
            title: c.eventTitle,
            description: `Extracted from ${provider} (${raw.senderEmail}). Ref: ${c.sourceEmailRef}`,
            priority:
              analyzed.priority === 'CRITICAL'
                ? TaskPriority.CRITICAL
                : analyzed.priority === 'HIGH'
                  ? TaskPriority.HIGH
                  : TaskPriority.MEDIUM,
            estimatedMinutes: 45,
            ...(c.deadlineAt ? { dueAt: c.deadlineAt.toISOString() } : {}),
          },
          timezone,
        );
        linkedTaskId = draftTask.id;
        actionStatus = 'DRAFT_CREATED';
      }

      // Trusted auto-scheduling ONLY when explicitly opted in + unambiguous date & startTime + rule match
      const matchingRule = prefs.trustedAutoScheduleRules.find(
        (r) =>
          r.category.toUpperCase() === c.eventCategory.toUpperCase() &&
          r.enabled &&
          c.confidenceScore >= r.minConfidence,
      );

      if (
        prefs.autoCreateTrustedEvents &&
        matchingRule &&
        !c.needsClarification &&
        c.localDate &&
        c.startTime &&
        (c.kind === 'CALENDAR_EVENT' || c.kind === 'SCHEDULE_CHANGE')
      ) {
        try {
          const endCalc = c.endTime
            ? { hhmm: c.endTime, dayOffset: 0 }
            : addMinutesToTimeString(c.startTime, 60);
          const startUtc = localDateTimeToUtc(c.localDate, c.startTime, timezone);
          const endDateBase = c.endTime
            ? c.localDate
            : new Date(startUtc.getTime() + 60 * 60_000).toISOString().slice(0, 10);
          const endUtc = c.endTime
            ? localDateTimeToUtc(c.localDate, c.endTime, timezone)
            : new Date(startUtc.getTime() + 60 * 60_000);
          void endCalc;
          void endDateBase;

          const createdTask = await this.tasksService.create(
            userId,
            {
              title: c.eventTitle,
              description: `${c.location ? `Location: ${c.location}. ` : ''}Source: ${c.sourceEmailRef}`,
              priority: TaskPriority.HIGH,
              estimatedMinutes: Math.max(
                15,
                Math.round((endUtc.getTime() - startUtc.getTime()) / 60_000),
              ),
              dueAt: endUtc.toISOString(),
            },
            timezone,
          );
          const createdSched = await this.schedulesService.create(
            userId,
            {
              taskId: createdTask.id,
              startAt: startUtc.toISOString(),
              endAt: endUtc.toISOString(),
              allowOverlap: false,
            },
            timezone,
          );
          linkedTaskId = createdTask.id;
          linkedScheduleId = createdSched.id;
          actionStatus = 'AUTO_SCHEDULED';
        } catch (err) {
          // Conflict or transition failure falls back safely to user approval queue
          errorMessage = err instanceof Error ? err.message : 'Auto-schedule skipped due to conflict';
          actionStatus = 'PENDING_APPROVAL';
        }
      }

      await this.prisma.emailCommitment.create({
        data: {
          userId,
          emailMessageId: emailRecord.id,
          kind: c.kind,
          eventTitle: c.eventTitle,
          eventCategory: c.eventCategory,
          localDate: c.localDate,
          startTime: c.startTime,
          endTime: c.endTime,
          timezone: c.timezone,
          location: c.location,
          deadlineAt: c.deadlineAt,
          sourceEmailRef: c.sourceEmailRef,
          confidenceScore: c.confidenceScore,
          needsClarification: c.needsClarification,
          clarificationQuestion: c.clarificationQuestion,
          actionStatus,
          linkedTaskId,
          linkedScheduleId,
          errorMessage,
        },
      });
    }

    return emailRecord;
  }

  async approveCommitment(
    userId: string,
    commitmentId: string,
    dto: ApproveEmailCommitmentDto,
  ) {
    const commitment = await this.prisma.emailCommitment.findFirst({
      where: { id: commitmentId, userId },
      include: { emailMessage: true },
    });
    if (!commitment) throw new NotFoundException('Email commitment not found');
    if (
      commitment.actionStatus === 'APPROVED_EXECUTED' ||
      commitment.actionStatus === 'AUTO_SCHEDULED'
    ) {
      throw new BadRequestException('Commitment has already been applied');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    const timezone = user?.timezone || commitment.timezone || 'Asia/Colombo';

    const localDate = dto.localDate ?? commitment.localDate;
    const startTime = dto.startTime ?? commitment.startTime;
    const mode =
      dto.mode ??
      (commitment.kind === 'CALENDAR_EVENT' || commitment.kind === 'SCHEDULE_CHANGE'
        ? 'CALENDAR_EVENT'
        : 'TASK_ONLY');

    if (mode === 'CALENDAR_EVENT') {
      if (!localDate || !startTime) {
        throw new BadRequestException(
          'Date and start time are required to add this commitment to the calendar.',
        );
      }
      const durationMinutes = dto.durationMinutes ?? 60;
      const startUtc = localDateTimeToUtc(localDate, startTime, timezone);
      const endUtc = dto.endTime
        ? localDateTimeToUtc(localDate, dto.endTime, timezone)
        : new Date(startUtc.getTime() + durationMinutes * 60_000);

      if (endUtc <= startUtc) {
        throw new BadRequestException('End time must be after start time');
      }

      const taskId =
        commitment.linkedTaskId ??
        (
          await this.tasksService.create(
            userId,
            {
              title: commitment.eventTitle,
              description: `${commitment.location ? `Location: ${commitment.location}. ` : ''}Source: ${commitment.sourceEmailRef}`,
              priority: TaskPriority.HIGH,
              estimatedMinutes: Math.round((endUtc.getTime() - startUtc.getTime()) / 60_000),
              dueAt: endUtc.toISOString(),
            },
            timezone,
          )
        ).id;

      const schedule = await this.schedulesService.create(
        userId,
        {
          taskId,
          startAt: startUtc.toISOString(),
          endAt: endUtc.toISOString(),
          allowOverlap: false,
        },
        timezone,
      );

      return this.prisma.emailCommitment.update({
        where: { id: commitment.id },
        data: {
          localDate,
          startTime,
          endTime: dto.endTime ?? commitment.endTime,
          needsClarification: false,
          actionStatus: 'APPROVED_EXECUTED',
          linkedTaskId: taskId,
          linkedScheduleId: schedule.id,
          errorMessage: null,
        },
      });
    }

    // TASK_ONLY mode
    const dueUtc =
      localDate ? localDateTimeToUtc(localDate, startTime ?? '17:00', timezone) : commitment.deadlineAt;
    const task =
      commitment.linkedTaskId
        ? await this.prisma.task.findFirst({ where: { id: commitment.linkedTaskId, userId } })
        : await this.tasksService.create(
            userId,
            {
              title: commitment.eventTitle,
              description: `From email: ${commitment.emailMessage.subject} (${commitment.sourceEmailRef})`,
              priority: TaskPriority.HIGH,
              estimatedMinutes: dto.durationMinutes ?? 45,
              ...(dueUtc ? { dueAt: dueUtc.toISOString() } : {}),
            },
            timezone,
          );

    return this.prisma.emailCommitment.update({
      where: { id: commitment.id },
      data: {
        localDate: localDate ?? null,
        startTime: startTime ?? null,
        needsClarification: false,
        actionStatus: 'APPROVED_EXECUTED',
        linkedTaskId: task?.id ?? commitment.linkedTaskId,
        errorMessage: null,
      },
    });
  }

  async rejectCommitment(userId: string, commitmentId: string) {
    const commitment = await this.prisma.emailCommitment.findFirst({
      where: { id: commitmentId, userId },
    });
    if (!commitment) throw new NotFoundException('Email commitment not found');

    return this.prisma.emailCommitment.update({
      where: { id: commitment.id },
      data: { actionStatus: 'REJECTED' },
    });
  }

  async updateAutomationPrefs(
    userId: string,
    providerRaw: string,
    dto: UpdateEmailAutomationPrefsDto,
  ) {
    const provider = this.assertEmailProvider(providerRaw);
    const conn = await this.prisma.integrationConnection.findUnique({
      where: { userId_provider: { userId, provider } },
      include: { emailCursor: true },
    });
    if (!conn) {
      throw new NotFoundException(`No ${provider} connection found for current user`);
    }

    const current = this.normalizeAutomationPrefs(conn.emailCursor?.automationPrefs);
    const nextPrefs: EmailAutomationPrefs = {
      ...current,
      ...(dto.autoCategorize !== undefined ? { autoCategorize: dto.autoCategorize } : {}),
      ...(dto.autoSummarize !== undefined ? { autoSummarize: dto.autoSummarize } : {}),
      ...(dto.autoDraftTasks !== undefined ? { autoDraftTasks: dto.autoDraftTasks } : {}),
      ...(dto.autoCreateTrustedEvents !== undefined
        ? { autoCreateTrustedEvents: dto.autoCreateTrustedEvents }
        : {}),
      ...(dto.askOnAmbiguous !== undefined ? { askOnAmbiguous: dto.askOnAmbiguous } : {}),
      ...(dto.trustedAutoScheduleRules !== undefined
        ? { trustedAutoScheduleRules: dto.trustedAutoScheduleRules }
        : {}),
    };

    const cursor = await this.prisma.emailSyncCursor.upsert({
      where: { connectionId: conn.id },
      update: { automationPrefs: nextPrefs as unknown as Prisma.InputJsonValue },
      create: {
        userId,
        connectionId: conn.id,
        provider,
        automationPrefs: nextPrefs as unknown as Prisma.InputJsonValue,
      },
    });

    return {
      provider,
      automationPrefs: this.normalizeAutomationPrefs(cursor.automationPrefs),
    };
  }

  async handlePushWebhook(params: {
    provider: 'GMAIL' | 'MICROSOFT_OUTLOOK';
    webhookToken?: string;
    accountEmailOrResourceId?: string;
  }) {
    const expectedSecret = (
      this.configService?.get<string>('INTEGRATION_WEBHOOK_SECRET') ??
      process.env.INTEGRATION_WEBHOOK_SECRET ??
      ''
    ).trim();

    if (!expectedSecret) {
      throw new UnauthorizedException('Webhook secret is not configured');
    }
    const provided = (params.webhookToken ?? '').trim();
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expectedSecret, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid webhook signature token');
    }

    if (!params.accountEmailOrResourceId) {
      return { processed: 0 };
    }

    const cursors = await this.prisma.emailSyncCursor.findMany({
      where: {
        provider: params.provider,
        OR: [
          { watchResourceId: params.accountEmailOrResourceId },
          {
            connection: {
              accountEmail: params.accountEmailOrResourceId.toLowerCase(),
              status: 'CONNECTED',
            },
          },
        ],
      },
      take: 5,
    });

    let synced = 0;
    for (const c of cursors) {
      try {
        await this.syncProviderInbox(c.userId, params.provider);
        synced += 1;
      } catch (err) {
        this.logger.warn(`Push sync failed for ${c.provider} user ${c.userId}: ${String(err)}`);
      }
    }
    return { processed: synced };
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async scheduledIncrementalSyncFallback() {
    const activeEmailConnections = await this.prisma.integrationConnection.findMany({
      where: { category: 'EMAIL', status: 'CONNECTED' },
      include: { emailCursor: true },
    });

    const nowMs = Date.now();
    for (const conn of activeEmailConnections) {
      const settings = (conn.settingsJson as { syncEnabled?: boolean; syncIntervalMinutes?: number } | null) ?? {};
      if (settings.syncEnabled === false) continue;

      const intervalMs = (settings.syncIntervalMinutes ?? 30) * 60_000;
      const lastSyncedMs = conn.emailCursor?.lastSyncedAt?.getTime() ?? 0;
      if (nowMs - lastSyncedMs < intervalMs) continue;

      try {
        await this.syncProviderInbox(conn.userId, conn.provider);
      } catch (err) {
        this.logger.warn(
          `Scheduled incremental sync fallback failed for ${conn.provider} user ${conn.userId}: ${String(err)}`,
        );
      }
    }
  }
}
