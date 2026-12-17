'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Calendar,
  CheckCircle2,
  Clock,
  FolderKanban,
  LayoutDashboard,
  NotebookPen,
  Plus,
  Target,
  Timer,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatDateInZone, formatTimeInZone } from '@/lib/date-utils';
import { useAuth } from '@/lib/auth-context';
import { Button, Input, Select, useToast } from '@/components/ui';

type PersonaModeKey = 'GENERAL' | 'STUDENT' | 'EMPLOYEE' | 'FREELANCER' | 'ENTREPRENEUR';
type SpaceFilterKey = 'ALL' | 'PERSONAL' | 'PROFESSIONAL';

interface PersonaTaskSummary {
  id: string;
  title: string;
  priority: string;
  status: string;
  dueAt: string | null;
  workflowSpace?: string;
  personaTag?: string | null;
  project?: { id: string; name: string } | null;
}

interface PersonaProjectSummary {
  id: string;
  name: string;
  status: string;
  workflowSpace: string;
  projectKind: string | null;
  metadataJson?: Record<string, unknown> | null;
  deadline: string | null;
  totalTasks: number;
  completedTasks: number;
  progressPercentage: number;
}

interface PersonaOverviewPayload {
  todayLocal: string;
  timezone: string;
  activePersona: PersonaModeKey;
  enabledPersonas: PersonaModeKey[];
  workflowSpaceFilter: SpaceFilterKey;
  activeProfile: {
    mode: PersonaModeKey;
    label: string;
    shortLabel: string;
    tagline: string;
    recommendedRoutes: Array<{ href: string; label: string }>;
  };
  availablePersonas: Array<{
    mode: PersonaModeKey;
    label: string;
    shortLabel: string;
    tagline: string;
  }>;
  separation: {
    personal: {
      openCount: number;
      overdueCount: number;
      completedCount: number;
      estimatedMinutesOpen: number;
    };
    professional: {
      openCount: number;
      overdueCount: number;
      completedCount: number;
      estimatedMinutesOpen: number;
    };
    combinedOpen: number;
  };
  weeklyAnalytics: {
    productivityScore: number;
    focusHours: number;
    totalFocusMinutes: number;
    completionRate: number;
  };
  personaViews: {
    STUDENT: {
      subjects: PersonaProjectSummary[];
      lectures: Array<{ id: string; startAt: string; endAt: string; task: { title: string } }>;
      assignments: PersonaTaskSummary[];
      exams: PersonaTaskSummary[];
      revisions: PersonaTaskSummary[];
      attendance: {
        totalSessions: number;
        presentCount: number;
        lateCount: number;
        absentCount: number;
        excusedCount: number;
        attendanceRatePercentage: number | null;
        bySubject: Array<{
          subjectKey: string;
          courseTitle: string;
          total: number;
          attended: number;
          ratePercentage: number;
        }>;
      };
      recentAttendance: Array<{
        id: string;
        courseTitle: string;
        sessionDate: string;
        status: string;
      }>;
      studyAnalytics: {
        weeklyStudyMinutes: number;
        weeklyStudyHours: number;
        completedAssignmentsCount: number;
        upcomingExamsCount: number;
        attendanceRatePercentage: number | null;
      };
    };
    EMPLOYEE: {
      workProjects: PersonaProjectSummary[];
      meetings: Array<{ id: string; startAt: string; endAt: string; task: { title: string } }>;
      meetingTasks: PersonaTaskSummary[];
      workDeadlines: PersonaTaskSummary[];
      teamCommitments: PersonaTaskSummary[];
      workloadAnalytics: {
        weeklyFocusHours: number;
        professionalEstimatedHours: number;
        personalEstimatedHours: number;
        productivityScore: number;
      };
    };
    FREELANCER: {
      clientProjects: PersonaProjectSummary[];
      deliverables: PersonaTaskSummary[];
      clientDeadlines: PersonaTaskSummary[];
      timeTracking: Array<{
        projectId: string;
        projectName: string;
        clientName: string | null;
        trackedMinutes: number;
        trackedHours: number;
      }>;
      totalTrackedHoursWeek: number;
    };
    ENTREPRENEUR: {
      businessGoals: Array<{ id: string; title: string; progressPercentage: number; targetDate: string | null }>;
      projectMilestones: Array<{
        id: string;
        title: string;
        status: string;
        targetDate: string | null;
        goal?: { title: string } | null;
        project?: { name: string } | null;
      }>;
      completedMilestonesCount: number;
      businessTasks: PersonaTaskSummary[];
      ventureProjects: PersonaProjectSummary[];
      planningAnalytics: {
        productivityScore: number;
        weeklyFocusHours: number;
        taskCompletionRate: number;
      };
    };
    GENERAL: {
      personalGoals: Array<{ id: string; title: string; progressPercentage: number }>;
      dailyTasks: PersonaTaskSummary[];
      appointments: PersonaTaskSummary[];
      habitsSummary: { totalActive: number; completedToday: number };
      recentNotes: Array<{ id: string; title: string; noteType: string }>;
      personalProjects: PersonaProjectSummary[];
    };
  };
}

