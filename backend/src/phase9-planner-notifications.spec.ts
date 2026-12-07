import { ConfigService } from '@nestjs/config';
import { NotFoundException } from '@nestjs/common';
import { NotificationsService } from './notifications/notifications.service';
import { PlanningService } from './planning/planning.service';

describe('Phase 09 — Daily Planner & 9 PM Notification Logic', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function createMockConfig() {
    return {
      get: jest.fn().mockReturnValue(undefined),
    } as unknown as ConfigService;
  }

  describe('NotificationsService', () => {
    it('triggers 9 PM planning reminder in user local timezone within catch-up window and dedupes', async () => {
      // 2026-12-07 21:45 in America/New_York (UTC-5) => 2026-12-08T02:45:00.000Z
      jest.useFakeTimers().setSystemTime(new Date('2026-12-08T02:45:00.000Z'));

      const createdDedupeKeys = new Set<string>();
      const prisma = {
        user: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'user-ny',
              timezone: 'America/New_York',
              notificationPreferences: {
                dailyPlanningEnabled: true,
                planningTime: '21:00',
                morningSummaryEnabled: false,
                morningSummaryTime: '08:00',
                quietHoursStart: null,
                quietHoursEnd: null,
              },
            },
          ]),
        },
        notification: {
          findUnique: jest.fn().mockImplementation(({ where }) => {
            if (createdDedupeKeys.has(where.dedupeKey)) {
              return Promise.resolve({ id: 'notif-1', dedupeKey: where.dedupeKey });
            }
            return Promise.resolve(null);
          }),
          create: jest.fn().mockImplementation(({ data }) => {
            createdDedupeKeys.add(data.dedupeKey);
            return Promise.resolve({ id: 'notif-1', ...data });
          }),
          findMany: jest.fn().mockResolvedValue([]),
        },
        notificationPreference: {
          findUnique: jest.fn().mockResolvedValue({
            userId: 'user-ny',
            quietHoursStart: null,
            quietHoursEnd: null,
          }),
        },
        dailyReview: {
          findUnique: jest.fn().mockResolvedValue(null),
        },
        taskReminder: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        pushSubscription: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      } as any;

      const service = new NotificationsService(prisma, createMockConfig());
      await service.processScheduledNotifications();
      expect(prisma.notification.create).toHaveBeenCalledTimes(1);
      expect(prisma.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-ny',
            notificationType: 'DAILY_PLANNING',
            status: 'SENT',
            dedupeKey: 'daily_plan:user-ny:2026-12-07',
          }),
        }),
      );

      // Running again on the same local day must not create a duplicate
      await service.processScheduledNotifications();
      expect(prisma.notification.create).toHaveBeenCalledTimes(1);
    });

    it('queues PENDING during quiet hours and delivers when quiet hours end', async () => {
      // 2026-12-07 22:15 in Asia/Colombo (UTC+5:30) => 2026-12-07T16:45:00.000Z
      jest.useFakeTimers().setSystemTime(new Date('2026-12-07T16:45:00.000Z'));

      const pendingRow = {
        id: 'notif-quiet-1',
        userId: 'user-lk',
        notificationType: 'DAILY_PLANNING',
        title: 'Time to plan tomorrow',
        body: 'Review today and schedule tomorrow.',
        status: 'PENDING',
        pushStatus: 'SKIPPED',
        scheduledAt: new Date('2026-12-07T16:45:00.000Z'),
        sentAt: null,
        readAt: null,
        dedupeKey: 'daily_planning:user-lk:2026-12-07',
        user: {
          id: 'user-lk',
          timezone: 'Asia/Colombo',
          notificationPreferences: {
            quietHoursStart: '22:00',
            quietHoursEnd: '07:00',
          },
        },
      };

      const prisma = {
        user: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'user-lk',
              timezone: 'Asia/Colombo',
              notificationPreferences: {
                dailyPlanningEnabled: true,
                planningTime: '21:00',
                morningSummaryEnabled: false,
                morningSummaryTime: '08:00',
                quietHoursStart: '22:00',
                quietHoursEnd: '07:00',
              },
            },
          ]),
        },
        notification: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'notif-quiet-1', ...data })),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn().mockResolvedValue({ ...pendingRow, status: 'SENT' }),
        },
        notificationPreference: {
          findUnique: jest.fn().mockResolvedValue({
            userId: 'user-lk',
            quietHoursStart: '22:00',
            quietHoursEnd: '07:00',
          }),
        },
        dailyReview: { findUnique: jest.fn().mockResolvedValue(null) },
        taskReminder: { findMany: jest.fn().mockResolvedValue([]) },
        pushSubscription: { findMany: jest.fn().mockResolvedValue([]) },
      } as any;

      const service = new NotificationsService(prisma, createMockConfig());
      await service.processScheduledNotifications();
      expect(prisma.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'PENDING',
            pushStatus: 'SKIPPED',
          }),
        }),
      );

      // Next morning 07:30 Asia/Colombo => 2026-12-08T02:00:00.000Z (outside quiet hours)
      jest.setSystemTime(new Date('2026-12-08T02:00:00.000Z'));
      prisma.user.findMany.mockResolvedValue([]);
      prisma.notification.findMany.mockResolvedValue([pendingRow]);

      await service.processScheduledNotifications();
      expect(prisma.notification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'notif-quiet-1' },
          data: expect.objectContaining({
            status: 'SENT',
            pushStatus: 'NOT_APPLICABLE',
          }),
        }),
      );
    });

    it('snooze updates scheduledAt into the future and resets status to PENDING', async () => {
      const now = new Date('2026-12-07T15:30:00.000Z');
      jest.useFakeTimers().setSystemTime(now);

      const prisma = {
        notification: {
          findFirst: jest.fn().mockResolvedValue({ id: 'n1', userId: 'u1' }),
          update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'n1', ...data })),
        },
      } as any;

      const service = new NotificationsService(prisma, createMockConfig());
      const res = await service.snooze('u1', 'n1', 15);
      expect(res.status).toBe('PENDING');
      expect(res.readAt).toBeNull();
      expect(res.scheduledAt.toISOString()).toBe('2026-12-07T15:45:00.000Z');

      prisma.notification.findFirst.mockResolvedValue(null);
      await expect(service.snooze('u1', 'missing', 15)).rejects.toThrow(NotFoundException);
    });
  });

  describe('PlanningService.getTodayOverview', () => {
    it('returns completedToday, tomorrowSchedules, and upcomingDeadlines in user timezone', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-07T14:00:00.000Z'));

      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'u1', timezone: 'America/New_York' }),
        },
        task: {
          findMany: jest
            .fn()
            .mockResolvedValueOnce([
              {
                id: 't-done',
                title: 'Done Task',
                status: 'COMPLETED',
                estimatedMinutes: 30,
                completedAt: new Date('2026-12-07T13:00:00.000Z'),
              },
              {
                id: 't-open',
                title: 'Open Task',
                status: 'PENDING',
                estimatedMinutes: 45,
                dueAt: new Date('2026-12-07T18:00:00.000Z'),
              },
            ])
            .mockResolvedValueOnce([{ id: 't-overdue', title: 'Overdue' }])
            .mockResolvedValueOnce([{ id: 't-backlog', title: 'Backlog' }])
            .mockResolvedValueOnce([
              {
                id: 't-deadline',
                title: 'Upcoming Deadline',
                priority: 'HIGH',
                dueAt: new Date('2026-12-10T18:00:00.000Z'),
                estimatedMinutes: 60,
              },
            ]),
        },
        focusSession: {
          findMany: jest.fn().mockResolvedValue([{ actualMinutes: 25 }]),
        },
        taskSchedule: {
          findMany: jest
            .fn()
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([
              {
                id: 'sched-tmrw',
                startAt: new Date('2026-12-08T14:00:00.000Z'),
                endAt: new Date('2026-12-08T15:00:00.000Z'),
                scheduleType: 'TASK_BLOCK',
                planningTier: 'MUST_DO',
                task: { id: 't1', title: 'Tomorrow Deep Work', priority: 'HIGH' },
                event: null,
              },
            ]),
        },
        notificationPreference: {
          findUnique: jest.fn().mockResolvedValue({
            userId: 'user-ny',
            quietHoursStart: null,
            quietHoursEnd: null,
          }),
        },
        dailyReview: {
          findUnique: jest.fn().mockResolvedValue(null),
        },
      } as any;

      const service = new PlanningService(prisma, {} as any);
      const overview = await service.getTodayOverview('u1', 'America/New_York');

      expect(overview.todayLocal).toBe('2026-12-07');
      expect(overview.tomorrowLocal).toBe('2026-12-08');
      expect(overview.completedToday).toHaveLength(1);
      expect(overview.tomorrowSchedules).toHaveLength(1);
      expect(overview.tomorrowSchedules[0].task?.title).toBe('Tomorrow Deep Work');
      expect(overview.upcomingDeadlines).toHaveLength(1);
      expect(overview.upcomingDeadlines[0].title).toBe('Upcoming Deadline');
    });
  });
});
