import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AssistantPage from '@/app/assistant/page';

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
  API_BASE: 'http://localhost:4000/api/v1',
  getAccessToken: () => 'test-token',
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

describe('AssistantPage (Phase 10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Force fallback to /ai/chat in test environment by returning null body
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      body: null,
    } as unknown as Response);
  });

  it('sends a command, shows retrieved data & action preview, and executes only on approval', async () => {
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === '/ai/conversations') return [];
      if (path === '/ai/chat') {
        return {
          conversationId: 'conv-1',
          userMessage: {
            id: 'msg-u1',
            role: 'user',
            content: 'Create a task to finish my assignment tomorrow.',
            createdAt: '2026-12-07T04:00:00.000Z',
          },
          assistantMessage: {
            id: 'msg-a1',
            role: 'assistant',
            content: 'Review the proposed action preview below and click Approve & Execute.',
            sectionsJson: {
              retrievedData: [{ toolName: 'listProjects', label: 'Projects', data: [] }],
              suggestions: ['Verify due date in Asia/Colombo before approving.'],
              completedActions: [],
            },
            providerMeta: {
              provider: 'dayflow-local',
              model: 'dayflow-assistant-v1',
              latencyMs: 12,
            },
            proposals: [
              {
                id: 'prop-1',
                toolName: 'createTask',
                summary: 'Create task "Finish my assignment" due 2026-12-08 (MEDIUM)',
                argsJson: { title: 'Finish my assignment' },
                previewJson: { title: 'Finish my assignment', localDate: '2026-12-08' },
                status: 'PENDING',
              },
            ],
            createdAt: '2026-12-07T04:00:01.000Z',
          },
        };
      }
      if (path === '/ai/proposals/prop-1/approve') {
        return {
          proposal: {
            id: 'prop-1',
            toolName: 'createTask',
            summary: 'Create task "Finish my assignment" due 2026-12-08 (MEDIUM)',
            argsJson: { title: 'Finish my assignment' },
            previewJson: { title: 'Finish my assignment', localDate: '2026-12-08' },
            status: 'EXECUTED',
          },
          confirmationMessage: {
            id: 'msg-a2',
            role: 'assistant',
            content: 'Confirmed and executed: Create task "Finish my assignment"',
            sectionsJson: {
              completedActions: [
                {
                  proposalId: 'prop-1',
                  toolName: 'createTask',
                  summary: 'Create task "Finish my assignment"',
                  status: 'EXECUTED',
                },
              ],
            },
            createdAt: '2026-12-07T04:00:05.000Z',
          },
        };
      }
      return [];
    });

    render(<AssistantPage />);

    // Click suggested prompt
    fireEvent.click(screen.getByText('Create a task to finish my assignment tomorrow.'));

    await screen.findByText('Retrieved from your DAYFLOW records');
    expect(screen.getByText('AI Suggestions (Advisory)')).toBeInTheDocument();
    expect(screen.getByText('Approve & Execute')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Approve & Execute'));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/ai/proposals/prop-1/approve', {
        method: 'POST',
      });
    });

    await screen.findByText('EXECUTED');
    expect(
      screen.getByText(/Confirmed and executed: Create task "Finish my assignment"/i),
    ).toBeInTheDocument();
  });
});
