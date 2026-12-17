'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Check, Plus, Sparkles, Target, Trash2, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/api';

interface Milestone {
  id: string;
  title: string;
  status: 'PENDING' | 'COMPLETED';
  targetDate: string | null;
}

interface RelatedTask {
  id: string;
  title?: string;
  status: string;
  priority?: string;
  dueAt?: string | null;
}

interface GoalItem {
  id: string;
  title: string;
  description: string | null;
  goalType: string;
  workflowSpace?: string;
  targetDate: string | null;
  progressPercentage: number;
  milestones: Milestone[];
  tasks?: RelatedTask[];
}

interface GoalRecommendation {
  id: string;
  dedupeKey: string;
  kind: 'GOAL_MILESTONES' | 'GOAL_TASKS' | 'GOAL_ADJUSTMENT';
  title: string;
  message: string;
  explanation: string;
  editablePayload: {
    goalId: string;
    goalTitle?: string;
    milestones?: Array<{ title: string; targetDate: string }>;
    tasks?: Array<{
      title: string;
      priority: string;
      estimatedMinutes: number;
      dueDate: string;
    }>;
    targetDate?: string;
  };
}

interface WeeklyGoalSummary {
  periodStart: string;
  periodEnd: string;
  goalsSummary: {
    activeCount: number;
    completedMilestones7d: number;
    completedGoalTasks7d: number;
    averageProgressPercentage: number;
  };
  narrative: string;
}

