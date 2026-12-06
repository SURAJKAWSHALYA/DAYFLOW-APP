import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ScheduleStatus as PrismaScheduleStatus,
  TaskStatus as PrismaTaskStatus,
} from '@prisma/client';
import { PlanningTier, TaskPriority, TaskStatus } from '@dayflow/shared';
import { computeCompletionMetrics } from '../common/domain/analytics-logic.util';
import { generateRealisticSchedule } from '../common/domain/scheduling-logic.util';
import {
  addDaysToDateString,
  getLocalDayBoundsUtc,
  localDateTimeToUtc,
  toLocalDateString,
} from '../common/domain/timezone.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  ConfirmPlanDto,
  HandleUnfinishedDto,
  SuggestScheduleDto,
  UnfinishedTaskAction,
} from './planning.dto';

@Injectable()
export class PlanningService {
  constructor(private readonly prisma: PrismaService) {}

  async getTodayOverview(userId: string, timezone: string) {
    const todayLocal = toLocalDateString(new Date(), timezone);
    const tomorrowLocal = addDaysToDateString(todayLocal, 1);
    const { startUtc, endUtc } = getLocalDayBoundsUtc(todayLocal, timezone);

    const [todaySchedules, dueTodayTasks, overdueTasks, focusSessions, backlogTasks, existingReview] =
      await Promise.all([
        this.prisma.taskSchedule.findMany({
          where: {
            userId,
            scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
            startAt: { gte: startUtc, lte: endUtc },
          },
          include: { task: true },
        }),
        this.prisma.task.findMany({
          where: {
            userId,
            deletedAt: null,
            dueAt: { gte: startUtc, lte: endUtc },
          },
        }),
        this.prisma.task.findMany({
          where: {
            userId,
            deletedAt: null,
            dueAt: { lt: startUtc },
            status: { notIn: [PrismaTaskStatus.COMPLETED, PrismaTaskStatus.CANCELLED] },
          },
          orderBy: { dueAt: 'asc' },
        }),
        this.prisma.focusSession.findMany({
          where: {
            userId,
            status: 'COMPLETED',
            startedAt: { gte: startUtc, lte: endUtc },
          },
        }),
        this.prisma.task.findMany({
          where: {
            userId,
            deletedAt: null,
            parentTaskId: null,
            status: { in: [PrismaTaskStatus.PENDING, PrismaTaskStatus.DEFERRED] },
          },
          orderBy: [{ priority: 'asc' }, { dueAt: 'asc' }],
          take: 50,
        }),
        this.prisma.dailyReview.findUnique({
          where: {
            userId_reviewDate: {
              userId,
              reviewDate: new Date(todayLocal),
            },
          },
        }),
      ]);

    // Deduplicate today's tasks across schedules and dueTodayTasks
    const taskMap = new Map<string, (typeof dueTodayTasks)[number]>();
    for (const t of dueTodayTasks) taskMap.set(t.id, t);
    for (const s of todaySchedules) taskMap.set(s.task.id, s.task);
    const todayTasks = Array.from(taskMap.values());

    const metrics = computeCompletionMetrics(
      todayTasks.map((t) => ({
        status: t.status as unknown as TaskStatus,
        estimatedMinutes: t.estimatedMinutes,
        actualMinutes: t.actualMinutes,
      })),
    );

    const actualFocusMinutes = focusSessions.reduce((sum, f) => sum + f.durationMinutes, 0);
    const unfinishedToday = todayTasks.filter(
      (t) =>
        t.status !== PrismaTaskStatus.COMPLETED && t.status !== PrismaTaskStatus.CANCELLED,
    );

    return {
      todayLocal,
      tomorrowLocal,
      metrics: {
        ...metrics,
        actualFocusMinutes,
      },
      completedToday: todayTasks.filter((t) => t.status === PrismaTaskStatus.COMPLETED),
      unfinishedToday,
      overdueTasks,
      backlogTasks,
      existingReview,
    };
  }

  async handleUnfinished(userId: string, timezone: string, dto: HandleUnfinishedDto) {
    const todayLocal = toLocalDateString(new Date(), timezone);
    const tomorrowLocal = addDaysToDateString(todayLocal, 1);
    const tomorrowEndUtc = getLocalDayBoundsUtc(tomorrowLocal, timezone).endUtc;

    await this.prisma.$transaction(async (tx) => {
      for (const item of dto.items) {
        const task = await tx.task.findFirst({
          where: { id: item.taskId, userId, deletedAt: null },
        });
        if (!task) throw new NotFoundException(`Task ${item.taskId} not found`);

        if (item.action === UnfinishedTaskAction.CARRY_TO_TOMORROW) {
          await tx.task.update({
            where: { id: task.id },
            data: { dueAt: tomorrowEndUtc, status: PrismaTaskStatus.PENDING },
          });
        } else if (item.action === UnfinishedTaskAction.RESCHEDULE_DATE) {
          if (!item.newDueAt) {
            throw new BadRequestException('newDueAt is required for RESCHEDULE_DATE');
          }
          await tx.task.update({
            where: { id: task.id },
            data: { dueAt: new Date(item.newDueAt), status: PrismaTaskStatus.DEFERRED },
          });
        } else if (item.action === UnfinishedTaskAction.MOVE_TO_BACKLOG) {
          await tx.task.update({
            where: { id: task.id },
            data: { status: PrismaTaskStatus.PENDING },
          });
          await tx.taskSchedule.updateMany({
            where: { taskId: task.id, scheduleStatus: PrismaScheduleStatus.PLANNED },
            data: { scheduleStatus: PrismaScheduleStatus.CANCELLED },
          });
        } else if (item.action === UnfinishedTaskAction.CANCEL) {
          await tx.task.update({
            where: { id: task.id },
            data: { status: PrismaTaskStatus.CANCELLED },
          });
        } else if (item.action === UnfinishedTaskAction.SPLIT) {
          if (!item.subtaskTitles || item.subtaskTitles.length === 0) {
            throw new BadRequestException('subtaskTitles required for SPLIT');
          }
          await tx.task.createMany({
            data: item.subtaskTitles.map((title) => ({
              userId,
              parentTaskId: task.id,
              categoryId: task.categoryId,
              projectId: task.projectId,
              title: title.trim(),
              priority: task.priority,
              status: PrismaTaskStatus.PENDING,
            })),
          });
        }
      }
    });

    return { updated: dto.items.length };
  }

