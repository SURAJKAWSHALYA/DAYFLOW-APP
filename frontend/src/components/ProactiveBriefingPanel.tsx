'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Clock, Sparkles, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button, useToast } from '@/components/ui';

interface ProactiveRec {
  id: string;
  type: string;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  message: string;
  explanation: string;
  status: string;
  feedback?: string | null;
  localDate: string;
  suggestedAction?: {
    actionType: string;
    requiresApproval: boolean;
    label: string;
    route?: string;
    taskId?: string;
    startAt?: string;
    endAt?: string;
  } | null;
}

interface ProactiveBriefingPayload {
  preferences: {
    enabled: boolean;
    notifyHighPriorityOnly: boolean;
    autoBookFocusSlots: boolean;
  };
  briefing: {
    localDate: string;
    tomorrowLocal: string;
    freeWindows: Array<{
      localStart: string;
      localEnd: string;
      durationMinutes: number;
      label: string;
    }>;
    workloadSummary: {
      requiredMinutes: number;
      availableMinutes: number;
      overloaded: boolean;
    };
  } | null;
  recommendations: ProactiveRec[];
  history: ProactiveRec[];
  usefulnessMetrics: {
    helpfulCount: number;
    notHelpfulCount: number;
    dismissedCount: number;
    appliedCount: number;
    totalRated: number;
    helpfulRatePercentage: number | null;
  };
}

