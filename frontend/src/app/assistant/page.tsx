'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Globe,
  Mic,
  MicOff,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  useToast,
} from '@/components/ui';
import { API_BASE, apiFetch, getAccessToken } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateInZone, formatTimeInZone } from '@/lib/date-utils';
import {
  createVoiceRecognizer,
  getVoiceCapabilities,
  MIN_VOICE_ACTION_CONFIDENCE,
  requestExplicitMicPermission,
  shouldRequireTranscriptReview,
  speakText,
  SpeechRecognitionInstanceLike,
  stopSpeaking,
  SUPPORTED_VOICE_LANGUAGES,
  VoiceCapabilities,
} from '@/lib/voice-service';

interface AiProposal {
  id: string;
  toolName: string;
  summary: string;
  argsJson: Record<string, unknown>;
  previewJson: Record<string, unknown>;
  status: 'PENDING' | 'EXECUTED' | 'FAILED' | 'REJECTED';
  resultJson?: unknown;
  errorMessage?: string | null;
  executedAt?: string | null;
}

interface AiSections {
  retrievedData?: Array<{ toolName: string; label: string; data: unknown }>;
  suggestions?: string[];
  completedActions?: Array<{
    proposalId: string;
    toolName: string;
    summary: string;
    status: string;
    errorMessage?: string;
  }>;
}

interface AiProviderMeta {
  provider: string;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  estimatedCostUsd?: number;
  latencyMs?: number;
  fallbackUsed?: boolean;
  fallbackReason?: string;
}

interface AiMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sectionsJson?: AiSections | null;
  providerMeta?: AiProviderMeta | null;
  proposals?: AiProposal[];
  createdAt: string;
}

interface AiConversationSummary {
  id: string;
  title: string;
  provider: string;
  model: string;
  updatedAt: string;
}

interface AiConversationDetail extends AiConversationSummary {
  messages: AiMessage[];
}

interface AiAuditLog {
  id: string;
  toolName: string;
  toolType: string;
  status: string;
  durationMs: number;
  errorMessage?: string | null;
  createdAt: string;
}

const SUGGESTED_PROMPTS = [
  'Create a task to finish my assignment tomorrow.',
  'Show my schedule for next week.',
  'Move my Mathematics study session to 4 PM.',
  'Create a project for my final year research.',
  'Summarize my productivity this week.',
  'Help me plan tomorrow.',
  'What is my schedule today?',
  'Remind me to prepare for my meeting.',
];

