'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Plus, Sparkles, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { Button, ErrorState, LoadingSkeleton, PageHeader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { formatDateInZone, formatTimeInZone, localDateTimeToUtcIso } from '@/lib/date-utils';

interface PlannerTask {
  id: string;
  title: string;
  priority: string;
  estimatedMinutes: number | null;
}

interface CompletedTask extends PlannerTask {
  completedAt?: string | null;
}

interface TomorrowScheduleItem {
  id: string;
  startAt: string;
  endAt: string;
  scheduleType: string;
  planningTier: string | null;
  task: { id: string; title: string; priority: string } | null;
  event: { id: string; title: string } | null;
}

interface UpcomingDeadline {
  id: string;
  title: string;
  priority: string;
  dueAt: string;
  estimatedMinutes: number | null;
}

interface ExistingReview {
  reflection: string | null;
  achievements: string | null;
  challenges: string | null;
  energyLevel: number | null;
}

interface PlanningOverview {
  todayLocal: string;
  tomorrowLocal: string;
  metrics: {
    completedTasks: number;
    totalEligibleTasks: number;
    taskCompletionRate: number;
    timeCompletionRate: number;
    actualFocusMinutes: number;
  };
  completedToday?: CompletedTask[];
  unfinishedToday: PlannerTask[];
  overdueTasks: PlannerTask[];
  backlogTasks: PlannerTask[];
  tomorrowSchedules?: TomorrowScheduleItem[];
  upcomingDeadlines?: UpcomingDeadline[];
  existingReview?: ExistingReview | null;
}

interface SuggestedBlock {
  taskId: string;
  title: string;
  startAt: string;
  endAt: string;
  estimatedMinutes: number;
  remindMinutesBefore?: number;
}

interface SuggestedSchedule {
  suggestedBlocks: SuggestedBlock[];
  overflowTasks: Array<{ taskId: string; title: string }>;
  availableMinutes: number;
  maxRealisticMinutes: number;
  plannedMinutes: number;
}

