import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FocusSessionStatus,
  FocusSessionType,
  MilestoneStatus,
  PersonaMode as PrismaPersonaMode,
  TaskStatus,
} from '@prisma/client';
import { AnalyticsService } from '../analytics/analytics.service';
import {
  addDaysToDateString,
  getLocalDayBoundsUtc,
  toLocalDateString,
} from '../common/domain/timezone.util';
import { isValidIanaTimeZone } from '../common/validators/is-iana-timezone.validator';
import { GoalsService } from '../goals/goals.service';
import { HabitsService } from '../habits/habits.service';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_TIMEZONE, PersonaMode, WorkflowSpace } from '../shared';
import {
  aggregateProjectTrackedMinutes,
  computeAttendanceSummary,
  computeWorkflowSeparation,
  PERSONA_PROFILES,
} from './personas.config';
import { CreateAttendanceDto, UpdatePersonaModeDto } from './personas.dto';

@Injectable()
export class PersonasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analyticsService: AnalyticsService,
    private readonly habitsService: HabitsService,
    private readonly goalsService: GoalsService,
  ) {}

  async getConfig(userId: string) {
    const prefs = await this.prisma.userPreference.findUnique({ where: { userId } });
    const activePersona = (prefs?.activePersona as PersonaMode) ?? PersonaMode.GENERAL;
    const enabledPersonas =
      prefs?.enabledPersonas && prefs.enabledPersonas.length > 0
        ? (prefs.enabledPersonas as PersonaMode[])
        : [activePersona];

    return {
      activePersona,
      enabledPersonas,
      workflowSpaceFilter: (prefs?.workflowSpaceFilter as 'ALL' | 'PERSONAL' | 'PROFESSIONAL') ?? 'ALL',
      personaSettings: (prefs?.personaSettings as Record<string, unknown> | null) ?? {},
      activeProfile: PERSONA_PROFILES[activePersona] ?? PERSONA_PROFILES[PersonaMode.GENERAL],
      availablePersonas: Object.values(PERSONA_PROFILES),
    };
  }

  async updateMode(userId: string, dto: UpdatePersonaModeDto) {
    const existing = await this.prisma.userPreference.findUnique({ where: { userId } });
    const prevEnabled = (existing?.enabledPersonas as PersonaMode[] | undefined) ?? [
      PersonaMode.GENERAL,
    ];
    const requestedEnabled = dto.enabledPersonas ?? prevEnabled;
    const normalizedEnabled = Array.from(
      new Set<PersonaMode>([dto.activePersona, ...requestedEnabled]),
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      const pref = await tx.userPreference.upsert({
        where: { userId },
        create: {
          userId,
          activePersona: dto.activePersona as unknown as PrismaPersonaMode,
          enabledPersonas: normalizedEnabled,
          workflowSpaceFilter: dto.workflowSpaceFilter ?? 'ALL',
          ...(dto.personaSettings ? { personaSettings: dto.personaSettings as never } : {}),
        },
        update: {
          activePersona: dto.activePersona as unknown as PrismaPersonaMode,
          enabledPersonas: normalizedEnabled,
          ...(dto.workflowSpaceFilter !== undefined
            ? { workflowSpaceFilter: dto.workflowSpaceFilter }
            : {}),
          ...(dto.personaSettings !== undefined
            ? { personaSettings: dto.personaSettings as never }
            : {}),
        },
      });

      if (dto.seedStarterCategories) {
        const starters = PERSONA_PROFILES[dto.activePersona].starterCategories;
        const existingCats = await tx.category.findMany({
          where: { userId },
          select: { name: true },
        });
        const existingNames = new Set(existingCats.map((c) => c.name.toLowerCase()));
        const missing = starters.filter((s) => !existingNames.has(s.name.toLowerCase()));
        if (missing.length > 0) {
          await tx.category.createMany({
            data: missing.map((c) => ({
              userId,
              name: c.name,
              color: c.color,
              icon: c.icon,
              isDefault: false,
            })),
          });
        }
      }

      return pref;
    });

    return {
      activePersona: updated.activePersona as PersonaMode,
      enabledPersonas: updated.enabledPersonas as PersonaMode[],
      workflowSpaceFilter: updated.workflowSpaceFilter,
      personaSettings: (updated.personaSettings as Record<string, unknown> | null) ?? {},
      activeProfile:
        PERSONA_PROFILES[updated.activePersona as PersonaMode] ??
        PERSONA_PROFILES[PersonaMode.GENERAL],
    };
  }

  async recordAttendance(userId: string, dto: CreateAttendanceDto) {
    if (dto.subjectProjectId) {
      const proj = await this.prisma.project.findFirst({
        where: { id: dto.subjectProjectId, userId },
        select: { id: true },
      });
      if (!proj) throw new BadRequestException('Invalid subjectProjectId');
    }
    if (dto.scheduleId) {
      const sched = await this.prisma.taskSchedule.findFirst({
        where: { id: dto.scheduleId, userId },
        select: { id: true },
      });
      if (!sched) throw new BadRequestException('Invalid scheduleId');
    }

    const sessionDateStr = dto.sessionDate.slice(0, 10);
    return this.prisma.attendanceRecord.create({
      data: {
        userId,
        subjectProjectId: dto.subjectProjectId ?? null,
        scheduleId: dto.scheduleId ?? null,
        courseTitle: dto.courseTitle.trim(),
        sessionDate: new Date(`${sessionDateStr}T00:00:00.000Z`),
        status: (dto.status ?? 'PRESENT') as never,
        notes: dto.notes?.trim() || null,
      },
      include: {
        subjectProject: { select: { id: true, name: true, projectKind: true } },
      },
    });
  }

  async listAttendance(userId: string) {
    const records = await this.prisma.attendanceRecord.findMany({
      where: { userId },
      orderBy: [{ sessionDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
      include: {
        subjectProject: { select: { id: true, name: true } },
      },
    });

    return {
      records,
      summary: computeAttendanceSummary(records),
    };
  }

  async deleteAttendance(userId: string, id: string) {
    const existing = await this.prisma.attendanceRecord.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Attendance record not found');
    await this.prisma.attendanceRecord.delete({ where: { id: existing.id } });
    return { deleted: true };
  }

  async getOverview(
    userId: string,
    timezone: string,
    personaOverride?: PersonaMode,
    spaceFilterOverride?: 'ALL' | 'PERSONAL' | 'PROFESSIONAL',
  ) {
    const config = await this.getConfig(userId);
    const activePersona = personaOverride ?? config.activePersona;
    const spaceFilter = spaceFilterOverride ?? config.workflowSpaceFilter;
    const safeTz = isValidIanaTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
    const now = new Date();
    const todayLocal = toLocalDateString(now, safeTz);
    const weekAgoLocal = addDaysToDateString(todayLocal, -6);
    const { startUtc: weekStartUtc } = getLocalDayBoundsUtc(weekAgoLocal, safeTz);
    const { endUtc: todayEndUtc } = getLocalDayBoundsUtc(todayLocal, safeTz);

    const [
      allTasks,
      upcomingSchedules,
      projects,
      goals,
      milestones,
      habits,
      recentNotes,
      timeLogs,
      orphanFocusSessions,
      attendanceRecords,
      weeklyAnalytics,
    ] = await Promise.all([
      this.prisma.task.findMany({
        where: { userId, deletedAt: null, parentTaskId: null },
        include: {
          project: { select: { id: true, name: true, projectKind: true, metadataJson: true } },
          category: { select: { id: true, name: true, color: true } },
        },
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
        take: 200,
      }),
      this.prisma.taskSchedule.findMany({
        where: {
          userId,
          scheduleStatus: { not: 'CANCELLED' },
          endAt: { gte: now },
        },
        include: {
          task: {
            select: {
              id: true,
              title: true,
              priority: true,
              status: true,
              workflowSpace: true,
              personaTag: true,
              projectId: true,
            },
          },
        },
        orderBy: { startAt: 'asc' },
        take: 30,
      }),
      this.prisma.project.findMany({
        where: { userId },
        include: {
          tasks: {
            where: { deletedAt: null, status: { not: TaskStatus.CANCELLED } },
            select: { id: true, status: true, estimatedMinutes: true },
          },
          milestones: { orderBy: { targetDate: 'asc' } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.goalsService.findAll(userId),
      this.prisma.milestone.findMany({
        where: { userId },
        include: {
          goal: { select: { id: true, title: true, workflowSpace: true } },
          project: { select: { id: true, name: true, workflowSpace: true } },
        },
        orderBy: [{ status: 'asc' }, { targetDate: 'asc' }],
        take: 30,
      }),
      this.habitsService.findAll(userId, safeTz, false),
      this.prisma.note.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        take: 8,
        select: { id: true, title: true, noteType: true, updatedAt: true },
      }),
      this.prisma.timeLog.findMany({
        where: { userId, startedAt: { gte: weekStartUtc, lte: todayEndUtc } },
        include: { task: { select: { projectId: true } } },
      }),
      this.prisma.focusSession.findMany({
        where: {
          userId,
          status: FocusSessionStatus.COMPLETED,
          sessionType: { not: FocusSessionType.BREAK },
          taskId: null,
          projectId: { not: null },
          startedAt: { gte: weekStartUtc, lte: todayEndUtc },
        },
        select: { projectId: true, durationMinutes: true },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { userId },
        orderBy: [{ sessionDate: 'desc' }, { createdAt: 'desc' }],
        take: 40,
        include: { subjectProject: { select: { id: true, name: true } } },
      }),
      this.analyticsService.getSummary(userId, safeTz, 'weekly', todayLocal),
    ]);

    const separation = computeWorkflowSeparation(allTasks, now);
    const filteredTasks =
      spaceFilter === 'ALL'
        ? allTasks
        : allTasks.filter((t) => t.workflowSpace === spaceFilter);
    const openFilteredTasks = filteredTasks.filter(
      (t) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED',
    );
    const filteredProjects =
      spaceFilter === 'ALL'
        ? projects
        : projects.filter((p) => p.workflowSpace === spaceFilter);

    const mappedProjects = filteredProjects.map((p) => {
      const totalTasks = p.tasks.length;
      const completedTasks = p.tasks.filter((t) => t.status === 'COMPLETED').length;
      const progressPercentage =
        totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100);
      return {
        id: p.id,
        name: p.name,
        status: p.status,
        workflowSpace: p.workflowSpace,
        projectKind: p.projectKind,
        metadataJson: p.metadataJson,
        deadline: p.deadline,
        totalTasks,
        completedTasks,
        progressPercentage,
      };
    });

    const projectTrackedTime = aggregateProjectTrackedMinutes({
      projects: mappedProjects,
      timeLogs,
      orphanProjectFocusSessions: orphanFocusSessions,
    });

    const attendanceSummary = computeAttendanceSummary(attendanceRecords);

    // Build unified persona views strictly from existing user records
    const personaViews = {
      STUDENT: {
        subjects: mappedProjects.filter(
          (p) =>
            p.projectKind === 'SUBJECT' ||
            (activePersona === PersonaMode.STUDENT && p.workflowSpace === WorkflowSpace.PROFESSIONAL),
        ),
        lectures: upcomingSchedules.filter((s) => s.task.personaTag === 'LECTURE').slice(0, 8),
        assignments: openFilteredTasks
          .filter((t) => t.personaTag === 'ASSIGNMENT' || t.category?.name === 'Assignments')
          .slice(0, 10),
        exams: openFilteredTasks
          .filter((t) => t.personaTag === 'EXAM' || t.category?.name?.includes('Exam'))
          .slice(0, 10),
        revisions: openFilteredTasks
          .filter((t) => t.personaTag === 'REVISION' || t.personaTag === 'STUDY_SESSION')
          .slice(0, 10),
        attendance: attendanceSummary,
        recentAttendance: attendanceRecords.slice(0, 8),
        studyAnalytics: {
          weeklyStudyMinutes: weeklyAnalytics.focusMinutes,
          weeklyStudyHours: weeklyAnalytics.focusHours,
          completedAssignmentsCount: allTasks.filter(
            (t) => t.personaTag === 'ASSIGNMENT' && t.status === 'COMPLETED',
          ).length,
          upcomingExamsCount: openFilteredTasks.filter((t) => t.personaTag === 'EXAM').length,
          attendanceRatePercentage: attendanceSummary.attendanceRatePercentage,
        },
      },
      EMPLOYEE: {
        workProjects: mappedProjects.filter((p) => p.workflowSpace === WorkflowSpace.PROFESSIONAL),
        meetings: upcomingSchedules.filter((s) => s.task.personaTag === 'MEETING').slice(0, 8),
        meetingTasks: openFilteredTasks.filter((t) => t.personaTag === 'MEETING').slice(0, 8),
        workDeadlines: openFilteredTasks
          .filter((t) => t.workflowSpace === WorkflowSpace.PROFESSIONAL && t.dueAt)
          .slice(0, 8),
        teamCommitments: openFilteredTasks
          .filter((t) => t.personaTag === 'TEAM_COMMITMENT')
          .slice(0, 8),
        workloadAnalytics: {
          weeklyFocusHours: weeklyAnalytics.focusHours,
          professionalEstimatedHours: Number(
            (separation.professional.estimatedMinutesOpen / 60).toFixed(1),
          ),
          personalEstimatedHours: Number(
            (separation.personal.estimatedMinutesOpen / 60).toFixed(1),
          ),
          productivityScore: weeklyAnalytics.productivityScore,
        },
      },
      FREELANCER: {
        clientProjects: mappedProjects.filter(
          (p) =>
            p.projectKind === 'CLIENT_PROJECT' || p.workflowSpace === WorkflowSpace.PROFESSIONAL,
        ),
        deliverables: openFilteredTasks
          .filter((t) => t.personaTag === 'DELIVERABLE' || t.workflowSpace === WorkflowSpace.PROFESSIONAL)
          .slice(0, 10),
        clientDeadlines: openFilteredTasks
          .filter((t) => (t.personaTag === 'CLIENT_DEADLINE' || t.personaTag === 'DELIVERABLE') && t.dueAt)
          .slice(0, 8),
        timeTracking: projectTrackedTime.filter((t) => t.trackedMinutes > 0 || t.projectKind === 'CLIENT_PROJECT'),
        totalTrackedHoursWeek: Number(
          (
            projectTrackedTime.reduce((sum, p) => sum + p.trackedMinutes, 0) / 60
          ).toFixed(2),
        ),
      },
      ENTREPRENEUR: {
        businessGoals: goals.filter((g) => g.workflowSpace === WorkflowSpace.PROFESSIONAL || g.status === 'ACTIVE').slice(0, 6),
        projectMilestones: milestones.slice(0, 10),
        completedMilestonesCount: milestones.filter((m) => m.status === MilestoneStatus.COMPLETED).length,
        businessTasks: openFilteredTasks
          .filter((t) => t.workflowSpace === WorkflowSpace.PROFESSIONAL || t.personaTag === 'BUSINESS_TASK' || t.personaTag === 'STRATEGY')
          .slice(0, 10),
        ventureProjects: mappedProjects.filter((p) => p.workflowSpace === WorkflowSpace.PROFESSIONAL),
        planningAnalytics: {
          productivityScore: weeklyAnalytics.productivityScore,
          weeklyFocusHours: weeklyAnalytics.focusHours,
          taskCompletionRate: weeklyAnalytics.metrics.taskCompletionRate,
        },
      },
      GENERAL: {
        personalGoals: goals.filter((g) => g.workflowSpace === WorkflowSpace.PERSONAL).slice(0, 6),
        dailyTasks: openFilteredTasks.filter((t) => t.workflowSpace === WorkflowSpace.PERSONAL).slice(0, 10),
        appointments: openFilteredTasks.filter((t) => t.personaTag === 'APPOINTMENT').slice(0, 8),
        habitsSummary: {
          totalActive: habits.length,
          completedToday: habits.filter((h) => h.todayStatus === 'COMPLETED').length,
        },
        recentNotes,
        personalProjects: mappedProjects.filter((p) => p.workflowSpace === WorkflowSpace.PERSONAL),
      },
    };

    return {
      todayLocal,
      timezone: safeTz,
      activePersona,
      enabledPersonas: config.enabledPersonas,
      workflowSpaceFilter: spaceFilter,
      activeProfile: PERSONA_PROFILES[activePersona] ?? PERSONA_PROFILES[PersonaMode.GENERAL],
      availablePersonas: Object.values(PERSONA_PROFILES),
      separation,
      weeklyAnalytics: {
        productivityScore: weeklyAnalytics.productivityScore,
        focusHours: weeklyAnalytics.focusHours,
        totalFocusMinutes: weeklyAnalytics.focusMinutes,
        completionRate: weeklyAnalytics.metrics.taskCompletionRate,
      },
      activeWorkspace: personaViews[activePersona] ?? personaViews[PersonaMode.GENERAL],
      personaViews,
    };
  }
}
