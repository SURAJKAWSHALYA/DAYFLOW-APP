import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
import { TaskStatus } from '@prisma/client';
import { RecurrenceFrequency } from './shared';
import { PlanningService } from './planning/planning.service';
import { SchedulesService } from './schedules/schedules.service';
import { TasksService } from './tasks/tasks.service';

describe('Phase 8 Tasks & Shared Scheduling Foundation', () => {
  describe('TasksService sorting and subtask progress', () => {
    it('applies sortBy/sortOrder and computes subtaskStats progressPercentage', async () => {
      const findManyMock = jest.fn().mockResolvedValue([
        {
          id: 't1',
          title: 'Parent Task',
          status: TaskStatus.IN_PROGRESS,
          dueAt: null,
          subtasks: [
            { id: 's1', status: TaskStatus.COMPLETED },
            { id: 's2', status: TaskStatus.PENDING },
            { id: 's3', status: TaskStatus.CANCELLED },
          ],
        },
      ]);
      const mockPrisma = {
        task: {
          findMany: findManyMock,
          count: jest.fn().mockResolvedValue(1),
        },
      };

      const service = new TasksService(mockPrisma as never);
      const res = await service.list('u1', {
        sortBy: 'priority',
        sortOrder: 'asc',
      });

      expect(findManyMock).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }],
        }),
      );
      expect(res.items[0].subtaskStats).toEqual({
        total: 2,
        completed: 1,
        progressPercentage: 50,
      });
    });
  });

  describe('Shared SchedulesService', () => {
    it('prevents duplicate schedule blocks for the exact same task and window', async () => {
      const txMock = {
        task: {
          findFirst: jest.fn().mockResolvedValue({
            id: 't1',
            userId: 'u1',
            status: TaskStatus.PENDING,
          }),
        },
        taskSchedule: {
          findFirst: jest.fn().mockResolvedValue({ id: 'existing-dup' }),
        },
      };
      const service = new SchedulesService({} as never);

      await expect(
        service.createBlockInTx(txMock as never, 'u1', {
          taskId: 't1',
          startAt: new Date('2026-12-10T09:00:00Z'),
          endAt: new Date('2026-12-10T10:00:00Z'),
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('creates recurring schedule series atomically with reminders', async () => {
      const scheduleCreateMock = jest.fn().mockImplementation(async ({ data }) => ({
        id: `s-${scheduleCreateMock.mock.calls.length}`,
        ...data,
        task: { id: 't1', title: 'Focus' },
      }));
      const reminderCreateMock = jest.fn().mockResolvedValue({});

      const txMock = {
        task: {
          findFirst: jest.fn().mockResolvedValue({
            id: 't1',
            userId: 'u1',
            status: TaskStatus.PENDING,
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        taskSchedule: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          create: scheduleCreateMock,
        },
        taskReminder: { create: reminderCreateMock },
      };

      const mockPrisma = {
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(txMock)),
      };
      const service = new SchedulesService(mockPrisma as never);

      const res = (await service.create(
        'u1',
        {
          taskId: 't1',
          startAt: '2026-03-07T14:00:00.000Z',
          endAt: '2026-03-07T15:00:00.000Z',
          remindAt: '2026-03-07T13:45:00.000Z',
          repeatFrequency: RecurrenceFrequency.DAILY,
          repeatCount: 3,
        },
        'America/New_York',
      )) as { createdSeriesCount: number; blocks: Array<{ startAt: Date }> };

      expect(res.createdSeriesCount).toBe(3);
      expect(scheduleCreateMock).toHaveBeenCalledTimes(3);
      expect(reminderCreateMock).toHaveBeenCalledTimes(3);
      // Day 2 (2026-03-08) crosses DST: 09:00 EDT = 13:00 UTC
      expect(res.blocks[1].startAt.toISOString()).toBe('2026-03-08T13:00:00.000Z');
    });

    it('PlanningService.confirmPlan delegates block creation to shared SchedulesService', async () => {
      const txMock = {
        dailyReview: {
          upsert: jest.fn().mockResolvedValue({ id: 'rev-1' }),
        },
      };
      const mockPrisma = {
        taskSchedule: { findMany: jest.fn().mockResolvedValue([]) },
        task: { findMany: jest.fn().mockResolvedValue([]) },
        focusSession: { findMany: jest.fn().mockResolvedValue([]) },
        dailyReview: { findUnique: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(txMock)),
      };
      const mockSchedules = {
        createBlockInTx: jest.fn().mockResolvedValue({ id: 'sched-1' }),
      };

      const planning = new PlanningService(mockPrisma as never, mockSchedules as never);
      const res = await planning.confirmPlan('u1', 'UTC', {
        reviewDate: '2026-12-07',
        targetDate: '2026-12-08',
        blocks: [
          {
            taskId: 't1',
            startAt: '2026-12-08T09:00:00.000Z',
            endAt: '2026-12-08T10:00:00.000Z',
          },
        ],
      });

      expect(mockSchedules.createBlockInTx).toHaveBeenCalledTimes(1);
      expect(res.scheduledCount).toBe(1);
    });
  });
});