export default function GoalsPage() {
  const { success, error: showError } = useToast();
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [recommendations, setRecommendations] = useState<GoalRecommendation[]>([]);
  const [weeklySummary, setWeeklySummary] = useState<WeeklyGoalSummary | null>(null);
  const [draftEdits, setDraftEdits] = useState<
    Record<string, GoalRecommendation['editablePayload']>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [goalType, setGoalType] = useState('SHORT_TERM');
  const [workflowSpace, setWorkflowSpace] = useState<'PERSONAL' | 'PROFESSIONAL'>('PERSONAL');
  const [targetDate, setTargetDate] = useState('');
  const [milestoneInputs, setMilestoneInputs] = useState<Record<string, string>>({});
  const [milestoneDates, setMilestoneDates] = useState<Record<string, string>>({});
  const [taskInputs, setTaskInputs] = useState<Record<string, string>>({});

  const loadGoals = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await Promise.resolve(
        apiFetch<{
          goals: GoalItem[];
          recommendations?: GoalRecommendation[];
          weeklySummary?: WeeklyGoalSummary;
        }>('/goals/intelligence'),
      );
      if (res && Array.isArray(res.goals)) {
        setGoals(res.goals);
        setRecommendations(res.recommendations ?? []);
        setWeeklySummary(res.weeklySummary ?? null);
        const drafts: Record<string, GoalRecommendation['editablePayload']> = {};
        for (const rec of res.recommendations ?? []) {
          drafts[rec.dedupeKey] = JSON.parse(JSON.stringify(rec.editablePayload));
        }
        setDraftEdits(drafts);
      }
    } catch {
      try {
        const list = await apiFetch<GoalItem[]>('/goals');
        setGoals(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load goals');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGoals();
  }, [loadGoals]);

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await apiFetch('/goals', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          goalType,
          workflowSpace,
          targetDate: targetDate || undefined,
        }),
      });
      setTitle('');
      setTargetDate('');
      success('Goal created.');
      await loadGoals();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create goal');
    }
  };

  const handleAddMilestone = async (goalId: string) => {
    const mTitle = milestoneInputs[goalId]?.trim();
    if (!mTitle) return;
    try {
      await apiFetch(`/goals/${goalId}/milestones`, {
        method: 'POST',
        body: JSON.stringify({
          title: mTitle,
          targetDate: milestoneDates[goalId] || undefined,
        }),
      });
      setMilestoneInputs((prev) => ({ ...prev, [goalId]: '' }));
      setMilestoneDates((prev) => ({ ...prev, [goalId]: '' }));
      success('Milestone added.');
      await loadGoals();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to add milestone');
    }
  };

  const handleAddRelatedTask = async (goal: GoalItem) => {
    const taskTitle = taskInputs[goal.id]?.trim();
    if (!taskTitle) return;
    try {
      await apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: taskTitle,
          goalId: goal.id,
          workflowSpace: goal.workflowSpace === 'PROFESSIONAL' ? 'PROFESSIONAL' : 'PERSONAL',
          estimatedMinutes: 30,
        }),
      });
      setTaskInputs((prev) => ({ ...prev, [goal.id]: '' }));
      success('Related task created.');
      await loadGoals();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to add related task');
    }
  };

  const handleToggleMilestone = async (m: Milestone) => {
    try {
      await apiFetch(`/milestones/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: m.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED',
        }),
      });
      await loadGoals();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not update milestone');
    }
  };

  const handleDeleteGoal = async (id: string) => {
    if (!confirm('Delete this goal?')) return;
    try {
      await apiFetch(`/goals/${id}`, { method: 'DELETE' });
      success('Goal deleted.');
      await loadGoals();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not delete goal');
    }
  };

  const handleApplyRecommendation = async (rec: GoalRecommendation) => {
    const draft = draftEdits[rec.dedupeKey] ?? rec.editablePayload;
    setBusyKey(rec.dedupeKey);
    try {
      await apiFetch('/goals/intelligence/apply', {
        method: 'POST',
        body: JSON.stringify({
          dedupeKey: rec.dedupeKey,
          kind: rec.kind,
          goalId: draft.goalId,
          ...(draft.milestones ? { milestones: draft.milestones } : {}),
          ...(draft.tasks
            ? {
                tasks: draft.tasks.map((t) => ({
                  title: t.title,
                  priority: t.priority,
                  estimatedMinutes: Number(t.estimatedMinutes) || 30,
                  ...(t.dueDate ? { dueAt: `${t.dueDate}T17:00:00.000Z` } : {}),
                })),
              }
            : {}),
          ...(draft.targetDate ? { targetDate: draft.targetDate } : {}),
        }),
      });
      success('Goal recommendation applied.');
      await loadGoals();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not apply recommendation');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectRecommendation = async (rec: GoalRecommendation) => {
    setBusyKey(rec.dedupeKey);
    try {
      await apiFetch('/goals/intelligence/reject', {
        method: 'POST',
        body: JSON.stringify({ dedupeKey: rec.dedupeKey }),
      });
      success('Goal recommendation dismissed.');
      await loadGoals();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not reject recommendation');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Goals, Milestones & Planning Intelligence"
          description="Break short-term, medium-term, and long-term ambitions into editable milestones and connected tasks."
        />

        {error && <ErrorState message={error} onRetry={loadGoals} />}

        {/* Weekly Summary */}
        {weeklySummary && (
          <section
            aria-label="Weekly Goal Summary"
            className="rounded-xl border border-df-primary/30 bg-df-card p-4 shadow-df-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <BarChart3 className="h-4 w-4 text-df-primary" aria-hidden="true" />
                <span>
                  Weekly Progress Summary ({weeklySummary.periodStart} to {weeklySummary.periodEnd})
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-xs font-medium">
                <span>Active goals: {weeklySummary.goalsSummary.activeCount}</span>
                <span>Avg progress: {weeklySummary.goalsSummary.averageProgressPercentage}%</span>
                <span>Milestones completed (7d): {weeklySummary.goalsSummary.completedMilestones7d}</span>
              </div>
            </div>
            <p className="mt-1.5 text-xs text-df-muted">{weeklySummary.narrative}</p>
          </section>
        )}

        {/* Create Goal Form */}
        <form
          onSubmit={handleCreateGoal}
          className="grid gap-3 rounded-xl border border-df-border bg-df-card p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Goal title..."
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm sm:col-span-2"
          />
          <select
            aria-label="Goal horizon"
            value={goalType}
            onChange={(e) => setGoalType(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          >
            <option value="SHORT_TERM">Short-term</option>
            <option value="MEDIUM_TERM">Medium-term</option>
            <option value="LONG_TERM">Long-term</option>
          </select>
          <select
            aria-label="Goal workflow scope"
            value={workflowSpace}
            onChange={(e) =>
              setWorkflowSpace(e.target.value as 'PERSONAL' | 'PROFESSIONAL')
            }
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          >
            <option value="PERSONAL">Personal Goal</option>
            <option value="PROFESSIONAL">Work / Academic / Business</option>
          </select>
          <div className="flex gap-2">
            <input
              type="date"
              aria-label="Goal target date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-df-border bg-df-bg px-2 py-2 text-sm"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-df-primary px-4 py-2 text-sm font-medium text-white"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        </form>

        {/* Editable / Rejectable Goal AI Breakdown & Adjustments */}
        {recommendations.length > 0 && (
          <section
            aria-label="Goal Intelligence Recommendations"
            className="space-y-3 rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
          >
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Sparkles className="h-4 w-4 text-df-primary" aria-hidden="true" />
              <span>Goal Milestone &amp; Task Recommendations (Editable)</span>
            </h2>
            <div className="grid gap-4 lg:grid-cols-2">
              {recommendations.map((rec) => {
                const draft = draftEdits[rec.dedupeKey] ?? rec.editablePayload;
                const isBusy = busyKey === rec.dedupeKey;
                return (
                  <div
                    key={rec.dedupeKey}
                    className="space-y-3 rounded-xl border border-df-border bg-df-bg p-4 text-xs"
                  >
                    <div>
                      <div className="text-sm font-semibold text-df-text">{rec.title}</div>
                      <p className="mt-0.5 text-df-text/90">{rec.message}</p>
                      <p className="mt-1 text-[11px] text-df-muted">
                        <strong>Why:</strong> {rec.explanation}
                      </p>
                    </div>

                    {rec.kind === 'GOAL_MILESTONES' && draft.milestones && (
                      <div className="space-y-1.5 border-t border-df-border pt-2">
                        {draft.milestones.map((ms, idx) => (
                          <div key={idx} className="flex gap-1.5">
                            <input
                              type="text"
                              aria-label={`Milestone ${idx + 1} title`}
                              value={ms.title}
                              onChange={(e) => {
                                const next = [...(draft.milestones ?? [])];
                                next[idx] = { ...next[idx], title: e.target.value };
                                setDraftEdits((prev) => ({
                                  ...prev,
                                  [rec.dedupeKey]: { ...draft, milestones: next },
                                }));
                              }}
                              className="flex-1 rounded border border-df-border bg-df-card px-2 py-1 text-xs"
                            />
                            <input
                              type="date"
                              aria-label={`Milestone ${idx + 1} target date`}
                              value={ms.targetDate}
                              onChange={(e) => {
                                const next = [...(draft.milestones ?? [])];
                                next[idx] = { ...next[idx], targetDate: e.target.value };
                                setDraftEdits((prev) => ({
                                  ...prev,
                                  [rec.dedupeKey]: { ...draft, milestones: next },
                                }));
                              }}
                              className="rounded border border-df-border bg-df-card px-2 py-1 text-xs"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    {rec.kind === 'GOAL_TASKS' && draft.tasks && (
                      <div className="space-y-1.5 border-t border-df-border pt-2">
                        {draft.tasks.map((t, idx) => (
                          <div key={idx} className="flex gap-1.5">
                            <input
                              type="text"
                              aria-label={`Recommended task ${idx + 1} title`}
                              value={t.title}
                              onChange={(e) => {
                                const next = [...(draft.tasks ?? [])];
                                next[idx] = { ...next[idx], title: e.target.value };
                                setDraftEdits((prev) => ({
                                  ...prev,
                                  [rec.dedupeKey]: { ...draft, tasks: next },
                                }));
                              }}
                              className="flex-1 rounded border border-df-border bg-df-card px-2 py-1 text-xs"
                            />
                            <input
                              type="number"
                              min={5}
                              max={240}
                              value={t.estimatedMinutes}
                              onChange={(e) => {
                                const next = [...(draft.tasks ?? [])];
                                next[idx] = {
                                  ...next[idx],
                                  estimatedMinutes: Number(e.target.value) || 30,
                                };
                                setDraftEdits((prev) => ({
                                  ...prev,
                                  [rec.dedupeKey]: { ...draft, tasks: next },
                                }));
                              }}
                              className="w-16 rounded border border-df-border bg-df-card px-2 py-1 text-xs"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    {rec.kind === 'GOAL_ADJUSTMENT' && (
                      <div className="flex items-center gap-2 border-t border-df-border pt-2">
                        <span className="text-df-muted">Suggested target date:</span>
                        <input
                          type="date"
                          value={draft.targetDate ?? ''}
                          onChange={(e) =>
                            setDraftEdits((prev) => ({
                              ...prev,
                              [rec.dedupeKey]: { ...draft, targetDate: e.target.value },
                            }))
                          }
                          className="rounded border border-df-border bg-df-card px-2 py-1 text-xs"
                        />
                      </div>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleRejectRecommendation(rec)}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reject</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={isBusy}
                        onClick={() => void handleApplyRecommendation(rec)}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Apply Suggestion</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Goal Cards */}
        {loading && goals.length === 0 ? (
          <LoadingSkeleton rows={2} />
        ) : goals.length === 0 ? (
          <EmptyState
            title="No goals created yet"
            description="Create a short-term or long-term goal above to break it into milestones and connected tasks."
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {goals.map((g) => (
              <div
                key={g.id}
                className="space-y-4 rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <Target className="h-4 w-4 text-df-primary" aria-hidden="true" />
                      <h3 className="font-semibold">{g.title}</h3>
                    </div>
                    <div className="mt-1 text-xs text-df-muted">
                      {g.goalType.replace('_', ' ')}
                      {g.workflowSpace === 'PROFESSIONAL' ? ' · Work / Study' : ' · Personal'}
                      {g.targetDate && ` · Target: ${g.targetDate.slice(0, 10)}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete goal ${g.title}`}
                    onClick={() => void handleDeleteGoal(g.id)}
                    className="text-df-muted hover:text-df-error"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs font-medium">
                    <span>Progress</span>
                    <span>{g.progressPercentage}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-df-bg">
                    <div
                      className="h-full bg-df-primary transition-all"
                      style={{ width: `${g.progressPercentage}%` }}
                    />
                  </div>
                </div>

                {/* Milestones */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-df-muted">
                    Milestones ({g.milestones.length})
                  </div>
                  {g.milestones.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void handleToggleMilestone(m)}
                      className="flex w-full items-center justify-between gap-2.5 rounded-lg border border-df-border bg-df-bg px-3 py-2 text-left text-sm"
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            m.status === 'COMPLETED'
                              ? 'border-df-primary bg-df-primary text-white'
                              : 'border-df-muted'
                          }`}
                        >
                          {m.status === 'COMPLETED' && <Check className="h-3 w-3" />}
                        </span>
                        <span
                          className={m.status === 'COMPLETED' ? 'line-through text-df-muted' : ''}
                        >
                          {m.title}
                        </span>
                      </span>
                      {m.targetDate && (
                        <span className="text-[11px] text-df-muted">
                          {m.targetDate.slice(0, 10)}
                        </span>
                      )}
                    </button>
                  ))}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={milestoneInputs[g.id] ?? ''}
                      onChange={(e) =>
                        setMilestoneInputs((prev) => ({ ...prev, [g.id]: e.target.value }))
                      }
                      placeholder="Add milestone..."
                      className="flex-1 rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-xs"
                    />
                    <input
                      type="date"
                      value={milestoneDates[g.id] ?? ''}
                      onChange={(e) =>
                        setMilestoneDates((prev) => ({ ...prev, [g.id]: e.target.value }))
                      }
                      className="rounded-lg border border-df-border bg-df-bg px-2 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddMilestone(g.id)}
                      className="rounded-lg bg-df-secondary px-3 py-1.5 text-xs font-medium text-white"
                    >
                      Add
                    </button>
                  </div>
                </div>

                {/* Related Tasks */}
                <div className="space-y-2 border-t border-df-border pt-3">
                  <div className="text-xs font-semibold text-df-muted">
                    Related Tasks ({g.tasks?.length ?? 0})
                  </div>
                  {(g.tasks ?? []).slice(0, 5).map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between rounded border border-df-border bg-df-bg px-2.5 py-1.5 text-xs"
                    >
                      <span
                        className={
                          t.status === 'COMPLETED' ? 'line-through text-df-muted' : 'text-df-text'
                        }
                      >
                        {t.title || 'Linked task'}
                      </span>
                      <span className="text-[11px] text-df-muted">{t.status}</span>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={taskInputs[g.id] ?? ''}
                      onChange={(e) =>
                        setTaskInputs((prev) => ({ ...prev, [g.id]: e.target.value }))
                      }
                      placeholder="Add related task for this goal..."
                      className="flex-1 rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddRelatedTask(g)}
                      className="rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-xs font-medium hover:bg-df-hover"
                    >
                      Link Task
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