export function ProactiveBriefingPanel({ onScheduleApplied }: { onScheduleApplied?: () => void }) {
  const { success, error: showToastError } = useToast();
  const [payload, setPayload] = useState<ProactiveBriefingPayload | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const loadBriefing = useCallback(async () => {
    try {
      const res = await Promise.resolve(
        apiFetch<ProactiveBriefingPayload>('/proactive/briefing'),
      );
      if (res && Array.isArray(res.recommendations)) {
        setPayload(res);
      }
    } catch {
      // Non-fatal fallback
    }
  }, []);

  useEffect(() => {
    void loadBriefing();
  }, [loadBriefing]);

  if (!payload) return null;

  const handleFeedback = async (
    id: string,
    feedback: 'HELPFUL' | 'NOT_HELPFUL' | 'DISMISSED',
  ) => {
    setBusyId(id);
    try {
      await apiFetch(`/proactive/recommendations/${id}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ feedback }),
      });
      success(
        feedback === 'HELPFUL'
          ? 'Feedback recorded: Helpful'
          : feedback === 'NOT_HELPFUL'
            ? 'Feedback recorded — similar low-priority prompts will be down-ranked.'
            : 'Recommendation dismissed',
      );
      await loadBriefing();
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Feedback failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleApply = async (rec: ProactiveRec) => {
    setBusyId(rec.id);
    try {
      await apiFetch(`/proactive/recommendations/${rec.id}/apply`, { method: 'POST' });
      success(`Scheduled: ${rec.title}`);
      await loadBriefing();
      onScheduleApplied?.();
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Could not apply recommendation');
    } finally {
      setBusyId(null);
    }
  };

  const handlePrefToggle = async (
    patch: Partial<ProactiveBriefingPayload['preferences']>,
  ) => {
    setBusyId('prefs');
    try {
      await apiFetch('/proactive/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      success('Proactive AI preferences updated');
      await loadBriefing();
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Failed to update preferences');
    } finally {
      setBusyId(null);
    }
  };

  const { briefing, recommendations, history, preferences, usefulnessMetrics } = payload;

  return (
    <section
      aria-label="Proactive AI Briefing & Recommendations"
      className="space-y-4 rounded-2xl border border-df-primary/30 bg-gradient-to-br from-df-card via-df-card to-df-primary/5 p-5 shadow-df-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-df-text">
            <Sparkles className="h-4 w-4 text-df-primary" aria-hidden="true" />
            <span>Proactive AI Intelligence Brief</span>
          </h2>
          <p className="text-xs text-df-muted">
            Fact-grounded recommendations from your tasks, schedules, projects, and deadlines.{' '}
            {usefulnessMetrics.helpfulRatePercentage !== null
              ? `Measured usefulness: ${usefulnessMetrics.helpfulRatePercentage}% (${usefulnessMetrics.helpfulCount}/${usefulnessMetrics.helpfulCount + usefulnessMetrics.notHelpfulCount} rated helpful)`
              : 'Rate recommendations below to calibrate usefulness.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 rounded-lg border border-df-border bg-df-bg px-2.5 py-1">
            <input
              type="checkbox"
              checked={preferences.autoBookFocusSlots}
              disabled={busyId === 'prefs'}
              onChange={(e) =>
                void handlePrefToggle({ autoBookFocusSlots: e.target.checked })
              }
            />
            <span>Auto-book free study slots (opt-in)</span>
          </label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowHistory((v) => !v)}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showHistory ? 'Active Brief' : `History (${history.length})`}</span>
          </Button>
        </div>
      </div>

      {briefing && (
        <div className="grid gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-xl border border-df-border bg-df-bg p-3">
            <div className="text-df-muted">Workload vs Capacity Today</div>
            <div
              className={`mt-1 font-semibold ${
                briefing.workloadSummary.overloaded ? 'text-df-error' : 'text-emerald-400'
              }`}
            >
              {briefing.workloadSummary.requiredMinutes}m required /{' '}
              {briefing.workloadSummary.availableMinutes}m free
            </div>
          </div>
          <div className="rounded-xl border border-df-border bg-df-bg p-3">
            <div className="text-df-muted">Detected Free Time Windows (≥60m)</div>
            <div className="mt-1 font-semibold text-df-text">
              {briefing.freeWindows.length > 0
                ? briefing.freeWindows
                    .slice(0, 2)
                    .map((w) => `${w.localStart}–${w.localEnd}`)
                    .join(', ')
                : 'No 60m+ gap remaining today'}
            </div>
          </div>
          <div className="rounded-xl border border-df-border bg-df-bg p-3">
            <div className="text-df-muted">Feedback Stats (Actual)</div>
            <div className="mt-1 font-semibold text-df-text">
              {usefulnessMetrics.helpfulCount} Helpful · {usefulnessMetrics.appliedCount} Applied ·{' '}
              {usefulnessMetrics.notHelpfulCount} Not helpful
            </div>
          </div>
        </div>
      )}

      {showHistory ? (
        <div className="space-y-2">
          {history.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-df-border bg-df-bg px-3 py-2 text-xs"
            >
              <div>
                <span className="mr-2 rounded bg-df-card px-1.5 py-0.5 font-mono text-[10px]">
                  {item.type}
                </span>
                <span className="font-medium text-df-text">{item.title}</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-df-muted">
                <span>{item.localDate}</span>
                <span className="rounded border border-df-border px-1.5 py-0.5">{item.status}</span>
                {item.feedback && (
                  <span className="rounded bg-df-primary/15 px-1.5 py-0.5 text-df-primary">
                    {item.feedback}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : recommendations.length === 0 ? (
        <p className="text-xs text-df-muted">
          No active proactive alerts right now. You&apos;re in good shape!
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {recommendations.slice(0, 8).map((rec) => {
            const isBusy = busyId === rec.id;
            return (
              <div
                key={rec.id}
                className="flex flex-col justify-between space-y-2.5 rounded-xl border border-df-border bg-df-bg p-3.5 text-xs"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        rec.priority === 'CRITICAL'
                          ? 'bg-df-error/15 text-df-error'
                          : rec.priority === 'HIGH'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-sky-500/15 text-sky-400'
                      }`}
                    >
                      {rec.priority} · {rec.type}
                    </span>
                    {rec.status === 'AUTO_APPLIED' && (
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                        AUTO-BOOKED
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-df-text">{rec.title}</div>
                  <p className="text-df-text/90">{rec.message}</p>
                  <p className="text-[11px] text-df-muted">
                    <strong>Why:</strong> {rec.explanation}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-df-border pt-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {rec.suggestedAction?.actionType === 'BOOK_FOCUS_BLOCK' &&
                      rec.status === 'ACTIVE' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          loading={isBusy}
                          onClick={() => void handleApply(rec)}
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>{rec.suggestedAction.label}</span>
                        </Button>
                      )}
                    {rec.suggestedAction?.route && (
                      <Link
                        href={rec.suggestedAction.route}
                        className="rounded-lg border border-df-border bg-df-card px-2.5 py-1 text-[11px] font-medium text-df-primary hover:bg-df-hover"
                      >
                        {rec.suggestedAction.label}
                      </Link>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Mark "${rec.title}" helpful`}
                      onClick={() => void handleFeedback(rec.id, 'HELPFUL')}
                      className={`rounded px-2 py-1 text-[11px] transition-colors ${
                        rec.feedback === 'HELPFUL'
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'border border-df-border text-df-muted hover:text-df-text'
                      }`}
                    >
                      Helpful
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Mark "${rec.title}" not helpful`}
                      onClick={() => void handleFeedback(rec.id, 'NOT_HELPFUL')}
                      className="rounded border border-df-border px-2 py-1 text-[11px] text-df-muted hover:text-df-error"
                    >
                      Not helpful
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Dismiss "${rec.title}"`}
                      onClick={() => void handleFeedback(rec.id, 'DISMISSED')}
                      className="rounded p-1 text-df-muted hover:text-df-text"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
