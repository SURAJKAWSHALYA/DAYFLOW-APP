import 'reflect-metadata';
import { RecurrenceFrequency, TaskStatus } from '@prisma/client';
import {
  getLocalDayBoundsUtc,
  isWithinQuietHours,
  isWithinScheduleWindow,
  localDateTimeToUtc,
  toLocalDateString,
  toLocalTimeString,
} from './common/domain/timezone.util';
import { TasksService } from './tasks/tasks.service';

describe('Phase 3 Multi-Timezone, DST, Recurring & Notification Logic', () => {
  describe('DST-Aware Day Bounds & Conversions', () => {
    it('computes 23-hour day bounds on America/New_York spring-forward (2026-03-08)', () => {
      const { startUtc, endUtc } = getLocalDayBoundsUtc('2026-03-08', 'America/New_York');
      expect(startUtc.toISOString()).toBe('2026-03-08T05:00:00.000Z');
      expect(endUtc.toISOString()).toBe('2026-03-09T03:59:59.999Z');
      expect(endUtc.getTime() - startUtc.getTime() + 1).toBe(23 * 60 * 60 * 1000);
    });

    it('computes 25-hour day bounds on America/New_York fall-back (2026-11-01)', () => {
      const { startUtc, endUtc } = getLocalDayBoundsUtc('2026-11-01', 'America/New_York');
      expect(startUtc.toISOString()).toBe('2026-11-01T04:00:00.000Z');
      expect(endUtc.toISOString()).toBe('2026-11-02T04:59:59.999Z');
      expect(endUtc.getTime() - startUtc.getTime() + 1).toBe(25 * 60 * 60 * 1000);
    });

    it('converges localDateTimeToUtc accurately on DST transition evenings', () => {
      const springEvening = localDateTimeToUtc('2026-03-08', '21:00', 'America/New_York');
      expect(springEvening.toISOString()).toBe('2026-03-09T01:00:00.000Z');
      expect(toLocalTimeString(springEvening, 'America/New_York')).toBe('21:00');

      const fallEvening = localDateTimeToUtc('2026-11-01', '21:00', 'America/New_York');
      expect(fallEvening.toISOString()).toBe('2026-11-02T02:00:00.000Z');
      expect(toLocalTimeString(fallEvening, 'America/New_York')).toBe('21:00');
    });

    it('handles positive and negative offsets cleanly across date boundaries', () => {
      const utcInstant = new Date('2026-12-05T20:30:00.000Z');
      expect(toLocalDateString(utcInstant, 'UTC')).toBe('2026-12-05');
      expect(toLocalDateString(utcInstant, 'Asia/Colombo')).toBe('2026-12-06');
      expect(toLocalDateString(utcInstant, 'Pacific/Auckland')).toBe('2026-12-06');
      expect(toLocalDateString(utcInstant, 'America/New_York')).toBe('2026-12-05');
    });

    it('rejects invalid date or time strings explicitly', () => {
      expect(() => localDateTimeToUtc('2026/12/06', '09:00', 'UTC')).toThrow('Invalid localDateStr');
      expect(() => localDateTimeToUtc('2026-12-06', '9am', 'UTC')).toThrow('Invalid localTimeStr');
    });
  });

  describe('Recurring Tasks Across DST & Duplicate Prevention', () => {
    it('preserves local due time across DST transition when spawning next occurrence', async () => {
      const dueBeforeDst = localDateTimeToUtc('2026-03-07', '09:00', 'America/New_York');
      expect(dueBeforeDst.toISOString()).toBe('2026-03-07T14:00:00.000Z');

      const createMock = jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 't-next',
        ...data,
        status: TaskStatus.PENDING,
      }));

      const txMock = {
        task: {
          findFirst: jest.fn().mockResolvedValue({
            id: 't-1',
            userId: 'u1',
            title: 'Standup',
            status: TaskStatus.PENDING,
            dueAt: dueBeforeDst,
            occurrenceDate: new Date('2026-03-07T00:00:00.000Z'),
            categoryId: null,
            projectId: null,
            goalId: null,
            dependencies: [],
            recurringRule: {
              id: 'r1',
              isActive: true,
              frequency: RecurrenceFrequency.DAILY,
              interval: 1,
              daysOfWeek: null,
              endsAt: null,
              title: 'Standup',
              description: null,
              priority: 'MEDIUM',
              estimatedMinutes: 15,
            },
          }),
          update: jest.fn().mockResolvedValue({ id: 't-1', status: TaskStatus.COMPLETED, dueAt: dueBeforeDst }),
          findUnique: jest.fn().mockResolvedValue(null),
          create: createMock,
        },
        taskReminder: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };

      const mockPrisma = {
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(txMock)),
      };

      const service = new TasksService(mockPrisma as never);
      const res = await service.complete('u1', 't-1', {}, 'America/New_York');

      expect(createMock).toHaveBeenCalledTimes(1);
      const nextDueAt = res.nextRecurringTask?.dueAt as Date;
      // 2026-03-08 09:00 EDT is 13:00 UTC (1 hour shift in UTC, 09:00 preserved locally)
      expect(nextDueAt.toISOString()).toBe('2026-03-08T13:00:00.000Z');
      expect(toLocalTimeString(nextDueAt, 'America/New_York')).toBe('09:00');
    });

    it('does not create duplicate recurring task when occurrence already exists', async () => {
      const createMock = jest.fn();
      const txMock = {
        task: {
          findFirst: jest.fn().mockResolvedValue({
            id: 't-1',
            userId: 'u1',
            title: 'Standup',
            status: TaskStatus.PENDING,
            dueAt: null,
            occurrenceDate: new Date('2026-03-07T00:00:00.000Z'),
            dependencies: [],
            recurringRule: {
              id: 'r1',
              isActive: true,
              frequency: RecurrenceFrequency.DAILY,
              interval: 1,
              daysOfWeek: null,
              endsAt: null,
              title: 'Standup',
              description: null,
              priority: 'MEDIUM',
              estimatedMinutes: 15,
            },
          }),
          update: jest.fn().mockResolvedValue({ id: 't-1', status: TaskStatus.COMPLETED, dueAt: null }),
          findUnique: jest.fn().mockResolvedValue({ id: 't-existing-next' }),
          create: createMock,
        },
        taskReminder: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };

      const mockPrisma = {
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(txMock)),
      };

      const service = new TasksService(mockPrisma as never);
      const res = await service.complete('u1', 't-1', {}, 'UTC');

      expect(createMock).not.toHaveBeenCalled();
      expect(res.nextRecurringTask).toBeNull();
    });
  });

  describe('Notification Timing Windows & Quiet Hours', () => {
    it('supports catch-up window without firing early or after expiry', () => {
      expect(isWithinScheduleWindow('20:59', '21:00', 15)).toBe(false);
      expect(isWithinScheduleWindow('21:00', '21:00', 15)).toBe(true);
      expect(isWithinScheduleWindow('21:08', '21:00', 15)).toBe(true);
      expect(isWithinScheduleWindow('21:15', '21:00', 15)).toBe(false);
      expect(isWithinScheduleWindow('invalid', '21:00', 15)).toBe(false);
    });

    it('evaluates overnight quiet hours accurately', () => {
      expect(isWithinQuietHours('23:30', '22:00', '07:00')).toBe(true);
      expect(isWithinQuietHours('06:59', '22:00', '07:00')).toBe(true);
      expect(isWithinQuietHours('07:00', '22:00', '07:00')).toBe(false);
      expect(isWithinQuietHours('14:00', '22:00', '07:00')).toBe(false);
    });
  });
});
