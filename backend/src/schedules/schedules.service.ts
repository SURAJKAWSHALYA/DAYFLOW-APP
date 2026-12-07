import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ScheduleStatus as PrismaScheduleStatus,
  TaskStatus as PrismaTaskStatus,
} from '@prisma/client';
import { DEFAULT_TIMEZONE, RecurrenceFrequency, TaskStatus } from '../shared';
import { findConflictingBlocks } from '../common/domain/scheduling-logic.util';
import { computeNextOccurrenceDate, isValidTaskTransition } from '../common/domain/task-logic.util';
import {
  localDateTimeToUtc,
  toLocalDateString,
  toLocalTimeString,
} from '../common/domain/timezone.util';
import { isValidIanaTimeZone } from '../common/validators/is-iana-timezone.validator';
import { PrismaService } from '../prisma/prisma.service';
import { CreateScheduleDto, ScheduleRangeQueryDto, UpdateScheduleDto } from './schedules.dto';

export interface CreateBlockInTxParams {
  taskId: string;
  startAt: Date;
  endAt: Date;
  scheduleStatus?: PrismaScheduleStatus;
  allowOverlap?: boolean;
  remindAt?: Date;
  planningTier?: string;
}

@Injectable()
export class SchedulesService {
  constructor(private readonly prisma: PrismaService) {}

  async getRange(userId: string, query: ScheduleRangeQueryDto) {
    const start = new Date(query.start);
    const end = new Date(query.end);
    if (end <= start) {
      throw new BadRequestException('end must be after start');
    }

    const [schedules, deadlineTasks] = await Promise.all([
      this.prisma.taskSchedule.findMany({
        where: {
          userId,
          scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
          startAt: { lt: end },
          endAt: { gt: start },
        },
        include: {
          task: {
            select: {
              id: true,
              title: true,
              priority: true,
              status: true,
              estimatedMinutes: true,
              category: { select: { id: true, name: true, color: true } },
            },
          },
        },
        orderBy: { startAt: 'asc' },
      }),
      this.prisma.task.findMany({
        where: {
          userId,
          deletedAt: null,
          dueAt: { gte: start, lte: end },
          status: { not: PrismaTaskStatus.CANCELLED },
        },
        select: {
          id: true,
          title: true,
          priority: true,
          status: true,
          dueAt: true,
          category: { select: { id: true, name: true, color: true } },
        },
      }),
    ]);

    return { schedules, deadlineTasks };
  }

