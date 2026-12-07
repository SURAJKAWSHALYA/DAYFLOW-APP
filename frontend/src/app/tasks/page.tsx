'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Button, ConfirmDialog, ErrorState, PageHeader, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/api';

interface Category {
  id: string;
  name: string;
  color: string;
}

interface TaskItem {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  dueAt: string | null;
  isOverdue: boolean;
  category: Category | null;
  subtasks: Array<{ id: string; title: string; status: string }>;
}

export default function TasksPage() {
  const toast = useToast();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [categoryId, setCategoryId] = useState('');
  const [estimatedMinutes, setEstimatedMinutes] = useState('45');
  const [dueAt, setDueAt] = useState('');
  const [recurFreq, setRecurFreq] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (search.trim()) params.set('search', search.trim());

      const [taskRes, catRes] = await Promise.all([
        apiFetch<{ items: TaskItem[] }>(`/tasks?${params.toString()}`),
        apiFetch<Category[]>('/categories'),
      ]);
      setTasks(taskRes.items);
      setCategories(catRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, categoryFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const onChanged = () => loadData();
    window.addEventListener('dayflow:data-changed', onChanged);
    return () => window.removeEventListener('dayflow:data-changed', onChanged);
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description || undefined,
          priority,
          categoryId: categoryId || undefined,
          estimatedMinutes: estimatedMinutes ? Number(estimatedMinutes) : undefined,
          dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
          recurringRule: recurFreq
            ? {
                frequency: recurFreq,
                interval: 1,
                startsAt: new Date().toISOString(),
              }
            : undefined,
        }),
      });
      setTitle('');
      setDescription('');
      setDueAt('');
      setRecurFreq('');
      setShowCreate(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task');
    }
  };

  const handleComplete = async (id: string) => {
    try {
      await apiFetch(`/tasks/${id}/complete`, { method: 'POST', body: JSON.stringify({}) });
      toast.success('Task completed.');
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not complete task';
      setError(msg);
      toast.error(msg);
    }
  };

  const handleReopen = async (id: string) => {
    try {
      await apiFetch(`/tasks/${id}/reopen`, { method: 'POST' });
      toast.success('Task reopened.');
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not reopen task';
      setError(msg);
      toast.error(msg);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetId) return;
    setDeleting(true);
    try {
      await apiFetch(`/tasks/${deleteTargetId}`, { method: 'DELETE' });
      setDeleteTargetId(null);
      toast.success('Task deleted.');
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete task';
      setError(msg);
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  const priorityBadge = (p: string) => {
    if (p === 'CRITICAL') return 'bg-df-error/15 text-df-error';
    if (p === 'HIGH') return 'bg-df-warning/15 text-df-warning';
    if (p === 'MEDIUM') return 'bg-df-secondary/15 text-df-secondary';
    return 'bg-df-muted/15 text-df-muted';
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="My Tasks"
          description="Organize priorities, categories, deadlines, and recurring responsibilities."
          actions={
            <Button onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>New Task</span>
            </Button>
          }
        />

        {error && <ErrorState message={error} onRetry={loadData} />}

        {showCreate && (
          <form
            onSubmit={handleCreate}
            className="space-y-4 rounded-xl border border-df-border bg-df-card p-5"
          >
            <h2 className="text-base font-semibold">Create Task</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-df-muted">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Review Operating Systems notes"
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-df-muted">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-df-muted">Category</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-df-muted">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                >
                  <option value="CRITICAL">Critical</option>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-df-muted">Est. Minutes</label>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={estimatedMinutes}
                  onChange={(e) => setEstimatedMinutes(e.target.value)}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-df-muted">Due Date & Time</label>
                <input
                  type="datetime-local"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-df-muted">Recurrence</label>
                <select
                  value={recurFreq}
                  onChange={(e) => setRecurFreq(e.target.value)}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                >
                  <option value="">One-time task</option>
                  <option value="DAILY">Daily</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-df-border px-4 py-2 text-sm text-df-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-df-primary px-4 py-2 text-sm font-medium text-white"
              >
                Save Task
              </button>
            </div>
          </form>
        )}

        {/* Filters */}
        <div className="grid gap-3 rounded-xl border border-df-border bg-df-card p-4 sm:grid-cols-4">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-df-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks..."
              className="w-full rounded-lg border border-df-border bg-df-bg py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
            <option value="DEFERRED">Deferred</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          >
            <option value="">All Priorities</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {/* Task List */}
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-df-card" />
            ))}
          </div>
        ) : tasks.length === 0 ? (
          <div className="rounded-xl border border-df-border bg-df-card p-10 text-center text-sm text-df-muted">
            No tasks match your filters. Create one to get started!
          </div>
        ) : (
          <div className="space-y-2">
            {tasks.map((t) => {
              const isDone = t.status === 'COMPLETED';
              return (
                <div
                  key={t.id}
                  className="flex flex-col gap-3 rounded-xl border border-df-border bg-df-card p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => (isDone ? handleReopen(t.id) : handleComplete(t.id))}
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                        isDone
                          ? 'border-df-primary bg-df-primary text-white'
                          : 'border-df-muted hover:border-df-primary'
                      }`}
                      title={isDone ? 'Reopen task' : 'Complete task'}
                    >
                      {isDone && <Check className="h-3.5 w-3.5" />}
                    </button>
                    <div>
                      <div className={`font-medium ${isDone ? 'line-through text-df-muted' : ''}`}>
                        {t.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        <span className={`rounded px-2 py-0.5 font-medium ${priorityBadge(t.priority)}`}>
                          {t.priority}
                        </span>
                        <span className="rounded bg-df-bg px-2 py-0.5 text-df-muted">
                          {t.status}
                        </span>
                        {t.category && (
                          <span
                            className="rounded px-2 py-0.5 font-medium"
                            style={{
                              backgroundColor: `${t.category.color}20`,
                              color: t.category.color,
                            }}
                          >
                            {t.category.name}
                          </span>
                        )}
                        {t.estimatedMinutes && (
                          <span className="inline-flex items-center gap-1 text-df-muted">
                            <Clock className="h-3 w-3" />
                            {t.estimatedMinutes}m
                          </span>
                        )}
                        {t.dueAt && (
                          <span
                            className={`inline-flex items-center gap-1 ${
                              t.isOverdue ? 'font-semibold text-df-error' : 'text-df-muted'
                            }`}
                          >
                            {t.isOverdue && <AlertTriangle className="h-3 w-3" />}
                            Due {new Date(t.dueAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center">
                    {isDone && (
                      <button
                        onClick={() => handleReopen(t.id)}
                        aria-label="Reopen task"
                        className="rounded-lg border border-df-border p-2 text-df-muted transition-colors hover:bg-df-hover hover:text-df-text"
                        title="Reopen"
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      onClick={() => setDeleteTargetId(t.id)}
                      aria-label="Delete task"
                      className="rounded-lg border border-df-border p-2 text-df-muted transition-colors hover:bg-df-hover hover:text-df-error"
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Task"
        message="Are you sure you want to delete this task and its subtasks?"
        confirmLabel="Delete"
        loading={deleting}
      />
    </AppShell>
  );
}
