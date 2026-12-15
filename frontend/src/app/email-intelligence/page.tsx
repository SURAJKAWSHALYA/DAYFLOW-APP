'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateInZone, formatTimeInZone } from '@/lib/date-utils';

interface ExtractedCommitment {
  id: string;
  kind: string;
  eventTitle: string;
  eventCategory: string;
  localDate: string | null;
  startTime: string | null;
  endTime: string | null;
  timezone: string;
  location: string | null;
  deadlineAt: string | null;
  sourceEmailRef: string;
  eventFingerprint?: string | null;
  confidenceScore: number;
  confidenceTier?: 'HIGH' | 'MEDIUM' | 'LOW';
  changeType?: 'CREATE' | 'UPDATE' | 'CANCEL';
  previousDetails?: {
    title?: string;
    startAt?: string;
    endAt?: string;
  } | null;
  conflictDetails?: {
    conflicts?: Array<{ source: string; title: string; startAt: string; endAt: string }>;
  } | null;
  isDuplicateEvent?: boolean;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  actionStatus: string;
  errorMessage?: string | null;
}

interface ProcessedEmail {
  id: string;
  provider: string;
  subject: string;
  senderName: string | null;
  senderEmail: string;
  receivedAt: string;
  sanitizedBody: string;
  hasAttachments: boolean;
  attachmentNames: string[];
  category: string;
  priority: string;
  isImportant: boolean;
  summary: string | null;
  isDuplicate: boolean;
  injectionFlagged: boolean;
  commitments: ExtractedCommitment[];
}

interface EmailConnectionSummary {
  id: string;
  provider: string;
  status: string;
  accountEmail: string | null;
  healthStatus: string;
  lastSyncAt: string | null;
  hasCursor: boolean;
  automationPrefs: {
    autoCategorize: boolean;
    autoSummarize: boolean;
    autoDraftTasks: boolean;
    autoCreateTrustedEvents: boolean;
    askOnAmbiguous: boolean;
    trustedAutoScheduleRules: Array<{
      category: string;
      enabled: boolean;
      minConfidence: number;
    }>;
  };
}

interface DashboardPayload {
  metrics: {
    totalEmails: number;
    importantCount: number;
    pendingActionsCount: number;
    clarificationCount: number;
    draftTasksCount: number;
    autoScheduledCount: number;
    duplicateCount: number;
  };
  connections: EmailConnectionSummary[];
  emails: ProcessedEmail[];
  pendingCommitments: ExtractedCommitment[];
}

const CATEGORIES = [
  'ALL',
  'LECTURE',
  'CLASS',
  'MEETING',
  'EXAM',
  'ASSIGNMENT',
  'DEADLINE',
  'APPOINTMENT',
  'INTERVIEW',
  'PAYMENT',
  'PERSONAL',
  'SCHEDULE_CHANGE',
  'GENERAL',
];

