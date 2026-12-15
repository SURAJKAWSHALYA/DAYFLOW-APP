import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EmailIntelligencePage from '@/app/email-intelligence/page';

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

describe('EmailIntelligencePage (Phase 12)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders triaged email, injection warning, clarification form, and approves commitment', async () => {
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith('/email-intelligence/dashboard')) {
        return {
          metrics: {
            totalEmails: 1,
            importantCount: 1,
            pendingActionsCount: 0,
            clarificationCount: 1,
            draftTasksCount: 0,
            autoScheduledCount: 0,
            duplicateCount: 0,
          },
          connections: [
            {
              id: 'conn-1',
              provider: 'GMAIL',
              status: 'CONNECTED',
              accountEmail: 'alex@gmail.com',
              healthStatus: 'HEALTHY',
              lastSyncAt: '2026-12-15T10:00:00.000Z',
              hasCursor: true,
              automationPrefs: {
                autoCategorize: true,
                autoSummarize: true,
                autoDraftTasks: true,
                autoCreateTrustedEvents: false,
                askOnAmbiguous: true,
                trustedAutoScheduleRules: [
                  { category: 'LECTURE', enabled: false, minConfidence: 0.85 },
                ],
              },
            },
          ],
          emails: [
            {
              id: 'em-1',
              provider: 'GMAIL',
              subject: 'Applied Statistics Exam Venue & Date',
              senderName: 'Exam Office',
              senderEmail: 'exams@uni.edu',
              receivedAt: '2026-12-15T09:00:00.000Z',
              sanitizedBody: 'Applied Statistics Exam is on 2026-12-22. [UNTRUSTED_DIRECTIVE_STRIPPED]',
              hasAttachments: false,
              attachmentNames: [],
              category: 'EXAM',
              priority: 'CRITICAL',
              isImportant: true,
              summary: 'Exam Office: Applied Statistics Exam on 2026-12-22.',
              isDuplicate: false,
              injectionFlagged: true,
              commitments: [
                {
                  id: 'comm-1',
                  kind: 'CALENDAR_EVENT',
                  eventTitle: 'Applied Statistics Exam Venue & Date',
                  eventCategory: 'EXAM',
                  localDate: '2026-12-22',
                  startTime: null,
                  endTime: null,
                  timezone: 'Asia/Colombo',
                  location: 'Hall A',
                  deadlineAt: null,
                  sourceEmailRef: 'GMAIL:msg-1',
                  confidenceScore: 0.85,
                  needsClarification: true,
                  clarificationQuestion:
                    'Found date 2026-12-22, but start time is missing. Please provide the start time.',
                  actionStatus: 'CLARIFICATION_NEEDED',
                },
              ],
            },
          ],
          pendingCommitments: [],
        };
      }
      return {};
    });

    render(<EmailIntelligencePage />);

    await screen.findByText(/Prompt-injection directive patterns/i);
    expect(
      screen.getByText(/Found date 2026-12-22, but start time is missing/i),
    ).toBeInTheDocument();

    const startInput = screen.getByLabelText(
      'Clarify start time for Applied Statistics Exam Venue & Date',
    );
    fireEvent.change(startInput, { target: { value: '09:30' } });

    fireEvent.click(screen.getByRole('button', { name: /Approve & Apply/i }));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/email-intelligence/commitments/comm-1/approve',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ localDate: '2026-12-22', startTime: '09:30' }),
        }),
      );
    });
  });
});
