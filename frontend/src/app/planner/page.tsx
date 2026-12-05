'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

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
  unfinishedToday: Array<{ id: string; title: string; priority: string; estimatedMinutes: number | null }>;
  overdueTasks: Array<{ id: string; title: string; priority: string; estimatedMinutes: number | null }>;
  backlogTasks: Array<{ id: string; title: string; priority: string; estimatedMinutes: number | null }>;
}

interface SuggestedSchedule {
  suggestedBlocks: Array<{
    taskId: string;
    title: string;
    startAt: string;
    endAt: string;
    estimatedMinutes: number;
  }>;
  overflowTasks: Array<{ taskId: string; title: string }>;
  availableMinutes: number;
  maxRealisticMinutes: number;
  plannedMinutes: number;
}

export default function PlannerPage() {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [overview, setOverview] = useState<PlanningOverview | null>(null);
  const [selectedTiers, setSelectedTiers] = useState<Record<string, 'MUST_DO' | 'SHOULD_DO' | 'COULD_DO'>>({});
  const [suggestion, setSuggestion] = useState<SuggestedSchedule | null>(null);
  const [reflection, setReflection] = useState('');
  const [achievements, setAchievements] = useState('');
  const [challenges, setChallenges] = useState('');
  const [energyLevel, setEnergyLevel] = useState(4);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiFetch<PlanningOverview>('/planning/today');
      setOverview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load planning overview');
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleUnfinishedAction = async (
    taskId: string,
    action: 'CARRY_TO_TOMORROW' | 'MOVE_TO_BACKLOG' | 'CANCEL',
  ) => {
    await apiFetch('/planning/unfinished', {
      method: 'POST',
      body: JSON.stringify({ items: [{ taskId, action }] }),
    });
    await loadOverview();
  };

  const handleGenerateSuggestions = async () => {
    if (!overview) return;
    const candidates = Object.entries(selectedTiers).map(([taskId, planningTier]) => ({
      taskId,
      planningTier,
    }));
    const res = await apiFetch<SuggestedSchedule>('/planning/suggest', {
      method: 'POST',
      body: JSON.stringify({
        targetDate: overview.tomorrowLocal,
        candidates,
      }),
    });
    setSuggestion(res);
    setStep(4);
  };

  const handleConfirmPlan = async () => {
    if (!overview || !suggestion) return;
    await apiFetch('/planning/confirm', {
      method: 'POST',
      body: JSON.stringify({
        reviewDate: overview.todayLocal,
        targetDate: overview.tomorrowLocal,
        reflection,
        achievements,
        challenges,
        energyLevel,
        blocks: suggestion.suggestedBlocks.map((b) => ({
          taskId: b.taskId,
          startAt: b.startAt,
          endAt: b.endAt,
          planningTier: selectedTiers[b.taskId] ?? 'SHOULD_DO',
        })),
      }),
    });
    setSavedMsg(`Tomorrow (${overview.tomorrowLocal}) confirmed and saved!`);
    setStep(5);
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              <Sparkles className="h-6 w-6 text-df-primary" />
              Daily Planning Assistant
            </h1>
            <p className="text-sm text-df-muted">
              5-stage evening routine (9:00 PM) — review today, handle unfinished tasks, and build a realistic tomorrow.
            </p>
          </div>
          <div className="flex gap-1 text-xs font-medium">
            {[1, 2, 3, 4, 5].map((s) => (
              <button
                key={s}
                onClick={() => setStep(s as 1 | 2 | 3 | 4 | 5)}
                className={`rounded-lg px-3 py-1.5 ${
                  step === s ? 'bg-df-primary text-white' : 'border border-df-border bg-df-card text-df-muted'
                }`}
              >
                Stage {s}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-df-error/40 bg-df-error/10 p-3 text-sm text-df-error">
            {error}
          </div>
        )}

        {savedMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-df-primary/40 bg-df-primary/10 p-4 text-sm text-df-primary">
            <CheckCircle2 className="h-5 w-5" />
            <span>{savedMsg}</span>
          </div>
        )}

        {overview && step === 1 && (
          <div className="space-y-4 rounded-xl border border-df-border bg-df-card p-6">
            <h2 className="text-lg font-semibold">Stage 1 — Review Today ({overview.todayLocal})</h2>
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
              <label className="text-xs font-medium text-df-muted">Energy Level (1–5):</label>
              <input
                type="range"
                min={1}
                max={5}
                value={energyLevel}
                onChange={(e) => setEnergyLevel(Number(e.target.value))}
              />
              <span className="text-sm font-semibold">{energyLevel}/5</span>
            </div>
            <button
              onClick={() => setStep(2)}
              className="rounded-lg bg-df-primary px-5 py-2 text-sm font-medium text-white"
            >
              Next: Review Unfinished Tasks
            </button>
          </div>
        )}

        {overview && step === 2 && (
          <div className="space-y-4 rounded-xl border border-df-border bg-df-card p-6">
            <h2 className="text-lg font-semibold">Stage 2 — Handle Unfinished & Overdue Tasks</h2>
            {[...overview.unfinishedToday, ...overview.overdueTasks].length === 0 ? (
              <p className="text-sm text-df-muted">No unfinished or overdue tasks. Great job!</p>
            ) : (
              <div className="space-y-2">
                {[...overview.unfinishedToday, ...overview.overdueTasks].map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-col gap-2 rounded-lg border border-df-border bg-df-bg p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="text-sm font-medium">{t.title}</span>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <button
                        onClick={() => handleUnfinishedAction(t.id, 'CARRY_TO_TOMORROW')}
                        className="rounded bg-df-primary/15 px-2.5 py-1 text-df-primary"
                      >
                        Carry to Tomorrow
                      </button>
                      <button
                        onClick={() => handleUnfinishedAction(t.id, 'MOVE_TO_BACKLOG')}
                        className="rounded bg-df-secondary/15 px-2.5 py-1 text-df-secondary"
                      >
                        Backlog
                      </button>
                      <button
                        onClick={() => handleUnfinishedAction(t.id, 'CANCEL')}
                        className="rounded bg-df-error/15 px-2.5 py-1 text-df-error"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <button
              onClick={() => setStep(3)}
              className="rounded-lg bg-df-primary px-5 py-2 text-sm font-medium text-white"
            >
              Next: Classify Tomorrow&apos;s Tasks
            </button>
          </div>
        )}

        {overview && step === 3 && (
          <div className="space-y-4 rounded-xl border border-df-border bg-df-card p-6">
            <h2 className="text-lg font-semibold">
              Stage 3 — Plan Tomorrow ({overview.tomorrowLocal})
            </h2>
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
            <button
              onClick={handleGenerateSuggestions}
              className="rounded-lg bg-df-primary px-5 py-2 text-sm font-medium text-white"
            >
              Stage 4: Generate Realistic Schedule
            </button>
          </div>
        )}

        {step >= 4 && suggestion && (
          <div className="space-y-4 rounded-xl border border-df-border bg-df-card p-6">
            <h2 className="text-lg font-semibold">
              Stage 4 & 5 — Suggested Schedule ({suggestion.plannedMinutes}m / {suggestion.maxRealisticMinutes}m realistic cap)
            </h2>
            <p className="text-xs text-df-muted">
              Available window: {suggestion.availableMinutes}m. Capped at 85% with automatic break buffers.
            </p>
            <div className="space-y-2">
              {suggestion.suggestedBlocks.map((b) => (
                <div
                  key={b.taskId}
                  className="flex items-center justify-between rounded-lg border border-df-border bg-df-bg p-3 text-sm"
                >
                  <span className="font-medium">{b.title}</span>
                  <span className="text-xs text-df-muted">
                    {new Date(b.startAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} –{' '}
                    {new Date(b.endAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (
                    {b.estimatedMinutes}m)
                  </span>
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
              <button
                onClick={handleConfirmPlan}
                className="rounded-lg bg-df-primary px-5 py-2.5 text-sm font-semibold text-white"
              >
                Confirm & Save Tomorrow&apos;s Plan
              </button>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
