import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonaWorkspacePanel } from '@/components/PersonaWorkspacePanel';

const mockApiFetch = vi.fn();
const mockRefreshUser = vi.fn();
const mockSuccess = vi.fn();

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/ui', async () => {
  const actual = await vi.importActual<typeof import('@/components/ui')>('@/components/ui');
  return {
    ...actual,
    useToast: () => ({ toast: vi.fn(), success: mockSuccess, error: vi.fn() }),
  };
});

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: { id: 'u1', displayName: 'Alex', timezone: 'UTC', preferences: { timeFormat: '24H' } },
    refreshUser: mockRefreshUser,
  }),
}));

const availablePersonas = [
  { mode: 'GENERAL', label: 'General Personal Productivity', shortLabel: 'General', tagline: 'Personal tasks and goals.', recommendedRoutes: [{ href: '/tasks', label: 'Daily Tasks' }] },
  { mode: 'STUDENT', label: 'Student Mode', shortLabel: 'Student', tagline: 'Subjects, lectures & exams.', recommendedRoutes: [{ href: '/projects', label: 'Subjects & Modules' }] },
  { mode: 'EMPLOYEE', label: 'Employee / Professional Mode', shortLabel: 'Professional', tagline: 'Work projects & meetings.', recommendedRoutes: [{ href: '/projects', label: 'Work Projects' }] },
  { mode: 'FREELANCER', label: 'Freelancer Mode', shortLabel: 'Freelancer', tagline: 'Client projects & time tracking.', recommendedRoutes: [{ href: '/projects', label: 'Client Projects' }] },
  { mode: 'ENTREPRENEUR', label: 'Entrepreneur Mode', shortLabel: 'Entrepreneur', tagline: 'Business goals & milestones.', recommendedRoutes: [{ href: '/goals', label: 'Business Goals' }] },
];

function makeOverview(activePersona: string) {
  return {
    todayLocal: '2026-12-17',
    timezone: 'UTC',
    activePersona,
    enabledPersonas: [activePersona, 'GENERAL'],
    workflowSpaceFilter: 'ALL',
    activeProfile: availablePersonas.find((p) => p.mode === activePersona)!,
    availablePersonas,
    separation: {
      personal: { openCount: 2, overdueCount: 0, completedCount: 3, estimatedMinutesOpen: 60 },
      professional: { openCount: 4, overdueCount: 1, completedCount: 5, estimatedMinutesOpen: 180 },
      combinedOpen: 6,
    },
    weeklyAnalytics: { productivityScore: 86, focusHours: 5.5, totalFocusMinutes: 330, completionRate: 80 },
    personaViews: {
      STUDENT: {
        subjects: [{ id: 's1', name: 'CS301 Algorithms', status: 'ACTIVE', workflowSpace: 'PROFESSIONAL', projectKind: 'SUBJECT', deadline: null, totalTasks: 4, completedTasks: 2, progressPercentage: 50 }],
        lectures: [],
        assignments: [{ id: 'a1', title: 'Lab Report 4', priority: 'HIGH', status: 'PENDING', dueAt: '2026-12-18T12:00:00Z', personaTag: 'ASSIGNMENT' }],
        exams: [{ id: 'e1', title: 'Algorithms Final Exam', priority: 'CRITICAL', status: 'PENDING', dueAt: '2026-12-22T09:00:00Z', personaTag: 'EXAM' }],
        revisions: [],
        attendance: { totalSessions: 5, presentCount: 4, lateCount: 1, absentCount: 0, excusedCount: 0, attendanceRatePercentage: 100, bySubject: [] },
        recentAttendance: [{ id: 'att-1', courseTitle: 'CS301 Lecture', sessionDate: '2026-12-16', status: 'PRESENT' }],
        studyAnalytics: { weeklyStudyMinutes: 330, weeklyStudyHours: 5.5, completedAssignmentsCount: 3, upcomingExamsCount: 1, attendanceRatePercentage: 100 },
      },
      EMPLOYEE: {
        workProjects: [{ id: 'wp1', name: 'Q1 Platform Migration', status: 'ACTIVE', workflowSpace: 'PROFESSIONAL', projectKind: 'WORK_PROJECT', deadline: null, totalTasks: 5, completedTasks: 3, progressPercentage: 60 }],
        meetings: [],
        meetingTasks: [],
        workDeadlines: [],
        teamCommitments: [{ id: 'tc1', title: 'API Contract Signoff', priority: 'HIGH', status: 'PENDING', dueAt: null }],
        workloadAnalytics: { weeklyFocusHours: 5.5, professionalEstimatedHours: 3, personalEstimatedHours: 1, productivityScore: 86 },
      },
      FREELANCER: {
        clientProjects: [{ id: 'cp1', name: 'Northwind Redesign', status: 'ACTIVE', workflowSpace: 'PROFESSIONAL', projectKind: 'CLIENT_PROJECT', metadataJson: { clientName: 'Northwind' }, deadline: null, totalTasks: 4, completedTasks: 2, progressPercentage: 50 }],
        deliverables: [],
        clientDeadlines: [],
        timeTracking: [{ projectId: 'cp1', projectName: 'Northwind Redesign', clientName: 'Northwind', trackedMinutes: 240, trackedHours: 4 }],
        totalTrackedHoursWeek: 4,
      },
      ENTREPRENEUR: {
        businessGoals: [{ id: 'bg1', title: 'Reach 100 Paying Teams', progressPercentage: 70, targetDate: null }],
        projectMilestones: [{ id: 'm1', title: 'Beta Launch', status: 'COMPLETED', targetDate: null }],
        completedMilestonesCount: 1,
        businessTasks: [],
        ventureProjects: [],
        planningAnalytics: { productivityScore: 86, weeklyFocusHours: 5.5, taskCompletionRate: 80 },
      },
      GENERAL: {
        personalGoals: [{ id: 'pg1', title: 'Read 12 Books', progressPercentage: 75 }],
        dailyTasks: [],
        appointments: [],
        habitsSummary: { totalActive: 3, completedToday: 2 },
        recentNotes: [{ id: 'n1', title: 'Weekend Packing List', noteType: 'QUICK' }],
        personalProjects: [],
      },
    },
  };
}

