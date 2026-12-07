import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardPage from '@/app/dashboard/page';

const mockApiFetch = vi.fn();

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/components/ui', async () => {
  const actual = await vi.importActual<typeof import('@/components/ui')>('@/components/ui');
  return {
    ...actual,
    useToast: () => ({ toast: vi.fn(), success: vi.fn(), error: vi.fn() }),
  };
});

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: {
      id: 'u1',
      email: 'qa@dayflow.app',
      displayName: 'Suraj',
      timezone: 'UTC',
      preferences: { timeFormat: '12H' },
    },
  }),
}));

describe('DashboardPage', () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
  });

  it('renders greeting, AI insights, today tasks, projects, habits, goals, and notifications', async () => {
    mockApiFetch.mockResolvedValueOnce({
      todayLocal: '2026-12-07',
      timezone: 'UTC',
      greetingPeriod: 'morning',
      dailyCompletionPercentage: 50,
      dailyTimeCompletionPercentage: 60,
      completedTasksCount: 1,
      pendingTasksCount: 3,
      overdueTasksCount: 1,
      overdueTasks: [
        { id: 't-o', title: 'Overdue Tax', priority: 'HIGH', dueAt: '2026-12-01T10:00:00Z' },
      ],
      todayTasks: [
        { id: 't1', title: 'Review PR', priority: 'HIGH', status: 'PENDING', estimatedMinutes: 30 },
      ],
      upcomingDeadlines: [],
      nextScheduledTask: null,
      todaySchedules: [
        {
          id: 's1',
          startAt: '2026-12-07T14:00:00Z',
          endAt: '2026-12-07T15:00:00Z',
          scheduleStatus: 'CONFIRMED',
          task: { id: 't1', title: 'Review PR', priority: 'HIGH' },
        },
      ],
      availableMinutesToday: 180,
      currentStreak: 5,
      weeklyProductivityScore: 82,
      focusSummary: { todayMinutes: 50, dailyTargetMinutes: 120 },
      habitProgress: {
        completedToday: 1,
        totalActive: 1,
        habits: [{ id: 'h1', name: 'Exercise', currentStreak: 5, todayStatus: 'COMPLETED' }],
      },
      goalProgress: [{ id: 'g1', title: 'Launch AI', goalType: 'SHORT_TERM', progressPercentage: 75 }],
      activeProjects: [
        { id: 'p1', name: 'DAYFLOW Core', deadline: null, totalTasks: 4, completedTasks: 3, progressPercentage: 75 },
      ],
      notificationSummary: {
        unreadCount: 1,
        recent: [
          {
            id: 'n1',
            title: '9:00 PM Daily Planning',
            body: 'Plan tomorrow',
            notificationType: 'DAILY_PLANNING',
            scheduledAt: '2026-12-07T08:00:00Z',
          },
        ],
      },
      aiInsights: [
        {
          id: 'overdue-alert',
          tone: 'warning',
          fact: 'You have 1 overdue task.',
          recommendation: 'Reschedule it in Daily Planner.',
          actionHref: '/planner',
          actionLabel: 'Review in Planner',
        },
      ],
    });

    render(<DashboardPage />);

    expect(await screen.findByText('Good morning, Suraj')).toBeInTheDocument();
    expect(screen.getByText('You have 1 overdue task.')).toBeInTheDocument();
    expect(screen.getByText('Reschedule it in Daily Planner.')).toBeInTheDocument();
    expect(screen.getByText('DAYFLOW Core')).toBeInTheDocument();
    expect(screen.getByText('Notifications (1 unread)')).toBeInTheDocument();
    expect(screen.getByText('Exercise')).toBeInTheDocument();
    expect(screen.getByText('Launch AI')).toBeInTheDocument();
  });

  it('renders ErrorState with Retry button when /dashboard fails', async () => {
    mockApiFetch.mockRejectedValueOnce(new Error('Dashboard unavailable'));
    render(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Dashboard unavailable');
      expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    });
  });
});
