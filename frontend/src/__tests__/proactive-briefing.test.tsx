import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProactiveBriefingPanel } from '@/components/ProactiveBriefingPanel';

const mockApiFetch = vi.fn();
const mockSuccess = vi.fn();
const mockError = vi.fn();

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/ui', async () => {
  const actual = await vi.importActual<typeof import('@/components/ui')>('@/components/ui');
  return {
    ...actual,
    useToast: () => ({ toast: vi.fn(), success: mockSuccess, error: mockError }),
  };
});

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

const basePayload = {
  preferences: {
    enabled: true,
    notifyHighPriorityOnly: true,
    autoBookFocusSlots: false,
  },
  briefing: {
    localDate: '2026-12-15',
    tomorrowLocal: '2026-12-16',
    freeWindows: [
      {
        localStart: '14:00',
        localEnd: '16:00',
        durationMinutes: 120,
        label: 'this afternoon',
      },
    ],
    workloadSummary: {
      requiredMinutes: 90,
      availableMinutes: 120,
      overloaded: false,
    },
  },
  recommendations: [
    {
      id: 'rec-reschedule-1',
      type: 'RESCHEDULE_SUGGESTION',
      priority: 'HIGH',
      title: 'Schedule "Software Engineering Assignment" into your 14:00 free slot',
      message: 'Reserve 60m (14:00–15:00) to complete "Software Engineering Assignment".',
      explanation:
        'Paired priority task "Software Engineering Assignment" with your open 120m gap. Requires your approval before modifying the calendar.',
      status: 'ACTIVE',
      feedback: null,
      localDate: '2026-12-15',
      suggestedAction: {
        actionType: 'BOOK_FOCUS_BLOCK',
        requiresApproval: true,
        label: 'Approve & Schedule Block',
        taskId: 'task-1',
        startAt: '2026-12-15T08:30:00.000Z',
        endAt: '2026-12-15T09:30:00.000Z',
      },
    },
  ],
  history: [
    {
      id: 'rec-hist-1',
      type: 'DAILY_BRIEFING',
      priority: 'MEDIUM',
      title: 'You have 3 important tasks tomorrow',
      message: 'Today: 2 scheduled block(s)',
      explanation: 'Computed from 2 schedules today.',
      status: 'DISMISSED',
      feedback: 'HELPFUL',
      localDate: '2026-12-14',
    },
  ],
  usefulnessMetrics: {
    helpfulCount: 3,
    notHelpfulCount: 1,
    dismissedCount: 1,
    appliedCount: 1,
    totalRated: 5,
    helpfulRatePercentage: 75,
  },
};

describe('ProactiveBriefingPanel', () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
    mockSuccess.mockReset();
    mockError.mockReset();
  });

  it('renders workload, free windows, explanation, and measured usefulness metrics', async () => {
    mockApiFetch.mockResolvedValueOnce(basePayload);

    render(<ProactiveBriefingPanel />);

    expect(await screen.findByText('Proactive AI Intelligence Brief')).toBeInTheDocument();
    expect(screen.getByText(/Measured usefulness: 75% \(3\/4 rated helpful\)/i)).toBeInTheDocument();
    expect(screen.getByText(/90m required \/ 120m free/i)).toBeInTheDocument();
    expect(screen.getByText(/14:00–16:00/)).toBeInTheDocument();
    expect(screen.getByText(/Why:/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Requires your approval before modifying the calendar/i),
    ).toBeInTheDocument();
  });

  it('approves and schedules a focus block when Approve & Schedule Block is clicked', async () => {
    const onScheduleApplied = vi.fn();
    mockApiFetch
      .mockResolvedValueOnce(basePayload)
      .mockResolvedValueOnce({ recommendation: { id: 'rec-reschedule-1', status: 'APPLIED' } })
      .mockResolvedValueOnce({ ...basePayload, recommendations: [] });

    render(<ProactiveBriefingPanel onScheduleApplied={onScheduleApplied} />);

    const approveBtn = await screen.findByRole('button', { name: /Approve & Schedule Block/i });
    fireEvent.click(approveBtn);

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/proactive/recommendations/rec-reschedule-1/apply', {
        method: 'POST',
      });
    });
    expect(onScheduleApplied).toHaveBeenCalled();
    expect(mockSuccess).toHaveBeenCalled();
  });

  it('submits explicit Helpful feedback and toggles recommendation history view', async () => {
    mockApiFetch
      .mockResolvedValueOnce(basePayload)
      .mockResolvedValueOnce({ id: 'rec-reschedule-1', feedback: 'HELPFUL' })
      .mockResolvedValueOnce(basePayload);

    render(<ProactiveBriefingPanel />);

    const helpfulBtn = await screen.findByRole('button', {
      name: /Mark "Schedule ""?Software Engineering Assignment""? into your 14:00 free slot" helpful/i,
    });
    fireEvent.click(helpfulBtn);

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/proactive/recommendations/rec-reschedule-1/feedback',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ feedback: 'HELPFUL' }),
        }),
      );
    });

    const historyToggle = screen.getByRole('button', { name: /History \(1\)/i });
    fireEvent.click(historyToggle);
    expect(screen.getByText('You have 3 important tasks tomorrow')).toBeInTheDocument();
  });
});
