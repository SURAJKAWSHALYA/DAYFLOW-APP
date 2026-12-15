import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
      timezone: 'Asia/Colombo',
      preferences: { timeFormat: '24H', weekStartsOn: 'MONDAY' },
    },
  }),
}));

describe('CalendarPage External Sync (Phase 13)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays external synced events, conflicts, and resolves conflicts explicitly', async () => {
    const todayIso = new Date().toISOString().slice(0, 10);

    mockApiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith('/schedules')) {
        return { schedules: [], deadlineTasks: [] };
      }
      if (path.startsWith('/tasks')) {
        return { items: [] };
      }
      if (path.startsWith('/calendar-sync/overview')) {
        return {
          connections: [
            {
              id: 'c1',
              provider: 'GOOGLE_CALENDAR',
              status: 'CONNECTED',
              accountEmail: 'alex@gmail.com',
              healthStatus: 'HEALTHY',
              lastSyncAt: `${todayIso}T06:00:00.000Z`,
              lastError: null,
            },
          ],
          calendars: [
            {
              id: 'cur-1',
              provider: 'GOOGLE_CALENDAR',
              calendarName: 'University Lectures',
              calendarTimezone: 'Asia/Colombo',
              isPrimary: false,
              syncEnabled: true,
              hasCursor: true,
              lastSyncedAt: `${todayIso}T06:00:00.000Z`,
              lastError: null,
            },
          ],
          events: [
            {
              id: 'ext-1',
              provider: 'GOOGLE_CALENDAR',
              externalCalendarId: 'uni-cal',
              title: 'Distributed Systems Lecture',
              location: 'Hall B',
              startAt: `${todayIso}T04:30:00.000Z`,
              endAt: `${todayIso}T06:00:00.000Z`,
              isAllDay: false,
              sourceTimezone: 'Asia/Colombo',
              recurrenceRule: 'RRULE:FREQ=WEEKLY',
              recurringSeriesId: 'ser-1',
              status: 'CONFIRMED',
              conflictState: 'OVERLAP_DETECTED',
            },
          ],
          pendingProposals: [
            {
              id: 'prop-1',
              provider: 'GOOGLE_CALENDAR',
              operation: 'RESOLVE_CONFLICT',
              summary: 'Conflict detected for external event "Distributed Systems Lecture"',
              status: 'PENDING',
            },
          ],
        };
      }
      return {};
    });

    render(<CalendarPage />);

    await screen.findByText('External Calendar Synchronization');
    expect(screen.getByText('Distributed Systems Lecture')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sync Calendars/i }));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/calendar-sync/sync/GOOGLE_CALENDAR', {
        method: 'POST',
      });
    });

    // Switch to Daily view and click Keep DAYFLOW on conflict
    fireEvent.click(screen.getByRole('tab', { name: /daily/i }));
    await screen.findByRole('button', { name: /Keep DAYFLOW/i });
    fireEvent.click(screen.getByRole('button', { name: /Keep DAYFLOW/i }));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/calendar-sync/events/ext-1/resolve-conflict', {
        method: 'POST',
        body: JSON.stringify({ resolution: 'KEEP_DAYFLOW' }),
      });
    });
  });
});
