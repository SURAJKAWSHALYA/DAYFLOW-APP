import 'reflect-metadata';
import { DashboardService } from './dashboard/dashboard.service';

describe('Phase 7 Intelligent DashboardService', () => {
  it('computes personalized greeting, active projects, notifications, todayTasks, and data-grounded AI insights', async () => {
    const mockPrisma = {
      userPreference: { findUnique: jest.fn().mockResolvedValue({ dailyFocusTarget: 120, workDayEnd: '22:00' }) },
      taskSchedule: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      task: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            { id: 't1', title: 'Write spec', status: 'PENDING', estimatedMinutes: 45, actualMinutes: null },
          ])
          .mockResolvedValueOnce([
            { id: 't-over', title: 'Pay invoice', priority: 'HIGH', dueAt: new Date('2026-12-01T10:00:00Z') },
          ])
          .mockResolvedValueOnce([]),
        count: jest.fn().mockResolvedValue(2),
      },
      focusSession: {
        findMany: jest.fn().mockResolvedValue([{ durationMinutes: 30 }]),
      },
      project: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p1',
            name: 'DAYFLOW v2',
            deadline: null,
            tasks: [{ status: 'COMPLETED' }, { status: 'PENDING' }],
          },
        ]),
      },
      notification: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'n1',
            title: '9:00 PM Daily Planning',
            body: 'Plan tomorrow',
            notificationType: 'DAILY_PLANNING',
            scheduledAt: new Date(),
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
    };

    const mockAnalytics = {
      getSummary: jest.fn().mockResolvedValue({
        productivityScore: 68,
        metrics: { taskCompletionRate: 75, timeCompletionRate: 50 },
      }),
    };
    const mockHabits = {
      findAll: jest.fn().mockResolvedValue([
        { id: 'h1', name: 'Read', currentStreak: 4, todayStatus: 'COMPLETED' },
      ]),
    };
    const mockGoals = {
      findAll: jest.fn().mockResolvedValue([
        { id: 'g1', title: 'Ship MVP', goalType: 'SHORT_TERM', progressPercentage: 50 },
      ]),
    };

    const service = new DashboardService(
      mockPrisma as never,
      mockAnalytics as never,
      mockHabits as never,
      mockGoals as never,
    );

    const res = await service.getDashboard('u1', 'America/New_York');

    expect(res.timezone).toBe('America/New_York');
    expect(['morning', 'afternoon', 'evening']).toContain(res.greetingPeriod);
    expect(res.todayTasks).toHaveLength(1);
    expect(res.activeProjects[0].progressPercentage).toBe(50);
    expect(res.notificationSummary.unreadCount).toBe(1);

    const overdueInsight = res.aiInsights.find((i) => i.id === 'overdue-alert');
    expect(overdueInsight?.fact).toContain('1 overdue task');
    expect(overdueInsight?.fact).toContain('Pay invoice');
    expect(overdueInsight?.recommendation).toBeTruthy();

    const weeklyInsight = res.aiInsights.find((i) => i.id === 'weekly-score');
    expect(weeklyInsight?.fact).toContain('68/100');
  });
});
