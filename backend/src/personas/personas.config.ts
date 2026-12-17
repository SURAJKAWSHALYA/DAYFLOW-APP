import { AttendanceStatus, PersonaMode, WorkflowSpace } from '../shared';

export interface PersonaStarterCategory {
  name: string;
  color: string;
  icon: string;
}

export interface PersonaProfileDefinition {
  mode: PersonaMode;
  label: string;
  shortLabel: string;
  tagline: string;
  defaultWorkflowSpace: WorkflowSpace;
  projectLabel: string;
  defaultProjectKind: string;
  taskLabel: string;
  itemTags: string[];
  dashboardWidgets: string[];
  recommendedRoutes: Array<{ href: string; label: string }>;
  starterCategories: PersonaStarterCategory[];
}

export const PERSONA_PROFILES: Record<PersonaMode, PersonaProfileDefinition> = {
  [PersonaMode.GENERAL]: {
    mode: PersonaMode.GENERAL,
    label: 'General Personal Productivity',
    shortLabel: 'General',
    tagline: 'Personal goals, daily tasks, appointments, habits, and notes.',
    defaultWorkflowSpace: WorkflowSpace.PERSONAL,
    projectLabel: 'Personal Projects',
    defaultProjectKind: 'PERSONAL_PROJECT',
    taskLabel: 'Daily Tasks & Appointments',
    itemTags: ['DAILY_TASK', 'APPOINTMENT', 'PERSONAL_ERRAND'],
    dashboardWidgets: [
      'personalGoals',
      'dailyTasks',
      'appointments',
      'habits',
      'notes',
      'personalProjects',
    ],
    recommendedRoutes: [
      { href: '/tasks', label: 'Daily Tasks' },
      { href: '/calendar', label: 'Appointments' },
      { href: '/habits', label: 'Habits' },
      { href: '/notes', label: 'Notes' },
      { href: '/goals', label: 'Personal Goals' },
    ],
    starterCategories: [
      { name: 'Personal Tasks', color: '#22C55E', icon: 'check-square' },
      { name: 'Appointments', color: '#38BDF8', icon: 'calendar' },
      { name: 'Home & Errands', color: '#A855F7', icon: 'home' },
    ],
  },
  [PersonaMode.STUDENT]: {
    mode: PersonaMode.STUDENT,
    label: 'Student Mode',
    shortLabel: 'Student',
    tagline: 'Subjects, lectures, assignments, exams, revisions, attendance & study analytics.',
    defaultWorkflowSpace: WorkflowSpace.PROFESSIONAL,
    projectLabel: 'Subjects & Modules',
    defaultProjectKind: 'SUBJECT',
    taskLabel: 'Assignments, Lectures & Exams',
    itemTags: ['LECTURE', 'ASSIGNMENT', 'EXAM', 'REVISION', 'STUDY_SESSION'],
    dashboardWidgets: [
      'subjects',
      'lectures',
      'assignments',
      'exams',
      'revisions',
      'attendance',
      'studyAnalytics',
    ],
    recommendedRoutes: [
      { href: '/projects', label: 'Subjects & Modules' },
      { href: '/calendar', label: 'Exam & Lecture Calendar' },
      { href: '/planner', label: 'Revision Planner' },
      { href: '/focus', label: 'Study Sessions' },
      { href: '/analytics', label: 'Study Analytics' },
    ],
    starterCategories: [
      { name: 'Lectures', color: '#38BDF8', icon: 'book-open' },
      { name: 'Assignments', color: '#F59E0B', icon: 'file-text' },
      { name: 'Exams & Revision', color: '#EF4444', icon: 'graduation-cap' },
      { name: 'Study Sessions', color: '#10B981', icon: 'timer' },
    ],
  },
  [PersonaMode.EMPLOYEE]: {
    mode: PersonaMode.EMPLOYEE,
    label: 'Employee / Professional Mode',
    shortLabel: 'Professional',
    tagline: 'Work projects, meetings, commitments, workload analytics & personal/work separation.',
    defaultWorkflowSpace: WorkflowSpace.PROFESSIONAL,
    projectLabel: 'Work Projects',
    defaultProjectKind: 'WORK_PROJECT',
    taskLabel: 'Work Deadlines, Meetings & Team Commitments',
    itemTags: ['MEETING', 'WORK_DEADLINE', 'TEAM_COMMITMENT', 'WORK_TASK'],
    dashboardWidgets: [
      'workProjects',
      'meetings',
      'workDeadlines',
      'teamCommitments',
      'separation',
      'workloadAnalytics',
    ],
    recommendedRoutes: [
      { href: '/projects', label: 'Work Projects' },
      { href: '/calendar', label: 'Meetings & Calendar' },
      { href: '/tasks', label: 'Work vs Personal Tasks' },
      { href: '/analytics', label: 'Workload Analytics' },
    ],
    starterCategories: [
      { name: 'Work Projects', color: '#6366F1', icon: 'briefcase' },
      { name: 'Meetings', color: '#0EA5E9', icon: 'users' },
      { name: 'Team Commitments', color: '#8B5CF6', icon: 'handshake' },
    ],
  },
  [PersonaMode.FREELANCER]: {
    mode: PersonaMode.FREELANCER,
    label: 'Freelancer Mode',
    shortLabel: 'Freelancer',
    tagline: 'Client projects, deliverables, client deadlines, time tracking & progress.',
    defaultWorkflowSpace: WorkflowSpace.PROFESSIONAL,
    projectLabel: 'Client Projects',
    defaultProjectKind: 'CLIENT_PROJECT',
    taskLabel: 'Client Deliverables & Deadlines',
    itemTags: ['DELIVERABLE', 'CLIENT_DEADLINE', 'CLIENT_MEETING', 'TIME_ENTRY'],
    dashboardWidgets: [
      'clientProjects',
      'deliverables',
      'clientDeadlines',
      'timeTracking',
      'projectProgress',
    ],
    recommendedRoutes: [
      { href: '/projects', label: 'Client Projects' },
      { href: '/tasks', label: 'Deliverables' },
      { href: '/focus', label: 'Time Tracker' },
      { href: '/analytics', label: 'Utilization' },
    ],
    starterCategories: [
      { name: 'Client Work', color: '#14B8A6', icon: 'folder-kanban' },
      { name: 'Deliverables', color: '#F97316', icon: 'package-check' },
      { name: 'Client Calls', color: '#3B82F6', icon: 'phone' },
    ],
  },
  [PersonaMode.ENTREPRENEUR]: {
    mode: PersonaMode.ENTREPRENEUR,
    label: 'Entrepreneur Mode',
    shortLabel: 'Entrepreneur',
    tagline: 'Business goals, project milestones, business tasks, planning & venture analytics.',
    defaultWorkflowSpace: WorkflowSpace.PROFESSIONAL,
    projectLabel: 'Ventures & Initiatives',
    defaultProjectKind: 'VENTURE',
    taskLabel: 'Business Tasks & Milestones',
    itemTags: ['BUSINESS_TASK', 'MILESTONE_ACTION', 'STRATEGY', 'MEETING'],
    dashboardWidgets: [
      'businessGoals',
      'projectMilestones',
      'businessTasks',
      'planningAnalytics',
    ],
    recommendedRoutes: [
      { href: '/goals', label: 'Business Goals' },
      { href: '/projects', label: 'Venture Milestones' },
      { href: '/planner', label: 'Executive Planner' },
      { href: '/analytics', label: 'Business Analytics' },
    ],
    starterCategories: [
      { name: 'Business Operations', color: '#EC4899', icon: 'rocket' },
      { name: 'Growth & Strategy', color: '#8B5CF6', icon: 'trending-up' },
      { name: 'Milestones', color: '#10B981', icon: 'flag' },
    ],
  },
};

