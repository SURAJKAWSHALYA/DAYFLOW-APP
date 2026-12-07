'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Button, Dialog, ErrorState, Input, PageHeader, Select, useToast } from '@/components/ui';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  addDaysToDateStr,
  addMonthsToDateStr,
  detectBrowserTimeZone,
  formatDateInZone,
  formatTimeInZone,
  getWeekStartDateStr,
  localDateTimeToUtcIso,
  toLocalDateStr,
} from '@/lib/date-utils';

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
    category?: { id?: string; name: string; color: string } | null;
  };
}

interface DeadlineTask {
  id: string;
  title: string;
  dueAt: string;
  priority?: string;
  category?: { id?: string; name: string; color: string } | null;
}

interface TaskSummary {
  id: string;
  title: string;
  status: string;
  estimatedMinutes: number | null;
}

function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CalendarPage() {
  const { user } = useAuth();
  const toast = useToast();
  const timezone = user?.timezone ?? detectBrowserTimeZone();
  const timeFormat = user?.preferences?.timeFormat ?? '24H';
  const weekStartsOn = user?.preferences?.weekStartsOn ?? 'MONDAY';

  const [view, setView] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [anchorDate, setAnchorDate] = useState(() => toLocalDateStr(new Date(), timezone));
  const [schedules, setSchedules] = useState<ScheduleBlock[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineTask[]>([]);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [remindAt, setRemindAt] = useState('');
  const [repeatFrequency, setRepeatFrequency] = useState('');
  const [repeatCount, setRepeatCount] = useState('4');
  const [conflictWarning, setConflictWarning] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [allowOverlap, setAllowOverlap] = useState(false);

  // Edit modal
  const [editingBlock, setEditingBlock] = useState<ScheduleBlock | null>(null);
  const [editStartAt, setEditStartAt] = useState('');
  const [editEndAt, setEditEndAt] = useState('');
  const [editStatus, setEditStatus] = useState('PLANNED');
  const [editSaving, setEditSaving] = useState(false);

  const getRange = useCallback(() => {
    let startStr = anchorDate;
    let endStr = addDaysToDateStr(anchorDate, 1);
    if (view === 'weekly') {
      startStr = getWeekStartDateStr(anchorDate, weekStartsOn);
      endStr = addDaysToDateStr(startStr, 7);
    } else if (view === 'monthly') {
      startStr = `${anchorDate.slice(0, 7)}-01`;
      endStr = addMonthsToDateStr(startStr, 1);
    }
    return {
      startStr,
      endStr,
      start: localDateTimeToUtcIso(startStr, '00:00', timezone),
      end: localDateTimeToUtcIso(endStr, '00:00', timezone),
    };
  }, [anchorDate, view, weekStartsOn, timezone]);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { start, end } = getRange();
      const [calRes, tasksRes] = await Promise.all([
        apiFetch<{ schedules: ScheduleBlock[]; deadlineTasks: DeadlineTask[] }>(
          `/schedules?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
        ),
        apiFetch<{ items: TaskSummary[] }>('/tasks?limit=100'),
      ]);
      setSchedules(calRes.schedules);
      setDeadlines(calRes.deadlineTasks);
      setTasks(
        tasksRes.items.filter(
          (t) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED',
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load calendar');
    } finally {
      setLoading(false);
    }
  }, [getRange]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  useEffect(() => {
    const onChanged = () => loadCalendar();
    window.addEventListener('dayflow:data-changed', onChanged);
    return () => window.removeEventListener('dayflow:data-changed', onChanged);
  }, [loadCalendar]);

  const shiftDate = (dir: number) => {
    if (view === 'daily') setAnchorDate((prev) => addDaysToDateStr(prev, dir));
    else if (view === 'weekly') setAnchorDate((prev) => addDaysToDateStr(prev, dir * 7));
    else setAnchorDate((prev) => addMonthsToDateStr(prev, dir));
  };

  const handleSchedule = async (e: React.FormEvent, forceOverlap = false) => {
    e.preventDefault();
    setConflictWarning('');
    setError('');
    if (!selectedTaskId || !startAt || !endAt) {
      setError('Please select a task, start time, and end time.');
      return;
    }
    const startDate = new Date(startAt);
    const endDate = new Date(endAt);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
      setError('End time must be after start time.');
      return;
    }
    try {
      await apiFetch('/schedules', {
        method: 'POST',
        body: JSON.stringify({
          taskId: selectedTaskId,
          startAt: startDate.toISOString(),
          endAt: endDate.toISOString(),
          allowOverlap: forceOverlap || allowOverlap,
          ...(remindAt ? { remindAt: new Date(remindAt).toISOString() } : {}),
          ...(repeatFrequency
            ? {
                repeatFrequency,
                repeatCount: Number(repeatCount) || 4,
              }
            : {}),
        }),
      });
      setStartAt('');
      setEndAt('');
      setRemindAt('');
      setRepeatFrequency('');
      setAllowOverlap(false);
      toast.success(repeatFrequency ? 'Recurring schedule created.' : 'Time block scheduled.');
      await loadCalendar();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictWarning(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to schedule');
      }
    }
  };

  const openEditDialog = (block: ScheduleBlock) => {
    setEditingBlock(block);
    setEditStartAt(toDatetimeLocalValue(block.startAt));
    setEditEndAt(toDatetimeLocalValue(block.endAt));
    setEditStatus(block.scheduleStatus);
  };

  const handleUpdateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBlock) return;
    setEditSaving(true);
    try {
      await apiFetch(`/schedules/${editingBlock.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          startAt: new Date(editStartAt).toISOString(),
          endAt: new Date(editEndAt).toISOString(),
          scheduleStatus: editStatus,
        }),
      });
      setEditingBlock(null);
      toast.success('Time block updated.');
      await loadCalendar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update time block');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/schedules/${id}`, { method: 'DELETE' });
      toast.success('Time block removed.');
      await loadCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove time block');
    }
  };

  // Group blocks & deadlines by local YYYY-MM-DD in user timezone
  const { blocksByDate, deadlinesByDate, weekDays, monthDays } = useMemo(() => {
    const bMap = new Map<string, ScheduleBlock[]>();
    for (const b of schedules) {
      const dStr = toLocalDateStr(new Date(b.startAt), timezone);
      if (!bMap.has(dStr)) bMap.set(dStr, []);
      bMap.get(dStr)!.push(b);
    }
    const dMap = new Map<string, DeadlineTask[]>();
    for (const d of deadlines) {
      const dStr = toLocalDateStr(new Date(d.dueAt), timezone);
      if (!dMap.has(dStr)) dMap.set(dStr, []);
      dMap.get(dStr)!.push(d);
    }

    const weekStart = getWeekStartDateStr(anchorDate, weekStartsOn);
    const wDays = Array.from({ length: 7 }, (_, i) => addDaysToDateStr(weekStart, i));

    const monthFirst = `${anchorDate.slice(0, 7)}-01`;
    const nextMonthFirst = addMonthsToDateStr(monthFirst, 1);
    const mDays: string[] = [];
    let cursor = monthFirst;
    while (cursor < nextMonthFirst) {
      mDays.push(cursor);
      cursor = addDaysToDateStr(cursor, 1);
    }

    return { blocksByDate: bMap, deadlinesByDate: dMap, weekDays: wDays, monthDays: mDays };
  }, [schedules, deadlines, anchorDate, weekStartsOn, timezone]);

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Calendar & Time Blocks"
          description="Day, week, and month views with recurring events, reminders, and conflict detection."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Previous period"
                onClick={() => shiftDate(-1)}
                className="rounded-lg border border-df-border p-2 hover:bg-df-card"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="min-w-[110px] text-center text-sm font-medium">{anchorDate}</span>
              <button
                type="button"
                aria-label="Next period"
                onClick={() => shiftDate(1)}
                className="rounded-lg border border-df-border p-2 hover:bg-df-card"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <div
                role="tablist"
                aria-label="Calendar view"
                className="ml-1 flex rounded-lg border border-df-border bg-df-card p-0.5 text-xs"
              >
                {(['daily', 'weekly', 'monthly'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={view === v}
                    onClick={() => setView(v)}
                    className={`rounded-md px-3 py-1.5 capitalize ${
                      view === v ? 'bg-df-primary text-white' : 'text-df-muted hover:text-df-text'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          }
        />

        {/* Quick Schedule Form */}
        <form
          onSubmit={(e) => handleSchedule(e, false)}
          className="grid gap-3 rounded-xl border border-df-border bg-df-card p-4 shadow-df-sm sm:grid-cols-2 lg:grid-cols-6"
        >
          <select
            required
            aria-label="Select task to schedule"
            value={selectedTaskId}
            onChange={(e) => setSelectedTaskId(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm lg:col-span-2"
          >
            <option value="">Select a task to schedule...</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.estimatedMinutes ?? 30}m)
              </option>
            ))}
          </select>
          <input
            type="datetime-local"
            required
            aria-label="Start time"
            value={startAt}
            onChange={(e) => setStartAt(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          />
          <input
            type="datetime-local"
            required
            aria-label="End time"
            value={endAt}
            onChange={(e) => setEndAt(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          />
          <select
            aria-label="Repeat frequency"
            value={repeatFrequency}
            onChange={(e) => setRepeatFrequency(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          >
            <option value="">One-time block</option>
            <option value="DAILY">Repeat Daily</option>
            <option value="WEEKLY">Repeat Weekly</option>
            <option value="MONTHLY">Repeat Monthly</option>
          </select>
          <Button type="submit">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Schedule</span>
          </Button>
          {repeatFrequency && (
            <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-2 text-xs text-df-muted">
              <span>Occurrences:</span>
              <input
                type="number"
                min={2}
                max={30}
                aria-label="Repeat count"
                value={repeatCount}
                onChange={(e) => setRepeatCount(e.target.value)}
                className="w-20 rounded-lg border border-df-border bg-df-bg px-2 py-1 text-sm text-df-text"
              />
            </div>
          )}
          <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-2 text-xs text-df-muted">
            <span>Reminder (optional):</span>
            <input
              type="datetime-local"
              aria-label="Reminder time"
              value={remindAt}
              onChange={(e) => setRemindAt(e.target.value)}
              className="rounded-lg border border-df-border bg-df-bg px-2 py-1 text-sm text-df-text"
            />
          </div>
        </form>

        {error && <ErrorState message={error} onRetry={loadCalendar} />}

        {conflictWarning && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-xl border border-df-warning/50 bg-df-warning/10 p-4 text-sm text-df-warning sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{conflictWarning}</span>
            </div>
            <button
              type="button"
              onClick={(e) => handleSchedule(e, true)}
              className="rounded-lg bg-df-warning px-3 py-1.5 text-xs font-semibold text-white"
            >
              Schedule Anyway
            </button>
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-df-border bg-df-card p-8 text-center text-sm text-df-muted">
            Loading calendar...
          </div>
        ) : view === 'weekly' ? (
          <div className="grid gap-3 md:grid-cols-7">
            {weekDays.map((dayStr) => {
              const dayBlocks = blocksByDate.get(dayStr) ?? [];
              const dayDeadlines = deadlinesByDate.get(dayStr) ?? [];
              const isSelected = dayStr === anchorDate;
              return (
                <div
                  key={dayStr}
                  className={`rounded-xl border p-3 shadow-df-sm ${
                    isSelected
                      ? 'border-df-primary bg-df-card'
                      : 'border-df-border bg-df-card/80'
                  }`}
                >
                  <div className="mb-2 border-b border-df-border pb-1.5 text-xs font-semibold">
                    {dayStr}
                  </div>
                  <div className="space-y-2">
                    {dayBlocks.map((s) => (
                      <div
                        key={s.id}
                        className="rounded-lg border border-df-border bg-df-bg p-2 text-xs"
                        style={{
                          borderLeftWidth: 3,
                          borderLeftColor: s.task.category?.color ?? '#22C55E',
                        }}
                      >
                        <div className="font-medium truncate">{s.task.title}</div>
                        <div className="mt-0.5 text-[11px] text-df-muted">
                          {formatTimeInZone(s.startAt, timezone, timeFormat)} –{' '}
                          {formatTimeInZone(s.endAt, timezone, timeFormat)}
                        </div>
                        <div className="mt-1.5 flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditDialog(s)}
                            aria-label={`Edit ${s.task.title}`}
                            className="rounded p-1 text-df-muted hover:text-df-text"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(s.id)}
                            aria-label={`Remove ${s.task.title}`}
                            className="rounded p-1 text-df-muted hover:text-df-error"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {dayDeadlines.map((d) => (
                      <div
                        key={d.id}
                        className="rounded border border-df-secondary/30 bg-df-secondary/10 px-2 py-1 text-[11px] text-df-secondary"
                      >
                        Due: {d.title}
                      </div>
                    ))}
                    {dayBlocks.length === 0 && dayDeadlines.length === 0 && (
                      <p className="text-[11px] text-df-muted">Free</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : view === 'monthly' ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {monthDays.map((dayStr) => {
              const dayBlocks = blocksByDate.get(dayStr) ?? [];
              const dayDeadlines = deadlinesByDate.get(dayStr) ?? [];
              return (
                <div
                  key={dayStr}
                  className="min-h-[92px] rounded-xl border border-df-border bg-df-card p-2.5 shadow-df-sm"
                >
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                    <span>{dayStr.slice(8)}</span>
                    {dayBlocks.length > 0 && (
                      <span className="rounded bg-df-primary/15 px-1.5 py-0.5 text-[10px] text-df-primary">
                        {dayBlocks.length}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1">
                    {dayBlocks.slice(0, 2).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => openEditDialog(b)}
                        className="block w-full truncate rounded bg-df-bg px-1.5 py-0.5 text-left text-[11px] hover:bg-df-hover"
                      >
                        {formatTimeInZone(b.startAt, timezone, timeFormat)} {b.task.title}
                      </button>
                    ))}
                    {dayDeadlines.slice(0, 1).map((d) => (
                      <div
                        key={d.id}
                        className="truncate rounded bg-df-secondary/15 px-1.5 py-0.5 text-[10px] text-df-secondary"
                      >
                        Due: {d.title}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-3 lg:col-span-2">
              <h2 className="text-base font-semibold">
                Scheduled Time Blocks ({schedules.length})
              </h2>
              {schedules.length === 0 ? (
                <div className="rounded-xl border border-df-border bg-df-card p-8 text-center text-sm text-df-muted">
                  No time blocks scheduled for {anchorDate}.
                </div>
              ) : (
                schedules.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl border border-df-border bg-df-card p-4 shadow-df-sm"
                    style={{
                      borderLeftWidth: 4,
                      borderLeftColor: s.task.category?.color ?? '#22C55E',
                    }}
                  >
                    <div>
                      <div className="font-medium">{s.task.title}</div>
                      <div className="mt-1 text-xs text-df-muted">
                        {formatDateInZone(s.startAt, timezone)}{' '}
                        {formatTimeInZone(s.startAt, timezone, timeFormat)} →{' '}
                        {formatTimeInZone(s.endAt, timezone, timeFormat)} · {s.scheduleStatus}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditDialog(s)}
                        aria-label="Edit time block"
                        className="rounded-lg p-2 text-df-muted hover:text-df-text"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(s.id)}
                        aria-label="Remove time block"
                        className="rounded-lg p-2 text-df-muted hover:text-df-error"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Calendar className="h-4 w-4 text-df-secondary" aria-hidden="true" />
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
                      Due {formatDateInZone(d.dueAt, timezone)}{' '}
                      {formatTimeInZone(d.dueAt, timezone, timeFormat)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Edit Schedule Dialog */}
      <Dialog
        open={Boolean(editingBlock)}
        onClose={() => setEditingBlock(null)}
        title="Edit Scheduled Block"
        description={editingBlock?.task.title}
      >
        <form onSubmit={handleUpdateBlock} className="space-y-4">
          <Input
            label="Start Time"
            type="datetime-local"
            required
            value={editStartAt}
            onChange={(e) => setEditStartAt(e.target.value)}
          />
          <Input
            label="End Time"
            type="datetime-local"
            required
            value={editEndAt}
            onChange={(e) => setEditEndAt(e.target.value)}
          />
          <Select
            label="Schedule Status"
            value={editStatus}
            onChange={(e) => setEditStatus(e.target.value)}
          >
            <option value="PLANNED">Planned</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEditingBlock(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={editSaving}>
              Save Block
            </Button>
          </div>
        </form>
      </Dialog>
    </AppShell>
  );
}
