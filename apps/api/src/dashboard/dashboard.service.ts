import { Injectable } from '@nestjs/common';
import {
  FocusSessionStatus,
  FocusSessionType,
  HabitLogStatus,
  TaskStatus,
} from '@dayflow/shared';
import { AnalyticsService } from '../analytics/analytics.service';
import { computeCompletionMetrics } from '../common/domain/analytics-logic.util';
import {
  getLocalDayBoundsUtc,
  localDateTimeToUtc,
  toLocalDateString,
} from '../common/domain/timezone.util';
import { HabitsService } from '../habits/habits.service';
import { GoalsService } from '../goals/goals.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analyticsService: AnalyticsService,
    private readonly habitsService: HabitsService,
    private readonly goalsService: GoalsService,
  ) {}

  async getDashboard(userId: string, timezone: string) {
    const now = new Date();
    const todayLocal = toLocalDateString(now, timezone);
    const { startUtc, endUtc } = getLocalDayBoundsUtc(todayLocal, timezone);

    const [
      userPrefs,
      todaySchedules,
      dueTodayTasks,
      allPendingCount,
      overdueTasks,
      upcomingDeadlines,
      nextScheduledBlock,
      todayFocusSessions,
      weeklyAnalytics,
      habits,
      goals,
    ] = await Promise.all([
      this.prisma.userPreference.findUnique({ where: { userId } }),
      this.prisma.taskSchedule.findMany({
        where: {
          userId,
          scheduleStatus: { not: 'CANCELLED' },
          startAt: { gte: startUtc, lte: endUtc },
        },
        include: { task: { include: { category: true } } },
        orderBy: { startAt: 'asc' },
      }),
      this.prisma.task.findMany({
        where: {
          userId,
          deletedAt: null,
          dueAt: { gte: startUtc, lte: endUtc },
        },
        include: { category: true },
      }),
      this.prisma.task.count({
        where: {
          userId,
          deletedAt: null,
          parentTaskId: null,
          status: { in: ['PENDING', 'SCHEDULED', 'IN_PROGRESS', 'DEFERRED'] },
        },
      }),
      this.prisma.task.findMany({
        where: {
          userId,
          deletedAt: null,
          dueAt: { lt: now },
          status: { notIn: ['COMPLETED', 'CANCELLED'] },
        },
        orderBy: { dueAt: 'asc' },
        take: 10,
        include: { category: { select: { name: true, color: true } } },
      }),
      this.prisma.task.findMany({
        where: {
          userId,
          deletedAt: null,
          dueAt: { gte: now },
          status: { notIn: ['COMPLETED', 'CANCELLED'] },
        },
        orderBy: { dueAt: 'asc' },
        take: 6,
        include: { category: { select: { name: true, color: true } } },
      }),
      this.prisma.taskSchedule.findFirst({
        where: {
          userId,
          scheduleStatus: { not: 'CANCELLED' },
          startAt: { gte: now, lte: endUtc },
        },
        orderBy: { startAt: 'asc' },
        include: { task: { include: { category: true } } },
      }),
      this.prisma.focusSession.findMany({
        where: {
          userId,
          status: FocusSessionStatus.COMPLETED as never,
          sessionType: { not: FocusSessionType.BREAK as never },
          startedAt: { gte: startUtc, lte: endUtc },
        },
      }),
      this.analyticsService.getSummary(userId, timezone, 'weekly', todayLocal),
      this.habitsService.findAll(userId, timezone, false),
      this.goalsService.findAll(userId),
    ]);

    // Deduplicate today's tasks
    const taskMap = new Map<string, (typeof dueTodayTasks)[number]>();
    for (const t of dueTodayTasks) taskMap.set(t.id, t);
    for (const s of todaySchedules) taskMap.set(s.task.id, s.task);
    const todayTasks = Array.from(taskMap.values());

    const dailyMetrics = computeCompletionMetrics(
      todayTasks.map((t) => ({
        status: t.status as unknown as TaskStatus,
        estimatedMinutes: t.estimatedMinutes,
        actualMinutes: t.actualMinutes,
      })),
    );

    // Calculate available time remaining today based on workDayEnd and remaining scheduled blocks
    const workEndUtc = localDateTimeToUtc(
      todayLocal,
      userPrefs?.workDayEnd ?? '22:00',
      timezone,
    );
    const remainingWindowMins = Math.max(
      0,
      Math.floor((workEndUtc.getTime() - now.getTime()) / 60000),
    );
    const remainingScheduledMins = todaySchedules
      .filter((s) => s.endAt > now)
      .reduce((sum, s) => {
        const effectiveStart = s.startAt > now ? s.startAt : now;
        return sum + Math.max(0, Math.floor((s.endAt.getTime() - effectiveStart.getTime()) / 60000));
      }, 0);
    const availableMinutesToday = Math.max(0, remainingWindowMins - remainingScheduledMins);

    const todayFocusMinutes = todayFocusSessions.reduce(
      (sum, f) => sum + f.durationMinutes,
      0,
    );
    const maxHabitStreak = habits.reduce(
      (max, h) => Math.max(max, h.currentStreak),
      0,
    );
    const completedHabitsToday = habits.filter(
      (h) => h.todayStatus === (HabitLogStatus.COMPLETED as never),
    ).length;

    return {
      todayLocal,
      timezone,
      dailyCompletionPercentage: dailyMetrics.taskCompletionRate,
      dailyTimeCompletionPercentage: dailyMetrics.timeCompletionRate,
      completedTasksCount: dailyMetrics.completedTasks,
      pendingTasksCount: allPendingCount,
      overdueTasksCount: overdueTasks.length,
      overdueTasks,
      upcomingDeadlines,
      nextScheduledTask: nextScheduledBlock,
      availableMinutesToday,
      currentStreak: maxHabitStreak,
      weeklyProductivityScore: weeklyAnalytics.productivityScore,
      focusSummary: {
        todayMinutes: todayFocusMinutes,
        dailyTargetMinutes: userPrefs?.dailyFocusTarget ?? 120,
      },
      habitProgress: {
        completedToday: completedHabitsToday,
        totalActive: habits.length,
        habits: habits.slice(0, 6),
      },
      goalProgress: goals.slice(0, 5),
      todaySchedules,
    };
  }
}
