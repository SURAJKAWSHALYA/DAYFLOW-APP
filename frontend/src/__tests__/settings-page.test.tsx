import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPage from '@/app/settings/page';

const mockApiFetch = vi.fn();
const mockRefreshUser = vi.fn();

vi.mock('@/components/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

const mockUser = {
  id: 'u1',
  email: 'qa@dayflow.app',
  displayName: 'QA User',
  timezone: 'America/New_York',
  preferences: {
    theme: 'DARK',
    weekStartsOn: 'MONDAY',
    dateFormat: 'YYYY-MM-DD',
    timeFormat: '24H',
    dailyFocusTarget: 120,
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
    quietHoursStart: null,
    quietHoursEnd: null,
    soundEnabled: true,
  },
};

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: mockUser,
    refreshUser: mockRefreshUser,
  }),
}));

vi.mock('@/lib/theme-context', () => ({
  useTheme: () => ({
    theme: 'DARK',
    resolvedTheme: 'dark',
    setTheme: vi.fn(),
  }),
}));

describe('SettingsPage', () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
    mockRefreshUser.mockReset();
    mockApiFetch.mockResolvedValue({});
    mockRefreshUser.mockResolvedValue(undefined);
  });

  it('splits profile and notification updates cleanly on save', async () => {
    render(<SettingsPage />);

    const saveBtn = screen.getByRole('button', { name: /save settings/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/users/me',
        expect.objectContaining({ method: 'PATCH' }),
      );
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/users/me/notifications',
        expect.objectContaining({ method: 'PATCH' }),
      );
      expect(mockRefreshUser).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByRole('status')).toHaveTextContent('Settings saved successfully.');
  });

  it('displays validation error for invalid timezone without calling API', async () => {
    render(<SettingsPage />);

    const tzInput = screen.getByDisplayValue('America/New_York');
    fireEvent.change(tzInput, { target: { value: 'Invalid/Zone' } });
    fireEvent.click(screen.getByRole('button', { name: /save settings/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/valid IANA timezone/i);
    expect(mockApiFetch).not.toHaveBeenCalledWith('/users/me', expect.anything());
  });

  it('surfaces backend error message when save fails', async () => {
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === '/demo/me-status') return { enabled: false };
      throw new Error('Validation failed');
    });
    render(<SettingsPage />);

    fireEvent.click(screen.getByRole('button', { name: /save settings/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Validation failed');
  });
});