export function PersonaWorkspacePanel({ onPersonaChanged }: { onPersonaChanged?: () => void }) {
  const { user, refreshUser } = useAuth();
  const { success, error: showToastError } = useToast();
  const [payload, setPayload] = useState<PersonaOverviewPayload | null>(null);
  const [switching, setSwitching] = useState(false);

  // Student Attendance form state
  const [attCourse, setAttCourse] = useState('');
  const [attSubjectId, setAttSubjectId] = useState('');
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attStatus, setAttStatus] = useState<'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED'>('PRESENT');
  const [attSaving, setAttSaving] = useState(false);

  const timeFormat = user?.preferences?.timeFormat ?? '24H';

  const loadOverview = useCallback(async (spaceOverride?: SpaceFilterKey) => {
    try {
      const qs = spaceOverride ? `?space=${spaceOverride}` : '';
      const res = await Promise.resolve(
        apiFetch<PersonaOverviewPayload>(`/personas/overview${qs}`),
      );
      if (res && res.activePersona && res.personaViews) {
        setPayload(res);
      }
    } catch {
      // Non-fatal fallback for isolated tests or offline states
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (!payload) return null;

  const {
    activePersona,
    activeProfile,
    availablePersonas,
    workflowSpaceFilter,
    separation,
    personaViews,
    timezone,
  } = payload;

  const handleModeChange = async (
    nextPersona: PersonaModeKey,
    nextSpace: SpaceFilterKey = workflowSpaceFilter,
    seedStarterCategories = false,
  ) => {
    setSwitching(true);
    try {
      await apiFetch('/personas/mode', {
        method: 'PATCH',
        body: JSON.stringify({
          activePersona: nextPersona,
          workflowSpaceFilter: nextSpace,
          seedStarterCategories,
        }),
      });
      await loadOverview(nextSpace);
      if (typeof refreshUser === 'function') {
        await refreshUser();
      }
      onPersonaChanged?.();
      success(`Switched to ${nextPersona.toLowerCase()} mode.`);
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Failed to switch persona mode');
    } finally {
      setSwitching(false);
    }
  };

  const handleRecordAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attCourse.trim()) return;
    setAttSaving(true);
    try {
      await apiFetch('/personas/attendance', {
        method: 'POST',
        body: JSON.stringify({
          courseTitle: attCourse.trim(),
          subjectProjectId: attSubjectId || undefined,
          sessionDate: attDate,
          status: attStatus,
        }),
      });
      setAttCourse('');
      success('Attendance recorded.');
      await loadOverview();
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Failed to record attendance');
    } finally {
      setAttSaving(false);
    }
  };

  const handleDeleteAttendance = async (id: string) => {
    try {
      await apiFetch(`/personas/attendance/${id}`, { method: 'DELETE' });
      success('Attendance entry removed.');
      await loadOverview();
    } catch (err) {
      showToastError(err instanceof Error ? err.message : 'Failed to delete attendance');
    }
  };

  return (
    <section
      aria-label="Multi-Persona Productivity Workspace"
      className="space-y-4 rounded-xl border border-df-border bg-df-card p-5 shadow-df-sm"
    >
      {/* Header + Mode Switcher + Space Filter */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-df-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <LayoutDashboard className="h-4 w-4 text-df-primary" aria-hidden="true" />
            <h2 className="text-base font-semibold text-df-text">{activeProfile.label}</h2>
          </div>
          <p className="mt-0.5 text-xs text-df-muted">{activeProfile.tagline}</p>
        </div>

        <div className="flex flex-col items-end gap-2">
          <div role="tablist" aria-label="Productivity Persona Modes" className="flex flex-wrap gap-1.5">
            {availablePersonas.map((p) => {
              const isActive = p.mode === activePersona;
              return (
                <button
                  key={p.mode}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  disabled={switching}
                  onClick={() => void handleModeChange(p.mode)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-df-primary text-white'
                      : 'border border-df-border bg-df-bg text-df-muted hover:text-df-text'
                  }`}
                >
                  {p.shortLabel}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-df-muted">Workflow Scope:</span>
            {(['ALL', 'PROFESSIONAL', 'PERSONAL'] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                disabled={switching}
                onClick={() => void handleModeChange(activePersona, sp)}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  workflowSpaceFilter === sp
                    ? 'bg-df-secondary/20 text-df-secondary'
                    : 'border border-df-border text-df-muted hover:text-df-text'
                }`}
              >
                {sp === 'ALL' ? 'Combined' : sp === 'PROFESSIONAL' ? 'Work / Study' : 'Personal'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Personal vs Professional Workflow Separation Bar */}
      <div className="grid gap-3 text-xs sm:grid-cols-3">
        <div className="rounded-lg border border-df-border bg-df-bg p-3">
          <div className="text-df-muted">Work / Study / Client Queue</div>
          <div className="mt-1 text-sm font-semibold text-df-text">
            {separation.professional.openCount} open · {separation.professional.overdueCount} overdue
          </div>
          <div className="text-[11px] text-df-muted">
            {Math.round((separation.professional.estimatedMinutesOpen / 60) * 10) / 10}h est. ·{' '}
            {separation.professional.completedCount} done
          </div>
        </div>
        <div className="rounded-lg border border-df-border bg-df-bg p-3">
          <div className="text-df-muted">Personal Queue</div>
          <div className="mt-1 text-sm font-semibold text-df-text">
            {separation.personal.openCount} open · {separation.personal.overdueCount} overdue
          </div>
          <div className="text-[11px] text-df-muted">
            {Math.round((separation.personal.estimatedMinutesOpen / 60) * 10) / 10}h est. ·{' '}
            {separation.personal.completedCount} done
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-lg border border-df-border bg-df-bg p-3">
          <div className="text-df-muted">Quick Persona Setup</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={switching}
              onClick={() => void handleModeChange(activePersona, workflowSpaceFilter, true)}
            >
              Add Starter Categories
            </Button>
            {(activeProfile?.recommendedRoutes ?? []).slice(0, 2).map((r) => (
              <Link key={r.href} href={r.href} className="text-[11px] font-medium text-df-secondary hover:underline">
                {r.label} →
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Mode-Specific Dashboard Layout */}
      {activePersona === 'STUDENT' && (
        <div className="space-y-4">
          <div className="grid gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-lg border border-df-border bg-df-bg p-3">
              <div className="text-df-muted">Study Focus (7d)</div>
              <div className="mt-1 text-lg font-bold text-df-text">
                {personaViews.STUDENT.studyAnalytics.weeklyStudyHours}h
              </div>
              <div className="text-[11px] text-df-muted">
                {personaViews.STUDENT.studyAnalytics.weeklyStudyMinutes}m logged
              </div>
            </div>
            <div className="rounded-lg border border-df-border bg-df-bg p-3">
              <div className="text-df-muted">Subjects &amp; Modules</div>
              <div className="mt-1 text-lg font-bold text-df-text">
                {personaViews.STUDENT.subjects.length}
              </div>
              <div className="text-[11px] text-df-muted">Active academic courses</div>
            </div>
            <div className="rounded-lg border border-df-border bg-df-bg p-3">
              <div className="text-df-muted">Upcoming Exams</div>
              <div className="mt-1 text-lg font-bold text-df-text">
                {personaViews.STUDENT.studyAnalytics.upcomingExamsCount}
              </div>
              <div className="text-[11px] text-df-muted">
                {personaViews.STUDENT.assignments.length} open assignment(s)
              </div>
            </div>
            <div className="rounded-lg border border-df-border bg-df-bg p-3">
              <div className="text-df-muted">Attendance Rate</div>
              <div className="mt-1 text-lg font-bold text-df-primary">
                {personaViews.STUDENT.attendance.attendanceRatePercentage !== null
                  ? `${personaViews.STUDENT.attendance.attendanceRatePercentage}%`
                  : 'No logs'}
              </div>
              <div className="text-[11px] text-df-muted">
                {personaViews.STUDENT.attendance.presentCount} present ·{' '}
                {personaViews.STUDENT.attendance.absentCount} absent
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Lectures, Assignments, Exams & Revisions */}
            <div className="space-y-3 rounded-lg border border-df-border bg-df-bg p-4 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <Calendar className="h-4 w-4 text-df-secondary" aria-hidden="true" />
                  Lectures, Assignments &amp; Exam Calendar
                </h3>
                <Link href="/calendar" className="text-df-secondary hover:underline">
                  Full Calendar
                </Link>
              </div>
              {personaViews.STUDENT.lectures.length > 0 && (
                <div>
                  <div className="mb-1 font-medium text-df-muted">Upcoming Lectures</div>
                  <ul className="space-y-1">
                    {personaViews.STUDENT.lectures.slice(0, 4).map((l) => (
                      <li key={l.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                        <span className="truncate font-medium">{l.task.title}</span>
                        <span className="text-df-muted">
                          {formatDateInZone(l.startAt, timezone)} {formatTimeInZone(l.startAt, timezone, timeFormat)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div>
                <div className="mb-1 font-medium text-df-muted">
                  Exams ({personaViews.STUDENT.exams.length}) · Assignments ({personaViews.STUDENT.assignments.length}) · Revisions ({personaViews.STUDENT.revisions.length})
                </div>
                {[
                  ...personaViews.STUDENT.exams,
                  ...personaViews.STUDENT.assignments,
                  ...personaViews.STUDENT.revisions,
                ].length === 0 ? (
                  <p className="text-df-muted">
                    Tag tasks as LECTURE, ASSIGNMENT, EXAM, or REVISION in Tasks to populate academic tracking.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {[
                      ...personaViews.STUDENT.exams,
                      ...personaViews.STUDENT.assignments,
                      ...personaViews.STUDENT.revisions,
                    ]
                      .slice(0, 6)
                      .map((item) => (
                        <li key={item.id} className="flex items-center justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                          <span className="truncate">
                            <span className="mr-1.5 rounded bg-df-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-df-primary">
                              {item.personaTag || 'ACADEMIC'}
                            </span>
                            {item.title}
                          </span>
                          <span className="text-df-muted">
                            {item.dueAt ? formatDateInZone(item.dueAt, timezone) : item.priority}
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Attendance Tracker & Subjects */}
            <div className="space-y-3 rounded-lg border border-df-border bg-df-bg p-4 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-df-primary" aria-hidden="true" />
                  Attendance Records &amp; Subjects
                </h3>
                <Link href="/projects" className="text-df-secondary hover:underline">
                  Manage Subjects
                </Link>
              </div>
              <form onSubmit={handleRecordAttendance} className="grid gap-2 sm:grid-cols-4">
                <Input
                  label="Course / Lecture"
                  value={attCourse}
                  onChange={(e) => setAttCourse(e.target.value)}
                  placeholder="e.g. CS301 Lecture"
                  required
                />
                <Select
                  label="Subject (opt)"
                  value={attSubjectId}
                  onChange={(e) => setAttSubjectId(e.target.value)}
                >
                  <option value="">General</option>
                  {personaViews.STUDENT.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
                <Input
                  label="Date"
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                />
                <Select
                  label="Status"
                  value={attStatus}
                  onChange={(e) =>
                    setAttStatus(e.target.value as 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED')
                  }
                >
                  <option value="PRESENT">Present</option>
                  <option value="LATE">Late</option>
                  <option value="ABSENT">Absent</option>
                  <option value="EXCUSED">Excused</option>
                </Select>
                <div className="sm:col-span-4 flex justify-end">
                  <Button type="submit" size="sm" loading={attSaving}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Log Attendance</span>
                  </Button>
                </div>
              </form>

              {personaViews.STUDENT.recentAttendance.length > 0 && (
                <ul className="space-y-1">
                  {personaViews.STUDENT.recentAttendance.slice(0, 4).map((rec) => (
                    <li
                      key={rec.id}
                      className="flex items-center justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5"
                    >
                      <span>
                        <strong className="mr-1.5">{rec.courseTitle}</strong>
                        <span className="text-df-muted">
                          ({rec.sessionDate.slice(0, 10)})
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-df-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-df-primary">
                          {rec.status}
                        </span>
                        <button
                          type="button"
                          aria-label={`Delete attendance ${rec.courseTitle}`}
                          onClick={() => void handleDeleteAttendance(rec.id)}
                          className="text-df-muted hover:text-df-error"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {activePersona === 'EMPLOYEE' && (
        <div className="grid gap-4 lg:grid-cols-2 text-xs">
          <div className="space-y-2 rounded-lg border border-df-border bg-df-bg p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <FolderKanban className="h-4 w-4 text-df-secondary" aria-hidden="true" />
              Work Projects, Meetings &amp; Team Commitments
            </h3>
            <p className="text-df-muted">
              Workload balance: {personaViews.EMPLOYEE.workloadAnalytics.professionalEstimatedHours}h professional vs{' '}
              {personaViews.EMPLOYEE.workloadAnalytics.personalEstimatedHours}h personal pending ·{' '}
              {personaViews.EMPLOYEE.workloadAnalytics.weeklyFocusHours}h focused this week.
            </p>
            {personaViews.EMPLOYEE.workProjects.length === 0 &&
            personaViews.EMPLOYEE.teamCommitments.length === 0 ? (
              <p className="text-df-muted">
                Mark work tasks/projects as Professional to isolate team deliverables and meetings from personal items.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {personaViews.EMPLOYEE.workProjects.slice(0, 4).map((p) => (
                  <li key={p.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                    <span className="font-medium">{p.name}</span>
                    <span className="text-df-muted">{p.progressPercentage}% complete</span>
                  </li>
                ))}
                {personaViews.EMPLOYEE.teamCommitments.slice(0, 4).map((t) => (
                  <li key={t.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                    <span>[Team] {t.title}</span>
                    <span className="text-df-muted">{t.priority}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="space-y-2 rounded-lg border border-df-border bg-df-bg p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Clock className="h-4 w-4 text-df-warning" aria-hidden="true" />
              Work Deadlines &amp; Meetings
            </h3>
            {personaViews.EMPLOYEE.workDeadlines.length === 0 &&
            personaViews.EMPLOYEE.meetings.length === 0 ? (
              <p className="text-df-muted">No upcoming work deadlines or scheduled meetings.</p>
            ) : (
              <ul className="space-y-1.5">
                {personaViews.EMPLOYEE.meetings.slice(0, 3).map((m) => (
                  <li key={m.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                    <span>[Meeting] {m.task.title}</span>
                    <span className="text-df-muted">
                      {formatDateInZone(m.startAt, timezone)} {formatTimeInZone(m.startAt, timezone, timeFormat)}
                    </span>
                  </li>
                ))}
                {personaViews.EMPLOYEE.workDeadlines.slice(0, 4).map((d) => (
                  <li key={d.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                    <span>{d.title}</span>
                    <span className="text-df-muted">
                      {d.dueAt ? formatDateInZone(d.dueAt, timezone) : d.priority}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {activePersona === 'FREELANCER' && (
        <div className="grid gap-4 lg:grid-cols-2 text-xs">
          <div className="space-y-2 rounded-lg border border-df-border bg-df-bg p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <FolderKanban className="h-4 w-4 text-df-primary" aria-hidden="true" />
              Client Projects &amp; Deliverables
            </h3>
            {personaViews.FREELANCER.clientProjects.length === 0 ? (
              <p className="text-df-muted">Create projects tagged Client Project in Projects to track deliverables.</p>
            ) : (
              <ul className="space-y-1.5">
                {personaViews.FREELANCER.clientProjects.slice(0, 5).map((p) => (
                  <li key={p.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                    <span className="font-medium">
                      {p.name}
                      {typeof p.metadataJson?.clientName === 'string' && (
                        <span className="ml-1.5 text-df-muted">({p.metadataJson.clientName})</span>
                      )}
                    </span>
                    <span className="text-df-primary">{p.progressPercentage}%</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="space-y-2 rounded-lg border border-df-border bg-df-bg p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Timer className="h-4 w-4 text-df-secondary" aria-hidden="true" />
              Client Time Tracking (7d: {personaViews.FREELANCER.totalTrackedHoursWeek}h)
            </h3>
            {personaViews.FREELANCER.timeTracking.length === 0 ? (
              <p className="text-df-muted">Log focus sessions or time logs on client project tasks to track hours.</p>
            ) : (
              <ul className="space-y-1.5">
                {personaViews.FREELANCER.timeTracking.map((row) => (
                  <li key={row.projectId} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                    <span>{row.projectName}</span>
                    <span className="font-semibold">
                      {row.trackedHours}h ({row.trackedMinutes}m)
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {activePersona === 'ENTREPRENEUR' && (
        <div className="grid gap-4 lg:grid-cols-2 text-xs">
          <div className="space-y-2 rounded-lg border border-df-border bg-df-bg p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Target className="h-4 w-4 text-df-primary" aria-hidden="true" />
              Business Goals &amp; Project Milestones
            </h3>
            <p className="text-df-muted">
              Venture score: {personaViews.ENTREPRENEUR.planningAnalytics.productivityScore}/100 ·{' '}
              {personaViews.ENTREPRENEUR.completedMilestonesCount} completed milestone(s) ·{' '}
              {personaViews.ENTREPRENEUR.planningAnalytics.weeklyFocusHours}h strategic focus
            </p>
            {personaViews.ENTREPRENEUR.businessGoals.slice(0, 4).map((g) => (
              <div key={g.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                <span className="font-medium">{g.title}</span>
                <span className="text-df-primary">{g.progressPercentage}%</span>
              </div>
            ))}
          </div>
          <div className="space-y-2 rounded-lg border border-df-border bg-df-bg p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <TrendingUp className="h-4 w-4 text-df-secondary" aria-hidden="true" />
              Upcoming Milestones &amp; Business Tasks
            </h3>
            {personaViews.ENTREPRENEUR.projectMilestones.slice(0, 4).map((m) => (
              <div key={m.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                <span>{m.title}</span>
                <span className="text-df-muted">{m.status}</span>
              </div>
            ))}
            {personaViews.ENTREPRENEUR.businessTasks.slice(0, 3).map((t) => (
              <div key={t.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                <span>{t.title}</span>
                <span className="text-df-muted">{t.priority}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activePersona === 'GENERAL' && (
        <div className="grid gap-4 lg:grid-cols-2 text-xs">
          <div className="space-y-2 rounded-lg border border-df-border bg-df-bg p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Target className="h-4 w-4 text-df-primary" aria-hidden="true" />
              Personal Goals, Appointments &amp; Habits
            </h3>
            <p className="text-df-muted">
              Habits today: {personaViews.GENERAL.habitsSummary.completedToday}/
              {personaViews.GENERAL.habitsSummary.totalActive} · Appointments:{' '}
              {personaViews.GENERAL.appointments.length} · Personal tasks:{' '}
              {personaViews.GENERAL.dailyTasks.length}
            </p>
            {personaViews.GENERAL.personalGoals.slice(0, 4).map((g) => (
              <div key={g.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                <span>{g.title}</span>
                <span className="text-df-primary">{g.progressPercentage}%</span>
              </div>
            ))}
          </div>
          <div className="space-y-2 rounded-lg border border-df-border bg-df-bg p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <NotebookPen className="h-4 w-4 text-df-secondary" aria-hidden="true" />
              Recent Notes &amp; Personal Projects
            </h3>
            {personaViews.GENERAL.recentNotes.slice(0, 3).map((n) => (
              <div key={n.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                <span>{n.title}</span>
                <span className="text-df-muted">{n.noteType}</span>
              </div>
            ))}
            {personaViews.GENERAL.personalProjects.slice(0, 3).map((p) => (
              <div key={p.id} className="flex justify-between rounded border border-df-border bg-df-card px-2.5 py-1.5">
                <span>{p.name}</span>
                <span className="text-df-muted">{p.progressPercentage}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