describe('PersonaWorkspacePanel (Phase 16)', () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
    mockRefreshUser.mockReset();
    mockSuccess.mockReset();
  });

  it('defaults cleanly to General Personal mode and switches to Student Mode with Attendance logging', async () => {
    mockApiFetch
      .mockResolvedValueOnce(makeOverview('GENERAL'))
      .mockResolvedValueOnce({ activePersona: 'STUDENT' })
      .mockResolvedValueOnce(makeOverview('STUDENT'));

    render(<PersonaWorkspacePanel />);

    expect(await screen.findByText('General Personal Productivity')).toBeInTheDocument();
    expect(screen.getByText('Read 12 Books')).toBeInTheDocument();
    expect(screen.getByText(/4 open · 1 overdue/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Student' }));

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/personas/mode',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    expect(await screen.findByText('Algorithms Final Exam')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('renders Employee, Freelancer, and Entrepreneur layouts accurately when active', async () => {
    mockApiFetch.mockResolvedValueOnce(makeOverview('FREELANCER'));
    const view1 = render(<PersonaWorkspacePanel />);

    const matches = await screen.findAllByText('Northwind Redesign');
    expect(matches.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('4h (240m)')).toBeInTheDocument();
    view1.unmount();

    mockApiFetch.mockReset();
    mockApiFetch.mockResolvedValueOnce(makeOverview('ENTREPRENEUR'));
    const view2 = render(<PersonaWorkspacePanel />);
    expect(await screen.findByText('Reach 100 Paying Teams')).toBeInTheDocument();
    expect(screen.getByText('Beta Launch')).toBeInTheDocument();
    view2.unmount();

    mockApiFetch.mockReset();
    mockApiFetch.mockResolvedValueOnce(makeOverview('EMPLOYEE'));
    render(<PersonaWorkspacePanel />);
    expect(await screen.findByText('Q1 Platform Migration')).toBeInTheDocument();
    expect(screen.getByText(/API Contract Signoff/)).toBeInTheDocument();
  });
});