export default function EmailIntelligencePage() {
  const { user } = useAuth();
  const { success, error: showToastError } = useToast();
  const tz = user?.timezone || 'UTC';
  const timeFmt = user?.preferences?.timeFormat || '24H';

  const [view, setView] = useState<'all' | 'important' | 'pending' | 'clarification' | 'duplicates'>('all');
  const [category, setCategory] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [clarifyInputs, setClarifyInputs] = useState<
    Record<string, { localDate: string; startTime: string; endTime: string }>
  >({});
  const [disconnectTarget, setDisconnectTarget] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ view });
      if (category !== 'ALL') qs.set('category', category);
      if (search.trim()) qs.set('search', search.trim());

      const res = await apiFetch<DashboardPayload>(`/email-intelligence/dashboard?${qs.toString()}`);
      setData(res);
      if (res.emails.length > 0) {
        setSelectedEmailId((prev) =>
          prev && res.emails.some((e) => e.id === prev) ? prev : res.emails[0].id,
        );
      } else {
        setSelectedEmailId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load email intelligence dashboard');
    } finally {
      setLoading(false);
    }
  }, [view, category, search]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const selectedEmail = useMemo(
    () => data?.emails.find((e) => e.id === selectedEmailId) ?? null,
    [data, selectedEmailId],
  );

  const handleSyncProvider = async (provider: string) => {
    setBusyKey(provider);
    try {
      const res = await apiFetch<{ ingestedCount: number; deletedCount: number }>(
        `/email-intelligence/sync/${provider}`,
        { method: 'POST' },
      );
      success(
        `${provider} incremental sync complete (${res.ingestedCount} processed, ${res.deletedCount} removed).`,
      );
      await loadDashboard();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Inbox sync failed';
      setError(msg);
      showToastError(msg);
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveCommitment = async (c: ExtractedCommitment) => {
    setBusyKey(c.id);
    try {
      const inputs = clarifyInputs[c.id];
      await apiFetch(`/email-intelligence/commitments/${c.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          ...(inputs?.localDate ? { localDate: inputs.localDate } : c.localDate ? { localDate: c.localDate } : {}),
          ...(inputs?.startTime ? { startTime: inputs.startTime } : c.startTime ? { startTime: c.startTime } : {}),
          ...(inputs?.endTime ? { endTime: inputs.endTime } : c.endTime ? { endTime: c.endTime } : {}),
        }),
      });
      success(`Approved and saved: ${c.eventTitle}`);
      await loadDashboard();
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Failed to approve commitment');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectCommitment = async (c: ExtractedCommitment) => {
    setBusyKey(c.id);
    try {
      await apiFetch(`/email-intelligence/commitments/${c.id}/reject`, { method: 'POST' });
      success('Commitment dismissed');
      await loadDashboard();
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Reject failed');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleAutomationPref = async (
    conn: EmailConnectionSummary,
    patch: Partial<EmailConnectionSummary['automationPrefs']>,
  ) => {
    setBusyKey(conn.provider);
    try {
      await apiFetch(`/email-intelligence/automation/${conn.provider}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      success('Automation preferences updated');
      await loadDashboard();
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Failed to update preferences');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDisconnect = async () => {
    if (!disconnectTarget) return;
    setBusyKey(disconnectTarget);
    try {
      await apiFetch(`/integrations/${disconnectTarget}`, { method: 'DELETE' });
      setDisconnectTarget(null);
      success(`${disconnectTarget} disconnected cleanly.`);
      await loadDashboard();
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Disconnect failed');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <AppShell>
      <div className="space-y-4">
        <PageHeader
          title="Email Intelligence & Inbox Triage"
          description={`Hybrid read-only inbox triage (${tz} · ${timeFmt}). Drafts tasks and extracts events with strict prompt-injection isolation — never sends or forwards emails.`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/integrations"
                className="rounded-lg border border-df-border bg-df-card px-3 py-1.5 text-xs font-medium text-df-text hover:bg-df-hover"
              >
                Manage OAuth Connections
              </Link>
              <Button type="button" variant="outline" size="sm" onClick={() => void loadDashboard()}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Refresh</span>
              </Button>
            </div>
          }
        />

        {error && <ErrorState message={error} onRetry={loadDashboard} />}

        {loading && !data ? (
          <LoadingSkeleton rows={4} />
        ) : data ? (
          <div className="grid gap-4 xl:grid-cols-[240px_330px_1fr_270px]">
            {/* 1. Left Rail: Views, Categories, Connected Email Accounts */}
            <aside className="space-y-4">
              <div className="rounded-xl border border-df-border bg-df-card p-3 space-y-1">
                <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-df-muted">
                  Triage Views
                </div>
                {(
                  [
                    { id: 'all', label: 'All Processed', count: data.metrics.totalEmails },
                    { id: 'important', label: 'Important', count: data.metrics.importantCount },
                    { id: 'pending', label: 'Pending Approval', count: data.metrics.pendingActionsCount },
                    { id: 'clarification', label: 'Needs Clarification', count: data.metrics.clarificationCount },
                    { id: 'duplicates', label: 'Duplicates', count: data.metrics.duplicateCount },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setView(item.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                      view === item.id
                        ? 'bg-df-primary/15 font-semibold text-df-primary'
                        : 'text-df-text hover:bg-df-hover'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="rounded bg-df-bg px-1.5 py-0.5 text-[10px] text-df-muted">
                      {item.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-df-border bg-df-card p-3 space-y-1">
                <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-df-muted">
                  Categories
                </div>
                <div className="flex flex-wrap gap-1 px-1">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`rounded-md px-2 py-1 text-[10px] font-medium ${
                        category === cat
                          ? 'bg-df-primary text-white'
                          : 'border border-df-border bg-df-bg text-df-muted hover:text-df-text'
                      }`}
                    >
                      {cat.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-df-border bg-df-card p-3 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-df-muted">
                  Connected Email Providers
                </div>
                {data.connections.length === 0 ? (
                  <p className="text-xs text-df-muted">
                    No email provider connected yet.{' '}
                    <Link href="/integrations" className="text-df-primary hover:underline">
                      Connect Gmail or Outlook
                    </Link>
                    .
                  </p>
                ) : (
                  data.connections.map((c) => (
                    <div
                      key={c.id}
                      className="space-y-2 rounded-lg border border-df-border bg-df-bg p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold">{c.provider}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            c.status === 'CONNECTED'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'border border-df-border text-df-muted'
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>
                      {c.accountEmail && (
                        <div className="truncate text-[11px] text-df-muted">{c.accountEmail}</div>
                      )}
                      {c.status === 'CONNECTED' && (
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            loading={busyKey === c.provider}
                            onClick={() => void handleSyncProvider(c.provider)}
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Sync Inbox</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busyKey === c.provider}
                            onClick={() => setDisconnectTarget(c.provider)}
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>Disconnect</span>
                          </Button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </aside>

            {/* 2. Second Column: Email List & Search */}
            <section
              aria-label="Processed Email List"
              className="flex flex-col rounded-xl border border-df-border bg-df-card"
            >
              <div className="border-b border-df-border p-3">
                <div className="flex items-center gap-2 rounded-lg border border-df-border bg-df-bg px-2.5 py-1.5">
                  <Search className="h-3.5 w-3.5 text-df-muted" aria-hidden="true" />
                  <input
                    type="text"
                    aria-label="Search processed emails"
                    placeholder="Search subject, sender, summary..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full bg-transparent text-xs text-df-text focus:outline-none"
                  />
                </div>
              </div>
              <div className="max-h-[620px] flex-1 divide-y divide-df-border overflow-y-auto">
                {data.emails.length === 0 ? (
                  <div className="p-4">
                    <EmptyState
                      title="No processed emails in this view"
                      description="Connect Gmail or Outlook in Integrations and click Sync Inbox to triage recent messages."
                    />
                  </div>
                ) : (
                  data.emails.map((email) => (
                    <button
                      key={email.id}
                      type="button"
                      onClick={() => setSelectedEmailId(email.id)}
                      className={`w-full p-3 text-left transition-colors ${
                        selectedEmailId === email.id
                          ? 'border-l-2 border-df-primary bg-df-primary/10'
                          : 'hover:bg-df-hover'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-semibold text-df-text">
                          {email.senderName || email.senderEmail}
                        </span>
                        <span className="shrink-0 text-df-muted">
                          {formatTimeInZone(email.receivedAt, tz, timeFmt)}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs font-medium text-df-text">
                        {email.subject}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                        <span className="rounded bg-df-bg px-1.5 py-0.5 font-semibold text-df-primary">
                          {email.category}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 font-semibold ${
                            email.priority === 'CRITICAL'
                              ? 'bg-df-error/15 text-df-error'
                              : email.priority === 'HIGH'
                                ? 'bg-amber-500/15 text-amber-400'
                                : 'bg-df-bg text-df-muted'
                          }`}
                        >
                          {email.priority}
                        </span>
                        {email.isDuplicate && (
                          <span className="rounded bg-zinc-500/20 px-1.5 py-0.5 text-df-muted">
                            DUPLICATE
                          </span>
                        )}
                        {email.injectionFlagged && (
                          <span className="rounded bg-df-error/20 px-1.5 py-0.5 text-df-error">
                            INJECTION STRIPPED
                          </span>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </section>

            {/* 3. Main Triage & Commitment Detail Pane */}
            <section
              aria-label="Email Triage Detail"
              className="space-y-4 rounded-xl border border-df-border bg-df-card p-5"
            >
              {!selectedEmail ? (
                <EmptyState
                  title="Select a processed email to inspect triage details"
                  description="AI extraction separates facts from ambiguities and never sends or forwards emails."
                />
              ) : (
                <>
                  <div className="border-b border-df-border pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded bg-df-primary/15 px-2 py-0.5 text-[11px] font-semibold text-df-primary">
                        {selectedEmail.category} · {selectedEmail.priority}
                      </span>
                      <span className="text-xs text-df-muted">
                        {formatDateInZone(selectedEmail.receivedAt, tz)}{' '}
                        {formatTimeInZone(selectedEmail.receivedAt, tz, timeFmt)}
                      </span>
                    </div>
                    <h2 className="mt-2 text-lg font-bold text-df-text">{selectedEmail.subject}</h2>
                    <div className="mt-1 text-xs text-df-muted">
                      From: {selectedEmail.senderName ? `${selectedEmail.senderName} ` : ''}
                      &lt;{selectedEmail.senderEmail}&gt; · Provider: {selectedEmail.provider}
                    </div>
                  </div>

                  {selectedEmail.injectionFlagged && (
                    <div className="flex items-start gap-2 rounded-lg border border-df-error/40 bg-df-error/10 p-3 text-xs text-df-error">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        Prompt-injection directive patterns were detected in untrusted email content
                        and neutralized before extraction.
                      </span>
                    </div>
                  )}

                  {selectedEmail.summary && (
                    <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs">
                      <div className="font-semibold text-sky-400">AI Email Summary</div>
                      <p className="mt-1 text-df-text">{selectedEmail.summary}</p>
                    </div>
                  )}

                  <div className="rounded-lg border border-df-border bg-df-bg p-3 text-xs text-df-muted">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-semibold text-df-text">
                        Sanitized Content (Untrusted Input)
                      </span>
                      {selectedEmail.hasAttachments && (
                        <span>
                          Attachments ({selectedEmail.attachmentNames.length}):{' '}
                          {selectedEmail.attachmentNames.join(', ') || 'Present'}
                        </span>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap">{selectedEmail.sanitizedBody}</p>
                  </div>

                  {/* Extracted Commitments & Approval Queue */}
                  <div className="space-y-3">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold text-df-text">
                      <Calendar className="h-4 w-4 text-df-primary" aria-hidden="true" />
                      <span>Extracted Commitments & Actions ({selectedEmail.commitments.length})</span>
                    </h3>

                    {selectedEmail.commitments.length === 0 ? (
                      <p className="text-xs text-df-muted">
                        No deadlines or calendar commitments extracted from this email.
                      </p>
                    ) : (
                      selectedEmail.commitments.map((c) => {
                        const draft = clarifyInputs[c.id] ?? {
                          localDate: c.localDate ?? '',
                          startTime: c.startTime ?? '',
                          endTime: c.endTime ?? '',
                        };
                        const canDecide =
                          c.actionStatus === 'PENDING_APPROVAL' ||
                          c.actionStatus === 'CLARIFICATION_NEEDED' ||
                          c.actionStatus === 'DRAFT_CREATED';

                        return (
                          <div
                            key={c.id}
                            className="space-y-2.5 rounded-xl border border-df-border bg-df-bg p-3.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-df-text">{c.eventTitle}</span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  c.actionStatus === 'APPROVED_EXECUTED' ||
                                  c.actionStatus === 'AUTO_SCHEDULED'
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : c.actionStatus === 'CLARIFICATION_NEEDED'
                                      ? 'bg-amber-500/15 text-amber-400'
                                      : c.actionStatus === 'REJECTED'
                                        ? 'border border-df-border text-df-muted'
                                        : 'bg-sky-500/15 text-sky-400'
                                }`}
                              >
                                {c.actionStatus}
                              </span>
                            </div>

                            <div className="grid gap-1 text-[11px] text-df-muted sm:grid-cols-2">
                              <div>
                                Type: {c.kind} ({c.eventCategory}) · {c.changeType ?? 'CREATE'}
                              </div>
                              <div>
                                Confidence: {Math.round(c.confidenceScore * 100)}% (
                                {c.confidenceTier ?? 'MEDIUM'})
                              </div>
                              <div>Date: {c.localDate || 'Not specified'}</div>
                              <div>
                                Time:{' '}
                                {c.startTime
                                  ? `${c.startTime}${c.endTime ? ` – ${c.endTime}` : ''} (${c.timezone})`
                                  : 'Not specified'}
                              </div>
                              {c.location && <div>Location: {c.location}</div>}
                              <div>Ref: {c.sourceEmailRef}</div>
                            </div>

                            {c.previousDetails && (
                              <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-2 text-[11px] text-sky-300">
                                <strong>Schedule Change Target:</strong> Matched{' '}
                                <span className="font-semibold">{c.previousDetails.title}</span>{' '}
                                {c.previousDetails.startAt
                                  ? `(previously ${formatDateInZone(c.previousDetails.startAt, tz)} ${formatTimeInZone(c.previousDetails.startAt, tz, timeFmt)})`
                                  : ''}
                              </div>
                            )}

                            {c.conflictDetails?.conflicts && c.conflictDetails.conflicts.length > 0 && (
                              <div className="rounded-lg border border-df-error/40 bg-df-error/10 p-2 text-[11px] text-df-error">
                                <strong>Conflicts Detected:</strong>{' '}
                                {c.conflictDetails.conflicts
                                  .map((cf) => `${cf.title} (${cf.source})`)
                                  .join(', ')}
                              </div>
                            )}

                            {c.needsClarification && c.clarificationQuestion && (
                              <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-300">
                                <p className="font-medium">{c.clarificationQuestion}</p>
                                <div className="grid gap-2 sm:grid-cols-3">
                                  <input
                                    type="date"
                                    aria-label={`Clarify date for ${c.eventTitle}`}
                                    value={draft.localDate}
                                    onChange={(e) =>
                                      setClarifyInputs((prev) => ({
                                        ...prev,
                                        [c.id]: { ...draft, localDate: e.target.value },
                                      }))
                                    }
                                    className="rounded border border-df-border bg-df-card px-2 py-1 text-df-text"
                                  />
                                  <input
                                    type="time"
                                    aria-label={`Clarify start time for ${c.eventTitle}`}
                                    value={draft.startTime}
                                    onChange={(e) =>
                                      setClarifyInputs((prev) => ({
                                        ...prev,
                                        [c.id]: { ...draft, startTime: e.target.value },
                                      }))
                                    }
                                    className="rounded border border-df-border bg-df-card px-2 py-1 text-df-text"
                                  />
                                  <input
                                    type="time"
                                    aria-label={`Clarify end time for ${c.eventTitle}`}
                                    value={draft.endTime}
                                    onChange={(e) =>
                                      setClarifyInputs((prev) => ({
                                        ...prev,
                                        [c.id]: { ...draft, endTime: e.target.value },
                                      }))
                                    }
                                    className="rounded border border-df-border bg-df-card px-2 py-1 text-df-text"
                                  />
                                </div>
                              </div>
                            )}

                            {c.errorMessage && (
                              <p className="text-df-error">{c.errorMessage}</p>
                            )}

                            {canDecide && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="primary"
                                  loading={busyKey === c.id}
                                  onClick={() => void handleApproveCommitment(c)}
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Approve & Apply</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busyKey === c.id}
                                  onClick={() => void handleRejectCommitment(c)}
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Reject</span>
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </section>

            {/* 4. Right Column: Metrics & Hybrid Automation Preferences */}
            <aside className="space-y-4">
              <div className="rounded-xl border border-df-border bg-df-card p-4 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-df-muted">
                  <Sparkles className="h-3.5 w-3.5 text-df-primary" aria-hidden="true" />
                  <span>Triage Overview</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-df-bg p-2.5">
                    <div className="text-df-muted">Processed</div>
                    <div className="mt-0.5 text-lg font-bold">{data.metrics.totalEmails}</div>
                  </div>
                  <div className="rounded-lg bg-df-bg p-2.5">
                    <div className="text-df-muted">Pending</div>
                    <div className="mt-0.5 text-lg font-bold text-amber-400">
                      {data.metrics.pendingActionsCount}
                    </div>
                  </div>
                  <div className="rounded-lg bg-df-bg p-2.5">
                    <div className="text-df-muted">Draft Tasks</div>
                    <div className="mt-0.5 text-lg font-bold">{data.metrics.draftTasksCount}</div>
                  </div>
                  <div className="rounded-lg bg-df-bg p-2.5">
                    <div className="text-df-muted">Auto-Sched</div>
                    <div className="mt-0.5 text-lg font-bold text-emerald-400">
                      {data.metrics.autoScheduledCount}
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-df-border bg-df-card p-4 space-y-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wide text-df-muted">
                  <ShieldCheck className="h-3.5 w-3.5 text-df-primary" aria-hidden="true" />
                  <span>Hybrid Automation Policy</span>
                </div>
                <p className="text-[11px] text-df-muted">
                  Categorization, summaries, duplicate detection, and draft tasks run automatically.
                  Sending, forwarding, or deleting emails is disabled.
                </p>

                {data.connections.map((conn) => (
                  <div key={conn.id} className="space-y-2 border-t border-df-border pt-2.5">
                    <div className="font-semibold text-df-text">{conn.provider}</div>
                    <label className="flex items-center justify-between gap-2">
                      <span>Auto-create draft tasks</span>
                      <input
                        type="checkbox"
                        checked={conn.automationPrefs.autoDraftTasks}
                        onChange={(e) =>
                          void handleToggleAutomationPref(conn, {
                            autoDraftTasks: e.target.checked,
                          })
                        }
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2">
                      <span>Trusted auto-scheduling (opt-in)</span>
                      <input
                        type="checkbox"
                        checked={conn.automationPrefs.autoCreateTrustedEvents}
                        onChange={(e) =>
                          void handleToggleAutomationPref(conn, {
                            autoCreateTrustedEvents: e.target.checked,
                          })
                        }
                      />
                    </label>
                    {conn.automationPrefs.autoCreateTrustedEvents && (
                      <div className="space-y-1 rounded bg-df-bg p-2 text-[11px]">
                        <div className="font-medium text-df-muted">Trusted Categories:</div>
                        {conn.automationPrefs.trustedAutoScheduleRules.map((rule) => (
                          <label key={rule.category} className="flex items-center justify-between">
                            <span>
                              {rule.category} (≥{Math.round(rule.minConfidence * 100)}%)
                            </span>
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              onChange={(e) => {
                                const updatedRules =
                                  conn.automationPrefs.trustedAutoScheduleRules.map((r) =>
                                    r.category === rule.category
                                      ? { ...r, enabled: e.target.checked }
                                      : r,
                                  );
                                void handleToggleAutomationPref(conn, {
                                  trustedAutoScheduleRules: updatedRules,
                                });
                              }}
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </aside>
          </div>
        ) : null}

        <ConfirmDialog
          open={Boolean(disconnectTarget)}
          onClose={() => setDisconnectTarget(null)}
          title={`Disconnect ${disconnectTarget}?`}
          message="This disconnects the email account and wipes encrypted OAuth tokens."
          confirmLabel="Disconnect"
          loading={Boolean(disconnectTarget && busyKey === disconnectTarget)}
          onConfirm={handleDisconnect}
        />
      </div>
    </AppShell>
  );
}