  async suggestSchedule(userId: string, timezone: string, dto: SuggestScheduleDto) {
    const prefs = await this.prisma.userPreference.findUnique({ where: { userId } });
    const workStartStr = prefs?.workDayStart ?? '08:00';
    const workEndStr = prefs?.workDayEnd ?? '22:00';

    const workStartUtc = localDateTimeToUtc(dto.targetDate, workStartStr, timezone);
    const workEndUtc = localDateTimeToUtc(dto.targetDate, workEndStr, timezone);

    const [existingSchedules, tasks] = await Promise.all([
      this.prisma.taskSchedule.findMany({
        where: {
          userId,
          scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
          startAt: { lt: workEndUtc },
          endAt: { gt: workStartUtc },
        },
      }),
      this.prisma.task.findMany({
        where: {
          id: { in: dto.candidates.map((c) => c.taskId) },
          userId,
          deletedAt: null,
        },
      }),
    ]);

    const tierMap = new Map(dto.candidates.map((c) => [c.taskId, c.planningTier]));

    return generateRealisticSchedule({
      workStartUtc,
      workEndUtc,
      existingBlocks: existingSchedules.map((s) => ({
        id: s.id,
        taskId: s.taskId,
        startAt: s.startAt,
        endAt: s.endAt,
      })),
      candidates: tasks.map((t) => ({
        taskId: t.id,
        title: t.title,
        priority: t.priority as unknown as TaskPriority,
        planningTier: tierMap.get(t.id) ?? PlanningTier.SHOULD_DO,
        estimatedMinutes: t.estimatedMinutes ?? 30,
        dueAt: t.dueAt,
      })),
    });
  }

  async confirmPlan(userId: string, timezone: string, dto: ConfirmPlanDto) {
    const overview = await this.getTodayOverview(userId, timezone);

    const result = await this.prisma.$transaction(async (tx) => {
      for (const block of dto.blocks) {
        const task = await tx.task.findFirst({
          where: { id: block.taskId, userId, deletedAt: null },
        });
        if (!task) throw new NotFoundException(`Task ${block.taskId} not found`);

        const startAt = new Date(block.startAt);
        const endAt = new Date(block.endAt);
        if (endAt <= startAt) {
          throw new BadRequestException('Schedule endAt must be after startAt');
        }

        await tx.taskSchedule.create({
          data: {
            userId,
            taskId: task.id,
            startAt,
            endAt,
            scheduleStatus: PrismaScheduleStatus.CONFIRMED,
          },
        });

        await tx.task.update({
          where: { id: task.id },
          data: {
            status: PrismaTaskStatus.SCHEDULED,
            ...(block.planningTier && { planningTier: block.planningTier as never }),
          },
        });

        if (block.remindAt) {
          await tx.taskReminder.create({
            data: {
              taskId: task.id,
              remindAt: new Date(block.remindAt),
              channel: 'BOTH',
              enabled: true,
            },
          });
        }
      }

      const reviewDateObj = new Date(dto.reviewDate);
      const review = await tx.dailyReview.upsert({
        where: {
          userId_reviewDate: { userId, reviewDate: reviewDateObj },
        },
        create: {
          userId,
          reviewDate: reviewDateObj,
          reflection: dto.reflection,
          achievements: dto.achievements,
          challenges: dto.challenges,
          energyLevel: dto.energyLevel,
          plannedMinutes: overview.metrics.totalEligiblePlannedMinutes,
          actualMinutes: overview.metrics.actualFocusMinutes,
          completionRate: overview.metrics.taskCompletionRate,
          tomorrowPlanned: true,
        },
        update: {
          reflection: dto.reflection,
          achievements: dto.achievements,
          challenges: dto.challenges,
          energyLevel: dto.energyLevel,
          plannedMinutes: overview.metrics.totalEligiblePlannedMinutes,
          actualMinutes: overview.metrics.actualFocusMinutes,
          completionRate: overview.metrics.taskCompletionRate,
          tomorrowPlanned: true,
        },
      });

      return review;
    });

    return {
      review: result,
      scheduledCount: dto.blocks.length,
    };
  }

  async getReviews(userId: string) {
    return this.prisma.dailyReview.findMany({
      where: { userId },
      orderBy: { reviewDate: 'desc' },
      take: 30,
    });
  }
}
