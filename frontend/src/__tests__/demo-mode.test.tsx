import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '@/app/login/page';
import SettingsPage from '@/app/settings/page';

const mockApiFetch = vi.fn();
const mockLoginDemo = vi.fn();
const mockReplace = vi.fn();
const mockPrefetch = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, prefetch: mockPrefetch, push: vi.fn() }),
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
  ApiError: class ApiError extends Error {
    status: number;
    constructor(m: string, s: number) {
      super(m);
      this.status = s;
    }
  },
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

let mockUser: any = null;
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: mockUser,
    loading: false,
    login: vi.fn(),
    loginDemo: mockLoginDemo,
    register: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));

vi.mock('@/lib/theme-context', () => ({
  useTheme: () => ({ theme: 'DARK', setTheme: vi.fn() }),
}));

describe('Demo Mode UI (Login & Settings)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = null;
  });

  it('shows Try Demo Workspace button on LoginPage when demo mode is enabled', async () => {
    mockApiFetch.mockResolvedValue({ enabled: true });
    mockLoginDemo.mockResolvedValue(undefined);

    render(<LoginPage />);

    const demoBtn = await screen.findByText('Try Demo Workspace (Alex Morgan)');
    fireEvent.click(demoBtn);

    await waitFor(() => {
      expect(mockLoginDemo).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('shows Demo Workspace status and requires confirmation before resetting demo data in Settings', async () => {
    mockUser = {
      id: 'demo-id',
      email: 'demo@dayflow.local',
      displayName: 'Alex Morgan',
      timezone: 'Asia/Colombo',
      preferences: {
        theme: 'DARK',
        weekStartsOn: 'MONDAY',
        dateFormat: 'YYYY-MM-DD',
        timeFormat: '24H',
        dailyFocusTarget: 150,
        workDayStart: '08:00',
        workDayEnd: '22:00',
      },
      notificationPreferences: {
        dailyPlanningEnabled: true,
        planningTime: '21:00',
        morningSummaryEnabled: true,
        morningSummaryTime: '07:30',
        habitRemindersEnabled: true,
        overdueAlertsEnabled: true,
        weeklyReviewEnabled: true,
        quietHoursStart: '22:30',
        quietHoursEnd: '06:30',
        soundEnabled: true,
      },
    };

    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === '/demo/me-status') {
        return {
          enabled: true,
          active: true,
          demoEmail: 'demo@dayflow.local',
          seeded: true,
          lastSeededAt: '2026-12-07T03:00:00.000Z',
          counts: {
            projects: 4,
            tasks: 18,
            schedules: 10,
            reminders: 5,
            habits: 3,
            dailyReviews: 2,
            notifications: 6,
            total: 57,
          },
        };
      }
      if (path === '/demo/reset') {
        return {
          enabled: true,
          active: true,
          demoEmail: 'demo@dayflow.local',
          seeded: false,
          lastSeededAt: null,
          counts: {
            projects: 0,
            tasks: 0,
            schedules: 0,
            reminders: 0,
            habits: 0,
            dailyReviews: 0,
            notifications: 0,
            total: 0,
          },
        };
      }
      return {};
    });

    render(<SettingsPage />);

    await screen.findByText('DEMO MODE ACTIVE');
    expect(screen.getByText('57')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Reset Demo Data'));
    await screen.findByText('Reset Demo Data?');

    const confirmButtons = screen.getAllByText('Reset Demo Data');
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/demo/reset', { method: 'POST' });
    });
  });
});
