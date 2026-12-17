'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  FolderKanban,
  ListTodo,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PersonaWorkspacePanel } from '@/components/PersonaWorkspacePanel';
import { ProactiveBriefingPanel } from '@/components/ProactiveBriefingPanel';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateInZone, formatTimeInZone } from '@/lib/date-utils';

interface DashboardData {
  todayLocal: string;
  timezone: string;
  greetingPeriod: 'morning' | 'afternoon' | 'evening';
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
  todayTasks: Array<{
    id: string;
    title: string;
    priority: string;
    status: string;
    estimatedMinutes: number | null;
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
  todaySchedules: Array<{
    id: string;
    startAt: string;
    endAt: string;
    scheduleStatus: string;
    task: { id: string; title: string; priority: string };
  }>;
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
  activeProjects: Array<{
    id: string;
    name: string;
    deadline: string | null;
    totalTasks: number;
    completedTasks: number;
    progressPercentage: number;
  }>;
  notificationSummary: {
    unreadCount: number;
    recent: Array<{
      id: string;
      title: string;
      body: string;
      notificationType: string;
      scheduledAt: string;
    }>;
  };
  aiInsights: Array<{
    id: string;
    tone: 'positive' | 'warning' | 'info';
    fact: string;
    recommendation: string;
    actionHref: string;
    actionLabel: string;
  }>;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const timeFormat = user?.preferences?.timeFormat ?? '24H';
  const timezone = data?.timezone ?? user?.timezone ?? 'UTC';

  const loadDashboard = useCallback(async () => {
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
  }, []);

  useEffect(() => {
    loadDashboard();
    const onChanged = () => loadDashboard();
    window.addEventListener('dayflow:data-changed', onChanged);
    return () => window.removeEventListener('dayflow:data-changed', onChanged);
  }, [loadDashboard]);

  const handleCompleteTask = async (taskId: string) => {
    try {
      await apiFetch(`/tasks/${taskId}/complete`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast.success('Task completed.');
      await loadDashboard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not complete task');
    }
  };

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

  const handleMarkNotificationRead = async (notifId: string) => {
    try {
      await apiFetch(`/notifications/${notifId}/read`, { method: 'PATCH' });
      await loadDashboard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not mark notification read');
    }
  };

  const greetingLabel = data
    ? `Good ${data.greetingPeriod}, ${user?.displayName ?? 'there'}`
    : `Welcome back, ${user?.displayName ?? 'there'}`;

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title={greetingLabel}
          description={
            data ? `${data.todayLocal} (${data.timezone})` : 'Loading your daily overview...'
          }
          actions={
            <>
              <Link
                href="/tasks"
                className="inline-flex items-center gap-1.5 rounded-lg border border-df-border bg-df-card px-3 py-2 text-xs font-medium text-df-text hover:bg-df-hover"
              >
                <ListTodo className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tasks</span>
              </Link>
              <Link
                href="/focus"
                className="inline-flex items-center gap-1.5 rounded-lg border border-df-border bg-df-card px-3 py-2 text-xs font-medium text-df-text hover:bg-df-hover"
              >
                <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Focus</span>
              </Link>
              <Link
                href="/calendar"
                className="inline-flex items-center gap-1.5 rounded-lg border border-df-border bg-df-card px-3 py-2 text-xs font-medium text-df-text hover:bg-df-hover"
              >
                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Calendar</span>
              </Link>
              <Link
                href="/planner"
                className="inline-flex items-center gap-1.5 rounded-lg bg-df-secondary/15 px-3 py-2 text-xs font-medium text-df-secondary hover:bg-df-secondary/25"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Daily Planner</span>
              </Link>
            </>
          }
        />

        {error && <ErrorState message={error} onRetry={loadDashboard} />}

        {loading && !data ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 animate-pulse rounded-xl border border-df-border bg-df-card"
                />
              ))}
            </div>
            <LoadingSkeleton rows={4} />
          </div>
        ) : data ? (
          <>
            {/* Overview & Statistics KPIs */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm">
                <div className="flex items-center justify-between text-xs font-medium text-df-muted">
                  <span>Daily Task Completion</span>
                  <CheckCircle2 className="h-4 w-4 text-df-primary" aria-hidden="true" />
                </div>
                <div className="mt-2 text-2xl font-bold">{data.dailyCompletionPercentage}%</div>
                <div className="mt-1 text-xs text-df-muted">
                  Time-weighted: {data.dailyTimeCompletionPercentage}% · {data.completedTasksCount}{' '}
                  done
                </div>
              </div>

              <div className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm">
                <div className="flex items-center justify-between text-xs font-medium text-df-muted">
                  <span>Pending &amp; Overdue</span>
                  <ListTodo className="h-4 w-4 text-df-secondary" aria-hidden="true" />
                </div>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="text-2xl font-bold">{data.pendingTasksCount}</span>
                  {data.overdueTasksCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-df-error/15 px-2 py-0.5 text-xs font-semibold text-df-error">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      {data.overdueTasksCount} overdue
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs text-df-muted">
                  Free today: {Math.floor(data.availableMinutesToday / 60)}h{' '}
                  {data.availableMinutesToday % 60}m
                </div>
              </div>

              <div className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm">
                <div className="flex items-center justify-between text-xs font-medium text-df-muted">
                  <span>Focus Statistics</span>
                  <Timer className="h-4 w-4 text-df-warning" aria-hidden="true" />
                </div>
                <div className="mt-2 text-2xl font-bold">{data.focusSummary.todayMinutes}m</div>
                <div className="mt-1 text-xs text-df-muted">
                  Target: {data.focusSummary.dailyTargetMinutes}m · Top streak: {data.currentStreak}d
                </div>
              </div>

              <div className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm">
                <div className="flex items-center justify-between text-xs font-medium text-df-muted">
                  <span>Weekly Productivity</span>
                  <TrendingUp className="h-4 w-4 text-df-primary" aria-hidden="true" />
                </div>
                <div className="mt-2 text-2xl font-bold">{data.weeklyProductivityScore}/100</div>
                <div className="mt-1 text-xs text-df-muted">
                  Habits today: {data.habitProgress.completedToday}/{data.habitProgress.totalActive}
                </div>
              </div>
            </div>

            {/* Multi-Persona Adaptive Productivity Workspace (Phase 16) */}
            <PersonaWorkspacePanel onPersonaChanged={loadDashboard} />

            {/* AI Insights (Facts vs Recommendations) */}
            {data.aiInsights.length > 0 && (
              <section
                aria-label="AI Insights"
                className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
              >
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Sparkles className="h-4 w-4 text-df-primary" aria-hidden="true" />
                    AI Productivity Insights
                  </h2>
                  <span className="text-[11px] text-df-muted">Grounded in your live data</span>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {data.aiInsights.map((insight) => (
                    <div
                      key={insight.id}
                      className={`rounded-lg border p-3.5 text-xs ${
                        insight.tone === 'warning'
                          ? 'border-df-warning/40 bg-df-warning/5'
                          : insight.tone === 'positive'
                            ? 'border-df-primary/30 bg-df-primary/5'
                            : 'border-df-border bg-df-bg'
                      }`}
                    >
                      <p className="text-df-text">
                        <span className="font-semibold">Fact:</span> {insight.fact}
                      </p>
                      <p className="mt-1 text-df-muted">
                        <span className="font-semibold text-df-text">Recommendation:</span>{' '}
                        {insight.recommendation}
                      </p>
                      <Link
                        href={insight.actionHref}
                        className="mt-2 inline-block font-medium text-df-secondary hover:underline"
                      >
                        {insight.actionLabel} →
                      </Link>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Today's Tasks & Upcoming Events */}
            <div className="grid gap-6 lg:grid-cols-2">
              <section
                aria-label="Today's Tasks"
                className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
              >
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <ListTodo className="h-4 w-4 text-df-primary" aria-hidden="true" />
                    Today&apos;s Tasks ({data.todayTasks.length})
                  </h2>
                  <Link href="/tasks" className="text-xs text-df-secondary hover:underline">
                    All Tasks
                  </Link>
                </div>
                {data.todayTasks.length === 0 ? (
                  <EmptyState
                    title="No tasks due or scheduled today"
                    description="Add a task with Quick Add or plan your day in Daily Planner."
                  />
                ) : (
                  <ul className="space-y-2">
                    {data.todayTasks.map((t) => {
                      const done = t.status === 'COMPLETED';
                      return (
                        <li
                          key={t.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-df-border bg-df-bg px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <div
                              className={`truncate text-sm font-medium ${
                                done ? 'line-through text-df-muted' : 'text-df-text'
                              }`}
                            >
                              {t.title}
                            </div>
                            <div className="text-[11px] text-df-muted">
                              {t.priority}
                              {t.estimatedMinutes ? ` · ${t.estimatedMinutes}m` : ''}
                              {t.category ? ` · ${t.category.name}` : ''}
                            </div>
                          </div>
                          {!done ? (
                            <button
                              type="button"
                              onClick={() => handleCompleteTask(t.id)}
                              aria-label={`Complete ${t.title}`}
                              className="shrink-0 rounded-lg border border-df-border bg-df-card px-2.5 py-1 text-xs font-medium text-df-primary hover:bg-df-hover"
                            >
                              <Check className="inline h-3.5 w-3.5 mr-1" aria-hidden="true" />
                              Done
                            </button>
                          ) : (
                            <span className="shrink-0 text-xs font-medium text-df-primary">
                              Completed
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section
                aria-label="Upcoming Events and Deadlines"
                className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
              >
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <CalendarClock className="h-4 w-4 text-df-secondary" aria-hidden="true" />
                    Upcoming Events &amp; Schedule
                  </h2>
                  <Link href="/calendar" className="text-xs text-df-secondary hover:underline">
                    View Calendar
                  </Link>
                </div>
                {data.todaySchedules.length === 0 ? (
                  <EmptyState
                    title="No scheduled blocks today"
                    description="Use Calendar or Daily Planner to time-block your priorities."
                  />
                ) : (
                  <ul className="space-y-2">
                    {data.todaySchedules.slice(0, 5).map((block) => (
                      <li
                        key={block.id}
                        className="flex items-center justify-between rounded-lg border border-df-border bg-df-bg px-3 py-2.5 text-sm"
                      >
                        <span className="truncate font-medium">{block.task.title}</span>
                        <span className="ml-2 flex shrink-0 items-center gap-1.5 text-xs text-df-muted">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {formatTimeInZone(block.startAt, timezone, timeFormat)} –{' '}
                          {formatTimeInZone(block.endAt, timezone, timeFormat)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <h3 className="mb-2 mt-5 text-sm font-semibold">Important Deadlines</h3>
                {data.overdueTasks.length === 0 && data.upcomingDeadlines.length === 0 ? (
                  <p className="text-xs text-df-muted">No overdue or upcoming deadlines.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.overdueTasks.slice(0, 3).map((t) => (
                      <li
                        key={t.id}
                        className="flex items-center justify-between rounded-lg border border-df-error/30 bg-df-error/5 px-3 py-2 text-sm"
                      >
                        <span className="truncate font-medium text-df-error">{t.title}</span>
                        <span className="ml-2 shrink-0 text-xs font-medium text-df-error">
                          Overdue · {formatDateInZone(t.dueAt, timezone)}
                        </span>
                      </li>
                    ))}
                    {data.upcomingDeadlines.slice(0, 4).map((t) => (
                      <li
                        key={t.id}
                        className="flex items-center justify-between rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                      >
                        <span className="truncate">{t.title}</span>
                        <span className="ml-2 shrink-0 text-xs text-df-muted">
                          {formatDateInZone(t.dueAt, timezone)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Active Projects, Habits, Goals & Notifications */}
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-6">
                <section
                  aria-label="Active Projects"
                  className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <FolderKanban className="h-4 w-4 text-df-secondary" aria-hidden="true" />
                      Active Projects
                    </h2>
                    <Link href="/projects" className="text-xs text-df-secondary hover:underline">
                      All Projects
                    </Link>
                  </div>
                  {data.activeProjects.length === 0 ? (
                    <p className="text-sm text-df-muted">No active projects yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {data.activeProjects.map((p) => (
                        <div key={p.id}>
                          <div className="mb-1 flex justify-between text-xs font-medium">
                            <span className="truncate">{p.name}</span>
                            <span className="text-df-muted">
                              {p.completedTasks}/{p.totalTasks} tasks ({p.progressPercentage}%)
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={`${p.name} progress`}
                            aria-valuenow={p.progressPercentage}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className="h-2 overflow-hidden rounded-full bg-df-bg"
                          >
                            <div
                              className="h-full bg-df-secondary transition-all"
                              style={{ width: `${p.progressPercentage}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section
                  aria-label="Notification Summary"
                  className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Bell className="h-4 w-4 text-df-warning" aria-hidden="true" />
                      Notifications ({data.notificationSummary.unreadCount} unread)
                    </h2>
                    <Link
                      href="/settings#notifications"
                      className="text-xs text-df-secondary hover:underline"
                    >
                      Preferences
                    </Link>
                  </div>
                  {data.notificationSummary.recent.length === 0 ? (
                    <p className="text-sm text-df-muted">You&apos;re all caught up.</p>
                  ) : (
                    <ul className="space-y-2">
                      {data.notificationSummary.recent.map((n) => (
                        <li
                          key={n.id}
                          className="flex items-start justify-between gap-2 rounded-lg border border-df-border bg-df-bg p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-df-text">{n.title}</div>
                            <p className="mt-0.5 text-df-muted">{n.body}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleMarkNotificationRead(n.id)}
                            className="shrink-0 rounded border border-df-border px-2 py-1 text-[11px] font-medium text-df-muted hover:bg-df-hover hover:text-df-text"
                          >
                            Mark read
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              <div className="space-y-6">
                <section
                  aria-label="Habit Progress"
                  className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Flame className="h-4 w-4 text-df-warning" aria-hidden="true" />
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
                              type="button"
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
                </section>

                <section
                  aria-label="Goal Progress"
                  className="rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Target className="h-4 w-4 text-df-primary" aria-hidden="true" />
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
                </section>
              </div>
            </div>

            <ProactiveBriefingPanel onScheduleApplied={() => void loadDashboard()} />
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