  /**
   * Shared transactional scheduling primitive used by manual calendar actions,
   * the Daily Planning confirmation workflow, and future AI scheduling tools.
   */
  async createBlockInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    params: CreateBlockInTxParams,
  ) {
    const {
      taskId,
      startAt,
      endAt,
      scheduleStatus = PrismaScheduleStatus.PLANNED,
      allowOverlap = false,
      remindAt,
      planningTier,
    } = params;

    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) {
      throw new BadRequestException('endAt must be after startAt');
    }

    const task = await tx.task.findFirst({
      where: { id: taskId, userId, deletedAt: null },
    });
    if (!task) throw new NotFoundException(`Task ${taskId} not found`);

    if (
      task.status !== PrismaTaskStatus.SCHEDULED &&
      !isValidTaskTransition(task.status as unknown as TaskStatus, TaskStatus.SCHEDULED)
    ) {
      throw new BadRequestException(
        `Task ${task.id} cannot be scheduled from status ${task.status}`,
      );
    }

    // Prevent exact duplicate block for the same task and window
    const duplicate = await tx.taskSchedule.findFirst({
      where: {
        userId,
        taskId,
        startAt,
        endAt,
        scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
      },
    });
    if (duplicate) {
      throw new ConflictException({
        code: 'DUPLICATE_SCHEDULE_BLOCK',
        message: 'This task is already scheduled for the exact same time window',
      });
    }

    const existing = await tx.taskSchedule.findMany({
      where: {
        userId,
        scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
        startAt: { lt: endAt },
        endAt: { gt: startAt },
      },
      include: { task: { select: { id: true, title: true } } },
    });

    const conflicts = findConflictingBlocks(startAt, endAt, existing);
    if (conflicts.length > 0 && !allowOverlap) {
      throw new ConflictException({
        code: 'SCHEDULE_CONFLICT',
        message: 'This time block overlaps with existing scheduled task(s)',
        conflicts: conflicts.map((c) => ({
          scheduleId: c.id,
          taskId: c.taskId,
          taskTitle: c.task.title,
          startAt: c.startAt,
          endAt: c.endAt,
        })),
      });
    }

    const created = await tx.taskSchedule.create({
      data: {
        userId,
        taskId,
        startAt,
        endAt,
        scheduleStatus,
      },
      include: { task: true },
    });

    if (task.status === PrismaTaskStatus.PENDING || planningTier) {
      await tx.task.update({
        where: { id: task.id },
        data: {
          ...(task.status === PrismaTaskStatus.PENDING ||
          scheduleStatus === PrismaScheduleStatus.CONFIRMED
            ? { status: PrismaTaskStatus.SCHEDULED }
            : {}),
          ...(planningTier ? { planningTier: planningTier as never } : {}),
        },
      });
    }

    if (remindAt) {
      await tx.taskReminder.create({
        data: {
          taskId: task.id,
          remindAt,
          channel: 'BOTH',
          enabled: true,
        },
      });
    }

    return created;
  }

  async create(
    userId: string,
    dto: CreateScheduleDto,
    timezone: string = DEFAULT_TIMEZONE,
  ) {
    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) {
      throw new BadRequestException('endAt must be after startAt');
    }

    const durationMs = endAt.getTime() - startAt.getTime();
    const safeTz = isValidIanaTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
    const count = dto.repeatFrequency ? Math.min(30, Math.max(2, dto.repeatCount ?? 4)) : 1;

    return this.prisma.$transaction(
      async (tx) => {
        if (count === 1) {
          return this.createBlockInTx(tx, userId, {
            taskId: dto.taskId,
            startAt,
            endAt,
            allowOverlap: dto.allowOverlap,
            remindAt: dto.remindAt ? new Date(dto.remindAt) : undefined,
          });
        }

        const localTime = toLocalTimeString(startAt, safeTz);
        let currentDate = new Date(`${toLocalDateString(startAt, safeTz)}T00:00:00.000Z`);
        const remindOffsetMs = dto.remindAt
          ? new Date(dto.remindAt).getTime() - startAt.getTime()
          : null;

        const blocks = [];
        for (let i = 0; i < count; i++) {
          const dateStr = currentDate.toISOString().slice(0, 10);
          const occStart = i === 0 ? startAt : localDateTimeToUtc(dateStr, localTime, safeTz);
          const occEnd = new Date(occStart.getTime() + durationMs);
          const occRemind =
            remindOffsetMs !== null ? new Date(occStart.getTime() + remindOffsetMs) : undefined;

          const created = await this.createBlockInTx(tx, userId, {
            taskId: dto.taskId,
            startAt: occStart,
            endAt: occEnd,
            allowOverlap: dto.allowOverlap,
            remindAt: occRemind,
          });
          blocks.push(created);

          currentDate = computeNextOccurrenceDate({
            currentDate,
            frequency: dto.repeatFrequency as RecurrenceFrequency,
            interval: 1,
          });
        }

        return {
          ...blocks[0],
          createdSeriesCount: blocks.length,
          blocks,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async update(userId: string, id: string, dto: UpdateScheduleDto) {
    return this.prisma.$transaction(
      async (tx) => {
        const schedule = await tx.taskSchedule.findFirst({
          where: { id, userId },
        });
        if (!schedule) throw new NotFoundException('Schedule not found');

        const startAt = dto.startAt ? new Date(dto.startAt) : schedule.startAt;
        const endAt = dto.endAt ? new Date(dto.endAt) : schedule.endAt;
        if (endAt <= startAt) {
          throw new BadRequestException('endAt must be after startAt');
        }

        if ((dto.startAt || dto.endAt) && !dto.allowOverlap) {
          const existing = await tx.taskSchedule.findMany({
            where: {
              userId,
              id: { not: id },
              scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
              startAt: { lt: endAt },
              endAt: { gt: startAt },
            },
            include: { task: { select: { id: true, title: true } } },
          });
          const conflicts = findConflictingBlocks(startAt, endAt, existing, id);
          if (conflicts.length > 0) {
            throw new ConflictException({
              code: 'SCHEDULE_CONFLICT',
              message: 'Rescheduled time block overlaps with existing scheduled task(s)',
              conflicts: conflicts.map((c) => ({
                scheduleId: c.id,
                taskId: c.taskId,
                taskTitle: c.task.title,
                startAt: c.startAt,
                endAt: c.endAt,
              })),
            });
          }
        }

        const updated = await tx.taskSchedule.update({
          where: { id },
          data: {
            startAt,
            endAt,
            ...(dto.scheduleStatus && { scheduleStatus: dto.scheduleStatus as never }),
          },
          include: { task: true },
        });

        if (dto.remindAt) {
          await tx.taskReminder.create({
            data: {
              taskId: schedule.taskId,
              remindAt: new Date(dto.remindAt),
              channel: 'BOTH',
              enabled: true,
            },
          });
        }

        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const schedule = await tx.taskSchedule.findFirst({ where: { id, userId } });
      if (!schedule) throw new NotFoundException('Schedule not found');

      await tx.taskSchedule.delete({ where: { id } });

      const remaining = await tx.taskSchedule.count({
        where: {
          taskId: schedule.taskId,
          userId,
          scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
        },
      });
      if (remaining === 0) {
        await tx.task.updateMany({
          where: {
            id: schedule.taskId,
            userId,
            status: PrismaTaskStatus.SCHEDULED,
          },
          data: { status: PrismaTaskStatus.PENDING },
        });
      }

      return { deleted: true };
    });
  }
}
