import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FocusSessionStatus as PrismaFocusStatus, FocusSessionType as PrismaFocusType } from '@prisma/client';
import { FocusSessionType } from '../shared';
import { getLocalDayBoundsUtc, toLocalDateString } from '../common/domain/timezone.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  CompleteFocusSessionDto,
  CreateManualTimeLogDto,
  StartFocusSessionDto,
} from './focus.dto';

@Injectable()
export class FocusService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(userId: string, timezone: string) {
    const todayLocal = toLocalDateString(new Date(), timezone);
    const { startUtc, endUtc } = getLocalDayBoundsUtc(todayLocal, timezone);

    const [sessions, prefs, activeSession] = await Promise.all([
      this.prisma.focusSession.findMany({
        where: { userId },
        orderBy: { startedAt: 'desc' },
        take: 30,
        include: {
          task: { select: { id: true, title: true } },
          project: { select: { id: true, name: true } },
        },
      }),
      this.prisma.userPreference.findUnique({ where: { userId } }),
      this.prisma.focusSession.findFirst({
        where: { userId, status: PrismaFocusStatus.ACTIVE },
        include: {
          task: { select: { id: true, title: true } },
          project: { select: { id: true, name: true } },
        },
      }),
    ]);

    const todayCompletedMinutes = sessions
      .filter(
        (s) =>
          s.status === PrismaFocusStatus.COMPLETED &&
          s.sessionType !== PrismaFocusType.BREAK &&
          s.startedAt >= startUtc &&
          s.startedAt <= endUtc,
      )
      .reduce((sum, s) => sum + s.durationMinutes, 0);

    return {
      todayCompletedMinutes,
      dailyFocusTarget: prefs?.dailyFocusTarget ?? 120,
      activeSession,
      sessions,
    };
  }

  async startSession(userId: string, dto: StartFocusSessionDto) {
    const type = dto.sessionType ?? FocusSessionType.POMODORO_25;
    const defaultMins =
      type === FocusSessionType.DEEP_50
        ? 50
        : type === FocusSessionType.BREAK
          ? 5
          : 25;
    const plannedMinutes = dto.plannedMinutes ?? defaultMins;

    return this.prisma.$transaction(async (tx) => {
      const activeExisting = await tx.focusSession.findFirst({
        where: { userId, status: PrismaFocusStatus.ACTIVE },
        select: { id: true },
      });
      if (activeExisting) {
        throw new ConflictException({
          code: 'ACTIVE_FOCUS_SESSION_EXISTS',
          message: 'An active focus session is already running',
          activeSessionId: activeExisting.id,
        });
      }

      if (dto.taskId) {
        const task = await tx.task.findFirst({
          where: { id: dto.taskId, userId, deletedAt: null },
        });
        if (!task) throw new NotFoundException('Task not found');
      }

      if (dto.projectId) {
        const project = await tx.project.findFirst({
          where: { id: dto.projectId, userId },
        });
        if (!project) throw new NotFoundException('Project not found');
      }

      return tx.focusSession.create({
        data: {
          userId,
          taskId: dto.taskId,
          projectId: dto.projectId,
          startedAt: new Date(),
          plannedMinutes,
          sessionType: type as never,
          status: PrismaFocusStatus.ACTIVE,
        },
        include: {
          task: { select: { id: true, title: true } },
          project: { select: { id: true, name: true } },
        },
      });
    });
  }

  async completeSession(userId: string, id: string, dto: CompleteFocusSessionDto) {
    return this.prisma.$transaction(async (tx) => {
      const session = await tx.focusSession.findFirst({
        where: { id, userId },
      });
      if (!session) throw new NotFoundException('Focus session not found');
      if (session.status !== PrismaFocusStatus.ACTIVE) {
        throw new ConflictException('Focus session is already finished');
      }

      const endedAt = new Date();
      const elapsedMins = Math.max(
        1,
        dto.durationMinutes ??
          Math.round((endedAt.getTime() - session.startedAt.getTime()) / 60000),
      );

      const claimed = await tx.focusSession.updateMany({
        where: { id, userId, status: PrismaFocusStatus.ACTIVE },
        data: {
          endedAt,
          durationMinutes: elapsedMins,
          status: PrismaFocusStatus.COMPLETED,
          distractionCount: dto.distractionCount ?? session.distractionCount,
          notes: dto.notes ?? session.notes,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Focus session is already finished');
      }

      if (session.taskId && session.sessionType !== PrismaFocusType.BREAK) {
        await tx.timeLog.create({
          data: {
            userId,
            taskId: session.taskId,
            startedAt: session.startedAt,
            endedAt,
            durationMinutes: elapsedMins,
            source: 'FOCUS_TIMER',
          },
        });

        await tx.task.update({
          where: { id: session.taskId },
          data: {
            actualMinutes: { increment: elapsedMins },
          },
        });
      }

      return tx.focusSession.findUnique({ where: { id } });
    });
  }

  async interruptSession(userId: string, id: string, dto: CompleteFocusSessionDto) {
    const session = await this.prisma.focusSession.findFirst({
      where: { id, userId },
    });
    if (!session) throw new NotFoundException('Focus session not found');
    if (session.status !== PrismaFocusStatus.ACTIVE) {
      throw new ConflictException('Focus session is already finished');
    }

    const endedAt = new Date();
    const elapsedMins = Math.max(
      0,
      dto.durationMinutes ??
        Math.round((endedAt.getTime() - session.startedAt.getTime()) / 60000),
    );

    return this.prisma.focusSession.update({
      where: { id },
      data: {
        endedAt,
        durationMinutes: elapsedMins,
        status: PrismaFocusStatus.INTERRUPTED,
        distractionCount: dto.distractionCount ?? session.distractionCount + 1,
        notes: dto.notes ?? session.notes,
      },
    });
  }

  async createManualTimeLog(userId: string, dto: CreateManualTimeLogDto) {
    const startedAt = new Date(dto.startedAt);
    const endedAt = new Date(dto.endedAt);
    if (endedAt <= startedAt) {
      throw new BadRequestException('endedAt must be after startedAt');
    }

    const task = await this.prisma.task.findFirst({
      where: { id: dto.taskId, userId, deletedAt: null },
    });
    if (!task) throw new NotFoundException('Task not found');

    const durationMinutes = Math.max(
      1,
      Math.round((endedAt.getTime() - startedAt.getTime()) / 60000),
    );

    return this.prisma.$transaction(async (tx) => {
      const log = await tx.timeLog.create({
        data: {
          userId,
          taskId: dto.taskId,
          startedAt,
          endedAt,
          durationMinutes,
          source: 'MANUAL',
        },
      });
      await tx.task.update({
        where: { id: dto.taskId },
        data: { actualMinutes: { increment: durationMinutes } },
      });
      return log;
    });
  }
}
