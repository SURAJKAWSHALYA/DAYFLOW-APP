import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { FocusSessionStatus, TaskStatus } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AnalyticsService } from './analytics/analytics.service';
import { RegisterDto } from './auth/auth.dto';
import { AuthService } from './auth/auth.service';
import { JwtStrategy } from './auth/jwt.strategy';
import { FocusService } from './focus/focus.service';
import { NotesService } from './notes/notes.service';
import { NotificationsService } from './notifications/notifications.service';
import { PlanningService } from './planning/planning.service';
import { ProjectsService } from './projects/projects.service';
import { ListTasksQueryDto } from './tasks/tasks.dto';
import { TasksService } from './tasks/tasks.service';
import { UpdateProfileDto } from './users/users.dto';
import { UsersService } from './users/users.service';

describe('Phase 1 Security, Data Integrity & Core Fixes', () => {
  describe('IDOR & Ownership Validation', () => {
    it('TasksService.update rejects foreign categoryId/projectId/goalId', async () => {
      const mockPrisma = {
        task: {
          findFirst: jest.fn().mockResolvedValue({
            id: 't1',
            userId: 'u1',
            status: TaskStatus.PENDING,
            completedAt: null,
          }),
        },
        category: { findFirst: jest.fn().mockResolvedValue(null) },
        project: { findFirst: jest.fn().mockResolvedValue(null) },
        goal: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const service = new TasksService(mockPrisma as never);

      await expect(
        service.update('u1', 't1', { categoryId: 'foreign-cat' }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.category.findFirst.mockResolvedValue({ id: 'cat-1' });
      await expect(
        service.update('u1', 't1', { projectId: 'foreign-proj' }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.project.findFirst.mockResolvedValue({ id: 'proj-1' });
      await expect(
        service.update('u1', 't1', { goalId: 'foreign-goal' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('ProjectsService.create and update reject foreign goalId', async () => {
      const mockPrisma = {
        goal: { findFirst: jest.fn().mockResolvedValue(null) },
        project: {
          findFirst: jest.fn().mockResolvedValue({ id: 'p1', userId: 'u1' }),
          create: jest.fn(),
          update: jest.fn(),
        },
      };
      const service = new ProjectsService(mockPrisma as never);

      await expect(
        service.create('u1', { name: 'My Project', goalId: 'foreign-goal' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update('u1', 'p1', { goalId: 'foreign-goal' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('NotesService.create rejects foreign taskId or projectId', async () => {
      const mockPrisma = {
        task: { findFirst: jest.fn().mockResolvedValue(null) },
        project: { findFirst: jest.fn().mockResolvedValue(null) },
        note: { create: jest.fn() },
      };
      const service = new NotesService(mockPrisma as never);

      await expect(
        service.create('u1', { title: 'Note', content: 'Body', taskId: 'foreign-task' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.create('u1', { title: 'Note', content: 'Body', projectId: 'foreign-proj' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('NotificationsService.registerPushSubscription rejects endpoint owned by another user', async () => {
      const mockPrisma = {
        pushSubscription: {
          findUnique: jest.fn().mockResolvedValue({ id: 'sub-1', userId: 'user-a' }),
          update: jest.fn(),
          create: jest.fn(),
        },
      };
      const mockConfig = { get: jest.fn().mockReturnValue(undefined) };
      const service = new NotificationsService(mockPrisma as never, mockConfig as never);

      await expect(
        service.registerPushSubscription('user-b', {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'k1', auth: 'k2' },
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.pushSubscription.update).not.toHaveBeenCalled();
    });
  });

  describe('DTO Validation: Booleans & Timezones', () => {
    it('ListTasksQueryDto parses "false" as false and rejects invalid boolean strings', async () => {
      const dtoFalse = plainToInstance(ListTasksQueryDto, {
        overdueOnly: 'false',
        includeSubtasks: 'false',
      });
      expect(dtoFalse.overdueOnly).toBe(false);
      expect(dtoFalse.includeSubtasks).toBe(false);
      expect(await validate(dtoFalse)).toHaveLength(0);

      const dtoTrue = plainToInstance(ListTasksQueryDto, {
        overdueOnly: 'true',
        includeSubtasks: 'true',
      });
      expect(dtoTrue.overdueOnly).toBe(true);
      expect(dtoTrue.includeSubtasks).toBe(true);
      expect(await validate(dtoTrue)).toHaveLength(0);

      const dtoInvalid = plainToInstance(ListTasksQueryDto, {
        overdueOnly: 'not-a-bool',
      });
      const errors = await validate(dtoInvalid);
      expect(errors.length).toBeGreaterThan(0);
    });

    it('Rejects invalid IANA timezones in RegisterDto and UpdateProfileDto', async () => {
      const invalidReg = plainToInstance(RegisterDto, {
        email: 'test@example.com',
        password: 'Password123!',
        displayName: 'Test',
        timezone: 'Mars/Olympus',
      });
      expect((await validate(invalidReg)).length).toBeGreaterThan(0);

      const validReg = plainToInstance(RegisterDto, {
        email: 'test@example.com',
        password: 'Password123!',
        displayName: 'Test',
        timezone: 'Asia/Colombo',
      });
      expect(await validate(validReg)).toHaveLength(0);

      const invalidProfile = plainToInstance(UpdateProfileDto, {
        timezone: 'Invalid/Zone',
      });
      expect((await validate(invalidProfile)).length).toBeGreaterThan(0);
    });
  });

  describe('JWT Configuration & Reset Token Security', () => {
    it('JwtStrategy throws when JWT_ACCESS_SECRET is missing', () => {
      const mockConfig = { get: jest.fn().mockReturnValue(undefined) };
      expect(() => new JwtStrategy(mockConfig as never, {} as never)).toThrow(
        'Missing required configuration: JWT_ACCESS_SECRET',
      );
    });

    it('AuthService omits devResetToken unless NODE_ENV=development and ENABLE_DEV_RESET_TOKEN=true', async () => {
      const mockPrisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'u1', email: 'a@b.com' }),
          update: jest.fn().mockResolvedValue({}),
        },
      };
      const mockConfig = {
        get: jest.fn((key: string) => {
          if (key === 'NODE_ENV') return 'development';
          if (key === 'ENABLE_DEV_RESET_TOKEN') return undefined;
          return undefined;
        }),
      };
      const service = new AuthService(mockPrisma as never, {} as never, mockConfig as never);
      const res = await service.forgotPassword({ email: 'a@b.com' });
      expect((res as { devResetToken?: string }).devResetToken).toBeUndefined();
    });
  });

  describe('Settings Update', () => {
    it('UsersService updates profile/preferences and notification preferences separately', async () => {
      const txMock = {
        user: {
          update: jest.fn().mockResolvedValue({}),
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            displayName: 'New Name',
            timezone: 'UTC',
          }),
        },
        userPreference: { upsert: jest.fn().mockResolvedValue({}) },
      };
      const mockPrisma = {
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(txMock)),
        notificationPreference: {
          upsert: jest.fn().mockResolvedValue({ planningTime: '20:30' }),
        },
      };
      const service = new UsersService(mockPrisma as never);

      const profile = await service.updateMe('u1', {
        displayName: 'New Name',
        timezone: 'UTC',
        dailyFocusTarget: 90,
      });
      expect(profile?.displayName).toBe('New Name');
      expect(txMock.userPreference.upsert).toHaveBeenCalled();

      const notif = await service.updateNotificationPreferences('u1', {
        planningTime: '20:30',
        dailyPlanningEnabled: true,
      });
      expect(notif.planningTime).toBe('20:30');
    });
  });

  describe('Focus Session Concurrency & Idempotency', () => {
    it('FocusService.startSession blocks concurrent active sessions', async () => {
      const mockPrisma: Record<string, unknown> = {
        focusSession: {
          findFirst: jest.fn().mockResolvedValue({ id: 'fs-active' }),
        },
      };
      mockPrisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(mockPrisma),
      );
      const service = new FocusService(mockPrisma as never);

      await expect(service.startSession('u1', {})).rejects.toThrow(ConflictException);
    });

    it('FocusService.completeSession rejects duplicate completion', async () => {
      const mockPrisma: Record<string, unknown> = {
        focusSession: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'fs-1',
            userId: 'u1',
            status: FocusSessionStatus.COMPLETED,
            startedAt: new Date(),
          }),
        },
      };
      mockPrisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(mockPrisma),
      );
      const service = new FocusService(mockPrisma as never);

      await expect(service.completeSession('u1', 'fs-1', {})).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('Transactional Planning & Analytics Efficiency', () => {
    it('PlanningService.confirmPlan rejects overlapping blocks inside transaction', async () => {
      const mockPrisma: Record<string, unknown> = {
        taskSchedule: { findMany: jest.fn().mockResolvedValue([]) },
        task: { findMany: jest.fn().mockResolvedValue([]) },
        focusSession: { findMany: jest.fn().mockResolvedValue([]) },
        dailyReview: { findUnique: jest.fn().mockResolvedValue(null) },
      };
      mockPrisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(mockPrisma),
      );
      const service = new PlanningService(mockPrisma as never);

      await expect(
        service.confirmPlan('u1', 'UTC', {
          reviewDate: '2026-12-06',
          targetDate: '2026-12-07',
          blocks: [
            {
              taskId: 't1',
              startAt: '2026-12-07T09:00:00Z',
              endAt: '2026-12-07T10:00:00Z',
            },
            {
              taskId: 't2',
              startAt: '2026-12-07T09:30:00Z',
              endAt: '2026-12-07T10:30:00Z',
            },
          ],
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('AnalyticsService.getTrends executes only 2 range queries regardless of days', async () => {
      const mockPrisma = {
        task: { findMany: jest.fn().mockResolvedValue([]) },
        focusSession: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const service = new AnalyticsService(mockPrisma as never);
      const res = await service.getTrends('u1', 'Asia/Colombo', 30);

      expect(res).toHaveLength(30);
      expect(mockPrisma.task.findMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.focusSession.findMany).toHaveBeenCalledTimes(1);
    });
  });
});
