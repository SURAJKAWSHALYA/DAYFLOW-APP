'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface AnalyticsSummary {
  period: string;
  startDate: string;
  endDate: string;
  metrics: {
    totalEligibleTasks: number;
    completedTasks: number;
    cancelledTasks: number;
    taskCompletionRate: number;
    timeCompletionRate: number;
  };
  focusHours: number;
  totalPlannedMinutes: number;
  totalActualMinutes: number;
  overdueCount: number;
  habitConsistencyRate: number;
  productivityScore: number;
  categoryBreakdown: Array<{
    categoryId: string;
    name: string;
    color: string;
    completedTasks: number;
    totalEligibleTasks: number;
    taskCompletionRate: number;
    timeCompletionRate: number;
  }>;
}

interface TrendPoint {
  date: string;
  taskCompletionRate: number;
  timeCompletionRate: number;
  focusMinutes: number;
}

interface LifeBalanceData {
  lifeWheel: Array<{
    category: string;
    hoursInvested: number;
    completedCount: number;
  }>;
  eisenhower: {
    urgentImportant: Array<{ id: string; title: string }>;
    notUrgentImportant: Array<{ id: string; title: string }>;
    urgentNotImportant: Array<{ id: string; title: string }>;
    notUrgentNotImportant: Array<{ id: string; title: string }>;
  };
}

export default function AnalyticsPage() {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [trends, setTrends] = useState<TrendPoint[]>([]);
  const [lifeBalance, setLifeBalance] = useState<LifeBalanceData | null>(null);

  const loadAnalytics = useCallback(async () => {
    const [sumRes, trendRes, lbRes] = await Promise.all([
      apiFetch<AnalyticsSummary>(`/analytics/summary?period=${period}`),
      apiFetch<TrendPoint[]>('/analytics/trends?days=14'),
      apiFetch<LifeBalanceData>('/analytics/life-balance'),
    ]);
    setSummary(sumRes);
    setTrends(trendRes);
    setLifeBalance(lbRes);
  }, [period]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Analytics & Life Balance</h1>
            <p className="text-sm text-df-muted">
              Reproducible metrics distinguishing task count completion from time-weighted completion.
            </p>
          </div>
          <div className="flex rounded-lg border border-df-border bg-df-card p-0.5 text-xs">
            {(['daily', 'weekly', 'monthly'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`rounded-md px-3 py-1.5 capitalize ${
                  period === p ? 'bg-df-primary text-white' : 'text-df-muted'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        {summary && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-df-border bg-df-card p-5">
              <div className="text-xs text-df-muted">Task Completion Rate</div>
              <div className="mt-1 text-2xl font-bold">{summary.metrics.taskCompletionRate}%</div>
              <div className="text-xs text-df-muted">
                {summary.metrics.completedTasks}/{summary.metrics.totalEligibleTasks} (excl. {summary.metrics.cancelledTasks} cancelled)
              </div>
            </div>
            <div className="rounded-xl border border-df-border bg-df-card p-5">
              <div className="text-xs text-df-muted">Time Completion Rate</div>
              <div className="mt-1 text-2xl font-bold">{summary.metrics.timeCompletionRate}%</div>
              <div className="text-xs text-df-muted">
                Planned {summary.totalPlannedMinutes}m · Actual {summary.totalActualMinutes}m
              </div>
            </div>
            <div className="rounded-xl border border-df-border bg-df-card p-5">
              <div className="text-xs text-df-muted">Focus Hours</div>
              <div className="mt-1 text-2xl font-bold">{summary.focusHours} hrs</div>
              <div className="text-xs text-df-muted">Habit consistency: {summary.habitConsistencyRate}%</div>
            </div>
            <div className="rounded-xl border border-df-border bg-df-card p-5">
              <div className="text-xs text-df-muted">Productivity Score</div>
              <div className="mt-1 text-2xl font-bold text-df-primary">{summary.productivityScore}/100</div>
              <div className="text-xs text-df-muted">Overdue tasks: {summary.overdueCount}</div>
            </div>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-df-border bg-df-card p-5">
            <h2 className="mb-4 text-base font-semibold">14-Day Completion Trends</h2>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="taskCompletionRate" name="Task %" fill="#22C55E" />
                  <Bar dataKey="timeCompletionRate" name="Time %" fill="#38BDF8" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {lifeBalance && (
            <div className="rounded-xl border border-df-border bg-df-card p-5">
              <h2 className="mb-4 text-base font-semibold">Life Balance Wheel (30-Day Hours)</h2>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={lifeBalance.lifeWheel}>
                    <PolarGrid stroke="#334155" />
                    <PolarAngleAxis dataKey="category" tick={{ fontSize: 11 }} />
                    <Radar
                      name="Hours"
                      dataKey="hoursInvested"
                      stroke="#22C55E"
                      fill="#22C55E"
                      fillOpacity={0.35}
                    />
                    <Tooltip />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>

        {lifeBalance && (
          <div className="rounded-xl border border-df-border bg-df-card p-5">
            <h2 className="mb-4 text-base font-semibold">Eisenhower Matrix (Open Tasks)</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { key: 'urgentImportant', title: 'Do First (Urgent & Important)', color: 'border-df-error/50' },
                { key: 'notUrgentImportant', title: 'Schedule (Not Urgent & Important)', color: 'border-df-primary/50' },
                { key: 'urgentNotImportant', title: 'Delegate / Quick (Urgent & Less Important)', color: 'border-df-warning/50' },
                { key: 'notUrgentNotImportant', title: 'Backlog (Neither)', color: 'border-df-border' },
              ].map((q) => {
                const list = lifeBalance.eisenhower[q.key as keyof typeof lifeBalance.eisenhower];
                return (
                  <div key={q.key} className={`rounded-lg border ${q.color} bg-df-bg p-4`}>
                    <div className="mb-2 text-xs font-semibold">
                      {q.title} ({list.length})
                    </div>
                    {list.length === 0 ? (
                      <p className="text-xs text-df-muted">Empty</p>
                    ) : (
                      <ul className="space-y-1 text-xs">
                        {list.slice(0, 6).map((t) => (
                          <li key={t.id} className="truncate">
                            • {t.title}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