export interface WorkflowSeparationBucket {
  openCount: number;
  overdueCount: number;
  completedCount: number;
  estimatedMinutesOpen: number;
}

export function computeWorkflowSeparation(
  tasks: Array<{
    workflowSpace: string;
    status: string;
    dueAt: Date | null;
    estimatedMinutes: number | null;
  }>,
  now: Date,
): {
  personal: WorkflowSeparationBucket;
  professional: WorkflowSeparationBucket;
  combinedOpen: number;
} {
  const init = (): WorkflowSeparationBucket => ({
    openCount: 0,
    overdueCount: 0,
    completedCount: 0,
    estimatedMinutesOpen: 0,
  });

  const personal = init();
  const professional = init();

  for (const t of tasks) {
    if (t.status === 'CANCELLED') continue;
    const bucket = t.workflowSpace === WorkflowSpace.PROFESSIONAL ? professional : personal;
    if (t.status === 'COMPLETED') {
      bucket.completedCount += 1;
      continue;
    }
    bucket.openCount += 1;
    bucket.estimatedMinutesOpen += t.estimatedMinutes ?? 30;
    if (t.dueAt && t.dueAt < now) {
      bucket.overdueCount += 1;
    }
  }

  return {
    personal,
    professional,
    combinedOpen: personal.openCount + professional.openCount,
  };
}

