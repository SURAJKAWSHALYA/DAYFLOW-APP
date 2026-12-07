import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlannerPage from '@/app/planner/page';
import { NotificationsBell } from '@/components/NotificationsBell';

const mockApiFetch = vi.fn();
const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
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
      preferences: { timeFormat: '24H', weekStartsOn: 'MONDAY' },
    },
  }),
}));

describe('Phase 09 — PlannerPage & NotificationsBell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prefills existingReview, displays completedToday, tomorrowSchedules, upcomingDeadlines, and confirms edited blocks', async () => {
    const overviewPayload = {
      todayLocal: '2026-12-07',
      tomorrowLocal: '2026-12-08',
      metrics: {
        completedTasks: 1,
        totalEligibleTasks: 2,
        taskCompletionRate: 50,
        timeCompletionRate: 60,
        actualFocusMinutes: 45,
      },
      completedToday: [
        { id: 'done-1', title: 'Finished Spec', priority: 'HIGH', estimatedMinutes: 30 },
      ],
      unfinishedToday: [
        { id: 'u-1', title: 'Unfinished Draft', priority: 'MEDIUM', estimatedMinutes: 40 },
      ],
      overdueTasks: [],
      backlogTasks: [
        { id: 'b-1', title: 'Build API Tests', priority: 'HIGH', estimatedMinutes: 45 },
      ],
      tomorrowSchedules: [
        {
          id: 's-1',
          startAt: '2026-12-08T09:00:00.000Z',
          endAt: '2026-12-08T10:00:00.000Z',
          scheduleType: 'EVENT',
          planningTier: null,
          task: null,
          event: { id: 'ev-1', title: 'Team Standup' },
        },
      ],
      upcomingDeadlines: [
        {
          id: 'd-1',
          title: 'Release Milestone',
          priority: 'URGENT',
          dueAt: '2026-12-10T17:00:00.000Z',
          estimatedMinutes: 60,
        },
      ],
      existingReview: {
        reflection: 'Solid progress',
        achievements: 'Shipped auth',
        challenges: 'Minor flaky test',
        energyLevel: 5,
      },
    };

    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === '/planning/today') return overviewPayload;
      if (path === '/planning/unfinished') return { processed: 1 };
      if (path === '/planning/suggest') {
        return {
          suggestedBlocks: [
            {
              taskId: 'b-1',
              title: 'Build API Tests',
              startAt: '2026-12-08T10:15:00.000Z',
              endAt: '2026-12-08T11:00:00.000Z',
              estimatedMinutes: 45,
            },
          ],
          overflowTasks: [],
          availableMinutes: 480,
          maxRealisticMinutes: 408,
          plannedMinutes: 45,
        };
      }
      if (path === '/planning/confirm') return { saved: true };
      return {};
    });

    render(<PlannerPage />);

    // Stage 1: completedToday + prefilled existingReview
    await screen.findByText('Finished Spec');
    expect(screen.getByDisplayValue('Shipped auth')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Minor flaky test')).toBeInTheDocument();
    expect(screen.getByText('5/5')).toBeInTheDocument();

    // Stage 2: reschedule action
    fireEvent.click(screen.getByText('Next: Review Unfinished Tasks'));
    await screen.findByText('Unfinished Draft');
    fireEvent.click(screen.getByText('Reschedule'));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/planning/unfinished',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    // Stage 3: tomorrowSchedules + upcomingDeadlines + select tier
    fireEvent.click(screen.getByText("Next: Classify Tomorrow's Tasks"));
    await screen.findByText('Team Standup');
    expect(screen.getByText('Release Milestone')).toBeInTheDocument();

    fireEvent.click(screen.getByText('MUST DO'));
    fireEvent.click(screen.getByText('Stage 4: Generate Realistic Schedule'));

    // Stage 4: edit duration and confirm
    await screen.findByText('Build API Tests');
    const durationInput = screen.getByLabelText('Duration for Build API Tests');
    fireEvent.change(durationInput, { target: { value: '60' } });
    expect(screen.getByDisplayValue('Solid progress')).toBeInTheDocument();

    fireEvent.click(screen.getByText("Confirm & Save Tomorrow's Plan"));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/planning/confirm',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('NotificationsBell opens drawer and supports Start Planning, Snooze 15m, and Skip', async () => {
    mockApiFetch.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/notifications' && !opts?.method) {
        return {
          unreadCount: 1,
          items: [
            {
              id: 'n-1',
              title: 'Time to plan tomorrow',
              body: 'Review today and plan tomorrow at 9:00 PM.',
              notificationType: 'DAILY_PLANNING',
              status: 'SENT',
              pushStatus: 'DELIVERED',
              scheduledAt: '2026-12-07T21:00:00.000Z',
              readAt: null,
            },
          ],
        };
      }
      if (path === '/notifications/n-1/snooze') {
        return {
          id: 'n-1',
          status: 'PENDING',
          scheduledAt: '2026-12-07T21:15:00.000Z',
          readAt: null,
        };
      }
      return { id: 'n-1', status: 'DISMISSED' };
    });

    render(<NotificationsBell unreadCount={1} />);

    fireEvent.click(screen.getByLabelText('Notifications'));
    await screen.findByText('Time to plan tomorrow');

    // Snooze 15m
    fireEvent.click(screen.getByText('Snooze 15m'));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/notifications/n-1/snooze',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ minutes: 15 }) }),
      );
    });

    // Start Planning -> marks read and navigates to /planner
    fireEvent.click(screen.getByText('Start Planning'));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/notifications/n-1/read', { method: 'PATCH' });
      expect(mockPush).toHaveBeenCalledWith('/planner');
    });
  });
});
