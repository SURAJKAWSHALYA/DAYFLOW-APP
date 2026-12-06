'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Pause, Play, Square, Timer } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface FocusOverview {
  todayCompletedMinutes: number;
  dailyFocusTarget: number;
  sessions: Array<{
    id: string;
    startedAt: string;
    durationMinutes: number;
    sessionType: string;
    status: string;
    task?: { title: string } | null;
  }>;
}

export default function FocusPage() {
  const [overview, setOverview] = useState<FocusOverview | null>(null);
  const [tasks, setTasks] = useState<Array<{ id: string; title: string }>>([]);
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [preset, setPreset] = useState<'POMODORO_25' | 'DEEP_50' | 'CUSTOM' | 'BREAK'>('POMODORO_25');
  const [customMinutes, setCustomMinutes] = useState(30);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const loadFocus = useCallback(async () => {
    const [focusRes, taskRes] = await Promise.all([
      apiFetch<FocusOverview>('/focus/sessions'),
      apiFetch<{ items: Array<{ id: string; title: string }> }>('/tasks?limit=100'),
    ]);
    setOverview(focusRes);
    setTasks(taskRes.items);
  }, []);

  useEffect(() => {
    loadFocus();
  }, [loadFocus]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [running]);

  const selectPreset = (p: typeof preset) => {
    if (activeSessionId) return;
    setPreset(p);
    if (p === 'POMODORO_25') setSecondsLeft(25 * 60);
    else if (p === 'DEEP_50') setSecondsLeft(50 * 60);
    else if (p === 'BREAK') setSecondsLeft(5 * 60);
    else setSecondsLeft(customMinutes * 60);
  };

  const handleStart = async () => {
    const mins =
      preset === 'POMODORO_25'
        ? 25
        : preset === 'DEEP_50'
          ? 50
          : preset === 'BREAK'
            ? 5
            : customMinutes;
    const session = await apiFetch<{ id: string }>('/focus/sessions/start', {
      method: 'POST',
      body: JSON.stringify({
        sessionType: preset,
        plannedMinutes: mins,
        taskId: selectedTaskId || undefined,
      }),
    });
    setActiveSessionId(session.id);
    setSecondsLeft(mins * 60);
    setRunning(true);
  };

  const handleComplete = async () => {
    if (!activeSessionId) return;
    const plannedSecs =
      (preset === 'POMODORO_25' ? 25 : preset === 'DEEP_50' ? 50 : preset === 'BREAK' ? 5 : customMinutes) * 60;
    const elapsedMins = Math.max(1, Math.round((plannedSecs - secondsLeft) / 60));
    await apiFetch(`/focus/sessions/${activeSessionId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ durationMinutes: elapsedMins }),
    });
    setRunning(false);
    setActiveSessionId(null);
    selectPreset(preset);
    await loadFocus();
  };

  const handleInterrupt = async () => {
    if (!activeSessionId) return;
    await apiFetch(`/focus/sessions/${activeSessionId}/interrupt`, {
      method: 'POST',
      body: JSON.stringify({ distractionCount: 1 }),
    });
    setRunning(false);
    setActiveSessionId(null);
    await loadFocus();
  };

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Focus Room</h1>
          <p className="text-sm text-df-muted">
            Pomodoro (25/5), Deep Work (50/10), and custom focus sessions linked directly to your tasks.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="flex flex-col items-center rounded-2xl border border-df-border bg-df-card p-8 lg:col-span-2">
            <div className="mb-6 flex flex-wrap justify-center gap-2 text-xs font-medium">
              {[
                { id: 'POMODORO_25', label: 'Pomodoro 25m' },
                { id: 'DEEP_50', label: 'Deep Work 50m' },
                { id: 'BREAK', label: 'Break 5m' },
                { id: 'CUSTOM', label: 'Custom' },
              ].map((p) => (
                <button
                  key={p.id}
                  onClick={() => selectPreset(p.id as typeof preset)}
                  className={`rounded-lg px-3 py-1.5 ${
                    preset === p.id
                      ? 'bg-df-primary text-white'
                      : 'border border-df-border bg-df-bg text-df-muted'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {preset === 'CUSTOM' && !activeSessionId && (
              <div className="mb-4 flex items-center gap-2 text-sm">
                <label className="text-df-muted">Minutes:</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={customMinutes}
                  onChange={(e) => {
                    const val = Number(e.target.value) || 25;
                    setCustomMinutes(val);
                    setSecondsLeft(val * 60);
                  }}
                  className="w-20 rounded-lg border border-df-border bg-df-bg px-2 py-1 text-center"
                />
              </div>
            )}

            <div className="my-4 font-mono text-6xl font-bold tracking-wider text-df-text">
              {mm}:{ss}
            </div>

            <select
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              disabled={Boolean(activeSessionId)}
              className="mb-6 w-full max-w-sm rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
            >
              <option value="">General Focus (no specific task)</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>

            <div className="flex gap-3">
              {!activeSessionId ? (
                <button
                  onClick={handleStart}
                  className="inline-flex items-center gap-2 rounded-xl bg-df-primary px-6 py-3 text-sm font-semibold text-white hover:opacity-90"
                >
                  <Play className="h-4 w-4" />
                  <span>Start Session</span>
                </button>
              ) : (
                <>
                  <button
                    onClick={() => setRunning((r) => !r)}
                    className="inline-flex items-center gap-2 rounded-xl border border-df-border bg-df-bg px-5 py-3 text-sm font-medium"
                  >
                    {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    <span>{running ? 'Pause' : 'Resume'}</span>
                  </button>
                  <button
                    onClick={handleComplete}
                    className="inline-flex items-center gap-2 rounded-xl bg-df-primary px-5 py-3 text-sm font-semibold text-white"
                  >
                    <span>Complete & Log</span>
                  </button>
                  <button
                    onClick={handleInterrupt}
                    className="inline-flex items-center gap-2 rounded-xl bg-df-error/15 px-4 py-3 text-sm font-medium text-df-error"
                  >
                    <Square className="h-4 w-4" />
                    <span>Interrupt</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-2xl border border-df-border bg-df-card p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Timer className="h-4 w-4 text-df-primary" />
              Today&apos;s Focus Target
            </h2>
            {overview && (
              <>
                <div className="text-2xl font-bold">
                  {overview.todayCompletedMinutes} / {overview.dailyFocusTarget} min
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-df-bg">
                  <div
                    className="h-full bg-df-primary"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (overview.todayCompletedMinutes / overview.dailyFocusTarget) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
                <h3 className="pt-3 text-sm font-semibold">Recent Sessions</h3>
                <div className="space-y-2">
                  {overview.sessions.slice(0, 6).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between rounded-lg bg-df-bg px-3 py-2 text-xs"
                    >
                      <span className="truncate">{s.task?.title ?? s.sessionType}</span>
                      <span className="ml-2 shrink-0 text-df-muted">
                        {s.durationMinutes}m · {s.status}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
