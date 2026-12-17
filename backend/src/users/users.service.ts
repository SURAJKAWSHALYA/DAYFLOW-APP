import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import {
  ChangePasswordDto,
  UpdateNotificationPreferencesDto,
  UpdateProfileDto,
} from './users.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        displayName: true,
        timezone: true,
        createdAt: true,
        preferences: true,
        notificationPreferences: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateMe(userId: string, dto: UpdateProfileDto) {
    return this.prisma.$transaction(async (tx) => {
      if (dto.displayName !== undefined || dto.timezone !== undefined) {
        await tx.user.update({
          where: { id: userId },
          data: {
            ...(dto.displayName !== undefined ? { displayName: dto.displayName.trim() } : {}),
            ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() } : {}),
          },
        });
      }

      const prefFields = {
        ...(dto.theme !== undefined ? { theme: dto.theme } : {}),
        ...(dto.weekStartsOn !== undefined ? { weekStartsOn: dto.weekStartsOn } : {}),
        ...(dto.dateFormat !== undefined ? { dateFormat: dto.dateFormat } : {}),
        ...(dto.timeFormat !== undefined ? { timeFormat: dto.timeFormat } : {}),
        ...(dto.dailyFocusTarget !== undefined ? { dailyFocusTarget: dto.dailyFocusTarget } : {}),
        ...(dto.workDayStart !== undefined ? { workDayStart: dto.workDayStart } : {}),
        ...(dto.workDayEnd !== undefined ? { workDayEnd: dto.workDayEnd } : {}),
        ...(dto.activePersona !== undefined ? { activePersona: dto.activePersona as never } : {}),
        ...(dto.enabledPersonas !== undefined ? { enabledPersonas: dto.enabledPersonas } : {}),
        ...(dto.workflowSpaceFilter !== undefined
          ? { workflowSpaceFilter: dto.workflowSpaceFilter }
          : {}),
        ...(dto.personaSettings !== undefined
          ? { personaSettings: dto.personaSettings as never }
          : {}),
      };

      if (Object.keys(prefFields).length > 0) {
        await tx.userPreference.upsert({
          where: { userId },
          create: { userId, ...prefFields },
          update: prefFields,
        });
      }

      return tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          displayName: true,
          timezone: true,
          preferences: true,
          notificationPreferences: true,
        },
      });
    });
  }

  async updateNotificationPreferences(userId: string, dto: UpdateNotificationPreferencesDto) {
    return this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
    });
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const valid = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!valid) {
      throw new BadRequestException('Current password is incorrect');
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, refreshTokenHash: null },
    });

    return { success: true };
  }

  async exportData(userId: string) {
    const [
      user,
      categories,
      tasks,
      projects,
      goals,
      habits,
      focusSessions,
      dailyReviews,
      notes,
    ] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          displayName: true,
          timezone: true,
          createdAt: true,
          preferences: true,
          notificationPreferences: true,
        },
      }),
      this.prisma.category.findMany({ where: { userId } }),
      this.prisma.task.findMany({
        where: { userId },
        include: { schedules: true, reminders: true, timeLogs: true },
      }),
      this.prisma.project.findMany({
        where: { userId },
        include: { milestones: true },
      }),
      this.prisma.goal.findMany({
        where: { userId },
        include: { milestones: true },
      }),
      this.prisma.habit.findMany({
        where: { userId },
        include: { logs: true },
      }),
      this.prisma.focusSession.findMany({ where: { userId } }),
      this.prisma.dailyReview.findMany({ where: { userId } }),
      this.prisma.note.findMany({ where: { userId } }),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      version: '1.0',
      user,
      categories,
      tasks,
      projects,
      goals,
      habits,
      focusSessions,
      dailyReviews,
      notes,
    };
  }

  async deleteAccount(userId: string) {
    await this.prisma.user.delete({ where: { id: userId } });
    return { deleted: true };
  }
}
