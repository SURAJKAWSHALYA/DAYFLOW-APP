'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Check, Flame, Plus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface HabitItem {
  id: string;
  name: string;
  description: string | null;
  frequency: string;
  currentStreak: number;
  bestStreak: number;
  consistencyRate: number;
  todayStatus: string | null;
}

export default function HabitsPage() {
  const [habits, setHabits] = useState<HabitItem[]>([]);
  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState('DAILY');

  const loadHabits = useCallback(async () => {
    const res = await apiFetch<HabitItem[]>('/habits');
    setHabits(res);
  }, []);

  useEffect(() => {
    loadHabits();
  }, [loadHabits]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await apiFetch('/habits', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim(), frequency }),
    });
    setName('');
    await loadHabits();
  };

  const handleCheckIn = async (id: string) => {
    await apiFetch(`/habits/${id}/check-in`, {
      method: 'POST',
      body: JSON.stringify({ status: 'COMPLETED' }),
    });
    await loadHabits();
  };

  const handleArchive = async (id: string) => {
    await apiFetch(`/habits/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: false }),
    });
    await loadHabits();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Habits</h1>
          <p className="text-sm text-df-muted">
            Build daily consistency with timezone-aware streak tracking.
          </p>
        </div>

        <form
          onSubmit={handleCreate}
          className="flex flex-col gap-3 rounded-xl border border-df-border bg-df-card p-4 sm:flex-row"
        >
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Study daily, Exercise 30 mins, Read 20 pages..."
            className="flex-1 rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          />
          <select
            value={frequency}
            onChange={(e) => setFrequency(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          >
            <option value="DAILY">Daily</option>
            <option value="WEEKLY">Weekly</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-df-primary px-4 py-2 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Add Habit</span>
          </button>
        </form>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {habits.map((h) => {
            const done = h.todayStatus === 'COMPLETED';
            return (
              <div
                key={h.id}
                className="flex flex-col justify-between rounded-xl border border-df-border bg-df-card p-5"
              >
                <div>
                  <div className="flex items-start justify-between">
                    <h3 className="font-semibold">{h.name}</h3>
                    <button
                      onClick={() => handleArchive(h.id)}
                      className="text-df-muted hover:text-df-error"
                      title="Archive habit"
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center gap-4 text-xs text-df-muted">
                    <span className="inline-flex items-center gap-1 text-df-warning font-medium">
                      <Flame className="h-3.5 w-3.5" />
                      {h.currentStreak}d streak
                    </span>
                    <span>Best: {h.bestStreak}d</span>
                    <span>30d: {h.consistencyRate}%</span>
                  </div>
                </div>

                <button
                  onClick={() => !done && handleCheckIn(h.id)}
                  disabled={done}
                  className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium ${
                    done
                      ? 'bg-df-primary/20 text-df-primary'
                      : 'bg-df-primary text-white hover:opacity-90'
                  }`}
                >
                  <Check className="h-4 w-4" />
                  <span>{done ? 'Completed Today' : 'Check In Today'}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
