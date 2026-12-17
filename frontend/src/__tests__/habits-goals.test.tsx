import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GoalsPage from '@/app/goals/page';
import HabitsPage from '@/app/habits/page';

const mockApiFetch = vi.fn();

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

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="recharts-container">{children}</div>
  ),
  BarChart: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="bar-chart">{children}</div>
  ),
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  Bar: () => <div data-testid="chart-bar" />,
}));

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

describe('Phase 18 — HabitsPage & GoalsPage Intelligence UI', () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
  });

  it('HabitsPage renders progress chart, flexible target check-in, and editable/rejectable AI suggestions', async () => {
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === '/habits/intelligence') {
        return {
          todayLocal: '2026-12-17',
          habits: [
            {
              id: 'h-1',
              name: 'Deep Reading',
              description: null,
              frequency: 'CUSTOM',
              daysOfWeek: [1, 3, 5],
              targetValue: 30,
              unit: 'minutes',
              currentStreak: 4,
              bestStreak: 6,
              consistencyRate: 80,
              todayStatus: 'SKIPPED',
              todayValue: 15,
              intelligence: {
                missedDates: ['2026-12-14'],
                missedCount14d: 1,
                scheduledCount14d: 6,
                completedCount14d: 5,
                consistency14d: 83,
                todayValue: 15,
                todayProgressPercentage: 50,
                isScheduledToday: true,
                progressSeries: [
                  { date: '2026-12-16', label: '12-16', scheduled: true, status: 'COMPLETED', value: 30, targetValue: 30, completionRatio: 100 },
                  { date: '2026-12-17', label: '12-17', scheduled: true, status: 'SKIPPED', value: 15, targetValue: 30, completionRatio: 50 },
                ],
              },
            },
          ],
          recommendations: [
            {
              id: 'rec-1',
              dedupeKey: 'habit_intel:suggest:walk',
              kind: 'HABIT_SUGGESTION',
              title: 'Suggested Habit: 20-min Mindful Walk',
              message: 'Realistic target: 20 minutes.',
              explanation: 'Sustainable daily wellness anchor.',
              editablePayload: {
                name: '20-min Mindful Walk',
                frequency: 'DAILY',
                daysOfWeek: [],
                targetValue: 20,
                unit: 'minutes',
              },
            },
          ],
          weeklySummary: {
            periodStart: '2026-12-11',
            periodEnd: '2026-12-17',
            habitsSummary: {
              activeCount: 1,
              completedCheckIns7d: 3,
              scheduledCheckIns7d: 3,
              consistencyPercentage7d: 100,
              topStreakDays: 4,
              missedHabitsCount: 1,
            },
            narrative: 'You logged 3/3 scheduled habit check-ins (100% consistency).',
          },
        };
      }
      return {};
    });

    render(<HabitsPage />);

    expect(await screen.findByRole('heading', { name: 'Deep Reading' })).toBeInTheDocument();
    expect(screen.getByText(/Today: 15 \/ 30 minutes/i)).toBeInTheDocument();
    expect(screen.getByTestId('bar-chart')).toBeInTheDocument();
    expect(screen.getByText(/1 open scheduled day\(s\) recently/i)).toBeInTheDocument();

    // Edit suggested habit name before applying
    const editInput = screen.getByLabelText('Edit recommendation name habit_intel:suggest:walk');
    fireEvent.change(editInput, { target: { value: '15-min Stretch' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Suggestion' }));

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/habits/intelligence/apply',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"name":"15-min Stretch"'),
        }),
      );
    });
  });

  it('GoalsPage renders related tasks, milestone breakdown, and lets user modify or reject suggestions', async () => {
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === '/goals/intelligence') {
        return {
          todayLocal: '2026-12-17',
          goals: [
            {
              id: 'g-1',
              title: 'Launch Portfolio v2',
              description: null,
              goalType: 'SHORT_TERM',
              workflowSpace: 'PERSONAL',
              targetDate: '2026-12-31',
              progressPercentage: 0,
              milestones: [],
              tasks: [{ id: 't-1', title: 'Draft hero copy', status: 'PENDING' }],
            },
          ],
          recommendations: [
            {
              id: 'goal_intel:milestones:g-1',
              dedupeKey: 'goal_intel:milestones:g-1',
              kind: 'GOAL_MILESTONES',
              title: 'Break "Launch Portfolio v2" into 2 realistic milestones',
              message: 'Spaced smoothly across 14 days.',
              explanation: 'Active short-term goal currently has 0 milestones.',
              editablePayload: {
                goalId: 'g-1',
                goalTitle: 'Launch Portfolio v2',
                milestones: [
                  { title: 'Scope & layout', targetDate: '2026-12-20' },
                  { title: 'Deploy site', targetDate: '2026-12-29' },
                ],
              },
            },
          ],
          weeklySummary: {
            periodStart: '2026-12-11',
            periodEnd: '2026-12-17',
            goalsSummary: {
              activeCount: 1,
              completedMilestones7d: 0,
              completedGoalTasks7d: 0,
              averageProgressPercentage: 0,
            },
            narrative: 'Weekly goal tracking active.',
          },
        };
      }
      return {};
    });

    render(<GoalsPage />);

    expect(await screen.findByText('Launch Portfolio v2')).toBeInTheDocument();
    expect(screen.getByText('Draft hero copy')).toBeInTheDocument();

    // Edit milestone 1 title & apply
    const msInput = screen.getByLabelText('Milestone 1 title');
    fireEvent.change(msInput, { target: { value: 'Design portfolio wireframe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Suggestion' }));

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/goals/intelligence/apply',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"title":"Design portfolio wireframe"'),
        }),
      );
    });

    // Test Reject button triggers reject endpoint
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/goals/intelligence/reject',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});
