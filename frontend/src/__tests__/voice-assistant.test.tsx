import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AssistantPage from '@/app/assistant/page';
import {
  formatSpeechForPlainText,
  requestExplicitMicPermission,
  shouldRequireTranscriptReview,
} from '@/lib/voice-service';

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

describe('Voice Service & Assistant Voice UI (Phase 17)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApiFetch.mockResolvedValue([]);
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      body: null,
    } as unknown as Response);
  });

  it('requires transcript confirmation on uncertain speech and sensitive commands', () => {
    expect(shouldRequireTranscriptReview('What is my schedule today?', 0.92)).toBe(false);
    expect(shouldRequireTranscriptReview('What is my schedule today?', 0.5)).toBe(true);
    expect(shouldRequireTranscriptReview('Add a task for tomorrow.', 0.95)).toBe(true);
    expect(shouldRequireTranscriptReview('Remind me to prepare for my meeting.', 0.9)).toBe(true);
    expect(formatSpeechForPlainText('**Retrieved Schedule:**\n- 10:00 Study')).toBe(
      'Retrieved Schedule:. - 10:00 Study',
    );
  });

  it('immediately releases microphone stream tracks without retaining audio recordings', async () => {
    const stopMock = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: stopMock }],
        })),
      },
    });

    const perm = await requestExplicitMicPermission();
    expect(perm.granted).toBe(true);
    expect(stopMock).toHaveBeenCalledTimes(1);
  });

  it('gracefully falls back to text input when SpeechRecognition is unavailable', async () => {
    delete (window as any).SpeechRecognition;
    delete (window as any).webkitSpeechRecognition;
    delete (window as any).speechSynthesis;

    render(<AssistantPage />);

    expect(
      await screen.findByText(/Voice recognition is unavailable in this browser/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Message DAYFLOW AI Assistant')).toBeEnabled();
  });

  it('supports recording state, cancellation, transcript verification, and speech synthesis when supported', async () => {
    let instance: any = null;
    class MockSpeechRecognition {
      lang = 'en-US';
      interimResults = true;
      continuous = false;
      maxAlternatives = 1;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: { error: string }) => void) | null = null;
      onresult: ((e: any) => void) | null = null;
      constructor() {
        instance = this;
      }
      start = vi.fn(() => {
        this.onstart?.();
      });
      stop = vi.fn(() => {
        this.onend?.();
      });
      abort = vi.fn(() => {
        this.onend?.();
      });
    }

    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    (window as any).SpeechRecognition = MockSpeechRecognition;
    (window as any).speechSynthesis = { speak: speakMock, cancel: cancelMock };
    (global as any).SpeechSynthesisUtterance = class {
      text: string;
      lang = 'en-US';
      constructor(t: string) {
        this.text = t;
      }
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] })),
      },
    });

    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === '/ai/conversations') return [];
      if (path === '/ai/chat') {
        return {
          conversationId: 'conv-v1',
          userMessage: {
            id: 'u-m1',
            role: 'user',
            content: 'Add a task for tomorrow.',
            createdAt: new Date().toISOString(),
          },
          assistantMessage: {
            id: 'a-m1',
            role: 'assistant',
            content: 'Proposal ready for approval.',
            proposals: [],
            createdAt: new Date().toISOString(),
          },
        };
      }
      return [];
    });

    render(<AssistantPage />);

    // Change language to si-LK
    fireEvent.change(screen.getByLabelText('Voice language'), { target: { value: 'si-LK' } });

    // Start recording & test cancellation
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start voice command' }));
    });
    expect(await screen.findByText(/Listening \(si-LK\)/i)).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Recording' }));
    });
    expect(await screen.findByText('Voice recording cancelled.')).toBeInTheDocument();

    // Start recording again & emit sensitive speech with 0.91 confidence -> requires manual confirmation
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start voice command' }));
    });
    await waitFor(() => expect(instance.start).toHaveBeenCalledTimes(1));

    await act(async () => {
      instance.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: {
            isFinal: true,
            length: 1,
            0: { transcript: 'Add a task for tomorrow.', confidence: 0.91 },
          },
        },
      });
      instance.onend?.();
    });

    expect(
      await screen.findByRole('region', { name: 'Verify recognized voice command' }),
    ).toBeInTheDocument();
    expect(mockApiFetch).not.toHaveBeenCalledWith('/ai/chat', expect.anything());

    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send Voice Command' }));
    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/ai/chat',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"inputMode":"VOICE"'),
        }),
      );
    });

    // Trigger TTS speak button on reply
    const speakBtn = await screen.findByRole('button', { name: 'Speak response' });
    fireEvent.click(speakBtn);
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(speakMock.mock.calls[0][0].lang).toBe('si-LK');
  });
});
