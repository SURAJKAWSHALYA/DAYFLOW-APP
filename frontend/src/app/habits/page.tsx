'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BarChart3,
  Check,
  Flame,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppShell } from '@/components/AppShell';
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  PageHeader,
  Select,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/api';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface HabitDayPoint {
  date: string;
  label: string;
  scheduled: boolean;
  status: string | null;
  value: number;
  targetValue: number;
  completionRatio: number;
}

interface HabitItem {
  id: string;
  name: string;
  description: string | null;
  frequency: 'DAILY' | 'WEEKLY' | 'CUSTOM';
  daysOfWeek: number[] | null;
  targetValue: number;
  unit: string | null;
  currentStreak: number;
  bestStreak: number;
  consistencyRate: number;
  todayStatus: string | null;
  todayValue?: number;
  intelligence?: {
    missedDates: string[];
    missedCount14d: number;
    scheduledCount14d: number;
    completedCount14d: number;
    consistency14d: number;
    todayValue: number;
    todayProgressPercentage: number;
    isScheduledToday: boolean;
    progressSeries: HabitDayPoint[];
  };
}

interface HabitRecommendation {
  id: string;
  dedupeKey: string;
  kind: 'HABIT_SUGGESTION' | 'HABIT_ADJUSTMENT' | 'INCONSISTENT_PROGRESS';
  title: string;
  message: string;
  explanation: string;
  editablePayload: {
    habitId?: string;
    name?: string;
    frequency?: 'DAILY' | 'WEEKLY' | 'CUSTOM';
    daysOfWeek?: number[];
    targetValue?: number;
    unit?: string;
    description?: string;
  };
}

interface WeeklySummary {
  periodStart: string;
  periodEnd: string;
  habitsSummary: {
    activeCount: number;
    completedCheckIns7d: number;
    scheduledCheckIns7d: number;
    consistencyPercentage7d: number;
    topStreakDays: number;
    missedHabitsCount: number;
  };
  narrative: string;
}

