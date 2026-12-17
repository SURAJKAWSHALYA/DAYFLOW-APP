import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DEFAULT_TIMEZONE, HabitLogStatus } from '../shared';
import { computeHabitStreaks } from '../common/domain/analytics-logic.util';
import {
  buildWeeklyProgressSummary,
  computeHabitMetricsAndSeries,
  generateHabitRecommendations,
  GoalSnapshotInput,
  HabitSnapshotInput,
} from '../common/domain/habit-goal-intelligence.util';
import {
  addDaysToDateString,
  getLocalDayBoundsUtc,
  toLocalDateString,
} from '../common/domain/timezone.util';
import { isValidIanaTimeZone } from '../common/validators/is-iana-timezone.validator';
import { PrismaService } from '../prisma/prisma.service';
import {
  ApplyHabitIntelligenceDto,
  CheckInHabitDto,
  CreateHabitDto,
  RejectRecommendationDto,
  UpdateHabitDto,
} from './habits.dto';

@Injectable()
export class HabitsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string, timezone: string, includeArchived = false) {
    const todayLocal = toLocalDateString(new Date(), timezone);
    const thirtyDaysAgoStr = addDaysToDateString(todayLocal, -29);

    const habits = await this.prisma.habit.findMany({
      where: {
        userId,
        ...(includeArchived ? {} : { isActive: true }),
      },
      orderBy: { createdAt: 'asc' },
      include: {
        logs: {
          orderBy: { logDate: 'desc' },
          take: 365,
        },
      },
    });

