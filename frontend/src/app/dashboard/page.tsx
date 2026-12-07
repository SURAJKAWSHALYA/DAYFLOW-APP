'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Flame,
  ListTodo,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ErrorState, LoadingSkeleton, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface DashboardData {
  todayLocal: string;
  timezone: string;
  dailyCompletionPercentage: number;
  dailyTimeCompletionPercentage: number;
  completedTasksCount: number;
  pendingTasksCount: number;
  overdueTasksCount: number;
  overdueTasks: Array<{
    id: string;
    title: string;
    priority: string;
    dueAt: string;
    category?: { name: string; color: string } | null;
  }>;
  upcomingDeadlines: Array<{
    id: string;
    title: string;
    priority: string;
    dueAt: string;
    category?: { name: string; color: string } | null;
  }>;
  nextScheduledTask: {
    id: string;
    startAt: string;
    endAt: string;
    task: { id: string; title: string; priority: string };
  } | null;
  availableMinutesToday: number;
  currentStreak: number;
  weeklyProductivityScore: number;
  focusSummary: { todayMinutes: number; dailyTargetMinutes: number };
  habitProgress: {
    completedToday: number;
    totalActive: number;
    habits: Array<{
      id: string;
      name: string;
      currentStreak: number;
      todayStatus: string | null;
    }>;
  };
  goalProgress: Array<{
    id: string;
    title: string;
    goalType: string;
    progressPercentage: number;
  }>;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<DashboardData>('/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    const onChanged = () => loadDashboard();
    window.addEventListener('dayflow:data-changed', onChanged);
    return () => window.removeEventListener('dayflow:data-changed', onChanged);
  }, []);

  const handleHabitCheckIn = async (habitId: string) => {
    try {
      await apiFetch(`/habits/${habitId}/check-in`, {
        method: 'POST',
        body: JSON.stringify({ status: 'COMPLETED' }),
      });
      toast.success('Habit checked in.');
      await loadDashboard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to check in habit');
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Welcome back, {user?.displayName}
            </h1>
            <p className="text-sm text-df-muted">
              {data ? `${data.todayLocal} (${data.timezone})` : 'Loading your daily overview...'}
            </p>
          </div>
          <Link
            href="/planner"
            className="inline-flex items-center gap-2 rounded-lg bg-df-secondary/15 px-4 py-2 text-sm font-medium text-df-secondary hover:bg-df-secondary/25"
          >
            <Sparkles className="h-4 w-4" />
            <span>Open Daily Planner (9 PM Routine)</span>
          </Link>
        </div>

        {error && <ErrorState message={error} onRetry={loadDashboard} />}

        {loading && !data ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-xl border border-df-border bg-df-card" />
              ))}
            </div>
            <LoadingSkeleton rows={3} />
          </div>
        ) : data ? (
          <>
            {/* Top KPI Cards */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-df-border bg-df-card p-5">
                <div className="flex items-center justify-between text-xs font-medium text-df-muted">
                  <span>Daily Task Completion</span>
                  <CheckCircle2 className="h-4 w-4 text-df-primary" />
                </div>
                <div className="mt-2 text-2xl font-bold">{data.dailyCompletionPercentage}%</div>
                <div className="mt-1 text-xs text-df-muted">
                  Time-weighted: {data.dailyTimeCompletionPercentage}% · {data.completedTasksCount} done
                </div>
              </div>

              <div className="rounded-xl border border-df-border bg-df-card p-5">
                <div className="flex items-center justify-between text-xs font-medium text-df-muted">
                  <span>Pending & Overdue</span>
                  <ListTodo className="h-4 w-4 text-df-secondary" />
                </div>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="text-2xl font-bold">{data.pendingTasksCount}</span>
                  {data.overdueTasksCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-df-error/15 px-2 py-0.5 text-xs font-semibold text-df-error">
                      <AlertTriangle className="h-3 w-3" />
                      {data.overdueTasksCount} overdue
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs text-df-muted">
                  Available today: {Math.floor(data.availableMinutesToday / 60)}h{' '}
                  {data.availableMinutesToday % 60}m
                </div>
              </div>

              <div className="rounded-xl border border-df-border bg-df-card p-5">
                <div className="flex items-center justify-between text-xs font-medium text-df-muted">
                  <span>Focus Time Today</span>
                  <Timer className="h-4 w-4 text-df-warning" />
                </div>
                <div className="mt-2 text-2xl font-bold">
                  {data.focusSummary.todayMinutes}m
                </div>
                <div className="mt-1 text-xs text-df-muted">
                  Target: {data.focusSummary.dailyTargetMinutes}m · Streak: {data.currentStreak}d
                </div>
              </div>

              <div className="rounded-xl border border-df-border bg-df-card p-5">
                <div className="flex items-center justify-between text-xs font-medium text-df-muted">
                  <span>Weekly Productivity Score</span>
                  <TrendingUp className="h-4 w-4 text-df-primary" />
                </div>
                <div className="mt-2 text-2xl font-bold">{data.weeklyProductivityScore}/100</div>
                <div className="mt-1 text-xs text-df-muted">
                  Habits today: {data.habitProgress.completedToday}/{data.habitProgress.totalActive}
                </div>
              </div>
            </div>

            {/* Next Scheduled & Overdue */}
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-df-border bg-df-card p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <CalendarClock className="h-4 w-4 text-df-secondary" />
                    Next Scheduled Task
                  </h2>
                  <Link href="/calendar" className="text-xs text-df-secondary hover:underline">
                    View Calendar
                  </Link>
                </div>
                {data.nextScheduledTask ? (
                  <div className="rounded-lg border border-df-border bg-df-bg p-4">
                    <div className="font-medium">{data.nextScheduledTask.task.title}</div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-df-muted">
                      <Clock className="h-3.5 w-3.5" />
                      <span>
                        {new Date(data.nextScheduledTask.startAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        –{' '}
                        {new Date(data.nextScheduledTask.endAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span className="rounded bg-df-secondary/15 px-1.5 py-0.5 text-df-secondary">
                        {data.nextScheduledTask.task.priority}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-df-muted">
                    No remaining scheduled blocks today. Use Daily Planner or Calendar to schedule tasks.
                  </p>
                )}

                <h3 className="mb-2 mt-5 text-sm font-semibold">Upcoming Deadlines</h3>
                {data.upcomingDeadlines.length === 0 ? (
                  <p className="text-xs text-df-muted">No upcoming deadlines.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.upcomingDeadlines.map((t) => (
                      <li
                        key={t.id}
                        className="flex items-center justify-between rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                      >
                        <span className="truncate">{t.title}</span>
                        <span className="ml-2 shrink-0 text-xs text-df-muted">
                          {new Date(t.dueAt).toLocaleDateString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Habits & Goals */}
              <div className="space-y-6">
                <div className="rounded-xl border border-df-border bg-df-card p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Flame className="h-4 w-4 text-df-warning" />
                      Today&apos;s Habits
                    </h2>
                    <Link href="/habits" className="text-xs text-df-secondary hover:underline">
                      Manage Habits
                    </Link>
                  </div>
                  {data.habitProgress.habits.length === 0 ? (
                    <p className="text-sm text-df-muted">No active habits yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {data.habitProgress.habits.map((h) => {
                        const done = h.todayStatus === 'COMPLETED';
                        return (
                          <div
                            key={h.id}
                            className="flex items-center justify-between rounded-lg border border-df-border bg-df-bg px-3 py-2"
                          >
                            <div>
                              <div className="text-sm font-medium">{h.name}</div>
                              <div className="text-xs text-df-muted">
                                Streak: {h.currentStreak} days
                              </div>
                            </div>
                            <button
                              onClick={() => !done && handleHabitCheckIn(h.id)}
                              disabled={done}
                              className={`rounded-lg px-3 py-1 text-xs font-medium ${
                                done
                                  ? 'bg-df-primary/20 text-df-primary'
                                  : 'bg-df-primary text-white hover:opacity-90'
                              }`}
                            >
                              {done ? 'Done' : 'Check In'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-df-border bg-df-card p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Target className="h-4 w-4 text-df-primary" />
                      Goal Progress
                    </h2>
                    <Link href="/goals" className="text-xs text-df-secondary hover:underline">
                      All Goals
                    </Link>
                  </div>
                  {data.goalProgress.length === 0 ? (
                    <p className="text-sm text-df-muted">No active goals yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {data.goalProgress.map((g) => (
                        <div key={g.id}>
                          <div className="mb-1 flex justify-between text-xs font-medium">
                            <span>{g.title}</span>
                            <span>{g.progressPercentage}%</span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={`${g.title} progress`}
                            aria-valuenow={g.progressPercentage}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className="h-2 overflow-hidden rounded-full bg-df-bg"
                          >
                            <div
                              className="h-full bg-df-primary transition-all"
                              style={{ width: `${g.progressPercentage}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