export default function HabitsPage() {
  const { success, error: showError } = useToast();
  const [habits, setHabits] = useState<HabitItem[]>([]);
  const [recommendations, setRecommendations] = useState<HabitRecommendation[]>([]);
  const [weeklySummary, setWeeklySummary] = useState<WeeklySummary | null>(null);
  const [draftEdits, setDraftEdits] = useState<
    Record<string, HabitRecommendation['editablePayload']>
  >({});
  const [progressInputs, setProgressInputs] = useState<Record<string, string>>({});
  const [selectedChartHabitId, setSelectedChartHabitId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Create form
  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState<'DAILY' | 'WEEKLY' | 'CUSTOM'>('DAILY');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 3, 5]);
  const [targetValue, setTargetValue] = useState('1');
  const [unit, setUnit] = useState('session');

  const loadIntelligence = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await Promise.resolve(
        apiFetch<{
          habits: HabitItem[];
          recommendations?: HabitRecommendation[];
          weeklySummary?: WeeklySummary;
        }>('/habits/intelligence'),
      );
      if (res && Array.isArray(res.habits)) {
        setHabits(res.habits);
        setRecommendations(res.recommendations ?? []);
        setWeeklySummary(res.weeklySummary ?? null);
        const initialDrafts: Record<string, HabitRecommendation['editablePayload']> = {};
        for (const rec of res.recommendations ?? []) {
          initialDrafts[rec.dedupeKey] = { ...rec.editablePayload };
        }
        setDraftEdits(initialDrafts);
        setSelectedChartHabitId((prev) => prev || (res.habits[0]?.id ?? ''));
      }
    } catch {
      // Fallback to basic /habits list if intelligence fails
      try {
        const list = await apiFetch<HabitItem[]>('/habits');
        setHabits(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load habits');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIntelligence();
  }, [loadIntelligence]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await apiFetch('/habits', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          frequency,
          ...(frequency === 'CUSTOM' ? { daysOfWeek } : {}),
          targetValue: Math.max(0.1, Number(targetValue) || 1),
          unit: unit.trim() || undefined,
        }),
      });
      setName('');
      success('Habit created.');
      await loadIntelligence();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create habit');
    }
  };

  const handleCheckIn = async (
    habit: HabitItem,
    opts?: { logDate?: string; status?: 'COMPLETED' | 'SKIPPED'; value?: number },
  ) => {
    try {
      await apiFetch(`/habits/${habit.id}/check-in`, {
        method: 'POST',
        body: JSON.stringify({
          ...(opts?.logDate ? { logDate: opts.logDate } : {}),
          ...(opts?.status ? { status: opts.status } : {}),
          ...(opts?.value !== undefined ? { value: opts.value } : {}),
        }),
      });
      success(
        opts?.status === 'SKIPPED'
          ? 'Day marked flexible skip — streak protected.'
          : 'Habit progress recorded.',
      );
      await loadIntelligence();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Check-in failed');
    }
  };

  const handleArchive = async (id: string) => {
    try {
      await apiFetch(`/habits/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: false }),
      });
      success('Habit archived.');
      await loadIntelligence();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not archive habit');
    }
  };

  const handleApplyRecommendation = async (rec: HabitRecommendation) => {
    const draft = draftEdits[rec.dedupeKey] ?? rec.editablePayload;
    setBusyKey(rec.dedupeKey);
    try {
      await apiFetch('/habits/intelligence/apply', {
        method: 'POST',
        body: JSON.stringify({
          dedupeKey: rec.dedupeKey,
          kind: rec.kind,
          habitId: draft.habitId,
          name: draft.name,
          description: draft.description,
          frequency: draft.frequency,
          daysOfWeek: draft.daysOfWeek,
          targetValue: draft.targetValue ? Number(draft.targetValue) : undefined,
          unit: draft.unit,
        }),
      });
      success('Recommendation applied with your settings.');
      await loadIntelligence();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not apply recommendation');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectRecommendation = async (rec: HabitRecommendation) => {
    setBusyKey(rec.dedupeKey);
    try {
      await apiFetch('/habits/intelligence/reject', {
        method: 'POST',
        body: JSON.stringify({ dedupeKey: rec.dedupeKey }),
      });
      success('Recommendation dismissed.');
      await loadIntelligence();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not dismiss recommendation');
    } finally {
      setBusyKey(null);
    }
  };

  const chartHabit =
    habits.find((h) => h.id === selectedChartHabitId) ?? habits[0] ?? null;

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Habits & Consistency Intelligence"
          description="Daily, weekly, and custom schedules with flexible targets, progress charts, and supportive adjustments."
        />

        {error && <ErrorState message={error} onRetry={loadIntelligence} />}

        {/* Weekly Summary Banner */}
        {weeklySummary && (
          <section
            aria-label="Weekly Habit Progress Summary"
            className="rounded-xl border border-df-primary/30 bg-df-card p-4 shadow-df-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-df-text">
                <BarChart3 className="h-4 w-4 text-df-primary" aria-hidden="true" />
                <span>
                  Weekly Habit Summary ({weeklySummary.periodStart} to {weeklySummary.periodEnd})
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-xs font-medium">
                <span>
                  Check-ins: {weeklySummary.habitsSummary.completedCheckIns7d}/
                  {weeklySummary.habitsSummary.scheduledCheckIns7d} (
                  {weeklySummary.habitsSummary.consistencyPercentage7d}%)
                </span>
                <span className="text-df-warning">
                  Top streak: {weeklySummary.habitsSummary.topStreakDays}d
                </span>
              </div>
            </div>
            <p className="mt-1.5 text-xs text-df-muted">{weeklySummary.narrative}</p>
          </section>
        )}

        {/* Create Habit Form */}
        <form
          onSubmit={handleCreate}
          className="space-y-3 rounded-xl border border-df-border bg-df-card p-4 shadow-df-sm"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <Input
                label="Habit Name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Study 25 mins, Morning walk, Read 15 pages"
              />
            </div>
            <Select
              label="Schedule"
              value={frequency}
              onChange={(e) =>
                setFrequency(e.target.value as 'DAILY' | 'WEEKLY' | 'CUSTOM')
              }
            >
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="CUSTOM">Custom Days</option>
            </Select>
            <Input
              label="Target Value"
              type="number"
              min={0.5}
              step={0.5}
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
            />
            <Input
              label="Unit"
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="minutes / pages / session"
            />
          </div>

          {frequency === 'CUSTOM' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-df-muted">Scheduled days:</span>
              {WEEKDAY_LABELS.map((label, idx) => {
                const active = daysOfWeek.includes(idx);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() =>
                      setDaysOfWeek((prev) =>
                        prev.includes(idx)
                          ? prev.length > 1
                            ? prev.filter((d) => d !== idx)
                            : prev
                          : [...prev, idx].sort((a, b) => a - b),
                      )
                    }
                    className={`rounded-md px-2.5 py-1 font-medium ${
                      active
                        ? 'bg-df-primary text-white'
                        : 'border border-df-border bg-df-bg text-df-muted'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex justify-end">
            <Button type="submit">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Habit</span>
            </Button>
          </div>
        </form>

        {/* Editable / Rejectable Habit AI Suggestions */}
        {recommendations.length > 0 && (
          <section
            aria-label="Habit AI Recommendations"
            className="space-y-3 rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
          >
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Sparkles className="h-4 w-4 text-df-primary" aria-hidden="true" />
              <span>Habit Intelligence Suggestions (Editable)</span>
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              {recommendations.map((rec) => {
                const draft = draftEdits[rec.dedupeKey] ?? rec.editablePayload;
                const isBusy = busyKey === rec.dedupeKey;
                return (
                  <div
                    key={rec.dedupeKey}
                    className="space-y-2.5 rounded-xl border border-df-border bg-df-bg p-4 text-xs"
                  >
                    <div className="font-semibold text-sm text-df-text">{rec.title}</div>
                    <p className="text-df-text/90">{rec.message}</p>
                    <p className="text-[11px] text-df-muted">
                      <strong>Why:</strong> {rec.explanation}
                    </p>

                    <div className="grid gap-2 border-t border-df-border pt-2 sm:grid-cols-3">
                      <input
                        type="text"
                        aria-label={`Edit recommendation name ${rec.dedupeKey}`}
                        value={draft.name ?? ''}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [rec.dedupeKey]: { ...draft, name: e.target.value },
                          }))
                        }
                        className="rounded border border-df-border bg-df-card px-2 py-1 text-xs sm:col-span-3"
                      />
                      <select
                        aria-label={`Edit recommendation frequency ${rec.dedupeKey}`}
                        value={draft.frequency ?? 'DAILY'}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [rec.dedupeKey]: {
                              ...draft,
                              frequency: e.target.value as 'DAILY' | 'WEEKLY' | 'CUSTOM',
                            },
                          }))
                        }
                        className="rounded border border-df-border bg-df-card px-2 py-1 text-xs"
                      >
                        <option value="DAILY">Daily</option>
                        <option value="WEEKLY">Weekly</option>
                        <option value="CUSTOM">Custom</option>
                      </select>
                      <input
                        type="number"
                        aria-label={`Edit recommendation target ${rec.dedupeKey}`}
                        min={0.5}
                        step={0.5}
                        value={draft.targetValue ?? 1}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [rec.dedupeKey]: {
                              ...draft,
                              targetValue: Number(e.target.value) || 1,
                            },
                          }))
                        }
                        className="rounded border border-df-border bg-df-card px-2 py-1 text-xs"
                      />
                      <input
                        type="text"
                        aria-label={`Edit recommendation unit ${rec.dedupeKey}`}
                        value={draft.unit ?? ''}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [rec.dedupeKey]: { ...draft, unit: e.target.value },
                          }))
                        }
                        placeholder="unit"
                        className="rounded border border-df-border bg-df-card px-2 py-1 text-xs"
                      />
                    </div>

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

        {/* 14-Day Habit Progress Chart */}
        {chartHabit?.intelligence?.progressSeries && (
          <section
            aria-label="Habit Progress Chart"
            className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">
                  14-Day Habit Completion Chart: {chartHabit.name}
                </h2>
                <p className="text-xs text-df-muted">
                  Consistency: {chartHabit.intelligence.consistency14d}% ({chartHabit.intelligence.completedCount14d}/
                  {chartHabit.intelligence.scheduledCount14d} scheduled)
                </p>
              </div>
              <select
                aria-label="Select habit chart"
                value={chartHabit.id}
                onChange={(e) => setSelectedChartHabitId(e.target.value)}
                className="rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-xs"
              >
                {habits.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartHabit.intelligence.progressSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} domain={[0, 100]} />
                  <Tooltip />
                  <Bar
                    dataKey="completionRatio"
                    name="Completion %"
                    fill="#22c55e"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        )}

        {/* Active Habit Cards */}
        {loading && habits.length === 0 ? (
          <LoadingSkeleton rows={3} />
        ) : habits.length === 0 ? (
          <EmptyState
            title="No active habits yet"
            description="Create a daily, weekly, or custom-day habit above or adopt a starter suggestion."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {habits.map((h) => {
              const done = h.todayStatus === 'COMPLETED';
              const skipped = h.todayStatus === 'SKIPPED';
              const target = Number(h.targetValue) || 1;
              const todayVal = h.intelligence?.todayValue ?? h.todayValue ?? 0;
              const pct = h.intelligence?.todayProgressPercentage ?? (done ? 100 : 0);
              const missedDates = h.intelligence?.missedDates ?? [];

              return (
                <div
                  key={h.id}
                  className="flex flex-col justify-between space-y-3 rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold">{h.name}</h3>
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-df-muted">
                          <span className="rounded bg-df-bg px-2 py-0.5 font-medium">
                            {h.frequency}
                            {h.frequency === 'CUSTOM' && Array.isArray(h.daysOfWeek)
                              ? ` (${h.daysOfWeek.map((d) => WEEKDAY_LABELS[d]).join(', ')})`
                              : ''}
                          </span>
                          <span className="rounded bg-df-bg px-2 py-0.5">
                            Target: {target} {h.unit ?? ''}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleArchive(h.id)}
                        className="text-df-muted hover:text-df-error"
                        aria-label={`Archive ${h.name}`}
                        title="Archive habit"
                      >
                        <Archive className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="flex items-center gap-4 text-xs text-df-muted">
                      <span className="inline-flex items-center gap-1 font-medium text-df-warning">
                        <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                        {h.currentStreak} streak
                      </span>
                      <span>Best: {h.bestStreak}</span>
                      <span>30d: {h.consistencyRate}%</span>
                    </div>

                    {/* Flexible Target Progress */}
                    {target > 1 && (
                      <div className="space-y-1.5 pt-1 text-xs">
                        <div className="flex justify-between text-[11px] text-df-muted">
                          <span>
                            Today: {todayVal} / {target} {h.unit ?? ''}
                          </span>
                          <span>{pct}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-df-bg">
                          <div
                            className="h-full bg-df-primary transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            min={0}
                            step={0.5}
                            aria-label={`Log flexible value for ${h.name}`}
                            placeholder={`Log ${h.unit ?? 'value'}`}
                            value={progressInputs[h.id] ?? ''}
                            onChange={(e) =>
                              setProgressInputs((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                            className="w-24 rounded border border-df-border bg-df-bg px-2 py-1 text-xs"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const val = Number(progressInputs[h.id]);
                              if (!Number.isNaN(val) && val >= 0) {
                                void handleCheckIn(h, { value: val });
                              }
                            }}
                          >
                            Log Progress
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Supportive Missed-Day Note (Zero Shame) */}
                    {missedDates.length > 0 && (
                      <div className="rounded-lg border border-df-border bg-df-bg px-2.5 py-2 text-[11px] text-df-muted">
                        <span>
                          {missedDates.length} open scheduled day(s) recently (e.g.{' '}
                          {missedDates[missedDates.length - 1]}).
                        </span>{' '}
                        <button
                          type="button"
                          onClick={() =>
                            void handleCheckIn(h, {
                              logDate: missedDates[missedDates.length - 1],
                              status: 'COMPLETED',
                            })
                          }
                          className="font-medium text-df-secondary hover:underline"
                        >
                          Log completed
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => !done && void handleCheckIn(h, { status: 'COMPLETED' })}
                      disabled={done}
                      className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium ${
                        done
                          ? 'bg-df-primary/20 text-df-primary'
                          : 'bg-df-primary text-white hover:opacity-90'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{done ? 'Completed Today' : 'Check In Today'}</span>
                    </button>
                    {!done && (
                      <button
                        type="button"
                        onClick={() => void handleCheckIn(h, { status: 'SKIPPED', value: 0 })}
                        className={`rounded-lg border px-2.5 py-2 text-xs font-medium ${
                          skipped
                            ? 'border-df-secondary/40 bg-df-secondary/10 text-df-secondary'
                            : 'border-df-border text-df-muted hover:text-df-text'
                        }`}
                      >
                        {skipped ? 'Skipped' : 'Skip'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
