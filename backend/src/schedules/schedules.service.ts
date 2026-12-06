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
import { findConflictingBlocks } from '../common/domain/scheduling-logic.util';
import { PrismaService } from '../prisma/prisma.service';
import { CreateScheduleDto, ScheduleRangeQueryDto, UpdateScheduleDto } from './schedules.dto';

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
        orderBy: { startAt: 'asc' },
        include: {
          task: {
            select: {
              id: true,
              title: true,
              priority: true,
              status: true,
              estimatedMinutes: true,
              dueAt: true,
              category: { select: { id: true, name: true, color: true } },
            },
          },
        },
      }),
      this.prisma.task.findMany({
        where: {
          userId,
          deletedAt: null,
          dueAt: { gte: start, lte: end },
        },
        orderBy: { dueAt: 'asc' },
        select: {
          id: true,
          title: true,
          priority: true,
          status: true,
          dueAt: true,
          estimatedMinutes: true,
          category: { select: { id: true, name: true, color: true } },
        },
      }),
    ]);

    return { schedules, deadlineTasks };
  }

  async create(userId: string, dto: CreateScheduleDto) {
    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    if (endAt <= startAt) {
      throw new BadRequestException('endAt must be after startAt');
    }

    return this.prisma.$transaction(
      async (tx) => {
        const task = await tx.task.findFirst({
          where: { id: dto.taskId, userId, deletedAt: null },
        });
        if (!task) throw new NotFoundException('Task not found');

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
        if (conflicts.length > 0 && !dto.allowOverlap) {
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
            taskId: dto.taskId,
            startAt,
            endAt,
            scheduleStatus: PrismaScheduleStatus.PLANNED,
          },
          include: { task: true },
        });

        if (task.status === PrismaTaskStatus.PENDING) {
          await tx.task.update({
            where: { id: task.id },
            data: { status: PrismaTaskStatus.SCHEDULED },
          });
        }

        return created;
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

        return tx.taskSchedule.update({
          where: { id },
          data: {
            startAt,
            endAt,
            ...(dto.scheduleStatus && { scheduleStatus: dto.scheduleStatus as never }),
          },
          include: { task: true },
        });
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
