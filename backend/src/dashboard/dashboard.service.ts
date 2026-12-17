import { Injectable } from '@nestjs/common';
import {
  DEFAULT_TIMEZONE,
  FocusSessionStatus,
  FocusSessionType,
  HabitLogStatus,
  TaskStatus,
} from '../shared';
import { AnalyticsService } from '../analytics/analytics.service';
import { computeCompletionMetrics } from '../common/domain/analytics-logic.util';
import {
  getLocalDayBoundsUtc,
  localDateTimeToUtc,
  toLocalDateString,
  toLocalTimeString,
} from '../common/domain/timezone.util';
import { isValidIanaTimeZone } from '../common/validators/is-iana-timezone.validator';
import { HabitsService } from '../habits/habits.service';
import { GoalsService } from '../goals/goals.service';
import { PrismaService } from '../prisma/prisma.service';

export interface DashboardInsight {
  id: string;
  tone: 'positive' | 'warning' | 'info';
  fact: string;
  recommendation: string;
  actionHref: string;
  actionLabel: string;
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analyticsService: AnalyticsService,
    private readonly habitsService: HabitsService,
    private readonly goalsService: GoalsService,
  ) {}

  async getDashboard(userId: string, timezone: string) {
    const safeTz = isValidIanaTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
    const now = new Date();
    const todayLocal = toLocalDateString(now, safeTz);
    const localHour = Number(toLocalTimeString(now, safeTz).slice(0, 2));
    const greetingPeriod =
      localHour < 12 ? 'morning' : localHour < 17 ? 'afternoon' : 'evening';
    const { startUtc, endUtc } = getLocalDayBoundsUtc(todayLocal, safeTz);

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
      activeProjectsRaw,
      unreadNotifications,
      unreadNotificationsCount,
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
      this.analyticsService.getSummary(userId, safeTz, 'weekly', todayLocal),
      this.habitsService.findAll(userId, safeTz, false),
      this.goalsService.findAll(userId),
      this.prisma.project.findMany({
        where: { userId, status: 'ACTIVE' },
        orderBy: { updatedAt: 'desc' },
        take: 4,
        select: {
          id: true,
          name: true,
          deadline: true,
          tasks: {
            where: { deletedAt: null, status: { not: 'CANCELLED' } },
            select: { status: true },
          },
        },
      }),
      this.prisma.notification.findMany({
        where: { userId, status: 'SENT', readAt: null },
        orderBy: { scheduledAt: 'desc' },
        take: 3,
        select: {
          id: true,
          title: true,
          body: true,
          notificationType: true,
          scheduledAt: true,
        },
      }),
      this.prisma.notification.count({
        where: { userId, status: 'SENT', readAt: null },
      }),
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
      safeTz,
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
    const dailyFocusTarget = userPrefs?.dailyFocusTarget ?? 120;

    const activeProjects = activeProjectsRaw.map((p) => {
      const totalTasks = p.tasks.length;
      const completedTasks = p.tasks.filter((t) => t.status === 'COMPLETED').length;
      const progressPercentage =
        totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100);
      return {
        id: p.id,
        name: p.name,
        deadline: p.deadline,
        totalTasks,
        completedTasks,
        progressPercentage,
      };
    });

    const sortedTodayTasks = [...todayTasks]
      .sort((a, b) => {
        const aDone = a.status === 'COMPLETED' ? 1 : 0;
        const bDone = b.status === 'COMPLETED' ? 1 : 0;
        return aDone - bDone;
      })
      .slice(0, 8);

    const aiInsights: DashboardInsight[] = [];
    if (overdueTasks.length > 0) {
      aiInsights.push({
        id: 'overdue-alert',
        tone: 'warning',
        fact: `You have ${overdueTasks.length} overdue task${overdueTasks.length === 1 ? '' : 's'} (oldest: "${overdueTasks[0].title}").`,
        recommendation:
          'Reschedule, split, or cancel overdue items in Daily Planner so today stays realistic.',
        actionHref: '/planner',
        actionLabel: 'Review in Planner',
      });
    }

    const remainingFocus = Math.max(0, dailyFocusTarget - todayFocusMinutes);
    if (remainingFocus > 0 && availableMinutesToday > 0) {
      aiInsights.push({
        id: 'focus-capacity',
        tone: 'info',
        fact: `You logged ${todayFocusMinutes}m of your ${dailyFocusTarget}m focus target, with ${availableMinutesToday}m unscheduled today.`,
        recommendation:
          remainingFocus <= availableMinutesToday
            ? `Start a 25m Pomodoro session to chip away at your remaining ${remainingFocus}m target.`
            : `Your remaining ${remainingFocus}m target exceeds today's ${availableMinutesToday}m window—prioritize Must-Do tasks only.`,
        actionHref: '/focus',
        actionLabel: 'Open Focus Room',
      });
    } else if (todayFocusMinutes >= dailyFocusTarget && dailyFocusTarget > 0) {
      aiInsights.push({
        id: 'focus-hit',
        tone: 'positive',
        fact: `You reached ${todayFocusMinutes}m of focus today (target: ${dailyFocusTarget}m).`,
        recommendation: 'Wrap up remaining light tasks and prepare tomorrow at 9 PM.',
        actionHref: '/analytics',
        actionLabel: 'View Analytics',
      });
    }

    if (habits.length > 0) {
      aiInsights.push({
        id: 'habit-consistency',
        tone: completedHabitsToday === habits.length ? 'positive' : 'info',
        fact: `${completedHabitsToday} of ${habits.length} active habits are completed today (top streak: ${maxHabitStreak}d).`,
        recommendation:
          completedHabitsToday === habits.length
            ? 'All daily habits are complete—your streak is protected.'
            : 'Check in your remaining habits before quiet hours begin.',
        actionHref: '/habits',
        actionLabel: 'Go to Habits',
      });
    }

    aiInsights.push({
      id: 'weekly-score',
      tone: weeklyAnalytics.productivityScore >= 70 ? 'positive' : 'info',
      fact: `Weekly productivity score is ${weeklyAnalytics.productivityScore}/100 (task completion ${weeklyAnalytics.metrics.taskCompletionRate}%, time completion ${weeklyAnalytics.metrics.timeCompletionRate}%).`,
      recommendation:
        weeklyAnalytics.metrics.timeCompletionRate < weeklyAnalytics.metrics.taskCompletionRate
          ? 'Larger estimated tasks are lagging behind smaller ones—block dedicated deep-work slots on your calendar.'
          : 'Your time-weighted execution is balanced across task sizes.',
      actionHref: '/analytics',
      actionLabel: 'Inspect Trends',
    });

    return {
      todayLocal,
      timezone: safeTz,
      greetingPeriod,
      activePersona: (userPrefs as { activePersona?: string } | null)?.activePersona ?? 'GENERAL',
      workflowSpaceFilter:
        (userPrefs as { workflowSpaceFilter?: string } | null)?.workflowSpaceFilter ?? 'ALL',
      dailyCompletionPercentage: dailyMetrics.taskCompletionRate,
      dailyTimeCompletionPercentage: dailyMetrics.timeCompletionRate,
      completedTasksCount: dailyMetrics.completedTasks,
      pendingTasksCount: allPendingCount,
      overdueTasksCount: overdueTasks.length,
      overdueTasks,
      todayTasks: sortedTodayTasks,
      upcomingDeadlines,
      nextScheduledTask: nextScheduledBlock,
      availableMinutesToday,
      currentStreak: maxHabitStreak,
      weeklyProductivityScore: weeklyAnalytics.productivityScore,
      focusSummary: {
        todayMinutes: todayFocusMinutes,
        dailyTargetMinutes: dailyFocusTarget,
      },
      habitProgress: {
        completedToday: completedHabitsToday,
        totalActive: habits.length,
        habits: habits.slice(0, 6),
      },
      goalProgress: goals.slice(0, 5),
      activeProjects,
      todaySchedules,
      notificationSummary: {
        unreadCount: unreadNotificationsCount,
        recent: unreadNotifications,
      },
      aiInsights,
    };
  }
}