    return habits.map((habit) => {
      const daysOfWeek = Array.isArray(habit.daysOfWeek)
        ? (habit.daysOfWeek as number[])
        : null;
      const targetValue = Number(habit.targetValue) || 1;
      const normalizedLogs = habit.logs.map((l) => ({
        logDate: l.logDate.toISOString().slice(0, 10),
        status: l.status as unknown as HabitLogStatus,
        value: Number(l.value) || 0,
      }));
      const streaks = computeHabitStreaks({
        logs: normalizedLogs,
        todayLocalDate: todayLocal,
        frequency: habit.frequency,
        daysOfWeek,
      });

      const intelligence = computeHabitMetricsAndSeries({
        habit: {
          frequency: habit.frequency,
          daysOfWeek,
          targetValue,
        },
        logs: normalizedLogs,
        todayLocalDate: todayLocal,
        lookbackDays: 14,
      });

      const last30Completed = normalizedLogs.filter(
        (l) => l.logDate >= thirtyDaysAgoStr && l.status === HabitLogStatus.COMPLETED,
      ).length;
      const consistencyRate = Number(((last30Completed / 30) * 100).toFixed(1));
      const todayLog = habit.logs.find(
        (l) => l.logDate.toISOString().slice(0, 10) === todayLocal,
      );

      return {
        ...habit,
        targetValue,
        daysOfWeek,
        currentStreak: streaks.currentStreak,
        bestStreak: streaks.bestStreak,
        consistencyRate,
        todayStatus: todayLog?.status ?? null,
        todayValue: todayLog ? Number(todayLog.value) || 0 : 0,
        intelligence,
      };
    });
  }

  async create(userId: string, dto: CreateHabitDto) {
    return this.prisma.habit.create({
      data: {
        userId,
        name: dto.name.trim(),
        description: dto.description,
        frequency: dto.frequency as never,
        daysOfWeek: dto.daysOfWeek ?? undefined,
        targetValue: dto.targetValue ?? 1,
        unit: dto.unit,
        reminderTime: dto.reminderTime,
      },
    });
  }

  async update(userId: string, id: string, dto: UpdateHabitDto) {
    const habit = await this.prisma.habit.findFirst({ where: { id, userId } });
    if (!habit) throw new NotFoundException('Habit not found');

    return this.prisma.habit.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.frequency !== undefined && { frequency: dto.frequency as never }),
        ...(dto.daysOfWeek !== undefined && { daysOfWeek: dto.daysOfWeek }),
        ...(dto.targetValue !== undefined && { targetValue: dto.targetValue }),
        ...(dto.unit !== undefined && { unit: dto.unit }),
        ...(dto.reminderTime !== undefined && { reminderTime: dto.reminderTime }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      },
    });
  }

  async checkIn(userId: string, id: string, timezone: string, dto: CheckInHabitDto) {
    const habit = await this.prisma.habit.findFirst({ where: { id, userId } });
    if (!habit) throw new NotFoundException('Habit not found');

    const logDateStr = dto.logDate ?? toLocalDateString(new Date(), timezone);
    const logDate = new Date(logDateStr);
    const target = Number(habit.targetValue) || 1;
    const resolvedStatus =
      dto.status ??
      (dto.value !== undefined && dto.value < target
        ? HabitLogStatus.SKIPPED
        : HabitLogStatus.COMPLETED);

    return this.prisma.habitLog.upsert({
      where: {
        habitId_logDate: {
          habitId: id,
          logDate,
        },
      },
      create: {
        habitId: id,
        logDate,
        status: resolvedStatus as never,
        value: dto.value ?? habit.targetValue,
        notes: dto.notes,
      },
      update: {
        status: resolvedStatus as never,
        value: dto.value ?? habit.targetValue,
        notes: dto.notes,
      },
    });
  }

  async getHistory(userId: string, id: string, timezone: string) {
    const habit = await this.prisma.habit.findFirst({
      where: { id, userId },
      include: {
        logs: { orderBy: { logDate: 'desc' }, take: 180 },
      },
    });
    if (!habit) throw new NotFoundException('Habit not found');

    const todayLocal = toLocalDateString(new Date(), timezone);
    const daysOfWeek = Array.isArray(habit.daysOfWeek) ? (habit.daysOfWeek as number[]) : null;
    const targetValue = Number(habit.targetValue) || 1;
    const normalizedLogs = habit.logs.map((l) => ({
      logDate: l.logDate.toISOString().slice(0, 10),
      status: l.status as unknown as HabitLogStatus,
      value: Number(l.value) || 0,
    }));
    const streaks = computeHabitStreaks({
      logs: normalizedLogs,
      todayLocalDate: todayLocal,
      frequency: habit.frequency,
      daysOfWeek,
    });
    const intelligence = computeHabitMetricsAndSeries({
      habit: { frequency: habit.frequency, daysOfWeek, targetValue },
      logs: normalizedLogs,
      todayLocalDate: todayLocal,
      lookbackDays: 30,
    });

    return {
      habit,
      ...streaks,
      intelligence,
    };
  }

  private async getHandledKeys(userId: string): Promise<Set<string>> {
    if (!this.prisma.proactiveRecommendation?.findMany) {
      return new Set();
    }
    const handled = await this.prisma.proactiveRecommendation.findMany({
      where: {
        userId,
        type: { in: ['HABIT_INTEL', 'GOAL_INTEL'] },
        status: { in: ['DISMISSED', 'APPLIED'] },
      },
      select: { dedupeKey: true },
    });
    return new Set(handled.map((r) => r.dedupeKey.replace(`${userId}:`, '')));
  }

  async getIntelligence(userId: string, timezone: string) {
    const safeTz = isValidIanaTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
    const todayLocal = toLocalDateString(new Date(), safeTz);
    const weekStartLocal = addDaysToDateString(todayLocal, -6);
    const { startUtc: weekStartUtc } = getLocalDayBoundsUtc(weekStartLocal, safeTz);
    const { endUtc: todayEndUtc } = getLocalDayBoundsUtc(todayLocal, safeTz);

    const [enrichedHabits, goalsRaw, prefs, focusSessions, handledKeys] = await Promise.all([
      this.findAll(userId, safeTz, false),
      this.prisma.goal.findMany({
        where: { userId },
        include: {
          milestones: true,
          tasks: {
            where: { deletedAt: null },
            select: { id: true, title: true, status: true, dueAt: true, completedAt: true, estimatedMinutes: true },
          },
        },
      }),
      this.prisma.userPreference.findUnique({ where: { userId } }),
      this.prisma.focusSession.findMany({
        where: {
          userId,
          status: 'COMPLETED',
          sessionType: { not: 'BREAK' },
          startedAt: { gte: weekStartUtc, lte: todayEndUtc },
        },
        select: { durationMinutes: true },
      }),
      this.getHandledKeys(userId),
    ]);

    const habitSnapshots: Array<HabitSnapshotInput & { intelligence: ReturnType<typeof computeHabitMetricsAndSeries> }> =
      enrichedHabits.map((h) => ({
        id: h.id,
        name: h.name,
        description: h.description,
        frequency: h.frequency,
        daysOfWeek: h.daysOfWeek,
        targetValue: h.targetValue,
        unit: h.unit,
        isActive: h.isActive,
        currentStreak: h.currentStreak,
        bestStreak: h.bestStreak,
        logs: h.logs.map((l) => ({
          logDate: l.logDate.toISOString().slice(0, 10),
          status: l.status,
          value: Number(l.value) || 0,
        })),
        intelligence: h.intelligence,
      }));

    const goalSnapshots: GoalSnapshotInput[] = goalsRaw.map((g) => {
      const doneMs = g.milestones.filter((m) => m.status === 'COMPLETED').length;
      const progressPercentage =
        g.milestones.length > 0 ? Math.round((doneMs / g.milestones.length) * 100) : 0;
      return {
        id: g.id,
        title: g.title,
        description: g.description,
        goalType: g.goalType,
        startDate: g.startDate ? g.startDate.toISOString().slice(0, 10) : null,
        targetDate: g.targetDate ? g.targetDate.toISOString().slice(0, 10) : null,
        status: g.status,
        progressPercentage,
        milestones: g.milestones.map((m) => ({
          id: m.id,
          title: m.title,
          status: m.status,
          targetDate: m.targetDate ? m.targetDate.toISOString().slice(0, 10) : null,
          completedAt: m.completedAt ? m.completedAt.toISOString() : null,
        })),
        tasks: g.tasks.map((t) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          dueAt: t.dueAt ? t.dueAt.toISOString() : null,
          completedAt: t.completedAt ? t.completedAt.toISOString() : null,
          estimatedMinutes: t.estimatedMinutes,
        })),
      };
    });

    const activePersona =
      (prefs as { activePersona?: string } | null)?.activePersona ?? 'GENERAL';
    const recommendations = generateHabitRecommendations({
      habits: habitSnapshots,
      goals: goalSnapshots,
      activePersona,
      todayLocalDate: todayLocal,
      dismissedOrAppliedKeys: handledKeys,
    });
    const focusMinutes7d = focusSessions.reduce((s, f) => s + f.durationMinutes, 0);
    const weeklySummary = buildWeeklyProgressSummary({
      habits: habitSnapshots,
      goals: goalSnapshots,
      focusMinutes7d,
      todayLocalDate: todayLocal,
    });

    return {
      todayLocal,
      habits: enrichedHabits,
      recommendations,
      weeklySummary,
    };
  }

  async applyRecommendation(
    userId: string,
    timezone: string,
    dto: ApplyHabitIntelligenceDto,
  ) {
    const safeTz = isValidIanaTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
    const todayLocal = toLocalDateString(new Date(), safeTz);
    let result: unknown;

    if (dto.kind === 'HABIT_SUGGESTION') {
      if (!dto.name?.trim()) {
        throw new BadRequestException('Habit name is required');
      }
      result = await this.create(userId, {
        name: dto.name.trim(),
        description: dto.description,
        frequency: dto.frequency,
        daysOfWeek: dto.daysOfWeek,
        targetValue: dto.targetValue ?? 1,
        unit: dto.unit,
      });
    } else {
      if (!dto.habitId) {
        throw new BadRequestException('habitId is required for habit adjustment');
      }
      result = await this.update(userId, dto.habitId, {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.frequency ? { frequency: dto.frequency } : {}),
        ...(dto.daysOfWeek !== undefined ? { daysOfWeek: dto.daysOfWeek } : {}),
        ...(dto.targetValue !== undefined ? { targetValue: dto.targetValue } : {}),
        ...(dto.unit !== undefined ? { unit: dto.unit } : {}),
      });
    }

    if (this.prisma.proactiveRecommendation?.upsert) {
      await this.prisma.proactiveRecommendation.upsert({
        where: { dedupeKey: `${userId}:${dto.dedupeKey}` },
        create: {
          userId,
          type: 'HABIT_INTEL',
          dedupeKey: `${userId}:${dto.dedupeKey}`,
          priority: 'LOW',
          title: dto.name || dto.kind,
          message: 'Applied user-approved habit recommendation',
          explanation: 'User accepted/modified recommendation from Habit Intelligence.',
          evidenceJson: dto as unknown as Prisma.InputJsonValue,
          status: 'APPLIED',
          feedback: 'HELPFUL',
          feedbackAt: new Date(),
          localDate: todayLocal,
        },
        update: {
          status: 'APPLIED',
          feedback: 'HELPFUL',
          feedbackAt: new Date(),
          evidenceJson: dto as unknown as Prisma.InputJsonValue,
        },
      });
    }

    return { applied: true, result };
  }

  async rejectRecommendation(userId: string, timezone: string, dto: RejectRecommendationDto) {
    const safeTz = isValidIanaTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
    const todayLocal = toLocalDateString(new Date(), safeTz);
    const scopedKey = dto.dedupeKey.startsWith(`${userId}:`)
      ? dto.dedupeKey
      : `${userId}:${dto.dedupeKey}`;

    if (this.prisma.proactiveRecommendation?.upsert) {
      await this.prisma.proactiveRecommendation.upsert({
        where: { dedupeKey: scopedKey },
        create: {
          userId,
          type: 'HABIT_INTEL',
          dedupeKey: scopedKey,
          priority: 'LOW',
          title: dto.dedupeKey,
          message: 'Rejected by user',
          explanation: 'User rejected this recommendation.',
          evidenceJson: { reason: dto.reason ?? null } as Prisma.InputJsonValue,
          status: 'DISMISSED',
          feedback: 'DISMISSED',
          feedbackNote: dto.reason?.trim() || null,
          feedbackAt: new Date(),
          localDate: todayLocal,
        },
        update: {
          status: 'DISMISSED',
          feedback: 'DISMISSED',
          feedbackNote: dto.reason?.trim() || null,
          feedbackAt: new Date(),
        },
      });
    }

    return { rejected: true, dedupeKey: dto.dedupeKey };
  }
}
