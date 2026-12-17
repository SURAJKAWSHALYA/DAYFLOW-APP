import { Injectable, NotFoundException } from '@nestjs/common';
import {
  MilestoneStatus as PrismaMilestoneStatus,
  Prisma,
  TaskStatus as PrismaTaskStatus,
} from '@prisma/client';
import {
  DEFAULT_TIMEZONE,
  HabitLogStatus,
} from '../shared';
import { computeHabitStreaks } from '../common/domain/analytics-logic.util';
import {
  buildWeeklyProgressSummary,
  computeHabitMetricsAndSeries,
  generateGoalRecommendations,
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
  ApplyGoalIntelligenceDto,
  CreateGoalDto,
  CreateMilestoneDto,
  RejectGoalRecommendationDto,
  UpdateGoalDto,
  UpdateMilestoneDto,
} from './goals.dto';

@Injectable()
export class GoalsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    const goals = await this.prisma.goal.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        milestones: { orderBy: { targetDate: 'asc' } },
        projects: { select: { id: true, name: true, status: true } },
        tasks: {
          where: { deletedAt: null, status: { not: PrismaTaskStatus.CANCELLED } },
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            dueAt: true,
            completedAt: true,
            estimatedMinutes: true,
          },
          orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
        },
      },
    });

    return goals.map((goal) => {
      let progressPercentage = 0;
      if (goal.milestones.length > 0) {
        const done = goal.milestones.filter(
          (m) => m.status === PrismaMilestoneStatus.COMPLETED,
        ).length;
        progressPercentage = Math.round((done / goal.milestones.length) * 100);
      } else if (goal.tasks.length > 0) {
        const done = goal.tasks.filter(
          (t) => t.status === PrismaTaskStatus.COMPLETED,
        ).length;
        progressPercentage = Math.round((done / goal.tasks.length) * 100);
      }

      return {
        ...goal,
        progressPercentage,
      };
    });
  }

  async create(userId: string, dto: CreateGoalDto) {
    return this.prisma.goal.create({
      data: {
        userId,
        title: dto.title.trim(),
        description: dto.description,
        goalType: dto.goalType as never,
        workflowSpace: (dto.workflowSpace ?? 'PERSONAL') as never,
        startDate: dto.startDate ? new Date(dto.startDate) : null,
        targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
      },
      include: { milestones: true },
    });
  }

  async update(userId: string, id: string, dto: UpdateGoalDto) {
    const goal = await this.prisma.goal.findFirst({ where: { id, userId } });
    if (!goal) throw new NotFoundException('Goal not found');

    return this.prisma.goal.update({
      where: { id },
      data: {
        ...(dto.title !== undefined && { title: dto.title.trim() }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.goalType !== undefined && { goalType: dto.goalType as never }),
        ...(dto.status !== undefined && { status: dto.status as never }),
        ...(dto.workflowSpace !== undefined && {
          workflowSpace: dto.workflowSpace as never,
        }),
        ...(dto.targetDate !== undefined && {
          targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
        }),
      },
      include: { milestones: true },
    });
  }

  async remove(userId: string, id: string) {
    const goal = await this.prisma.goal.findFirst({ where: { id, userId } });
    if (!goal) throw new NotFoundException('Goal not found');

    await this.prisma.goal.delete({ where: { id } });
    return { deleted: true };
  }

  async addMilestone(userId: string, goalId: string, dto: CreateMilestoneDto) {
    const goal = await this.prisma.goal.findFirst({ where: { id: goalId, userId } });
    if (!goal) throw new NotFoundException('Goal not found');

    return this.prisma.milestone.create({
      data: {
        userId,
        goalId,
        title: dto.title.trim(),
        targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
      },
    });
  }

  async updateMilestone(userId: string, milestoneId: string, dto: UpdateMilestoneDto) {
    const milestone = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, userId },
    });
    if (!milestone) throw new NotFoundException('Milestone not found');

    return this.prisma.milestone.update({
      where: { id: milestoneId },
      data: {
        ...(dto.title !== undefined && { title: dto.title.trim() }),
        ...(dto.status !== undefined && {
          status: dto.status as never,
          completedAt:
            dto.status === PrismaMilestoneStatus.COMPLETED ? new Date() : null,
        }),
        ...(dto.targetDate !== undefined && {
          targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
        }),
      },
    });
  }

  private async getHandledGoalKeys(userId: string): Promise<Set<string>> {
    if (!this.prisma.proactiveRecommendation?.findMany) {
      return new Set();
    }
    const handled = await this.prisma.proactiveRecommendation.findMany({
      where: {
        userId,
        type: 'GOAL_INTEL',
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

    const [goals, habitsRaw, focusSessions, handledKeys] = await Promise.all([
      this.findAll(userId),
      this.prisma.habit.findMany({
        where: { userId, isActive: true },
        include: { logs: { orderBy: { logDate: 'desc' }, take: 90 } },
      }),
      this.prisma.focusSession.findMany({
        where: {
          userId,
          status: 'COMPLETED',
          sessionType: { not: 'BREAK' },
          startedAt: { gte: weekStartUtc, lte: todayEndUtc },
        },
        select: { durationMinutes: true },
      }),
      this.getHandledGoalKeys(userId),
    ]);

    const goalSnapshots: GoalSnapshotInput[] = goals.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description,
      goalType: g.goalType,
      workflowSpace: g.workflowSpace,
      startDate: g.startDate ? g.startDate.toISOString().slice(0, 10) : null,
      targetDate: g.targetDate ? g.targetDate.toISOString().slice(0, 10) : null,
      status: g.status,
      progressPercentage: g.progressPercentage,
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
    }));

    const habitSnapshots: Array<HabitSnapshotInput & { intelligence: ReturnType<typeof computeHabitMetricsAndSeries> }> =
      habitsRaw.map((h) => {
        const daysOfWeek = Array.isArray(h.daysOfWeek) ? (h.daysOfWeek as number[]) : null;
        const targetValue = Number(h.targetValue) || 1;
        const normalizedLogs = h.logs.map((l) => ({
          logDate: l.logDate.toISOString().slice(0, 10),
          status: l.status as unknown as HabitLogStatus,
          value: Number(l.value) || 0,
        }));
        const streaks = computeHabitStreaks({
          logs: normalizedLogs,
          todayLocalDate: todayLocal,
          frequency: h.frequency,
          daysOfWeek,
        });
        return {
          id: h.id,
          name: h.name,
          description: h.description,
          frequency: h.frequency,
          daysOfWeek,
          targetValue,
          unit: h.unit,
          isActive: h.isActive,
          currentStreak: streaks.currentStreak,
          bestStreak: streaks.bestStreak,
          logs: normalizedLogs,
          intelligence: computeHabitMetricsAndSeries({
            habit: { frequency: h.frequency, daysOfWeek, targetValue },
            logs: normalizedLogs,
            todayLocalDate: todayLocal,
            lookbackDays: 14,
          }),
        };
      });

    const recommendations = generateGoalRecommendations({
      goals: goalSnapshots,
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
      goals,
      recommendations,
      weeklySummary,
    };
  }

  async applyRecommendation(
    userId: string,
    timezone: string,
    dto: ApplyGoalIntelligenceDto,
  ) {
    const goal = await this.prisma.goal.findFirst({ where: { id: dto.goalId, userId } });
    if (!goal) throw new NotFoundException('Goal not found');

    const safeTz = isValidIanaTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
    const todayLocal = toLocalDateString(new Date(), safeTz);
    let createdCount = 0;

    if (dto.kind === 'GOAL_MILESTONES' && dto.milestones && dto.milestones.length > 0) {
      await this.prisma.milestone.createMany({
        data: dto.milestones.map((m) => ({
          userId,
          goalId: goal.id,
          title: m.title.trim(),
          targetDate: m.targetDate ? new Date(`${m.targetDate.slice(0, 10)}T00:00:00.000Z`) : null,
        })),
      });
      createdCount = dto.milestones.length;
    } else if (dto.kind === 'GOAL_TASKS' && dto.tasks && dto.tasks.length > 0) {
      await this.prisma.task.createMany({
        data: dto.tasks.map((t) => ({
          userId,
          goalId: goal.id,
          workflowSpace: goal.workflowSpace,
          title: t.title.trim(),
          priority: (t.priority ?? 'MEDIUM') as never,
          estimatedMinutes: t.estimatedMinutes ?? 30,
          dueAt: t.dueAt ? new Date(t.dueAt) : null,
        })),
      });
      createdCount = dto.tasks.length;
    } else if (dto.kind === 'GOAL_ADJUSTMENT' && dto.targetDate) {
      await this.prisma.goal.update({
        where: { id: goal.id },
        data: { targetDate: new Date(`${dto.targetDate.slice(0, 10)}T00:00:00.000Z`) },
      });
      createdCount = 1;
    }

    const scopedKey = `${userId}:${dto.dedupeKey}`;
    if (this.prisma.proactiveRecommendation?.upsert) {
      await this.prisma.proactiveRecommendation.upsert({
        where: { dedupeKey: scopedKey },
        create: {
          userId,
          type: 'GOAL_INTEL',
          dedupeKey: scopedKey,
          priority: 'LOW',
          title: goal.title,
          message: `Applied ${dto.kind} for "${goal.title}"`,
          explanation: 'User reviewed/edited and approved goal recommendation.',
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

    return { applied: true, goalId: goal.id, createdCount };
  }

  async rejectRecommendation(
    userId: string,
    timezone: string,
    dto: RejectGoalRecommendationDto,
  ) {
    const safeTz = isValidIanaTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
    const todayLocal = toLocalDateString(new Date(), safeTz);
    const scopedKey = `${userId}:${dto.dedupeKey}`;

    if (this.prisma.proactiveRecommendation?.upsert) {
      await this.prisma.proactiveRecommendation.upsert({
        where: { dedupeKey: scopedKey },
        create: {
          userId,
          type: 'GOAL_INTEL',
          dedupeKey: scopedKey,
          priority: 'LOW',
          title: dto.dedupeKey,
          message: 'Rejected by user',
          explanation: 'User rejected goal recommendation.',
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
