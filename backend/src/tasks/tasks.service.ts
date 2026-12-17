import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DEFAULT_TIMEZONE, RecurrenceFrequency, TaskStatus } from '../shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  computeNextOccurrenceDate,
  isTaskOverdue,
  isValidTaskTransition,
} from '../common/domain/task-logic.util';
import {
  localDateTimeToUtc,
  toLocalDateString,
  toLocalTimeString,
} from '../common/domain/timezone.util';
import {
  CompleteTaskDto,
  CreateTaskDto,
  ListTasksQueryDto,
  PostponeTaskDto,
  UpdateTaskDto,
} from './tasks.dto';

@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  private withDerivedFields<
    T extends {
      dueAt: Date | null;
      status: string;
      subtasks?: Array<{ status: string }>;
    },
  >(task: T) {
    const subtasks = task.subtasks ?? [];
    const nonCancelledSubs = subtasks.filter((s) => s.status !== TaskStatus.CANCELLED);
    const completedSubs = nonCancelledSubs.filter((s) => s.status === TaskStatus.COMPLETED).length;
    const totalSubs = nonCancelledSubs.length;
    return {
      ...task,
      isOverdue: isTaskOverdue(task.dueAt, task.status as TaskStatus),
      subtaskStats: {
        total: totalSubs,
        completed: completedSubs,
        progressPercentage: totalSubs === 0 ? 0 : Math.round((completedSubs / totalSubs) * 100),
      },
    };
  }

  async list(userId: string, query: ListTasksQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;

    const where: Prisma.TaskWhereInput = {
      userId,
      deletedAt: null,
      ...(query.includeSubtasks ? {} : { parentTaskId: null }),
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.planningTier ? { planningTier: query.planningTier } : {}),
      ...(query.workflowSpace ? { workflowSpace: query.workflowSpace } : {}),
      ...(query.personaTag ? { personaTag: query.personaTag } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.goalId ? { goalId: query.goalId } : {}),
      ...(query.overdueOnly
        ? {
            dueAt: { lt: new Date() },
            status: { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const sortField = query.sortBy ?? 'dueAt';
    const sortDir = query.sortOrder ?? 'asc';
    const orderBy: Prisma.TaskOrderByWithRelationInput[] =
      sortField === 'createdAt'
        ? [{ createdAt: query.sortOrder ?? 'desc' }]
        : [{ [sortField]: sortDir }, { createdAt: 'desc' }];

    const [items, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          category: true,
          project: { select: { id: true, name: true } },
          goal: { select: { id: true, title: true } },
          subtasks: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'asc' },
          },
          schedules: {
            where: { scheduleStatus: { not: 'CANCELLED' } },
            orderBy: { startAt: 'asc' },
          },
          reminders: {
            where: { enabled: true },
            orderBy: { remindAt: 'asc' },
          },
          dependencies: {
            include: {
              dependsOnTask: { select: { id: true, title: true, status: true } },
            },
          },
        },
      }),
      this.prisma.task.count({ where }),
    ]);

    return {
      items: items.map((t) => this.withDerivedFields(t)),
      total,
      page,
      limit,
    };
  }

  async getById(userId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, userId, deletedAt: null },
      include: {
        category: true,
        project: true,
        goal: true,
        subtasks: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
        schedules: { orderBy: { startAt: 'asc' } },
        reminders: { orderBy: { remindAt: 'asc' } },
        timeLogs: { orderBy: { startedAt: 'desc' } },
        dependencies: {
          include: {
            dependsOnTask: { select: { id: true, title: true, status: true } },
          },
        },
      },
    });
    if (!task) throw new NotFoundException('Task not found');
    return this.withDerivedFields(task);
  }

  async create(userId: string, dto: CreateTaskDto, timezone: string = DEFAULT_TIMEZONE) {
    const created = await this.prisma.$transaction(async (tx) => {
      if (dto.categoryId) {
        const cat = await tx.category.findFirst({ where: { id: dto.categoryId, userId } });
        if (!cat) throw new BadRequestException('Invalid categoryId');
      }
      if (dto.projectId) {
        const proj = await tx.project.findFirst({ where: { id: dto.projectId, userId } });
        if (!proj) throw new BadRequestException('Invalid projectId');
      }
      if (dto.goalId) {
        const goal = await tx.goal.findFirst({ where: { id: dto.goalId, userId } });
        if (!goal) throw new BadRequestException('Invalid goalId');
      }
      if (dto.parentTaskId) {
        const parent = await tx.task.findFirst({
          where: { id: dto.parentTaskId, userId, deletedAt: null },
        });
        if (!parent) throw new BadRequestException('Invalid parentTaskId');
      }

      let recurringRuleId: string | undefined;
      let occurrenceDate: Date | undefined;

      if (dto.recurringRule) {
        const startsAt = dto.recurringRule.startsAt
          ? new Date(dto.recurringRule.startsAt)
          : new Date();
        const rule = await tx.recurringRule.create({
          data: {
            userId,
            title: dto.title.trim(),
            description: dto.description,
            categoryId: dto.categoryId,
            priority: dto.priority ?? 'MEDIUM',
            estimatedMinutes: dto.estimatedMinutes,
            frequency: dto.recurringRule.frequency,
            interval: dto.recurringRule.interval ?? 1,
            daysOfWeek: dto.recurringRule.daysOfWeek ?? undefined,
            startsAt,
            endsAt: dto.recurringRule.endsAt ? new Date(dto.recurringRule.endsAt) : null,
          },
        });
        recurringRuleId = rule.id;
        const localStart = toLocalDateString(startsAt, timezone);
        occurrenceDate = new Date(`${localStart}T00:00:00.000Z`);
      }

      const task = await tx.task.create({
        data: {
          userId,
          title: dto.title.trim(),
          description: dto.description,
          notes: dto.notes,
          priority: dto.priority ?? 'MEDIUM',
          status: dto.status ?? 'PENDING',
          planningTier: dto.planningTier,
          workflowSpace: (dto.workflowSpace ?? 'PERSONAL') as never,
          personaTag: dto.personaTag?.trim() || null,
          categoryId: dto.categoryId,
          projectId: dto.projectId,
          goalId: dto.goalId,
          parentTaskId: dto.parentTaskId,
          recurringRuleId,
          occurrenceDate,
          estimatedMinutes: dto.estimatedMinutes,
          dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
        },
        include: {
          category: true,
          reminders: true,
        },
      });

      let createdReminder: Awaited<ReturnType<typeof tx.taskReminder.create>> | null = null;
      if (dto.remindAt) {
        createdReminder = await tx.taskReminder.create({
          data: {
            taskId: task.id,
            remindAt: new Date(dto.remindAt),
            channel: 'BOTH',
            enabled: true,
          },
        });
      }

      if (dto.dependsOnTaskIds && dto.dependsOnTaskIds.length > 0) {
        const validDeps = await tx.task.findMany({
          where: { id: { in: dto.dependsOnTaskIds }, userId, deletedAt: null },
          select: { id: true },
        });
        if (validDeps.length !== dto.dependsOnTaskIds.length) {
          throw new BadRequestException('One or more dependency tasks not found');
        }
        await tx.taskDependency.createMany({
          data: validDeps.map((d) => ({ taskId: task.id, dependsOnTaskId: d.id })),
        });
      }

      return createdReminder
        ? { ...task, reminders: [...(task.reminders ?? []), createdReminder] }
        : task;
    });

    return this.withDerivedFields(created);
  }

  async update(
    userId: string,
    taskId: string,
    dto: UpdateTaskDto,
    timezone: string = DEFAULT_TIMEZONE,
  ) {
    const existing = await this.prisma.task.findFirst({
      where: { id: taskId, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Task not found');

    if (dto.categoryId) {
      const cat = await this.prisma.category.findFirst({ where: { id: dto.categoryId, userId } });
      if (!cat) throw new BadRequestException('Invalid categoryId');
    }
    if (dto.projectId) {
      const proj = await this.prisma.project.findFirst({ where: { id: dto.projectId, userId } });
      if (!proj) throw new BadRequestException('Invalid projectId');
    }
    if (dto.goalId) {
      const goal = await this.prisma.goal.findFirst({ where: { id: dto.goalId, userId } });
      if (!goal) throw new BadRequestException('Invalid goalId');
    }

    if (dto.status && dto.status !== existing.status) {
      if (!isValidTaskTransition(existing.status as TaskStatus, dto.status)) {
        throw new BadRequestException(
          `Invalid task status transition from ${existing.status} to ${dto.status}`,
        );
      }
    }

    const hasNonStatusUpdates =
      dto.title !== undefined ||
      dto.description !== undefined ||
      dto.notes !== undefined ||
      dto.priority !== undefined ||
      dto.planningTier !== undefined ||
      dto.workflowSpace !== undefined ||
      dto.personaTag !== undefined ||
      dto.categoryId !== undefined ||
      dto.projectId !== undefined ||
      dto.goalId !== undefined ||
      dto.estimatedMinutes !== undefined ||
      dto.dueAt !== undefined ||
      (dto.actualMinutes !== undefined && dto.status !== TaskStatus.COMPLETED) ||
      (dto.status !== undefined && dto.status !== TaskStatus.COMPLETED);

    if (hasNonStatusUpdates) {
      const updated = await this.prisma.task.update({
        where: { id: taskId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.status !== undefined && dto.status !== TaskStatus.COMPLETED
            ? { status: dto.status }
            : {}),
          ...(dto.planningTier !== undefined ? { planningTier: dto.planningTier } : {}),
          ...(dto.workflowSpace !== undefined
            ? { workflowSpace: dto.workflowSpace as never }
            : {}),
          ...(dto.personaTag !== undefined
            ? { personaTag: dto.personaTag ? dto.personaTag.trim() : null }
            : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(dto.projectId !== undefined ? { projectId: dto.projectId } : {}),
          ...(dto.goalId !== undefined ? { goalId: dto.goalId } : {}),
          ...(dto.estimatedMinutes !== undefined ? { estimatedMinutes: dto.estimatedMinutes } : {}),
          ...(dto.actualMinutes !== undefined ? { actualMinutes: dto.actualMinutes } : {}),
          ...(dto.dueAt !== undefined ? { dueAt: dto.dueAt ? new Date(dto.dueAt) : null } : {}),
          ...(dto.status && dto.status !== TaskStatus.COMPLETED && existing.completedAt
            ? { completedAt: null }
            : {}),
        },
        include: { category: true, subtasks: { where: { deletedAt: null } } },
      });

      if (dto.status !== TaskStatus.COMPLETED) {
        return this.withDerivedFields(updated);
      }
    }

    if (dto.status === TaskStatus.COMPLETED && existing.status !== TaskStatus.COMPLETED) {
      return this.complete(
        userId,
        taskId,
        { actualMinutes: dto.actualMinutes ?? undefined },
        timezone,
      );
    }

    return this.getById(userId, taskId);
  }

  async complete(
    userId: string,
    taskId: string,
    dto: CompleteTaskDto = {},
    timezone: string = DEFAULT_TIMEZONE,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await tx.task.findFirst({
        where: { id: taskId, userId, deletedAt: null },
        include: {
          recurringRule: true,
          dependencies: {
            include: {
              dependsOnTask: { select: { id: true, status: true, title: true, deletedAt: true } },
            },
          },
        },
      });
      if (!task) throw new NotFoundException('Task not found');

      if (task.status === TaskStatus.COMPLETED) {
        throw new ConflictException({
          code: 'TASK_ALREADY_COMPLETED',
          message: 'Task is already completed',
        });
      }

      const incompleteDeps = task.dependencies.filter(
        (d) => d.dependsOnTask.deletedAt === null && d.dependsOnTask.status !== TaskStatus.COMPLETED,
      );
      if (incompleteDeps.length > 0) {
        throw new BadRequestException({
          code: 'BLOCKED_BY_DEPENDENCY',
          message: `Blocked by incomplete dependency: ${incompleteDeps[0].dependsOnTask.title}`,
        });
      }

      const completedAt = new Date();
      const updated = await tx.task.update({
        where: { id: taskId },
        data: {
          status: TaskStatus.COMPLETED,
          completedAt,
          ...(dto.actualMinutes !== undefined ? { actualMinutes: dto.actualMinutes } : {}),
        },
        include: { category: true },
      });

      // Disable pending reminders on completion
      await tx.taskReminder.updateMany({
        where: { taskId, enabled: true, sentAt: null },
        data: { enabled: false },
      });

      // Generate next recurring instance if applicable
      let nextRecurringTask = null;
      if (task.recurringRule && task.recurringRule.isActive) {
        const baseDate = task.occurrenceDate ?? new Date();
        const nextOccDate = computeNextOccurrenceDate({
          currentDate: baseDate,
          frequency: task.recurringRule.frequency as RecurrenceFrequency,
          interval: task.recurringRule.interval,
          daysOfWeek: (task.recurringRule.daysOfWeek as number[] | null) ?? null,
        });

        const withinEnd =
          !task.recurringRule.endsAt ||
          nextOccDate.getTime() <= task.recurringRule.endsAt.getTime();

        if (withinEnd) {
          const existingNext = await tx.task.findUnique({
            where: {
              recurringRuleId_occurrenceDate: {
                recurringRuleId: task.recurringRule.id,
                occurrenceDate: nextOccDate,
              },
            },
          });

          if (!existingNext) {
            const nextOccStr = nextOccDate.toISOString().slice(0, 10);
            const nextDueAt = task.dueAt
              ? localDateTimeToUtc(
                  nextOccStr,
                  toLocalTimeString(task.dueAt, timezone),
                  timezone,
                )
              : null;

            nextRecurringTask = await tx.task.create({
              data: {
                userId,
                categoryId: task.categoryId,
                projectId: task.projectId,
                goalId: task.goalId,
                recurringRuleId: task.recurringRule.id,
                occurrenceDate: nextOccDate,
                title: task.recurringRule.title,
                description: task.recurringRule.description,
                priority: task.recurringRule.priority,
                status: TaskStatus.PENDING,
                estimatedMinutes: task.recurringRule.estimatedMinutes,
                dueAt: nextDueAt,
              },
            });
          }
        }
      }

      return {
        task: this.withDerivedFields(updated),
        nextRecurringTask: nextRecurringTask ? this.withDerivedFields(nextRecurringTask) : null,
      };
    });
  }

  async reopen(userId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, userId, deletedAt: null },
    });
    if (!task) throw new NotFoundException('Task not found');

    if (task.status !== TaskStatus.COMPLETED && task.status !== TaskStatus.CANCELLED) {
      throw new BadRequestException('Only completed or cancelled tasks can be reopened');
    }

    const updated = await this.prisma.task.update({
      where: { id: taskId },
      data: { status: TaskStatus.PENDING, completedAt: null },
      include: { category: true },
    });
    return this.withDerivedFields(updated);
  }

  async postpone(userId: string, taskId: string, dto: PostponeTaskDto) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, userId, deletedAt: null },
    });
    if (!task) throw new NotFoundException('Task not found');

    const targetStatus = dto.markDeferred === false ? TaskStatus.PENDING : TaskStatus.DEFERRED;
    if (
      targetStatus !== task.status &&
      !isValidTaskTransition(task.status as TaskStatus, targetStatus)
    ) {
      throw new BadRequestException(
        `Cannot postpone task from status ${task.status} to ${targetStatus}`,
      );
    }

    const updated = await this.prisma.task.update({
      where: { id: taskId },
      data: {
        status: targetStatus,
        ...(dto.newDueAt ? { dueAt: new Date(dto.newDueAt) } : {}),
      },
      include: { category: true },
    });
    return this.withDerivedFields(updated);
  }

  async softDelete(userId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, userId, deletedAt: null },
    });
    if (!task) throw new NotFoundException('Task not found');

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const subtasks = await tx.task.findMany({
        where: { parentTaskId: taskId, userId, deletedAt: null },
        select: { id: true },
      });
      const targetIds = [taskId, ...subtasks.map((s) => s.id)];

      await tx.task.updateMany({
        where: { id: { in: targetIds }, userId },
        data: { deletedAt: now },
      });

      await tx.taskReminder.updateMany({
        where: { taskId: { in: targetIds }, enabled: true, sentAt: null },
        data: { enabled: false },
      });

      await tx.taskSchedule.updateMany({
        where: {
          taskId: { in: targetIds },
          userId,
          scheduleStatus: { in: ['PLANNED', 'CONFIRMED'] },
        },
        data: { scheduleStatus: 'CANCELLED' },
      });
    });

    return { deleted: true };
  }
}
