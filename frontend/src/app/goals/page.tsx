'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Plus, Target, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Milestone {
  id: string;
  title: string;
  status: 'PENDING' | 'COMPLETED';
  targetDate: string | null;
}

interface GoalItem {
  id: string;
  title: string;
  description: string | null;
  goalType: string;
  targetDate: string | null;
  progressPercentage: number;
  milestones: Milestone[];
}

export default function GoalsPage() {
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [title, setTitle] = useState('');
  const [goalType, setGoalType] = useState('SHORT_TERM');
  const [targetDate, setTargetDate] = useState('');
  const [milestoneInputs, setMilestoneInputs] = useState<Record<string, string>>({});

  const loadGoals = useCallback(async () => {
    const res = await apiFetch<GoalItem[]>('/goals');
    setGoals(res);
  }, []);

  useEffect(() => {
    loadGoals();
  }, [loadGoals]);

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await apiFetch('/goals', {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(),
        goalType,
        targetDate: targetDate || undefined,
      }),
    });
    setTitle('');
    setTargetDate('');
    await loadGoals();
  };

  const handleAddMilestone = async (goalId: string) => {
    const mTitle = milestoneInputs[goalId]?.trim();
    if (!mTitle) return;
    await apiFetch(`/goals/${goalId}/milestones`, {
      method: 'POST',
      body: JSON.stringify({ title: mTitle }),
    });
    setMilestoneInputs((prev) => ({ ...prev, [goalId]: '' }));
    await loadGoals();
  };

  const handleToggleMilestone = async (m: Milestone) => {
    await apiFetch(`/milestones/${m.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: m.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED',
      }),
    });
    await loadGoals();
  };

  const handleDeleteGoal = async (id: string) => {
    if (!confirm('Delete this goal?')) return;
    await apiFetch(`/goals/${id}`, { method: 'DELETE' });
    await loadGoals();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Goals & Milestones</h1>
          <p className="text-sm text-df-muted">
            Break short-term, medium-term, and long-term ambitions into achievable milestones.
          </p>
        </div>

        <form
          onSubmit={handleCreateGoal}
          className="grid gap-3 rounded-xl border border-df-border bg-df-card p-4 sm:grid-cols-4"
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
            value={goalType}
            onChange={(e) => setGoalType(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          >
            <option value="SHORT_TERM">Short-term</option>
            <option value="MEDIUM_TERM">Medium-term</option>
            <option value="LONG_TERM">Long-term</option>
          </select>
          <div className="flex gap-2">
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="flex-1 rounded-lg border border-df-border bg-df-bg px-2 py-2 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-df-primary px-4 py-2 text-sm font-medium text-white"
            >
              <Plus className="h-4 w-4" />
              <span>Add</span>
            </button>
          </div>
        </form>

        <div className="grid gap-6 lg:grid-cols-2">
          {goals.map((g) => (
            <div key={g.id} className="space-y-4 rounded-xl border border-df-border bg-df-card p-5">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <Target className="h-4 w-4 text-df-primary" />
                    <h3 className="font-semibold">{g.title}</h3>
                  </div>
                  <div className="mt-1 text-xs text-df-muted">
                    {g.goalType.replace('_', ' ')}
                    {g.targetDate && ` · Target: ${g.targetDate.slice(0, 10)}`}
                  </div>
                </div>
                <button
                  onClick={() => handleDeleteGoal(g.id)}
                  className="text-df-muted hover:text-df-error"
                >
                  <Trash2 className="h-4 w-4" />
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

              <div className="space-y-2">
                {g.milestones.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => handleToggleMilestone(m)}
                    className="flex w-full items-center gap-2.5 rounded-lg border border-df-border bg-df-bg px-3 py-2 text-left text-sm"
                  >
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
                  </button>
                ))}
              </div>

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
                <button
                  type="button"
                  onClick={() => handleAddMilestone(g.id)}
                  className="rounded-lg bg-df-secondary px-3 py-1.5 text-xs font-medium text-white"
                >
                  Add
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
