import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import IntegrationsPage from '@/app/integrations/page';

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

describe('IntegrationsPage (Phase 11)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders unconfigured vs connected providers, recovers error state, and confirms disconnect', async () => {
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === '/integrations') {
        return {
          integrations: [
            {
              provider: 'GMAIL',
              name: 'Gmail / Google Workspace',
              vendor: 'Google',
              category: 'EMAIL',
              protocol: 'OAUTH2_PKCE',
              description: 'Read-only inbox integration',
              availability: 'SUPPORTED',
              configured: false,
              missingConfigKeys: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
              minScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
              optionalScopes: [],
              scopeOptions: [
                {
                  scope: 'https://www.googleapis.com/auth/gmail.readonly',
                  label: 'Read Email Messages',
                  description: 'Minimum scope',
                  required: true,
                },
              ],
              connection: null,
            },
            {
              provider: 'GOOGLE_CALENDAR',
              name: 'Google Calendar',
              vendor: 'Google',
              category: 'CALENDAR',
              protocol: 'OAUTH2_PKCE',
              description: 'Calendar sync',
              availability: 'SUPPORTED',
              configured: true,
              missingConfigKeys: [],
              minScopes: ['https://www.googleapis.com/auth/calendar.readonly'],
              optionalScopes: [],
              scopeOptions: [
                {
                  scope: 'https://www.googleapis.com/auth/calendar.readonly',
                  label: 'Read Calendar Events',
                  description: 'Minimum scope',
                  required: true,
                },
              ],
              connection: {
                id: 'c1',
                provider: 'GOOGLE_CALENDAR',
                category: 'CALENDAR',
                status: 'ERROR',
                accountEmail: 'alex@gmail.com',
                hasRefreshToken: true,
                tokenExpiresAt: '2026-12-15T15:00:00.000Z',
                grantedScopes: ['https://www.googleapis.com/auth/calendar.readonly'],
                requestedScopes: ['https://www.googleapis.com/auth/calendar.readonly'],
                settings: {
                  syncEnabled: true,
                  syncIntervalMinutes: 30,
                  syncDirection: 'READ_ONLY',
                  autoCreateTasksFromEmails: false,
                  conflictPolicy: 'ASK',
                },
                healthStatus: 'ERROR',
                lastHealthCheckAt: null,
                lastSyncAt: null,
                lastError: 'Access token expired',
                updatedAt: '2026-12-15T14:00:00.000Z',
              },
            },
          ],
          planned: [
            {
              provider: 'IMAP_EMAIL',
              name: 'Generic Email (IMAP / OAuth)',
              vendor: 'Standard Mail Protocols',
              category: 'EMAIL',
              protocol: 'IMAP_SMTP',
              description: 'Future adapter',
              availability: 'PLANNED',
              configured: false,
              missingConfigKeys: [],
              minScopes: [],
              optionalScopes: [],
              scopeOptions: [],
            },
          ],
        };
      }
      if (path === '/integrations/sync-history') {
        return [
          {
            id: 'log-1',
            provider: 'GOOGLE_CALENDAR',
            action: 'HEALTH_CHECK',
            status: 'FAILED',
            itemsProcessed: 0,
            durationMs: 120,
            errorMessage: 'Access token expired',
            createdAt: '2026-12-15T14:00:00.000Z',
          },
        ];
      }
      return {};
    });

    render(<IntegrationsPage />);

    await screen.findByText('Gmail / Google Workspace');
    const connectBtn = screen.getByRole('button', { name: /Connect via OAuth/i });
    expect(connectBtn).toBeDisabled();

    // Error recovery button for Google Calendar
    fireEvent.click(screen.getByText('Recover Connection'));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/integrations/GOOGLE_CALENDAR/recover', {
        method: 'POST',
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Disconnect/i })).not.toBeDisabled();
    });

    // Disconnect requires ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: /Disconnect/i }));
    await screen.findByText('Disconnect Google Calendar?');
    const confirmBtns = screen.getAllByRole('button', { name: /Disconnect/i });
    fireEvent.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/integrations/GOOGLE_CALENDAR', {
        method: 'DELETE',
      });
    });
  });
});
