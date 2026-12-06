import { Injectable, NotFoundException } from '@nestjs/common';
import { HabitLogStatus } from '@dayflow/shared';
import { computeHabitStreaks } from '../common/domain/analytics-logic.util';
import { addDaysToDateString, toLocalDateString } from '../common/domain/timezone.util';
import { PrismaService } from '../prisma/prisma.service';
import { CheckInHabitDto, CreateHabitDto, UpdateHabitDto } from './habits.dto';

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
      const normalizedLogs = habit.logs.map((l) => ({
        logDate: l.logDate.toISOString().slice(0, 10),
        status: l.status as unknown as HabitLogStatus,
      }));
      const streaks = computeHabitStreaks({
        logs: normalizedLogs,
        todayLocalDate: todayLocal,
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
        currentStreak: streaks.currentStreak,
        bestStreak: streaks.bestStreak,
        consistencyRate,
        todayStatus: todayLog?.status ?? null,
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
        status: (dto.status ?? HabitLogStatus.COMPLETED) as never,
        value: dto.value ?? habit.targetValue,
        notes: dto.notes,
      },
      update: {
        status: (dto.status ?? HabitLogStatus.COMPLETED) as never,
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
    const streaks = computeHabitStreaks({
      logs: habit.logs.map((l) => ({
        logDate: l.logDate.toISOString().slice(0, 10),
        status: l.status as unknown as HabitLogStatus,
      })),
      todayLocalDate: todayLocal,
    });

    return {
      habit,
      ...streaks,
    };
  }
}
