'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FolderKanban, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface ProjectSummary {
  id: string;
  name: string;
  description: string | null;
  status: string;
  deadline: string | null;
  totalTasks: number;
  completedTasks: number;
  progressPercentage: number;
}

interface ProjectDetail extends ProjectSummary {
  kanban: Record<string, Array<{ id: string; title: string; priority: string }>>;
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selected, setSelected] = useState<ProjectDetail | null>(null);
  const [name, setName] = useState('');
  const [deadline, setDeadline] = useState('');

  const loadProjects = useCallback(async () => {
    const res = await apiFetch<ProjectSummary[]>('/projects');
    setProjects(res);
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await apiFetch('/projects', {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        deadline: deadline || undefined,
      }),
    });
    setName('');
    setDeadline('');
    await loadProjects();
  };

  const openProject = async (id: string) => {
    const detail = await apiFetch<ProjectDetail>(`/projects/${id}`);
    setSelected(detail);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this project?')) return;
    await apiFetch(`/projects/${id}`, { method: 'DELETE' });
    if (selected?.id === id) setSelected(null);
    await loadProjects();
  };

  const moveKanbanTask = async (taskId: string, nextStatus: string) => {
    await apiFetch(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    if (selected) await openProject(selected.id);
    await loadProjects();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Projects</h1>
          <p className="text-sm text-df-muted">
            Manage academic and personal projects with Kanban boards and milestones.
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
            placeholder="New project name..."
            className="flex-1 rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          />
          <input
            type="date"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-df-primary px-4 py-2 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Create Project</span>
          </button>
        </form>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <div
              key={p.id}
              onClick={() => openProject(p.id)}
              className={`cursor-pointer rounded-xl border p-5 transition-colors ${
                selected?.id === p.id
                  ? 'border-df-primary bg-df-card'
                  : 'border-df-border bg-df-card hover:border-df-secondary'
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2 font-semibold">
                  <FolderKanban className="h-4 w-4 text-df-primary" />
                  <span>{p.name}</span>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDelete(p.id);
                  }}
                  className="text-df-muted hover:text-df-error"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 text-xs text-df-muted">
                {p.completedTasks}/{p.totalTasks} tasks · {p.progressPercentage}%
                {p.deadline && ` · Due ${p.deadline.slice(0, 10)}`}
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-df-bg">
                <div
                  className="h-full bg-df-primary"
                  style={{ width: `${p.progressPercentage}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        {selected && (
          <div className="space-y-4 rounded-xl border border-df-border bg-df-card p-5">
            <h2 className="text-lg font-semibold">{selected.name} — Kanban Board</h2>
            <div className="grid gap-4 md:grid-cols-4">
              {(['PENDING', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED'] as const).map((col) => (
                <div key={col} className="rounded-lg border border-df-border bg-df-bg p-3">
                  <div className="mb-2 text-xs font-semibold text-df-muted">
                    {col.replace('_', ' ')} ({selected.kanban[col]?.length ?? 0})
                  </div>
                  <div className="space-y-2">
                    {(selected.kanban[col] ?? []).map((t) => (
                      <div
                        key={t.id}
                        className="rounded-lg border border-df-border bg-df-card p-2.5 text-xs"
                      >
                        <div className="font-medium">{t.title}</div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {col !== 'IN_PROGRESS' && (
                            <button
                              onClick={() => moveKanbanTask(t.id, 'IN_PROGRESS')}
                              className="rounded bg-df-secondary/15 px-1.5 py-0.5 text-[10px] text-df-secondary"
                            >
                              In Progress
                            </button>
                          )}
                          {col !== 'COMPLETED' && (
                            <button
                              onClick={() => moveKanbanTask(t.id, 'COMPLETED')}
                              className="rounded bg-df-primary/15 px-1.5 py-0.5 text-[10px] text-df-primary"
                            >
                              Complete
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
