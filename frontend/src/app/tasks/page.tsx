'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Button,
  ConfirmDialog,
  Dialog,
  ErrorState,
  Input,
  PageHeader,
  Select,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateInZone, formatTimeInZone } from '@/lib/date-utils';

interface Category {
  id: string;
  name: string;
  color: string;
}

interface ProjectSummary {
  id: string;
  name: string;
}

interface SubtaskItem {
  id: string;
  title: string;
  status: string;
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
  workflowSpace?: string;
  personaTag?: string | null;
  recurringRuleId: string | null;
  categoryId: string | null;
  projectId: string | null;
  category?: Category | null;
  project?: ProjectSummary | null;
  subtasks?: SubtaskItem[];
  subtaskStats?: { total: number; completed: number; progressPercentage: number };
}

export default function TasksPage() {
  const { user } = useAuth();
  const toast = useToast();
  const timezone = user?.timezone ?? 'UTC';
  const timeFormat = user?.preferences?.timeFormat ?? '24H';

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [spaceFilter, setSpaceFilter] = useState('');
  const [personaTagFilter, setPersonaTagFilter] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'dueAt' | 'priority' | 'createdAt' | 'title'>('dueAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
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
  const [projectId, setProjectId] = useState('');
  const [estimatedMinutes, setEstimatedMinutes] = useState('45');
  const [dueAt, setDueAt] = useState('');
  const [recurFreq, setRecurFreq] = useState('');
  const [workflowSpace, setWorkflowSpace] = useState<'PERSONAL' | 'PROFESSIONAL'>('PERSONAL');
  const [personaTag, setPersonaTag] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit & Subtasks modal
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPriority, setEditPriority] = useState('MEDIUM');
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editProjectId, setEditProjectId] = useState('');
  const [editMinutes, setEditMinutes] = useState('');
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (projectFilter) params.set('projectId', projectFilter);
      if (spaceFilter) params.set('workflowSpace', spaceFilter);
      if (personaTagFilter) params.set('personaTag', personaTagFilter);
      if (overdueOnly) params.set('overdueOnly', 'true');
      params.set('sortBy', sortBy);
      params.set('sortOrder', sortOrder);
      if (debouncedSearch) params.set('search', debouncedSearch);

      const [taskRes, catRes, projRes] = await Promise.all([
        apiFetch<{ items: TaskItem[] }>(`/tasks?${params.toString()}`),
        apiFetch<Category[]>('/categories'),
        apiFetch<ProjectSummary[]>('/projects'),
      ]);
      setTasks(taskRes.items);
      setCategories(catRes);
      setProjects(projRes);
      setEditingTask((prev) =>
        prev ? (taskRes.items.find((t) => t.id === prev.id) ?? null) : null,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  }, [
    statusFilter,
    priorityFilter,
    categoryFilter,
    projectFilter,
    spaceFilter,
    personaTagFilter,
    overdueOnly,
    sortBy,
    sortOrder,
    debouncedSearch,
  ]);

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
    setCreating(true);
    setError('');
    try {
      await apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description || undefined,
          priority,
          categoryId: categoryId || undefined,
          projectId: projectId || undefined,
          workflowSpace,
          personaTag: personaTag || undefined,
          estimatedMinutes: Number(estimatedMinutes) || 30,
          dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
          ...(recurFreq
            ? {
                recurringRule: {
                  frequency: recurFreq,
                  interval: 1,
                },
              }
            : {}),
        }),
      });
      setTitle('');
      setDescription('');
      setCategoryId('');
      setProjectId('');
      setDueAt('');
      setRecurFreq('');
      setShowCreate(false);
      toast.success('Task created.');
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create task';
      setError(msg);
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (t: TaskItem) => {
    setEditingTask(t);
    setEditTitle(t.title);
    setEditDescription(t.description ?? '');
    setEditPriority(t.priority);
    setEditCategoryId(t.categoryId ?? '');
    setEditProjectId(t.projectId ?? '');
    setEditMinutes(t.estimatedMinutes ? String(t.estimatedMinutes) : '');
    setNewSubtaskTitle('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask || !editTitle.trim()) return;
    setSavingEdit(true);
    try {
      await apiFetch(`/tasks/${editingTask.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDescription || null,
          priority: editPriority,
          categoryId: editCategoryId || null,
          projectId: editProjectId || null,
          estimatedMinutes: editMinutes ? Number(editMinutes) : null,
        }),
      });
      toast.success('Task updated.');
      setEditingTask(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update task');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask || !newSubtaskTitle.trim()) return;
    try {
      await apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: newSubtaskTitle.trim(),
          parentTaskId: editingTask.id,
          priority: editingTask.priority,
        }),
      });
      setNewSubtaskTitle('');
      toast.success('Subtask added.');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add subtask');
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
          description="Organize priorities, categories, projects, subtasks, deadlines, and recurring responsibilities."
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
            className="space-y-4 rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
          >
            <h2 className="text-base font-semibold">Create Task</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Input
                  label="Title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Finalize quarterly roadmap"
                />
              </div>
              <div className="sm:col-span-2">
                <Input
                  label="Description"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional details..."
                />
              </div>
              <Select
                label="Priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </Select>
              <Select
                label="Category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              <Select
                label="Project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">No Project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Input
                label="Estimated Minutes"
                type="number"
                min={5}
                max={480}
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(e.target.value)}
              />
              <Input
                label="Due Date & Time"
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
              />
              <Select
                label="Recurrence"
                value={recurFreq}
                onChange={(e) => setRecurFreq(e.target.value)}
              >
                <option value="">One-time</option>
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
              </Select>
              <Select
                label="Workflow Space"
                value={workflowSpace}
                onChange={(e) => setWorkflowSpace(e.target.value as 'PERSONAL' | 'PROFESSIONAL')}
              >
                <option value="PERSONAL">Personal</option>
                <option value="PROFESSIONAL">Work / Study / Client</option>
              </Select>
              <Select
                label="Persona Item Type"
                value={personaTag}
                onChange={(e) => setPersonaTag(e.target.value)}
              >
                <option value="">Standard Task</option>
                <option value="LECTURE">Lecture (Student)</option>
                <option value="ASSIGNMENT">Assignment (Student)</option>
                <option value="EXAM">Exam (Student)</option>
                <option value="REVISION">Revision / Study (Student)</option>
                <option value="MEETING">Meeting (Work / Client)</option>
                <option value="TEAM_COMMITMENT">Team Commitment (Employee)</option>
                <option value="DELIVERABLE">Client Deliverable (Freelancer)</option>
                <option value="CLIENT_DEADLINE">Client Deadline (Freelancer)</option>
                <option value="BUSINESS_TASK">Business Task (Entrepreneur)</option>
                <option value="APPOINTMENT">Appointment (General)</option>
              </Select>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={creating}>
                Save Task
              </Button>
            </div>
          </form>
        )}

        {/* Filters & Sorting */}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-df-border bg-df-card p-3 shadow-df-sm">
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="absolute left-3 top-2.5 h-4 w-4 text-df-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search tasks"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks..."
              className="w-full rounded-lg border border-df-border bg-df-bg py-1.5 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="DEFERRED">Deferred</option>
            <option value="COMPLETED">Completed</option>
          </select>
          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-sm"
          >
            <option value="">All Priorities</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-sm"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-sm"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by workflow space"
            value={spaceFilter}
            onChange={(e) => setSpaceFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-sm"
          >
            <option value="">All Spaces (Combined)</option>
            <option value="PERSONAL">Personal Only</option>
            <option value="PROFESSIONAL">Work / Study Only</option>
          </select>
          <select
            aria-label="Filter by persona item type"
            value={personaTagFilter}
            onChange={(e) => setPersonaTagFilter(e.target.value)}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-sm"
          >
            <option value="">All Item Types</option>
            <option value="ASSIGNMENT">Assignment</option>
            <option value="LECTURE">Lecture</option>
            <option value="EXAM">Exam</option>
            <option value="REVISION">Revision</option>
            <option value="MEETING">Meeting</option>
            <option value="TEAM_COMMITMENT">Team Commitment</option>
            <option value="DELIVERABLE">Deliverable</option>
            <option value="CLIENT_DEADLINE">Client Deadline</option>
            <option value="BUSINESS_TASK">Business Task</option>
            <option value="APPOINTMENT">Appointment</option>
          </select>
          <select
            aria-label="Sort tasks by"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [field, order] = e.target.value.split(':') as [
                'dueAt' | 'priority' | 'createdAt' | 'title',
                'asc' | 'desc',
              ];
              setSortBy(field);
              setSortOrder(order);
            }}
            className="rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-sm"
          >
            <option value="dueAt:asc">Sort: Due Soonest</option>
            <option value="priority:asc">Sort: Highest Priority</option>
            <option value="createdAt:desc">Sort: Newest First</option>
            <option value="title:asc">Sort: Title (A–Z)</option>
          </select>
          <label className="flex items-center gap-1.5 text-xs font-medium text-df-muted">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
            />
            <span>Overdue only</span>
          </label>
        </div>

        {/* Task List */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 animate-pulse rounded-xl border border-df-border bg-df-card"
              />
            ))}
          </div>
        ) : tasks.length === 0 ? (
          <div className="rounded-xl border border-df-border bg-df-card p-10 text-center text-sm text-df-muted">
            No tasks match your filters. Create a new task to get started.
          </div>
        ) : (
          <div className="space-y-2.5">
            {tasks.map((t) => {
              const isDone = t.status === 'COMPLETED';
              return (
                <div
                  key={t.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-df-border bg-df-card p-4 shadow-df-sm sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => (isDone ? handleReopen(t.id) : handleComplete(t.id))}
                      aria-label={isDone ? `Reopen ${t.title}` : `Complete ${t.title}`}
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                        isDone
                          ? 'border-df-primary bg-df-primary text-white'
                          : 'border-df-border hover:border-df-primary'
                      }`}
                    >
                      {isDone && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    </button>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-medium ${isDone ? 'line-through text-df-muted' : ''}`}
                        >
                          {t.title}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-medium ${priorityBadge(t.priority)}`}
                        >
                          {t.priority}
                        </span>
                        {t.category && (
                          <span
                            className="rounded px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: `${t.category.color}20`,
                              color: t.category.color,
                            }}
                          >
                            {t.category.name}
                          </span>
                        )}
                        {t.project && (
                          <span className="rounded bg-df-bg px-2 py-0.5 text-[11px] text-df-muted">
                            {t.project.name}
                          </span>
                        )}
                        {t.workflowSpace === 'PROFESSIONAL' && (
                          <span className="rounded bg-df-primary/10 px-2 py-0.5 text-[11px] font-medium text-df-primary">
                            Work/Study
                          </span>
                        )}
                        {t.personaTag && (
                          <span className="rounded bg-df-secondary/10 px-2 py-0.5 text-[11px] font-medium text-df-secondary">
                            {t.personaTag}
                          </span>
                        )}
                        {t.recurringRuleId && (
                          <span className="inline-flex items-center gap-1 rounded bg-df-secondary/15 px-2 py-0.5 text-[11px] text-df-secondary">
                            <Repeat className="h-3 w-3" aria-hidden="true" />
                            Recurring
                          </span>
                        )}
                        {t.isOverdue && (
                          <span className="inline-flex items-center gap-1 rounded bg-df-error/15 px-2 py-0.5 text-[11px] font-semibold text-df-error">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            Overdue
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-df-muted">
                        <span>Status: {t.status}</span>
                        {t.estimatedMinutes && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {t.estimatedMinutes}m
                          </span>
                        )}
                        {t.dueAt && (
                          <span>
                            Due {formatDateInZone(t.dueAt, timezone)}{' '}
                            {formatTimeInZone(t.dueAt, timezone, timeFormat)}
                          </span>
                        )}
                        {t.subtaskStats && t.subtaskStats.total > 0 && (
                          <span>
                            Subtasks: {t.subtaskStats.completed}/{t.subtaskStats.total} (
                            {t.subtaskStats.progressPercentage}%)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => openEditModal(t)}
                      aria-label={`Edit ${t.title}`}
                      className="rounded-lg border border-df-border p-2 text-df-muted transition-colors hover:bg-df-hover hover:text-df-text"
                      title="Edit & Subtasks"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {isDone && (
                      <button
                        type="button"
                        onClick={() => handleReopen(t.id)}
                        aria-label="Reopen task"
                        className="rounded-lg border border-df-border p-2 text-df-muted transition-colors hover:bg-df-hover hover:text-df-text"
                        title="Reopen"
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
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

      {/* Edit & Subtasks Dialog */}
      <Dialog
        open={Boolean(editingTask)}
        onClose={() => setEditingTask(null)}
        title="Edit Task & Subtasks"
        maxWidthClass="max-w-lg"
      >
        {editingTask && (
          <div className="space-y-5">
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <Input
                label="Title"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
              <Input
                label="Description"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Priority"
                  value={editPriority}
                  onChange={(e) => setEditPriority(e.target.value)}
                >
                  <option value="CRITICAL">Critical</option>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </Select>
                <Input
                  label="Est. Minutes"
                  type="number"
                  min={5}
                  max={480}
                  value={editMinutes}
                  onChange={(e) => setEditMinutes(e.target.value)}
                />
                <Select
                  label="Category"
                  value={editCategoryId}
                  onChange={(e) => setEditCategoryId(e.target.value)}
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Project"
                  value={editProjectId}
                  onChange={(e) => setEditProjectId(e.target.value)}
                >
                  <option value="">No Project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="outline" size="sm" onClick={() => setEditingTask(null)}>
                  Close
                </Button>
                <Button type="submit" size="sm" loading={savingEdit}>
                  Save Changes
                </Button>
              </div>
            </form>

            <div className="border-t border-df-border pt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-df-muted">
                Subtasks ({editingTask.subtaskStats?.completed ?? 0}/
                {editingTask.subtaskStats?.total ?? 0})
              </h3>
              {editingTask.subtasks && editingTask.subtasks.length > 0 && (
                <ul className="mb-3 space-y-1.5">
                  {editingTask.subtasks.map((st) => {
                    const stDone = st.status === 'COMPLETED';
                    return (
                      <li
                        key={st.id}
                        className="flex items-center justify-between rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-xs"
                      >
                        <span className={stDone ? 'line-through text-df-muted' : ''}>
                          {st.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => (stDone ? handleReopen(st.id) : handleComplete(st.id))}
                          className="font-medium text-df-primary hover:underline"
                        >
                          {stDone ? 'Reopen' : 'Done'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <form onSubmit={handleAddSubtask} className="flex gap-2">
                <input
                  type="text"
                  aria-label="New subtask title"
                  value={newSubtaskTitle}
                  onChange={(e) => setNewSubtaskTitle(e.target.value)}
                  placeholder="Add a subtask..."
                  className="flex-1 rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-xs"
                />
                <Button type="submit" size="sm" variant="secondary">
                  Add
                </Button>
              </form>
            </div>
          </div>
        )}
      </Dialog>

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
