import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TasksPage from '@/app/tasks/page';
import CalendarPage from '@/app/calendar/page';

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

vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(m: string, s: number) {
      super(m);
      this.status = s;
    }
  },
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

describe('TasksPage & CalendarPage (Phase 08)', () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
  });

  it('TasksPage renders subtask progress, project badge, and opens Edit & Subtasks modal', async () => {
    mockApiFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('/tasks')) {
        return {
          items: [
            {
              id: 't1',
              title: 'Build Scheduler',
              description: 'Shared service',
              priority: 'HIGH',
              status: 'PENDING',
              estimatedMinutes: 60,
              actualMinutes: null,
              dueAt: null,
              isOverdue: false,
              recurringRuleId: null,
              categoryId: null,
              projectId: 'p1',
              project: { id: 'p1', name: 'DAYFLOW Core' },
              subtasks: [{ id: 's1', title: 'Write tests', status: 'COMPLETED' }],
              subtaskStats: { total: 1, completed: 1, progressPercentage: 100 },
            },
          ],
        };
      }
      if (url === '/categories') return [];
      if (url === '/projects') return [{ id: 'p1', name: 'DAYFLOW Core' }];
      return {};
    });

    render(<TasksPage />);

    expect(await screen.findByText('Build Scheduler')).toBeInTheDocument();
    expect(screen.getAllByText('DAYFLOW Core').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Subtasks: 1\/1 \(100%\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Build Scheduler' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Edit Task & Subtasks');
  });

  it('CalendarPage switches between weekly, monthly, and daily views and opens edit dialog', async () => {
    mockApiFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('/schedules')) {
        return {
          schedules: [
            {
              id: 'sched-1',
              taskId: 't1',
              startAt: new Date().toISOString(),
              endAt: new Date(Date.now() + 3600000).toISOString(),
              scheduleStatus: 'PLANNED',
              task: { id: 't1', title: 'Deep Work Block', priority: 'HIGH', status: 'SCHEDULED' },
            },
          ],
          deadlineTasks: [],
        };
      }
      if (url.startsWith('/tasks')) return { items: [] };
      return {};
    });

    render(<CalendarPage />);

    expect(await screen.findByText('Deep Work Block')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'monthly' }));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'monthly' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });

    fireEvent.click(screen.getByRole('tab', { name: 'daily' }));
    expect(await screen.findByText(/Scheduled Time Blocks \(1\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit time block' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Edit Scheduled Block');
  });
});