export default function AssistantPage() {
  const { user } = useAuth();
  const { success, error: showToastError } = useToast();
  const tz = user?.timezone || 'Asia/Colombo';
  const timeFmt = user?.preferences?.timeFormat || '24H';

  const [conversations, setConversations] = useState<AiConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [auditLogs, setAuditLogs] = useState<AiAuditLog[]>([]);
  const [showAudit, setShowAudit] = useState(false);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [sending, setSending] = useState(false);
  const [streamStatus, setStreamStatus] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [proposalBusyId, setProposalBusyId] = useState<string | null>(null);
  const [inputText, setInputText] = useState('');
  const [error, setError] = useState('');

  // Modular Voice State (Phase 17)
  const [voiceCaps, setVoiceCaps] = useState<VoiceCapabilities>({
    sttSupported: false,
    ttsSupported: false,
    permissionApiSupported: false,
  });
  const [voiceLanguage, setVoiceLanguage] = useState('en-US');
  const [recording, setRecording] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [autoSpeakReplies, setAutoSpeakReplies] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [pendingVoiceReview, setPendingVoiceReview] = useState<{
    transcript: string;
    confidence: number | null;
    language: string;
    uncertain: boolean;
  } | null>(null);

  const recognizerRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const recognitionCancelledRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const skipNextLoadRef = useRef(false);

  useEffect(() => {
    setVoiceCaps(getVoiceCapabilities());
    return () => {
      recognizerRef.current?.abort();
      stopSpeaking();
    };
  }, []);

  const loadConversations = useCallback(async () => {
    setLoadingList(true);
    setError('');
    try {
      const list = await apiFetch<AiConversationSummary[]>('/ai/conversations');
      setConversations(list);
      if (list.length > 0 && !activeId) {
        setActiveId(list[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI conversations');
    } finally {
      setLoadingList(false);
    }
  }, [activeId]);

  const loadThread = useCallback(async (convId: string) => {
    setLoadingThread(true);
    setError('');
    try {
      const detail = await apiFetch<AiConversationDetail>(`/ai/conversations/${convId}`);
      setMessages(detail.messages ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversation');
    } finally {
      setLoadingThread(false);
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    try {
      const logs = await apiFetch<AiAuditLog[]>('/ai/audit-logs');
      setAuditLogs(logs);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (skipNextLoadRef.current) {
      skipNextLoadRef.current = false;
      return;
    }
    if (activeId) {
      void loadThread(activeId);
    } else {
      setMessages([]);
    }
  }, [activeId, loadThread]);

  useEffect(() => {
    if (showAudit) {
      void loadAuditLogs();
    }
  }, [showAudit, loadAuditLogs]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages, streamingText]);

  const handleNewChat = () => {
    setActiveId(null);
    setMessages([]);
    setStreamingText('');
    setStreamStatus('');
    setError('');
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await apiFetch(`/ai/conversations/${id}`, { method: 'DELETE' });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
      }
      success('Conversation deleted');
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const sendMessage = async (
    textOverride?: string,
    voiceMeta?: {
      inputMode: 'VOICE';
      speechConfidence?: number;
      speechLanguage?: string;
    },
  ) => {
    const content = (textOverride ?? inputText).trim();
    if (!content || sending) return;

    setInputText('');
    setPendingVoiceReview(null);
    setSending(true);
    setError('');
    setStreamStatus('Connecting to DAYFLOW Assistant...');
    setStreamingText('');

    const optimisticUser: AiMessage = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const requestPayload = {
        ...(activeId ? { conversationId: activeId } : {}),
        message: content,
        ...(voiceMeta ?? {}),
      };
      const token = getAccessToken();
      const canStream =
        typeof fetch === 'function' && typeof ReadableStream !== 'undefined';

      if (canStream) {
        const resp = await fetch(`${API_BASE}/ai/chat/stream`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(requestPayload),
        });

        if (!resp.ok) {
          const errBody = await resp.text();
          throw new Error(errBody || `Assistant error (${resp.status})`);
        }

        if (resp.body && typeof resp.body.getReader === 'function') {
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let finalPayload: {
            conversationId: string;
            userMessage: AiMessage;
            assistantMessage: AiMessage;
          } | null = null;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop() ?? '';

            for (const frame of frames) {
              const eventLine = frame.split('\n').find((l) => l.startsWith('event: '));
              const dataLine = frame.split('\n').find((l) => l.startsWith('data: '));
              if (!eventLine || !dataLine) continue;
              const ev = eventLine.slice(7).trim();
              const data = JSON.parse(dataLine.slice(6));

              if (ev === 'status') {
                setStreamStatus(data.statusText ?? '');
              } else if (ev === 'delta') {
                setStreamingText((prev) => prev + (data.delta ?? ''));
              } else if (ev === 'complete') {
                finalPayload = data;
              } else if (ev === 'error') {
                throw new Error(data.message || 'Assistant stream failed');
              }
            }
          }

          if (finalPayload) {
            const resolvedConvId = finalPayload.conversationId;
            if (!activeId) {
              skipNextLoadRef.current = true;
              setActiveId(resolvedConvId);
              void loadConversations();
            }
            setMessages((prev) => [
              ...prev.filter((m) => m.id !== optimisticUser.id),
              finalPayload!.userMessage,
              finalPayload!.assistantMessage,
            ]);
            setStreamingText('');
            setStreamStatus('');
            if (autoSpeakReplies && finalPayload.assistantMessage.content) {
              setSpeakingMessageId(finalPayload.assistantMessage.id);
              speakText(finalPayload.assistantMessage.content, voiceLanguage, () =>
                setSpeakingMessageId(null),
              );
            }
            return;
          }
        }
      }

      // Non-streaming JSON fallback
      const res = await apiFetch<{
        conversationId: string;
        userMessage: AiMessage;
        assistantMessage: AiMessage;
      }>('/ai/chat', {
        method: 'POST',
        body: JSON.stringify(requestPayload),
      });
      if (!activeId) {
        skipNextLoadRef.current = true;
        setActiveId(res.conversationId);
        void loadConversations();
      }
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUser.id),
        res.userMessage,
        res.assistantMessage,
      ]);
      if (autoSpeakReplies && res.assistantMessage.content) {
        setSpeakingMessageId(res.assistantMessage.id);
        speakText(res.assistantMessage.content, voiceLanguage, () => setSpeakingMessageId(null));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant request failed';
      setError(msg);
      showToastError(msg);
    } finally {
      setSending(false);
      setStreamStatus('');
      setStreamingText('');
    }
  };

  const handleSpeakMessage = (msgId: string, content: string) => {
    if (speakingMessageId === msgId) {
      stopSpeaking();
      setSpeakingMessageId(null);
      return;
    }
    setSpeakingMessageId(msgId);
    const started = speakText(content, voiceLanguage, () => setSpeakingMessageId(null));
    if (!started) {
      setSpeakingMessageId(null);
      setVoiceNotice('Text-to-speech is not supported in this browser.');
    }
  };

  const cancelVoiceRecording = () => {
    recognitionCancelledRef.current = true;
    recognizerRef.current?.abort();
    recognizerRef.current = null;
    setRecording(false);
    setInterimTranscript('');
    setVoiceNotice('Voice recording cancelled.');
  };

  const startVoiceRecording = async () => {
    setVoiceNotice('');
    setError('');
    setPendingVoiceReview(null);

    if (!voiceCaps.sttSupported) {
      setVoiceNotice('Speech recognition is unavailable in this browser. Use the text fallback below.');
      return;
    }

    const perm = await requestExplicitMicPermission();
    if (!perm.granted) {
      setVoiceNotice(perm.reason ?? 'Microphone permission denied. Type your command below.');
      return;
    }

    const recognizer = createVoiceRecognizer(voiceLanguage);
    if (!recognizer) {
      setVoiceNotice('Could not initialize speech recognizer. Type your command below.');
      return;
    }

    recognitionCancelledRef.current = false;
    recognizerRef.current = recognizer;
    setInterimTranscript('');

    let latestFinal = '';
    let latestConfidence: number | null = null;

    recognizer.onstart = () => {
      setRecording(true);
    };

    recognizer.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const alt = res[0];
        if (!alt) continue;
        if (res.isFinal) {
          latestFinal = `${latestFinal} ${alt.transcript}`.trim();
          latestConfidence = typeof alt.confidence === 'number' && alt.confidence > 0 ? alt.confidence : null;
        } else {
          interim += alt.transcript;
        }
      }
      setInterimTranscript(interim || latestFinal);
    };

    recognizer.onerror = (event) => {
      setRecording(false);
      setInterimTranscript('');
      recognizerRef.current = null;
      if (event.error === 'aborted' && recognitionCancelledRef.current) return;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setVoiceNotice('Microphone permission was denied. Enable access or type your message below.');
      } else if (event.error === 'no-speech') {
        setVoiceNotice('No speech was detected. Try speaking clearly or type below.');
      } else {
        setVoiceNotice(`Voice input error (${event.error}). Text fallback remains ready below.`);
      }
    };

    recognizer.onend = () => {
      setRecording(false);
      recognizerRef.current = null;
      setInterimTranscript('');
      if (recognitionCancelledRef.current) return;
      const finalClean = latestFinal.trim();
      if (!finalClean) return;

      const uncertain =
        latestConfidence !== null && latestConfidence < MIN_VOICE_ACTION_CONFIDENCE;
      setInputText(finalClean);

      if (shouldRequireTranscriptReview(finalClean, latestConfidence)) {
        setPendingVoiceReview({
          transcript: finalClean,
          confidence: latestConfidence,
          language: voiceLanguage,
          uncertain,
        });
      } else {
        void sendMessage(finalClean, {
          inputMode: 'VOICE',
          ...(latestConfidence !== null ? { speechConfidence: latestConfidence } : {}),
          speechLanguage: voiceLanguage,
        });
      }
    };

    try {
      recognizer.start();
    } catch {
      setRecording(false);
      setVoiceNotice('Could not start voice recording. Text fallback remains ready below.');
    }
  };

  const handleProposalDecision = async (
    proposalId: string,
    decision: 'approve' | 'reject',
  ) => {
    setProposalBusyId(proposalId);
    setError('');
    try {
      const res = await apiFetch<{
        proposal: AiProposal;
        confirmationMessage: AiMessage;
      }>(`/ai/proposals/${proposalId}/${decision}`, { method: 'POST' });

      setMessages((prev) => {
        const updated = prev.map((m) => ({
          ...m,
          proposals: m.proposals?.map((p) => (p.id === proposalId ? res.proposal : p)),
        }));
        return [...updated, res.confirmationMessage];
      });

      if (res.proposal.status === 'EXECUTED') {
        success(`Action completed: ${res.proposal.summary}`);
      } else if (res.proposal.status === 'REJECTED') {
        success('Action skipped');
      } else if (res.proposal.status === 'FAILED') {
        showToastError(res.proposal.errorMessage || 'Action execution failed');
      }
      if (showAudit) void loadAuditLogs();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Action failed';
      setError(msg);
      showToastError(msg);
    } finally {
      setProposalBusyId(null);
    }
  };

  return (
    <AppShell>
      <div className="space-y-4">
        <PageHeader
          title="DAYFLOW Central AI Assistant"
          description={`Timezone-aware (${tz} · ${timeFmt}) command center. Write actions show a preview and execute only after your approval.`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 rounded-lg border border-df-border bg-df-card px-2.5 py-1 text-xs">
                <Globe className="h-3.5 w-3.5 text-df-muted" aria-hidden="true" />
                <select
                  aria-label="Voice language"
                  value={voiceLanguage}
                  onChange={(e) => setVoiceLanguage(e.target.value)}
                  className="bg-transparent text-xs text-df-text focus:outline-none"
                >
                  {SUPPORTED_VOICE_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code} className="bg-df-card text-df-text">
                      {lang.label}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                type="button"
                variant={autoSpeakReplies ? 'primary' : 'outline'}
                size="sm"
                disabled={!voiceCaps.ttsSupported}
                aria-pressed={autoSpeakReplies}
                onClick={() => {
                  const next = !autoSpeakReplies;
                  setAutoSpeakReplies(next);
                  if (!next) {
                    stopSpeaking();
                    setSpeakingMessageId(null);
                  }
                }}
              >
                {autoSpeakReplies ? (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{autoSpeakReplies ? 'Voice Replies On' : 'Voice Replies Off'}</span>
              </Button>
              <Button
                type="button"
                variant={showAudit ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setShowAudit((v) => !v)}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{showAudit ? 'Back to Chat' : 'Tool Audit Log'}</span>
              </Button>
              <Button type="button" variant="primary" size="sm" onClick={handleNewChat}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New Chat</span>
              </Button>
            </div>
          }
        />

        {error && <ErrorState message={error} onRetry={loadConversations} />}

        {showAudit ? (
          <section
            aria-label="AI Tool Execution Audit Log"
            className="space-y-3 rounded-xl border border-df-border bg-df-card p-5"
          >
            <h2 className="text-base font-semibold">Tool Execution Audit Log</h2>
            {auditLogs.length === 0 ? (
              <EmptyState
                title="No tool executions logged yet"
                description="Every read lookup and approved write action executed by the assistant is recorded here."
              />
            ) : (
              <div className="space-y-2">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-df-border bg-df-bg px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-df-card px-2 py-0.5 font-mono font-semibold">
                        {log.toolName}
                      </span>
                      <span className="text-df-muted">{log.toolType}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${
                          log.status === 'SUCCESS'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-df-error/15 text-df-error'
                        }`}
                      >
                        {log.status}
                      </span>
                    </div>
                    <div className="text-df-muted">
                      {log.durationMs}ms · {formatDateInZone(log.createdAt, tz)}{' '}
                      {formatTimeInZone(log.createdAt, tz, timeFmt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
            {/* Conversations Sidebar */}
            <aside className="rounded-xl border border-df-border bg-df-card p-3">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-df-muted">
                  Conversations
                </span>
                <span className="text-xs text-df-muted">{conversations.length}</span>
              </div>
              {loadingList ? (
                <LoadingSkeleton rows={3} />
              ) : conversations.length === 0 ? (
                <p className="px-1 py-4 text-xs text-df-muted">
                  No saved conversations yet. Send a command to start.
                </p>
              ) : (
                <ul className="space-y-1">
                  {conversations.map((c) => (
                    <li
                      key={c.id}
                      className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs ${
                        activeId === c.id
                          ? 'bg-df-primary/15 font-medium text-df-primary'
                          : 'text-df-text hover:bg-df-hover'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveId(c.id)}
                        className="flex-1 truncate text-left"
                      >
                        {c.title}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete conversation ${c.title}`}
                        onClick={() => handleDeleteConversation(c.id)}
                        className="rounded p-1 text-df-muted hover:text-df-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </aside>

            {/* Chat Workspace */}
            <section className="flex min-h-[540px] flex-col rounded-xl border border-df-border bg-df-card">
              {/* Suggested Prompts */}
              <div className="border-b border-df-border p-3">
                <div className="mb-1.5 text-[11px] font-medium text-df-muted">
                  Suggested commands:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTED_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => void sendMessage(prompt)}
                      className="rounded-full border border-df-border bg-df-bg px-2.5 py-1 text-xs text-df-text transition-colors hover:border-df-primary hover:text-df-primary disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Message Feed */}
              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {loadingThread ? (
                  <LoadingSkeleton rows={3} />
                ) : messages.length === 0 && !streamingText ? (
                  <EmptyState
                    title="Ask DAYFLOW AI Assistant anything about your workspace"
                    description="Create tasks, view next week's schedule, reschedule study sessions, create projects, review productivity, or plan tomorrow."
                  />
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex flex-col gap-2 ${
                        m.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm ${
                          m.role === 'user'
                            ? 'bg-df-primary text-white'
                            : 'border border-df-border bg-df-bg text-df-text'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="whitespace-pre-wrap">{m.content}</div>
                          {m.role === 'assistant' && voiceCaps.ttsSupported && (
                            <button
                              type="button"
                              aria-label={speakingMessageId === m.id ? 'Stop speaking' : 'Speak response'}
                              onClick={() => handleSpeakMessage(m.id, m.content)}
                              className="shrink-0 rounded-lg border border-df-border p-1 text-df-muted hover:text-df-text"
                            >
                              {speakingMessageId === m.id ? (
                                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          )}
                        </div>

                        {/* Retrieved Data Badge/Summary */}
                        {m.sectionsJson?.retrievedData &&
                          m.sectionsJson.retrievedData.length > 0 && (
                            <div className="mt-3 rounded-lg border border-sky-500/30 bg-sky-500/5 p-2.5 text-xs">
                              <div className="font-semibold text-sky-400">
                                Retrieved from your DAYFLOW records
                              </div>
                              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-df-muted">
                                {m.sectionsJson.retrievedData.map((fact, idx) => (
                                  <li key={`${fact.toolName}-${idx}`}>{fact.label}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                        {/* AI Suggestions */}
                        {m.sectionsJson?.suggestions && m.sectionsJson.suggestions.length > 0 && (
                          <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs">
                            <div className="font-semibold text-amber-400">
                              AI Suggestions (Advisory)
                            </div>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-df-muted">
                              {m.sectionsJson.suggestions.map((s, idx) => (
                                <li key={idx}>{s}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Confirmed / Executed Actions */}
                        {m.sectionsJson?.completedActions &&
                          m.sectionsJson.completedActions.length > 0 && (
                            <div className="mt-2 space-y-1 text-xs">
                              {m.sectionsJson.completedActions.map((act) => (
                                <div
                                  key={act.proposalId}
                                  className={`rounded-lg border px-2.5 py-1.5 ${
                                    act.status === 'EXECUTED'
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                                      : act.status === 'FAILED'
                                        ? 'border-df-error/40 bg-df-error/10 text-df-error'
                                        : 'border-df-border text-df-muted'
                                  }`}
                                >
                                  <strong>Action {act.status}:</strong> {act.summary}
                                  {act.errorMessage ? ` — ${act.errorMessage}` : ''}
                                </div>
                              ))}
                            </div>
                          )}

                        {/* Action Preview & Approval Cards */}
                        {m.proposals && m.proposals.length > 0 && (
                          <div className="mt-3 space-y-2">
                            {m.proposals.map((p) => (
                              <div
                                key={p.id}
                                className="rounded-xl border border-df-border bg-df-card p-3 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="rounded bg-df-primary/15 px-2 py-0.5 font-mono font-semibold text-df-primary">
                                    {p.toolName}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      p.status === 'PENDING'
                                        ? 'bg-amber-500/15 text-amber-400'
                                        : p.status === 'EXECUTED'
                                          ? 'bg-emerald-500/15 text-emerald-400'
                                          : p.status === 'FAILED'
                                            ? 'bg-df-error/15 text-df-error'
                                            : 'border border-df-border text-df-muted'
                                    }`}
                                  >
                                    {p.status}
                                  </span>
                                </div>
                                <div className="mt-1.5 font-medium text-df-text">{p.summary}</div>
                                <pre className="mt-1.5 overflow-x-auto rounded bg-df-bg p-2 text-[11px] text-df-muted">
                                  {JSON.stringify(p.previewJson, null, 2)}
                                </pre>
                                {p.errorMessage && (
                                  <p className="mt-1.5 text-df-error">{p.errorMessage}</p>
                                )}
                                {p.status === 'PENDING' && (
                                  <div className="mt-2.5 flex items-center gap-2">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="primary"
                                      loading={proposalBusyId === p.id}
                                      onClick={() => void handleProposalDecision(p.id, 'approve')}
                                    >
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Approve & Execute</span>
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={proposalBusyId === p.id}
                                      onClick={() => void handleProposalDecision(p.id, 'reject')}
                                    >
                                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Reject</span>
                                    </Button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {m.providerMeta && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-df-muted">
                            <span>
                              Provider: {m.providerMeta.provider} ({m.providerMeta.model})
                            </span>
                            {typeof m.providerMeta.latencyMs === 'number' && (
                              <span>· {m.providerMeta.latencyMs}ms</span>
                            )}
                            {m.providerMeta.fallbackUsed && (
                              <span>· Fallback: {m.providerMeta.fallbackReason}</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}

                {(streamStatus || streamingText) && (
                  <div className="max-w-[88%] rounded-2xl border border-df-border bg-df-bg px-4 py-3 text-sm text-df-text">
                    {streamStatus && (
                      <div className="mb-1 flex items-center gap-1.5 text-xs text-df-primary">
                        <Clock className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>{streamStatus}</span>
                      </div>
                    )}
                    {streamingText && <div className="whitespace-pre-wrap">{streamingText}</div>}
                  </div>
                )}

                <div ref={bottomRef} />
              </div>

              {/* Voice Status, Review & Text Input Form */}
              <div className="border-t border-df-border">
                {(recording || voiceNotice || !voiceCaps.sttSupported || pendingVoiceReview) && (
                  <div className="space-y-2 border-b border-df-border bg-df-bg/70 px-3 py-2 text-xs">
                    {recording && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300"
                      >
                        <div className="flex items-center gap-2">
                          <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" />
                          <span>
                            Listening ({voiceLanguage})
                            {interimTranscript ? `: "${interimTranscript}"` : ' — speak your command...'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={cancelVoiceRecording}
                          className="rounded border border-rose-400/50 px-2 py-0.5 text-[11px] font-medium hover:bg-rose-500/20"
                        >
                          Cancel Recording
                        </button>
                      </div>
                    )}

                    {pendingVoiceReview && (
                      <div
                        role="region"
                        aria-label="Verify recognized voice command"
                        className={`space-y-2 rounded-lg border px-3 py-2 ${
                          pendingVoiceReview.uncertain
                            ? 'border-amber-500/40 bg-amber-500/10'
                            : 'border-sky-500/40 bg-sky-500/10'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-df-text">
                            Recognized Speech ({pendingVoiceReview.language}
                            {pendingVoiceReview.confidence !== null
                              ? ` · ${Math.round(pendingVoiceReview.confidence * 100)}% confidence`
                              : ''}
                            )
                          </span>
                          {pendingVoiceReview.uncertain && (
                            <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              Low confidence — verify before sending
                            </span>
                          )}
                        </div>
                        <p className="text-df-text">&ldquo;{pendingVoiceReview.transcript}&rdquo;</p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            disabled={pendingVoiceReview.uncertain}
                            onClick={() =>
                              void sendMessage(inputText || pendingVoiceReview.transcript, {
                                inputMode: 'VOICE',
                                ...(pendingVoiceReview.confidence !== null
                                  ? { speechConfidence: pendingVoiceReview.confidence }
                                  : {}),
                                speechLanguage: pendingVoiceReview.language,
                              })
                            }
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {pendingVoiceReview.uncertain
                                ? 'Edit text below to confirm'
                                : 'Confirm & Send Voice Command'}
                            </span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setPendingVoiceReview(null)}
                          >
                            Edit Manually
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setPendingVoiceReview(null);
                              setInputText('');
                            }}
                          >
                            Discard
                          </Button>
                        </div>
                      </div>
                    )}

                    {voiceNotice && (
                      <p role="status" className="text-df-muted">
                        {voiceNotice}
                      </p>
                    )}
                    {!voiceCaps.sttSupported && !voiceNotice && (
                      <p className="text-[11px] text-df-muted">
                        Voice recognition is unavailable in this browser — text input fallback is ready below.
                      </p>
                    )}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessage();
                  }}
                  className="flex items-center gap-2 p-3"
                >
                  <Button
                    type="button"
                    variant={recording ? 'danger' : 'outline'}
                    disabled={sending || !voiceCaps.sttSupported}
                    aria-label={recording ? 'Stop recording' : 'Start voice command'}
                    title={
                      voiceCaps.sttSupported
                        ? recording
                          ? 'Cancel recording'
                          : 'Speak command (requires mic permission)'
                        : 'Speech recognition unavailable — use text fallback'
                    }
                    onClick={() =>
                      recording ? cancelVoiceRecording() : void startVoiceRecording()
                    }
                  >
                    {recording ? (
                      <MicOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Mic className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span className="sr-only sm:not-sr-only">
                      {recording ? 'Stop' : 'Speak'}
                    </span>
                  </Button>
                  <input
                    type="text"
                    aria-label="Message DAYFLOW AI Assistant"
                    placeholder="Ask or speak a command... (e.g. Add a task for tomorrow)"
                    value={inputText}
                    onChange={(e) => {
                      setInputText(e.target.value);
                      if (pendingVoiceReview) {
                        setPendingVoiceReview(null);
                      }
                    }}
                    disabled={sending}
                    className="flex-1 rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm text-df-text placeholder:text-df-muted focus:border-df-primary focus:outline-none"
                  />
                  <Button type="submit" loading={sending} disabled={!inputText.trim()}>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Send</span>
                  </Button>
                </form>
              </div>
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
}
