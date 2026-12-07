import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { TaskStatus } from '@prisma/client';
import { NotificationType } from './shared';
import { TasksService } from './tasks/tasks.service';
import { SchedulesService } from './schedules/schedules.service';
import { NotificationsService } from './notifications/notifications.service';

describe('DAYFLOW Service Business Rules & Isolation', () => {
  describe('TasksService', () => {
    it('throws ConflictException when completing an already completed task', async () => {
      const mockPrisma: Record<string, unknown> = {
        task: {
          findFirst: jest.fn().mockResolvedValue({
            id: 't1',
            userId: 'u1',
            status: TaskStatus.COMPLETED,
            dependencies: [],
            recurringRule: null,
          }),
        },
      };
      mockPrisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(mockPrisma),
      );
      const service = new TasksService(mockPrisma as never);
      await expect(service.complete('u1', 't1', {})).rejects.toThrow(ConflictException);
    });

    it('throws BadRequestException when completing a task blocked by dependency', async () => {
      const mockPrisma: Record<string, unknown> = {
        task: {
          findFirst: jest.fn().mockResolvedValue({
            id: 't2',
            userId: 'u1',
            status: TaskStatus.PENDING,
            recurringRule: null,
            dependencies: [
              {
                dependsOnTask: {
                  id: 't1',
                  title: 'Prerequisite',
                  status: TaskStatus.PENDING,
                  deletedAt: null,
                },
              },
            ],
          }),
        },
      };
      mockPrisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(mockPrisma),
      );
      const service = new TasksService(mockPrisma as never);
      await expect(service.complete('u1', 't2', {})).rejects.toThrow(BadRequestException);
    });

    it('enforces user isolation (NotFoundException for another user task)', async () => {
      const mockPrisma = {
        task: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      };
      const service = new TasksService(mockPrisma as never);
      await expect(service.getById('user-b', 'user-a-task')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('SchedulesService', () => {
    it('throws ConflictException when two scheduled blocks overlap and allowOverlap is false', async () => {
      const mockPrisma: Record<string, unknown> = {
        task: {
          findFirst: jest.fn().mockResolvedValue({ id: 't2', userId: 'u1', status: TaskStatus.PENDING }),
        },
        taskSchedule: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([
            {
              id: 's1',
              taskId: 't1',
              startAt: new Date('2026-12-06T09:00:00Z'),
              endAt: new Date('2026-12-06T10:00:00Z'),
              task: { id: 't1', title: 'Existing Block' },
            },
          ]),
        },
      };
      mockPrisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(mockPrisma),
      );
      const service = new SchedulesService(mockPrisma as never);
      await expect(
        service.create('u1', {
          taskId: 't2',
          startAt: '2026-12-06T09:30:00Z',
          endAt: '2026-12-06T10:30:00Z',
          allowOverlap: false,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('NotificationsService', () => {
    it('returns existing notification without creating duplicate when dedupeKey exists', async () => {
      const existing = { id: 'n1', dedupeKey: 'daily_plan:u1:2026-12-05' };
      const createMock = jest.fn();
      const mockPrisma = {
        notification: {
          findUnique: jest.fn().mockResolvedValue(existing),
          create: createMock,
        },
      };
      const mockConfig = { get: jest.fn().mockReturnValue(undefined) };

      const service = new NotificationsService(mockPrisma as never, mockConfig as never);
      const res = await service.createIdempotentNotification({
        userId: 'u1',
        title: '9:00 PM Daily Planning',
        body: 'Plan tomorrow',
        notificationType: NotificationType.DAILY_PLANNING,
        dedupeKey: 'daily_plan:u1:2026-12-05',
        scheduledAt: new Date(),
        timezone: 'Asia/Colombo',
      });

      expect(res).toBe(existing);
      expect(createMock).not.toHaveBeenCalled();
    });
  });
});
