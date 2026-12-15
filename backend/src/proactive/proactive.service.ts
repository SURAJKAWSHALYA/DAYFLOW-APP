import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma, ScheduleStatus as PrismaScheduleStatus } from '@prisma/client';
import { AnalyticsService } from '../analytics/analytics.service';
import {
  addDaysToDateString,
  getLocalDayBoundsUtc,
  toLocalDateString,
} from '../common/domain/timezone.util';
import { isValidIanaTimeZone } from '../common/validators/is-iana-timezone.validator';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { SchedulesService } from '../schedules/schedules.service';
import { DEFAULT_TIMEZONE, NotificationType } from '../shared';
import {
  analyzeProactiveSignals,
  shouldSuppressRecommendationType,
} from './proactive-analyzer.util';
import { ProactiveFeedbackDto, UpdateProactivePrefsDto } from './proactive.dto';

@Injectable()
export class ProactiveService {
  private readonly logger = new Logger(ProactiveService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly schedulesService: SchedulesService,
    private readonly analyticsService: AnalyticsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private async ensurePreferences(userId: string) {
    return this.prisma.proactivePreference.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        enabled: true,
        notifyHighPriorityOnly: true,
        autoBookFocusSlots: false,
        mutedTypes: [],
        typeFeedbackStats: {},
      },
    });
  }

  async generateRecommendationsForUser(userId: string, timezoneOverride?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        preferences: true,
        notificationPreferences: true,
        proactivePreferences: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');

    const safeTz =
      timezoneOverride && isValidIanaTimeZone(timezoneOverride)
        ? timezoneOverride
        : isValidIanaTimeZone(user.timezone)
          ? user.timezone
          : DEFAULT_TIMEZONE;

    const proactivePrefs = user.proactivePreferences ?? (await this.ensurePreferences(userId));
    const now = new Date();
    const todayLocal = toLocalDateString(now, safeTz);
    const tomorrowLocal = addDaysToDateString(todayLocal, 1);

    const { startUtc: todayStart } = getLocalDayBoundsUtc(todayLocal, safeTz);
    const { endUtc: tomorrowEnd } = getLocalDayBoundsUtc(tomorrowLocal, safeTz);
    const horizon7d = new Date(now.getTime() + 7 * 86400_000);

    const [
      tasks,
      schedules,
      externalEvents,
      projects,
      pendingEmailCommitments,
      todayReview,
      weeklySummary,
    ] = await Promise.all([
      this.prisma.task.findMany({
        where: { userId, deletedAt: null },
        select: {
          id: true,
          title: true,
          priority: true,
          status: true,
          estimatedMinutes: true,
          dueAt: true,
          projectId: true,
        },
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
        take: 150,
      }),
      this.prisma.taskSchedule.findMany({
        where: {
          userId,
          scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
          endAt: { gte: todayStart },
          startAt: { lte: tomorrowEnd },
        },
        include: {
          task: { select: { id: true, title: true, status: true } },
        },
        orderBy: { startAt: 'asc' },
      }),
      this.prisma.externalCalendarEvent.findMany({
        where: {
          userId,
          isDeletedRemote: false,
          status: { not: 'CANCELLED' },
          endAt: { gte: todayStart },
          startAt: { lte: tomorrowEnd },
        },
        orderBy: { startAt: 'asc' },
      }),
      this.prisma.project.findMany({
        where: { userId, status: 'ACTIVE' },
        include: {
          tasks: {
            where: { deletedAt: null, status: { not: 'CANCELLED' } },
            select: { id: true, status: true },
          },
        },
      }),
      this.prisma.emailCommitment.findMany({
        where: {
          userId,
          actionStatus: { in: ['PENDING_APPROVAL', 'CLARIFICATION_NEEDED'] },
        },
        select: { id: true, eventTitle: true, actionStatus: true },
        take: 20,
      }),
      this.prisma.dailyReview.findUnique({
        where: { userId_reviewDate: { userId, reviewDate: new Date(`${todayLocal}T00:00:00.000Z`) } },
      }),
      this.analyticsService.getSummary(userId, safeTz, 'weekly', todayLocal),
    ]);

    const analysis = analyzeProactiveSignals({
      userId,
      now,
      timezone: safeTz,
      workDayStart: user.preferences?.workDayStart ?? '08:00',
      workDayEnd: user.preferences?.workDayEnd ?? '22:00',
      tasks,
      schedules: schedules.map((s) => ({
        id: s.id,
        taskId: s.taskId,
        taskTitle: s.task.title,
        startAt: s.startAt,
        endAt: s.endAt,
        scheduleStatus: s.scheduleStatus,
        taskStatus: s.task.status,
      })),
      externalEvents: externalEvents.map((e) => ({
        id: e.id,
        provider: e.provider,
        title: e.title,
        startAt: e.startAt,
        endAt: e.endAt,
      })),
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        deadline: p.deadline,
        totalTasks: p.tasks.length,
        completedTasks: p.tasks.filter((t) => t.status === 'COMPLETED').length,
      })),
      pendingEmailCommitments,
      weeklyAnalytics: {
        productivityScore: weeklySummary.productivityScore,
        completedTasks: weeklySummary.metrics.completedTasks,
        totalTasks: weeklySummary.metrics.totalEligibleTasks,
        taskCompletionRate: weeklySummary.metrics.taskCompletionRate,
        timeCompletionRate: weeklySummary.metrics.timeCompletionRate,
        totalFocusMinutes: weeklySummary.focusMinutes,
      },
      tomorrowPlanned: Boolean(todayReview?.tomorrowPlanned),
    });

    const feedbackStats =
      (proactivePrefs.typeFeedbackStats as Record<
        string,
        { helpful?: number; notHelpful?: number }
      > | null) ?? {};
    const mutedSet = new Set(proactivePrefs.mutedTypes ?? []);

    for (const candidate of analysis.candidates) {
      if (mutedSet.has(candidate.type)) continue;
      if (shouldSuppressRecommendationType(candidate.type, candidate.priority, feedbackStats)) {
        continue;
      }

      const existing = await this.prisma.proactiveRecommendation.findUnique({
        where: { dedupeKey: candidate.dedupeKey },
      });

      if (existing) {
        // Keep dismissed/applied status intact; refresh evidence & message only if still ACTIVE
        if (existing.status === 'ACTIVE') {
          await this.prisma.proactiveRecommendation.update({
            where: { id: existing.id },
            data: {
              priority: candidate.priority,
              title: candidate.title,
              message: candidate.message,
              explanation: candidate.explanation,
              evidenceJson: candidate.evidence as Prisma.InputJsonValue,
              suggestedAction: (candidate.suggestedAction ?? null) as Prisma.InputJsonValue,
            },
          });
        }
        continue;
      }

      const created = await this.prisma.proactiveRecommendation.create({
        data: {
          userId,
          type: candidate.type,
          dedupeKey: candidate.dedupeKey,
          priority: candidate.priority,
          title: candidate.title,
          message: candidate.message,
          explanation: candidate.explanation,
          evidenceJson: candidate.evidence as Prisma.InputJsonValue,
          suggestedAction: (candidate.suggestedAction ?? null) as Prisma.InputJsonValue,
          status: 'ACTIVE',
          localDate: analysis.localDate,
        },
      });

      // Opt-in low-risk focus block booking (never modifies existing schedules)
      if (
        proactivePrefs.autoBookFocusSlots &&
        candidate.type === 'RESCHEDULE_SUGGESTION' &&
        candidate.suggestedAction?.taskId &&
        candidate.suggestedAction.startAt &&
        candidate.suggestedAction.endAt
      ) {
        try {
          await this.schedulesService.create(
            userId,
            {
              taskId: candidate.suggestedAction.taskId,
              startAt: candidate.suggestedAction.startAt,
              endAt: candidate.suggestedAction.endAt,
              allowOverlap: false,
            },
            safeTz,
          );
          await this.prisma.proactiveRecommendation.update({
            where: { id: created.id },
            data: { status: 'AUTO_APPLIED' },
          });
        } catch {
          // Conflict or invalid transition keeps recommendation as ACTIVE for manual approval
        }
      }
    }

    void horizon7d;
    return analysis;
  }

  async getBriefing(userId: string, timezoneOverride?: string, refresh = true) {
    const prefs = await this.ensurePreferences(userId);
    let analysisSummary:
      | {
          localDate: string;
          tomorrowLocal: string;
          freeWindows: Array<{
            localStart: string;
            localEnd: string;
            durationMinutes: number;
            label: string;
          }>;
          workloadSummary: {
            requiredMinutes: number;
            availableMinutes: number;
            overloaded: boolean;
          };
          briefingSummary: {
            importantTomorrowCount: number;
            todayScheduledCount: number;
            overdueCount: number;
            upcomingDeadlineCount: number;
            freeWindowMinutes: number;
          };
        }
      | undefined;

    if (prefs.enabled && refresh) {
      const generated = await this.generateRecommendationsForUser(userId, timezoneOverride);
      analysisSummary = {
        localDate: generated.localDate,
        tomorrowLocal: generated.tomorrowLocal,
        freeWindows: generated.freeWindows.map((w) => ({
          localStart: w.localStart,
          localEnd: w.localEnd,
          durationMinutes: w.durationMinutes,
          label: w.label,
        })),
        workloadSummary: generated.workloadSummary,
        briefingSummary: generated.briefingSummary,
      };
    }

    const [activeRecommendations, history, allRated] = await Promise.all([
      this.prisma.proactiveRecommendation.findMany({
        where: { userId, status: { in: ['ACTIVE', 'AUTO_APPLIED'] } },
        orderBy: [{ createdAt: 'desc' }],
        take: 25,
      }),
      this.prisma.proactiveRecommendation.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }],
        take: 40,
      }),
      this.prisma.proactiveRecommendation.findMany({
        where: { userId, feedback: { not: null } },
        select: { feedback: true, status: true },
      }),
    ]);

    const helpfulCount = allRated.filter((r) => r.feedback === 'HELPFUL').length;
    const notHelpfulCount = allRated.filter((r) => r.feedback === 'NOT_HELPFUL').length;
    const dismissedCount = allRated.filter((r) => r.feedback === 'DISMISSED').length;
    const appliedCount = history.filter(
      (h) => h.status === 'APPLIED' || h.status === 'AUTO_APPLIED',
    ).length;
    const totalUsefulnessVotes = helpfulCount + notHelpfulCount;
    const helpfulRatePercentage =
      totalUsefulnessVotes > 0 ? Math.round((helpfulCount / totalUsefulnessVotes) * 100) : null;

    return {
      preferences: prefs,
      briefing: analysisSummary ?? null,
      recommendations: activeRecommendations,
      history,
      usefulnessMetrics: {
        helpfulCount,
        notHelpfulCount,
        dismissedCount,
        appliedCount,
        totalRated: allRated.length,
        helpfulRatePercentage,
      },
    };
  }

  private async incrementFeedbackStat(
    userId: string,
    type: string,
    kind: 'helpful' | 'notHelpful',
  ) {
    const prefs = await this.ensurePreferences(userId);
    const stats =
      (prefs.typeFeedbackStats as Record<string, { helpful?: number; notHelpful?: number }> | null) ??
      {};
    const entry = stats[type] ?? { helpful: 0, notHelpful: 0 };
    const nextStats = {
      ...stats,
      [type]: {
        helpful: (entry.helpful ?? 0) + (kind === 'helpful' ? 1 : 0),
        notHelpful: (entry.notHelpful ?? 0) + (kind === 'notHelpful' ? 1 : 0),
      },
    };
    await this.prisma.proactivePreference.update({
      where: { userId },
      data: { typeFeedbackStats: nextStats as Prisma.InputJsonValue },
    });
  }

  async submitFeedback(userId: string, id: string, dto: ProactiveFeedbackDto) {
    const rec = await this.prisma.proactiveRecommendation.findFirst({
      where: { id, userId },
    });
    if (!rec) throw new NotFoundException('Recommendation not found');

    const shouldClose = dto.feedback === 'DISMISSED' || dto.feedback === 'NOT_HELPFUL';
    const updated = await this.prisma.proactiveRecommendation.update({
      where: { id: rec.id },
      data: {
        feedback: dto.feedback,
        feedbackNote: dto.note?.trim() || null,
        feedbackAt: new Date(),
        ...(shouldClose ? { status: 'DISMISSED' } : {}),
      },
    });

    if (dto.feedback === 'HELPFUL') {
      await this.incrementFeedbackStat(userId, rec.type, 'helpful');
    } else if (dto.feedback === 'NOT_HELPFUL') {
      await this.incrementFeedbackStat(userId, rec.type, 'notHelpful');
    }

    return updated;
  }

  async applyRecommendation(userId: string, id: string) {
    const rec = await this.prisma.proactiveRecommendation.findFirst({
      where: { id, userId },
    });
    if (!rec) throw new NotFoundException('Recommendation not found');
    if (rec.status !== 'ACTIVE') {
      throw new BadRequestException(`Recommendation is already ${rec.status.toLowerCase()}`);
    }

    const action = (rec.suggestedAction as Record<string, unknown> | null) ?? {};
    if (action.actionType !== 'BOOK_FOCUS_BLOCK') {
      throw new BadRequestException('Recommendation does not contain a schedulable action');
    }

    const taskId = String(action.taskId || '');
    const startAt = String(action.startAt || '');
    const endAt = String(action.endAt || '');
    if (!taskId || !startAt || !endAt) {
      throw new BadRequestException('Missing schedule parameters on recommendation');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    const schedule = await this.schedulesService.create(
      userId,
      { taskId, startAt, endAt, allowOverlap: false },
      user?.timezone || DEFAULT_TIMEZONE,
    );

    const updated = await this.prisma.proactiveRecommendation.update({
      where: { id: rec.id },
      data: {
        status: 'APPLIED',
        feedback: 'HELPFUL',
        feedbackAt: new Date(),
      },
    });
    await this.incrementFeedbackStat(userId, rec.type, 'helpful');

    return { recommendation: updated, schedule };
  }

  async updatePreferences(userId: string, dto: UpdateProactivePrefsDto) {
    await this.ensurePreferences(userId);
    return this.prisma.proactivePreference.update({
      where: { userId },
      data: {
        ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
        ...(dto.notifyHighPriorityOnly !== undefined
          ? { notifyHighPriorityOnly: dto.notifyHighPriorityOnly }
          : {}),
        ...(dto.autoBookFocusSlots !== undefined
          ? { autoBookFocusSlots: dto.autoBookFocusSlots }
          : {}),
        ...(dto.mutedTypes !== undefined ? { mutedTypes: dto.mutedTypes } : {}),
      },
    });
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async deliverProactiveRemindersCron() {
    const users = await this.prisma.user.findMany({
      where: {
        OR: [
          { proactivePreferences: { is: null } },
          { proactivePreferences: { is: { enabled: true } } },
        ],
      },
      include: {
        proactivePreferences: true,
        notificationPreferences: true,
      },
    });

    for (const u of users) {
      try {
        await this.generateRecommendationsForUser(u.id, u.timezone);

        // Respect notification preferences (do not spam users who disabled alerts)
        if (u.notificationPreferences?.overdueAlertsEnabled === false) {
          continue;
        }

        const highPriorityOnly = u.proactivePreferences?.notifyHighPriorityOnly ?? true;
        const allowedPriorities = highPriorityOnly
          ? ['CRITICAL', 'HIGH']
          : ['CRITICAL', 'HIGH', 'MEDIUM'];

        const unnotified = await this.prisma.proactiveRecommendation.findFirst({
          where: {
            userId: u.id,
            status: 'ACTIVE',
            notifiedAt: null,
            priority: { in: allowedPriorities },
          },
          orderBy: { createdAt: 'desc' },
        });

        if (unnotified) {
          await this.notificationsService.createIdempotentNotification({
            userId: u.id,
            title: unnotified.title,
            body: unnotified.message,
            notificationType: NotificationType.OVERDUE_ALERT,
            dedupeKey: `${unnotified.dedupeKey}:notif`,
            scheduledAt: new Date(),
            timezone: u.timezone || DEFAULT_TIMEZONE,
          });
          await this.prisma.proactiveRecommendation.update({
            where: { id: unnotified.id },
            data: { notifiedAt: new Date() },
          });
        }
      } catch (err) {
        this.logger.warn(`Proactive check failed for user ${u.id}: ${String(err)}`);
      }
    }
  }
}