export function computeAttendanceSummary(
  records: Array<{
    subjectProjectId: string | null;
    courseTitle: string;
    status: string;
  }>,
): {
  totalSessions: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  attendanceRatePercentage: number | null;
  bySubject: Array<{
    subjectKey: string;
    subjectProjectId: string | null;
    courseTitle: string;
    total: number;
    attended: number;
    ratePercentage: number;
  }>;
} {
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let excusedCount = 0;

  const grouped = new Map<
    string,
    { subjectProjectId: string | null; courseTitle: string; total: number; attended: number }
  >();

  for (const rec of records) {
    if (rec.status === AttendanceStatus.PRESENT) presentCount += 1;
    else if (rec.status === AttendanceStatus.LATE) lateCount += 1;
    else if (rec.status === AttendanceStatus.ABSENT) absentCount += 1;
    else if (rec.status === AttendanceStatus.EXCUSED) excusedCount += 1;

    const key = rec.subjectProjectId ?? `course:${rec.courseTitle.toLowerCase()}`;
    const entry = grouped.get(key) ?? {
      subjectProjectId: rec.subjectProjectId,
      courseTitle: rec.courseTitle,
      total: 0,
      attended: 0,
    };
    if (rec.status !== AttendanceStatus.EXCUSED) {
      entry.total += 1;
      if (rec.status === AttendanceStatus.PRESENT || rec.status === AttendanceStatus.LATE) {
        entry.attended += 1;
      }
    }
    grouped.set(key, entry);
  }

  const countedTotal = presentCount + lateCount + absentCount;
  const attendedTotal = presentCount + lateCount;
  const attendanceRatePercentage =
    countedTotal === 0 ? null : Math.round((attendedTotal / countedTotal) * 100);

  const bySubject = Array.from(grouped.entries()).map(([subjectKey, item]) => ({
    subjectKey,
    subjectProjectId: item.subjectProjectId,
    courseTitle: item.courseTitle,
    total: item.total,
    attended: item.attended,
    ratePercentage: item.total === 0 ? 100 : Math.round((item.attended / item.total) * 100),
  }));

  return {
    totalSessions: records.length,
    presentCount,
    lateCount,
    absentCount,
    excusedCount,
    attendanceRatePercentage,
    bySubject,
  };
}

export function aggregateProjectTrackedMinutes(params: {
  projects: Array<{ id: string; name: string; projectKind: string | null; metadataJson: unknown }>;
  timeLogs: Array<{ durationMinutes: number; task: { projectId: string | null } }>;
  orphanProjectFocusSessions: Array<{ projectId: string | null; durationMinutes: number }>;
}): Array<{
  projectId: string;
  projectName: string;
  projectKind: string | null;
  clientName: string | null;
  trackedMinutes: number;
  trackedHours: number;
}> {
  const byProject = new Map<string, number>();

  for (const log of params.timeLogs) {
    if (!log.task.projectId) continue;
    byProject.set(
      log.task.projectId,
      (byProject.get(log.task.projectId) ?? 0) + log.durationMinutes,
    );
  }

  // Only add FocusSessions that have no linked taskId (sessions with taskId already write a TimeLog row on completion)
  for (const sess of params.orphanProjectFocusSessions) {
    if (!sess.projectId) continue;
    byProject.set(
      sess.projectId,
      (byProject.get(sess.projectId) ?? 0) + sess.durationMinutes,
    );
  }

  return params.projects.map((p) => {
    const meta = (p.metadataJson as Record<string, unknown> | null) ?? {};
    const mins = byProject.get(p.id) ?? 0;
    return {
      projectId: p.id,
      projectName: p.name,
      projectKind: p.projectKind,
      clientName: typeof meta.clientName === 'string' ? meta.clientName : null,
      trackedMinutes: mins,
      trackedHours: Number((mins / 60).toFixed(2)),
    };
  });
}
