'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Calendar, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ApiError, apiFetch } from '@/lib/api';

interface ScheduleBlock {
  id: string;
  taskId: string;
  startAt: string;
  endAt: string;
  scheduleStatus: string;
  task: {
    id: string;
    title: string;
    priority: string;
    status: string;
    category?: { name: string; color: string } | null;
  };
}

interface TaskSummary {
  id: string;
  title: string;
  estimatedMinutes: number | null;
}

export default function CalendarPage() {
  const [view, setView] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [anchorDate, setAnchorDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [schedules, setSchedules] = useState<ScheduleBlock[]>([]);
  const [deadlines, setDeadlines] = useState<Array<{ id: string; title: string; dueAt: string }>>([]);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [conflictWarning, setConflictWarning] = useState('');
  const [allowOverlap, setAllowOverlap] = useState(false);

  const getRange = useCallback(() => {
    const base = new Date(`${anchorDate}T00:00:00`);
    const start = new Date(base);
    const end = new Date(base);
    if (view === 'daily') {
      end.setDate(end.getDate() + 1);
    } else if (view === 'weekly') {
      const day = start.getDay();
      const diff = day === 0 ? -6 : 1 - day;
      start.setDate(start.getDate() + diff);
      end.setTime(start.getTime());
      end.setDate(end.getDate() + 7);
    } else {
      start.setDate(1);
      end.setMonth(end.getMonth() + 1, 1);
    }
    return { start: start.toISOString(), end: end.toISOString() };
  }, [anchorDate, view]);

  const loadCalendar = useCallback(async () => {
    const { start, end } = getRange();
    const [calRes, tasksRes] = await Promise.all([
      apiFetch<{ schedules: ScheduleBlock[]; deadlineTasks: Array<{ id: string; title: string; dueAt: string }> }>(
        `/schedules?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
      ),
      apiFetch<{ items: TaskSummary[] }>('/tasks?limit=100'),
    ]);
    setSchedules(calRes.schedules);
    setDeadlines(calRes.deadlineTasks);
    setTasks(tasksRes.items);
  }, [getRange]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  const shiftDate = (dir: number) => {
    const d = new Date(`${anchorDate}T00:00:00`);
    if (view === 'daily') d.setDate(d.getDate() + dir);
    else if (view === 'weekly') d.setDate(d.getDate() + dir * 7);
    else d.setMonth(d.getMonth() + dir);
    setAnchorDate(d.toISOString().slice(0, 10));
  };

  const handleSchedule = async (e: React.FormEvent, forceOverlap = false) => {
    e.preventDefault();
    setConflictWarning('');
    try {
      await apiFetch('/schedules', {
        method: 'POST',
        body: JSON.stringify({
          taskId: selectedTaskId,
          startAt: new Date(startAt).toISOString(),
          endAt: new Date(endAt).toISOString(),
          allowOverlap: forceOverlap || allowOverlap,
        }),
      });
      setStartAt('');
      setEndAt('');
      setAllowOverlap(false);
      await loadCalendar();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictWarning(err.message);
      } else {
        setConflictWarning(err instanceof Error ? err.message : 'Failed to schedule');
      }
    }
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/schedules/${id}`, { method: 'DELETE' });
    await loadCalendar();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Calendar & Time Blocks</h1>
            <p className="text-sm text-df-muted">
              Schedule tasks into realistic time blocks with automatic conflict detection.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => shiftDate(-1)}
              className="rounded-lg border border-df-border p-2 hover:bg-df-card"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[110px] text-center text-sm font-medium">{anchorDate}</span>
            <button
              onClick={() => shiftDate(1)}
              className="rounded-lg border border-df-border p-2 hover:bg-df-card"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="ml-2 flex rounded-lg border border-df-border bg-df-card p-0.5 text-xs">
              {(['daily', 'weekly', 'monthly'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={`rounded-md px-3 py-1.5 capitalize ${
                    view === v ? 'bg-df-primary text-white' : 'text-df-muted'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Schedule Form */}
        <form
          onSubmit={(e) => handleSchedule(e, false)}
          className="grid gap-3 rounded-xl border border-df-border bg-df-card p-4 sm:grid-cols-4"
        >
          <select
            required
            value={selectedTaskId}
            onChange={(e) => setSelectedTaskId(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          >
            <option value="">Select task to schedule...</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.estimatedMinutes ?? 30}m)
              </option>
            ))}
          </select>
          <input
            type="datetime-local"
            required
            value={startAt}
            onChange={(e) => setStartAt(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          />
          <input
            type="datetime-local"
            required
            value={endAt}
            onChange={(e) => setEndAt(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-df-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            <span>Schedule Block</span>
          </button>
        </form>

        {conflictWarning && (
          <div className="flex flex-col gap-2 rounded-xl border border-df-warning/50 bg-df-warning/10 p-4 text-sm text-df-warning sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{conflictWarning}</span>
            </div>
            <button
              onClick={(e) => handleSchedule(e, true)}
              className="rounded-lg bg-df-warning px-3 py-1.5 text-xs font-semibold text-white"
            >
              Schedule Anyway
            </button>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            <h2 className="text-base font-semibold">Scheduled Time Blocks ({schedules.length})</h2>
            {schedules.length === 0 ? (
              <div className="rounded-xl border border-df-border bg-df-card p-8 text-center text-sm text-df-muted">
                No time blocks scheduled in this {view} window.
              </div>
            ) : (
              schedules.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-xl border border-df-border bg-df-card p-4"
                >
                  <div>
                    <div className="font-medium">{s.task.title}</div>
                    <div className="mt-1 text-xs text-df-muted">
                      {new Date(s.startAt).toLocaleString()} →{' '}
                      {new Date(s.endAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                  <button
                    onClick={() => handleDelete(s.id)}
                    className="rounded-lg p-2 text-df-muted hover:text-df-error"
                    title="Remove time block"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="space-y-3">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Calendar className="h-4 w-4 text-df-secondary" />
              Deadlines in Range ({deadlines.length})
            </h2>
            {deadlines.length === 0 ? (
              <div className="rounded-xl border border-df-border bg-df-card p-6 text-sm text-df-muted">
                No deadlines in this range.
              </div>
            ) : (
              deadlines.map((d) => (
                <div key={d.id} className="rounded-xl border border-df-border bg-df-card p-3">
                  <div className="text-sm font-medium">{d.title}</div>
                  <div className="mt-1 text-xs text-df-muted">
                    Due {new Date(d.dueAt).toLocaleString()}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
