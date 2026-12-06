import { Injectable } from '@nestjs/common';
import {
  FocusSessionStatus,
  FocusSessionType,
  HabitLogStatus,
  TaskPriority,
  TaskStatus,
} from '../shared';
import {
  computeCompletionMetrics,
  computeWeeklyProductivityScore,
} from '../common/domain/analytics-logic.util';
import {
  addDaysToDateString,
  getLocalDayBoundsUtc,
  toLocalDateString,
} from '../common/domain/timezone.util';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(
    userId: string,
    timezone: string,
    period: 'daily' | 'weekly' | 'monthly' = 'weekly',
    dateStr?: string,
  ) {
    const anchorDate = dateStr ?? toLocalDateString(new Date(), timezone);
    const daysCount = period === 'daily' ? 1 : period === 'monthly' ? 30 : 7;
    const startDate = addDaysToDateString(anchorDate, -(daysCount - 1));

    const { startUtc } = getLocalDayBoundsUtc(startDate, timezone);
    const { endUtc } = getLocalDayBoundsUtc(anchorDate, timezone);

    const [tasks, focusSessions, habits, categories] = await Promise.all([
      this.prisma.task.findMany({
        where: {
          userId,
          deletedAt: null,
          OR: [
            { dueAt: { gte: startUtc, lte: endUtc } },
            { completedAt: { gte: startUtc, lte: endUtc } },
            { schedules: { some: { startAt: { gte: startUtc, lte: endUtc } } } },
          ],
        },
        include: { category: true },
      }),
      this.prisma.focusSession.findMany({
        where: {
          userId,
          status: FocusSessionStatus.COMPLETED as never,
          sessionType: { not: FocusSessionType.BREAK as never },
          startedAt: { gte: startUtc, lte: endUtc },
        },
      }),
      this.prisma.habit.findMany({
        where: { userId, isActive: true },
        include: {
          logs: {
            where: {
              logDate: { gte: new Date(startDate), lte: new Date(anchorDate) },
            },
          },
        },
      }),
      this.prisma.category.findMany({ where: { userId } }),
    ]);

    const metrics = computeCompletionMetrics(
      tasks.map((t) => ({
        status: t.status as unknown as TaskStatus,
        estimatedMinutes: t.estimatedMinutes,
        actualMinutes: t.actualMinutes,
      })),
    );

    const totalFocusMinutes = focusSessions.reduce(
      (sum, f) => sum + f.durationMinutes,
      0,
    );
    const focusHours = Number((totalFocusMinutes / 60).toFixed(2));

    const totalPlannedMinutes = tasks
      .filter((t) => t.status !== TaskStatus.CANCELLED)
      .reduce((sum, t) => sum + (t.estimatedMinutes ?? 0), 0);
    const totalActualMinutes = tasks
      .filter((t) => t.status !== TaskStatus.CANCELLED)
      .reduce((sum, t) => sum + (t.actualMinutes ?? 0), 0);

    const overdueCount = tasks.filter(
      (t) =>
        t.dueAt &&
        t.dueAt < new Date() &&
        t.status !== TaskStatus.COMPLETED &&
        t.status !== TaskStatus.CANCELLED,
    ).length;

    const totalPossibleHabitLogs = habits.length * daysCount;
    const completedHabitLogs = habits.reduce(
      (sum, h) =>
        sum +
        h.logs.filter((l) => l.status === (HabitLogStatus.COMPLETED as never)).length,
      0,
    );
    const habitConsistencyRate =
      totalPossibleHabitLogs === 0
        ? 0
        : Number(((completedHabitLogs / totalPossibleHabitLogs) * 100).toFixed(2));

    const productivityScore = computeWeeklyProductivityScore({
      taskCompletionRate: metrics.taskCompletionRate,
      timeCompletionRate: metrics.timeCompletionRate,
      habitConsistencyRate,
    });

    const categoryBreakdown = categories.map((cat) => {
      const catTasks = tasks.filter((t) => t.categoryId === cat.id);
      const catMetrics = computeCompletionMetrics(
        catTasks.map((t) => ({
          status: t.status as unknown as TaskStatus,
          estimatedMinutes: t.estimatedMinutes,
          actualMinutes: t.actualMinutes,
        })),
      );
      return {
        categoryId: cat.id,
        name: cat.name,
        color: cat.color,
        ...catMetrics,
      };
    });

    return {
      period,
      startDate,
      endDate: anchorDate,
      metrics,
      focusMinutes: totalFocusMinutes,
      focusHours,
      totalPlannedMinutes,
      totalActualMinutes,
      overdueCount,
      habitConsistencyRate,
      productivityScore,
      categoryBreakdown,
    };
  }

  async getTrends(userId: string, timezone: string, days = 14) {
    const todayLocal = toLocalDateString(new Date(), timezone);
    const startDate = addDaysToDateString(todayLocal, -(days - 1));
    const { startUtc } = getLocalDayBoundsUtc(startDate, timezone);
    const { endUtc } = getLocalDayBoundsUtc(todayLocal, timezone);

    const [tasks, sessions] = await Promise.all([
      this.prisma.task.findMany({
        where: {
          userId,
          deletedAt: null,
          OR: [
            { dueAt: { gte: startUtc, lte: endUtc } },
            { completedAt: { gte: startUtc, lte: endUtc } },
          ],
        },
        select: {
          id: true,
          status: true,
          estimatedMinutes: true,
          actualMinutes: true,
          dueAt: true,
          completedAt: true,
        },
      }),
      this.prisma.focusSession.findMany({
        where: {
          userId,
          status: FocusSessionStatus.COMPLETED as never,
          sessionType: { not: FocusSessionType.BREAK as never },
          startedAt: { gte: startUtc, lte: endUtc },
        },
        select: { startedAt: true, durationMinutes: true },
      }),
    ]);

    const tasksByDate = new Map<string, Map<string, (typeof tasks)[number]>>();
    for (const task of tasks) {
      if (task.dueAt && task.dueAt >= startUtc && task.dueAt <= endUtc) {
        const d = toLocalDateString(task.dueAt, timezone);
        if (!tasksByDate.has(d)) tasksByDate.set(d, new Map());
        tasksByDate.get(d)!.set(task.id, task);
      }
      if (task.completedAt && task.completedAt >= startUtc && task.completedAt <= endUtc) {
        const d = toLocalDateString(task.completedAt, timezone);
        if (!tasksByDate.has(d)) tasksByDate.set(d, new Map());
        tasksByDate.get(d)!.set(task.id, task);
      }
    }

    const focusByDate = new Map<string, number>();
    for (const s of sessions) {
      const d = toLocalDateString(s.startedAt, timezone);
      focusByDate.set(d, (focusByDate.get(d) ?? 0) + s.durationMinutes);
    }

    const results: Array<{
      date: string;
      completedTasks: number;
      taskCompletionRate: number;
      timeCompletionRate: number;
      focusMinutes: number;
    }> = [];

    for (let i = days - 1; i >= 0; i--) {
      const d = addDaysToDateString(todayLocal, -i);
      const dayTasks = Array.from(tasksByDate.get(d)?.values() ?? []);
      const m = computeCompletionMetrics(
        dayTasks.map((t) => ({
          status: t.status as unknown as TaskStatus,
          estimatedMinutes: t.estimatedMinutes,
          actualMinutes: t.actualMinutes,
        })),
      );

      results.push({
        date: d,
        completedTasks: m.completedTasks,
        taskCompletionRate: m.taskCompletionRate,
        timeCompletionRate: m.timeCompletionRate,
        focusMinutes: focusByDate.get(d) ?? 0,
      });
    }

    return results;
  }

  async getLifeBalance(userId: string, timezone: string) {
    const todayLocal = toLocalDateString(new Date(), timezone);
    const start30 = addDaysToDateString(todayLocal, -29);
    const { startUtc } = getLocalDayBoundsUtc(start30, timezone);

    const [categories, openTasks, recentCompletedTasks] = await Promise.all([
      this.prisma.category.findMany({ where: { userId } }),
      this.prisma.task.findMany({
        where: {
          userId,
          deletedAt: null,
          status: { notIn: ['COMPLETED', 'CANCELLED'] },
        },
        include: { category: { select: { name: true, color: true } } },
      }),
      this.prisma.task.findMany({
        where: {
          userId,
          deletedAt: null,
          status: 'COMPLETED',
          completedAt: { gte: startUtc },
        },
      }),
    ]);

    // Life Balance Wheel: minutes invested per category over last 30 days
    const lifeWheel = categories.map((cat) => {
      const catTasks = recentCompletedTasks.filter((t) => t.categoryId === cat.id);
      const minutes = catTasks.reduce(
        (sum, t) => sum + (t.actualMinutes ?? t.estimatedMinutes ?? 30),
        0,
      );
      return {
        category: cat.name,
        color: cat.color,
        completedCount: catTasks.length,
        hoursInvested: Number((minutes / 60).toFixed(1)),
      };
    });

    // Eisenhower Matrix for open tasks
    const now = Date.now();
    const urgentCutoff = now + 48 * 60 * 60 * 1000;
    const eisenhower = {
      urgentImportant: [] as typeof openTasks,
      notUrgentImportant: [] as typeof openTasks,
      urgentNotImportant: [] as typeof openTasks,
      notUrgentNotImportant: [] as typeof openTasks,
    };

    for (const t of openTasks) {
      const isImportant =
        t.priority === (TaskPriority.CRITICAL as never) ||
        t.priority === (TaskPriority.HIGH as never);
      const isUrgent =
        t.priority === (TaskPriority.CRITICAL as never) ||
        (t.dueAt !== null && t.dueAt.getTime() <= urgentCutoff);

      if (isUrgent && isImportant) eisenhower.urgentImportant.push(t);
      else if (!isUrgent && isImportant) eisenhower.notUrgentImportant.push(t);
      else if (isUrgent && !isImportant) eisenhower.urgentNotImportant.push(t);
      else eisenhower.notUrgentNotImportant.push(t);
    }

    return {
      lifeWheel,
      eisenhower,
    };
  }
}