export default function PlannerPage() {
  const { user } = useAuth();
  const { success, error: showError } = useToast();
  const tz = user?.timezone || 'UTC';
  const timeFmt = user?.preferences?.timeFormat || '24H';

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [overview, setOverview] = useState<PlanningOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState(false);
  const [selectedTiers, setSelectedTiers] = useState<
    Record<string, 'MUST_DO' | 'SHOULD_DO' | 'COULD_DO'>
  >({});
  const [rescheduleDates, setRescheduleDates] = useState<Record<string, string>>({});
  const [splitOpenId, setSplitOpenId] = useState<string | null>(null);
  const [splitInputs, setSplitInputs] = useState<Record<string, string>>({});
  const [suggestion, setSuggestion] = useState<SuggestedSchedule | null>(null);
  const [reflection, setReflection] = useState('');
  const [achievements, setAchievements] = useState('');
  const [challenges, setChallenges] = useState('');
  const [energyLevel, setEnergyLevel] = useState(4);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<PlanningOverview>('/planning/today');
      setOverview(res);
      if (res.existingReview) {
        setReflection(res.existingReview.reflection ?? '');
        setAchievements(res.existingReview.achievements ?? '');
        setChallenges(res.existingReview.challenges ?? '');
        if (typeof res.existingReview.energyLevel === 'number') {
          setEnergyLevel(res.existingReview.energyLevel);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load planning overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleUnfinishedAction = async (
    taskId: string,
    action: 'CARRY_TO_TOMORROW' | 'RESCHEDULE_DATE' | 'MOVE_TO_BACKLOG' | 'CANCEL' | 'SPLIT',
  ) => {
    if (!overview) return;
    setMutating(true);
    try {
      const payload: {
        taskId: string;
        action: typeof action;
        newDueAt?: string;
        subtaskTitles?: string[];
      } = { taskId, action };

      if (action === 'RESCHEDULE_DATE') {
        const targetDate = rescheduleDates[taskId] || overview.tomorrowLocal;
        payload.newDueAt = localDateTimeToUtcIso(targetDate, '17:00', tz);
      }

      if (action === 'SPLIT') {
        const raw = splitInputs[taskId] ?? '';
        const parts = raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (parts.length < 2) {
          showError('Enter at least 2 comma-separated subtask titles');
          setMutating(false);
          return;
        }
        payload.subtaskTitles = parts;
      }

      await apiFetch('/planning/unfinished', {
        method: 'POST',
        body: JSON.stringify({ items: [payload] }),
      });
      setSplitOpenId(null);
      success('Task updated');
      await loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update task';
      setError(msg);
      showError(msg);
    } finally {
      setMutating(false);
    }
  };

  const handleGenerateSuggestions = async () => {
    if (!overview) return;
    const candidates = Object.entries(selectedTiers).map(([taskId, planningTier]) => ({
      taskId,
      planningTier,
    }));
    if (candidates.length === 0) {
      showError('Select at least one task for tomorrow');
      return;
    }
    setMutating(true);
    setError('');
    try {
      const res = await apiFetch<SuggestedSchedule>('/planning/suggest', {
        method: 'POST',
        body: JSON.stringify({
          targetDate: overview.tomorrowLocal,
          candidates,
        }),
      });
      setSuggestion(res);
      setStep(4);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate schedule';
      setError(msg);
      showError(msg);
    } finally {
      setMutating(false);
    }
  };

  const handleUpdateBlockDuration = (taskId: string, minutes: number) => {
    if (!suggestion) return;
    const safeMinutes = Math.max(10, Math.min(480, minutes));
    setSuggestion((prev) => {
      if (!prev) return prev;
      const updatedBlocks = prev.suggestedBlocks.map((b) => {
        if (b.taskId !== taskId) return b;
        const startMs = new Date(b.startAt).getTime();
        return {
          ...b,
          estimatedMinutes: safeMinutes,
          endAt: new Date(startMs + safeMinutes * 60_000).toISOString(),
        };
      });
      return {
        ...prev,
        suggestedBlocks: updatedBlocks,
        plannedMinutes: updatedBlocks.reduce((sum, b) => sum + b.estimatedMinutes, 0),
      };
    });
  };

  const handleUpdateBlockReminder = (taskId: string, remindMinutesBefore: number) => {
    setSuggestion((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        suggestedBlocks: prev.suggestedBlocks.map((b) =>
          b.taskId === taskId ? { ...b, remindMinutesBefore } : b,
        ),
      };
    });
  };

  const handleRemoveBlock = (taskId: string) => {
    setSuggestion((prev) => {
      if (!prev) return prev;
      const updatedBlocks = prev.suggestedBlocks.filter((b) => b.taskId !== taskId);
      return {
        ...prev,
        suggestedBlocks: updatedBlocks,
        plannedMinutes: updatedBlocks.reduce((sum, b) => sum + b.estimatedMinutes, 0),
      };
    });
  };

  const scheduleConflicts = useMemo(() => {
    if (!suggestion || !overview?.tomorrowSchedules?.length) return [] as string[];
    const conflicts: string[] = [];
    for (const block of suggestion.suggestedBlocks) {
      const bStart = new Date(block.startAt).getTime();
      const bEnd = new Date(block.endAt).getTime();
      for (const existing of overview.tomorrowSchedules) {
        const eStart = new Date(existing.startAt).getTime();
        const eEnd = new Date(existing.endAt).getTime();
        if (bStart < eEnd && bEnd > eStart) {
          const name = existing.task?.title || existing.event?.title || existing.scheduleType;
          conflicts.push(`"${block.title}" overlaps with "${name}"`);
        }
      }
    }
    return conflicts;
  }, [suggestion, overview]);

  const handleConfirmPlan = async () => {
    if (!overview || !suggestion) return;
    setMutating(true);
    setError('');
    try {
      await apiFetch('/planning/confirm', {
        method: 'POST',
        body: JSON.stringify({
          reviewDate: overview.todayLocal,
          targetDate: overview.tomorrowLocal,
          reflection,
          achievements,
          challenges,
          energyLevel,
          blocks: suggestion.suggestedBlocks.map((b) => {
            const remindAt =
              b.remindMinutesBefore && b.remindMinutesBefore > 0
                ? new Date(new Date(b.startAt).getTime() - b.remindMinutesBefore * 60_000).toISOString()
                : undefined;
            return {
              taskId: b.taskId,
              startAt: b.startAt,
              endAt: b.endAt,
              planningTier: selectedTiers[b.taskId] ?? 'SHOULD_DO',
              ...(remindAt ? { remindAt } : {}),
            };
          }),
        }),
      });
      const msg = `Tomorrow (${overview.tomorrowLocal}) confirmed and saved!`;
      setSavedMsg(msg);
      success(msg);
      setStep(5);
      await loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to confirm tomorrow plan';
      setError(msg);
      showError(msg);
    } finally {
      setMutating(false);
    }
  };

  const unfinishedAndOverdue = overview
    ? [...overview.unfinishedToday, ...overview.overdueTasks]
    : [];

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Daily Planning Assistant"
          description="5-stage evening routine (9:00 PM) — review today, handle unfinished tasks, and build a realistic tomorrow."
          actions={
            <div className="flex flex-wrap gap-1 text-xs font-medium">
              {[1, 2, 3, 4, 5].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStep(s as 1 | 2 | 3 | 4 | 5)}
                  className={`rounded-lg px-3 py-1.5 transition-colors ${
                    step === s
                      ? 'bg-df-primary text-white'
                      : 'border border-df-border bg-df-card text-df-muted hover:bg-df-hover'
                  }`}
                >
                  Stage {s}
                </button>
              ))}
            </div>
          }
        />

        {error && <ErrorState message={error} onRetry={loadOverview} />}

        {savedMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-df-primary/40 bg-df-primary/10 p-4 text-sm text-df-primary">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{savedMsg}</span>
          </div>
        )}

        {loading && !overview && <LoadingSkeleton rows={4} />}

        {overview && step === 1 && (
          <div className="space-y-5 rounded-xl border border-df-border bg-df-card p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="h-5 w-5 text-df-primary" aria-hidden="true" />
              <span>Stage 1 — Review Today ({overview.todayLocal})</span>
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-lg bg-df-bg p-4">
                <div className="text-xs text-df-muted">Task Completion</div>
                <div className="mt-1 text-2xl font-bold">{overview.metrics.taskCompletionRate}%</div>
                <div className="text-xs text-df-muted">
                  {overview.metrics.completedTasks} / {overview.metrics.totalEligibleTasks} eligible
                </div>
              </div>
              <div className="rounded-lg bg-df-bg p-4">
                <div className="text-xs text-df-muted">Time Completion</div>
                <div className="mt-1 text-2xl font-bold">{overview.metrics.timeCompletionRate}%</div>
              </div>
              <div className="rounded-lg bg-df-bg p-4">
                <div className="text-xs text-df-muted">Focus Duration</div>
                <div className="mt-1 text-2xl font-bold">{overview.metrics.actualFocusMinutes}m</div>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold">
                Completed Today ({overview.completedToday?.length ?? 0})
              </h3>
              {overview.completedToday && overview.completedToday.length > 0 ? (
                <ul className="space-y-1.5">
                  {overview.completedToday.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center justify-between rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                    >
                      <span className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-df-primary" aria-hidden="true" />
                        <span>{t.title}</span>
                      </span>
                      <span className="text-xs text-df-muted">
                        {t.estimatedMinutes ?? 30}m · {t.priority}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-df-muted">No tasks completed yet today.</p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <textarea
                rows={2}
                placeholder="Today's key achievements..."
                value={achievements}
                onChange={(e) => setAchievements(e.target.value)}
                className="rounded-lg border border-df-border bg-df-bg p-3 text-sm"
              />
              <textarea
                rows={2}
                placeholder="Challenges or blockers..."
                value={challenges}
                onChange={(e) => setChallenges(e.target.value)}
                className="rounded-lg border border-df-border bg-df-bg p-3 text-sm"
              />
            </div>
            <div className="flex items-center gap-4">
              <label htmlFor="energy-range" className="text-xs font-medium text-df-muted">
                Energy Level (1–5):
              </label>
              <input
                id="energy-range"
                type="range"
                min={1}
                max={5}
                value={energyLevel}
                onChange={(e) => setEnergyLevel(Number(e.target.value))}
              />
              <span className="text-sm font-semibold">{energyLevel}/5</span>
            </div>
            <Button type="button" onClick={() => setStep(2)}>
              Next: Review Unfinished Tasks
            </Button>
          </div>
        )}

        {overview && step === 2 && (
          <div className="space-y-4 rounded-xl border border-df-border bg-df-card p-6">
            <h2 className="text-lg font-semibold">Stage 2 — Handle Unfinished & Overdue Tasks</h2>
            {unfinishedAndOverdue.length === 0 ? (
              <p className="text-sm text-df-muted">No unfinished or overdue tasks. Great job!</p>
            ) : (
              <div className="space-y-2.5">
                {unfinishedAndOverdue.map((t) => (
                  <div
                    key={t.id}
                    className="space-y-2 rounded-lg border border-df-border bg-df-bg p-3"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <span className="text-sm font-medium">{t.title}</span>
                        <span className="ml-2 text-xs text-df-muted">
                          ({t.estimatedMinutes ?? 30}m · {t.priority})
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => handleUnfinishedAction(t.id, 'CARRY_TO_TOMORROW')}
                          className="rounded bg-df-primary/15 px-2.5 py-1 font-medium text-df-primary hover:bg-df-primary/25"
                        >
                          Carry to Tomorrow
                        </button>
                        <div className="flex items-center gap-1">
                          <input
                            type="date"
                            aria-label={`Reschedule date for ${t.title}`}
                            value={rescheduleDates[t.id] ?? overview.tomorrowLocal}
                            onChange={(e) =>
                              setRescheduleDates((prev) => ({ ...prev, [t.id]: e.target.value }))
                            }
                            className="rounded border border-df-border bg-df-card px-1.5 py-0.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={mutating}
                            onClick={() => handleUnfinishedAction(t.id, 'RESCHEDULE_DATE')}
                            className="rounded bg-df-card px-2 py-1 font-medium text-df-text border border-df-border hover:bg-df-hover"
                          >
                            Reschedule
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() =>
                            setSplitOpenId((prev) => (prev === t.id ? null : t.id))
                          }
                          className="inline-flex items-center gap-1 rounded border border-df-border bg-df-card px-2.5 py-1 text-df-text hover:bg-df-hover"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          <span>Split</span>
                        </button>
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => handleUnfinishedAction(t.id, 'MOVE_TO_BACKLOG')}
                          className="rounded bg-df-secondary/15 px-2.5 py-1 text-df-secondary"
                        >
                          Backlog
                        </button>
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => handleUnfinishedAction(t.id, 'CANCEL')}
                          className="rounded bg-df-error/15 px-2.5 py-1 text-df-error"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>

                    {splitOpenId === t.id && (
                      <div className="flex flex-col gap-2 border-t border-df-border pt-2 sm:flex-row">
                        <input
                          type="text"
                          placeholder="Subtask 1, Subtask 2, ..."
                          value={splitInputs[t.id] ?? ''}
                          onChange={(e) =>
                            setSplitInputs((prev) => ({ ...prev, [t.id]: e.target.value }))
                          }
                          className="flex-1 rounded border border-df-border bg-df-card px-2.5 py-1 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={mutating}
                          onClick={() => handleUnfinishedAction(t.id, 'SPLIT')}
                        >
                          Confirm Split
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <Button type="button" onClick={() => setStep(3)}>
              Next: Classify Tomorrow&apos;s Tasks
            </Button>
          </div>
        )}

        {overview && step === 3 && (
          <div className="space-y-5 rounded-xl border border-df-border bg-df-card p-6">
            <h2 className="text-lg font-semibold">
              Stage 3 — Plan Tomorrow ({overview.tomorrowLocal})
            </h2>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-df-border bg-df-bg p-3.5">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-df-muted">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tomorrow&apos;s Commitments ({overview.tomorrowSchedules?.length ?? 0})</span>
                </h3>
                {overview.tomorrowSchedules && overview.tomorrowSchedules.length > 0 ? (
                  <ul className="space-y-1.5 text-xs">
                    {overview.tomorrowSchedules.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">
                          {s.task?.title || s.event?.title || s.scheduleType}
                        </span>
                        <span className="shrink-0 text-df-muted">
                          {formatTimeInZone(s.startAt, tz, timeFmt)} –{' '}
                          {formatTimeInZone(s.endAt, tz, timeFmt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-df-muted">No commitments scheduled yet for tomorrow.</p>
                )}
              </div>

              <div className="rounded-lg border border-df-border bg-df-bg p-3.5">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-df-muted">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Upcoming Deadlines (7 Days)</span>
                </h3>
                {overview.upcomingDeadlines && overview.upcomingDeadlines.length > 0 ? (
                  <ul className="space-y-1.5 text-xs">
                    {overview.upcomingDeadlines.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{d.title}</span>
                        <span className="shrink-0 text-df-muted">
                          {formatDateInZone(d.dueAt, tz)} · {d.priority}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-df-muted">No upcoming deadlines in the next 7 days.</p>
                )}
              </div>
            </div>

            <p className="text-xs text-df-muted">
              Select tasks and classify as Must Do, Should Do, or Could Do.
            </p>
            <div className="space-y-2">
              {overview.backlogTasks.map((t) => {
                const tier = selectedTiers[t.id];
                return (
                  <div
                    key={t.id}
                    className="flex flex-col gap-2 rounded-lg border border-df-border bg-df-bg p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <span className="text-sm font-medium">{t.title}</span>
                      <span className="ml-2 text-xs text-df-muted">
                        ({t.estimatedMinutes ?? 30}m · {t.priority})
                      </span>
                    </div>
                    <div className="flex gap-1.5 text-xs">
                      {(['MUST_DO', 'SHOULD_DO', 'COULD_DO'] as const).map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() =>
                            setSelectedTiers((prev) => {
                              const copy = { ...prev };
                              if (copy[t.id] === option) delete copy[t.id];
                              else copy[t.id] = option;
                              return copy;
                            })
                          }
                          className={`rounded px-2.5 py-1 font-medium ${
                            tier === option
                              ? 'bg-df-primary text-white'
                              : 'border border-df-border text-df-muted'
                          }`}
                        >
                          {option.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <Button type="button" disabled={mutating} onClick={handleGenerateSuggestions}>
              Stage 4: Generate Realistic Schedule
            </Button>
          </div>
        )}

        {step >= 4 && suggestion && (
          <div className="space-y-4 rounded-xl border border-df-border bg-df-card p-6">
            <h2 className="text-lg font-semibold">
              Stage 4 & 5 — Suggested Schedule ({suggestion.plannedMinutes}m /{' '}
              {suggestion.maxRealisticMinutes}m realistic cap)
            </h2>
            <p className="text-xs text-df-muted">
              Available window: {suggestion.availableMinutes}m ({tz}). Capped at 85% with automatic
              break buffers.
            </p>

            {scheduleConflicts.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-df-error/40 bg-df-error/10 p-3 text-xs text-df-error"
              >
                Schedule conflicts detected: {scheduleConflicts.join('; ')}
              </div>
            )}

            <div className="space-y-2">
              {suggestion.suggestedBlocks.map((b) => (
                <div
                  key={b.taskId}
                  className="flex flex-col gap-2 rounded-lg border border-df-border bg-df-bg p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <span className="font-medium">{b.title}</span>
                    <div className="text-xs text-df-muted">
                      {formatTimeInZone(b.startAt, tz, timeFmt)} –{' '}
                      {formatTimeInZone(b.endAt, tz, timeFmt)} ({b.estimatedMinutes}m)
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <label className="flex items-center gap-1 text-df-muted">
                      <span>Duration (m):</span>
                      <input
                        type="number"
                        min={10}
                        max={480}
                        step={5}
                        aria-label={`Duration for ${b.title}`}
                        value={b.estimatedMinutes}
                        onChange={(e) =>
                          handleUpdateBlockDuration(b.taskId, Number(e.target.value))
                        }
                        className="w-16 rounded border border-df-border bg-df-card px-2 py-1 text-xs text-df-text"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-df-muted">
                      <span>Remind:</span>
                      <select
                        aria-label={`Reminder for ${b.title}`}
                        value={b.remindMinutesBefore ?? 0}
                        onChange={(e) =>
                          handleUpdateBlockReminder(b.taskId, Number(e.target.value))
                        }
                        className="rounded border border-df-border bg-df-card px-2 py-1 text-xs text-df-text"
                      >
                        <option value={0}>None</option>
                        <option value={10}>10m before</option>
                        <option value={15}>15m before</option>
                        <option value={30}>30m before</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      aria-label={`Remove ${b.title}`}
                      onClick={() => handleRemoveBlock(b.taskId)}
                      className="rounded p-1.5 text-df-muted hover:bg-df-error/10 hover:text-df-error"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {suggestion.overflowTasks.length > 0 && (
              <div className="rounded-lg border border-df-warning/40 bg-df-warning/10 p-3 text-xs text-df-warning">
                Overflow (not forced into schedule to avoid overload):{' '}
                {suggestion.overflowTasks.map((o) => o.title).join(', ')}
              </div>
            )}

            <textarea
              rows={2}
              placeholder="Evening reflection note..."
              value={reflection}
              onChange={(e) => setReflection(e.target.value)}
              className="w-full rounded-lg border border-df-border bg-df-bg p-3 text-sm"
            />
            {step === 4 && (
              <Button type="button" disabled={mutating} onClick={handleConfirmPlan}>
                Confirm & Save Tomorrow&apos;s Plan
              </Button>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
