import { ForbiddenException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FocusSessionStatus,
  FocusSessionType,
  GoalStatus,
  GoalType,
  HabitFrequency,
  HabitLogStatus,
  NoteType,
  NotificationStatus,
  PlanningTier,
  ProjectStatus,
  PushDeliveryStatus,
  ScheduleStatus,
  TaskPriority,
  TaskStatus,
  ThemePreference,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { AuthService } from '../auth/auth.service';
import {
  addDaysToDateString,
  localDateTimeToUtc,
  toLocalDateString,
} from '../common/domain/timezone.util';
import { PrismaService } from '../prisma/prisma.service';

export const DEMO_USER_EMAIL = 'demo@dayflow.local';
export const DEMO_USER_NAME = 'Alex Morgan';
export const DEMO_TIMEZONE = 'Asia/Colombo';

export interface DemoCounts {
  categories: number;
  goals: number;
  projects: number;
  tasks: number;
  schedules: number;
  reminders: number;
  habits: number;
  focusSessions: number;
  dailyReviews: number;
  notifications: number;
  notes: number;
  total: number;
}

export interface DemoStatusResponse {
  enabled: boolean;
  active: boolean;
  demoEmail: string;
  seeded: boolean;
  lastSeededAt: string | null;
  counts: DemoCounts;
}

@Injectable()
export class DemoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  isDemoModeEnabled(): boolean {
    const nodeEnv = (
      this.configService?.get<string>('NODE_ENV') ??
      process.env.NODE_ENV ??
      'development'
    ).toLowerCase();
    const flag = (
      this.configService?.get<string>('DAYFLOW_DEMO_MODE') ??
      process.env.DAYFLOW_DEMO_MODE ??
      ''
    ).toLowerCase();
    if (nodeEnv === 'production' && flag !== 'true') {
      return false;
    }
    return true;
  }

  assertDemoEnabled(): void {
    if (!this.isDemoModeEnabled()) {
      throw new ForbiddenException('Demo mode is disabled in production');
    }
  }

  private emptyCounts(): DemoCounts {
    return {
      categories: 0,
      goals: 0,
      projects: 0,
      tasks: 0,
      schedules: 0,
      reminders: 0,
      habits: 0,
      focusSessions: 0,
      dailyReviews: 0,
      notifications: 0,
      notes: 0,
      total: 0,
    };
  }

  async getStatus(currentUserEmail?: string): Promise<DemoStatusResponse> {
    if (!this.isDemoModeEnabled()) {
      return {
        enabled: false,
        active: false,
        demoEmail: DEMO_USER_EMAIL,
        seeded: false,
        lastSeededAt: null,
        counts: this.emptyCounts(),
      };
    }

    const demoUser = await this.prisma.user.findUnique({
      where: { email: DEMO_USER_EMAIL },
      select: { id: true },
    });

    if (!demoUser) {
      return {
        enabled: true,
        active: false,
        demoEmail: DEMO_USER_EMAIL,
        seeded: false,
        lastSeededAt: null,
        counts: this.emptyCounts(),
      };
    }

    const [
      categories,
      goals,
      projects,
      tasks,
      schedules,
      reminders,
      habits,
      focusSessions,
      dailyReviews,
      notifications,
      notes,
      latestTask,
    ] = await Promise.all([
      this.prisma.category.count({ where: { userId: demoUser.id } }),
      this.prisma.goal.count({ where: { userId: demoUser.id } }),
      this.prisma.project.count({ where: { userId: demoUser.id } }),
      this.prisma.task.count({ where: { userId: demoUser.id, deletedAt: null } }),
      this.prisma.taskSchedule.count({ where: { userId: demoUser.id } }),
      this.prisma.taskReminder.count({ where: { task: { userId: demoUser.id } } }),
      this.prisma.habit.count({ where: { userId: demoUser.id } }),
      this.prisma.focusSession.count({ where: { userId: demoUser.id } }),
      this.prisma.dailyReview.count({ where: { userId: demoUser.id } }),
      this.prisma.notification.count({ where: { userId: demoUser.id } }),
      this.prisma.note.count({ where: { userId: demoUser.id } }),
      this.prisma.task.findFirst({
        where: { userId: demoUser.id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);

    const total =
      categories +
      goals +
      projects +
      tasks +
      schedules +
      reminders +
      habits +
      focusSessions +
      dailyReviews +
      notifications +
      notes;

    return {
      enabled: true,
      active: currentUserEmail === DEMO_USER_EMAIL,
      demoEmail: DEMO_USER_EMAIL,
      seeded: projects > 0 || tasks > 0,
      lastSeededAt: latestTask?.createdAt ? latestTask.createdAt.toISOString() : null,
      counts: {
        categories,
        goals,
        projects,
        tasks,
        schedules,
        reminders,
        habits,
        focusSessions,
        dailyReviews,
        notifications,
        notes,
        total,
      },
    };
  }

  async seedDemoData(): Promise<DemoStatusResponse & { alreadySeeded: boolean }> {
    this.assertDemoEnabled();

    const randomSecret = crypto.randomBytes(24).toString('hex');
    const passwordHash = await bcrypt.hash(randomSecret, 10);

    const result = await this.prisma.$transaction(async (tx) => {
      const demoUser = await tx.user.upsert({
        where: { email: DEMO_USER_EMAIL },
        update: {
          displayName: DEMO_USER_NAME,
          timezone: DEMO_TIMEZONE,
        },
        create: {
          email: DEMO_USER_EMAIL,
          passwordHash,
          displayName: DEMO_USER_NAME,
          timezone: DEMO_TIMEZONE,
        },
      });

      await tx.userPreference.upsert({
        where: { userId: demoUser.id },
        update: {
          theme: ThemePreference.DARK,
          weekStartsOn: 'MONDAY',
          dateFormat: 'YYYY-MM-DD',
          timeFormat: '24H',
          dailyFocusTarget: 150,
          workDayStart: '08:00',
          workDayEnd: '22:00',
        },
        create: {
          userId: demoUser.id,
          theme: ThemePreference.DARK,
          weekStartsOn: 'MONDAY',
          dateFormat: 'YYYY-MM-DD',
          timeFormat: '24H',
          dailyFocusTarget: 150,
          workDayStart: '08:00',
          workDayEnd: '22:00',
        },
      });

      await tx.notificationPreference.upsert({
        where: { userId: demoUser.id },
        update: {
          dailyPlanningEnabled: true,
          planningTime: '21:00',
          morningSummaryEnabled: true,
          morningSummaryTime: '07:30',
          habitRemindersEnabled: true,
          overdueAlertsEnabled: true,
          weeklyReviewEnabled: true,
          quietHoursStart: '22:30',
          quietHoursEnd: '06:30',
          soundEnabled: true,
        },
        create: {
          userId: demoUser.id,
          dailyPlanningEnabled: true,
          planningTime: '21:00',
          morningSummaryEnabled: true,
          morningSummaryTime: '07:30',
          habitRemindersEnabled: true,
          overdueAlertsEnabled: true,
          weeklyReviewEnabled: true,
          quietHoursStart: '22:30',
          quietHoursEnd: '06:30',
          soundEnabled: true,
        },
      });

      const [existingProjects, existingTasks] = await Promise.all([
        tx.project.count({ where: { userId: demoUser.id } }),
        tx.task.count({ where: { userId: demoUser.id, deletedAt: null } }),
      ]);

      if (existingProjects > 0 || existingTasks > 0) {
        return { alreadySeeded: true };
      }

      const now = new Date();
      const today = toLocalDateString(now, DEMO_TIMEZONE);
      const yesterday = addDaysToDateString(today, -1);
      const twoDaysAgo = addDaysToDateString(today, -2);
      const tomorrow = addDaysToDateString(today, 1);
      const inTwoDays = addDaysToDateString(today, 2);
      const inThreeDays = addDaysToDateString(today, 3);
      const inFiveDays = addDaysToDateString(today, 5);
      const inSevenDays = addDaysToDateString(today, 7);

      // Categories
      const catUniversity = await tx.category.create({
        data: { userId: demoUser.id, name: 'University', color: '#38BDF8', icon: 'book', isDefault: true },
      });
      const catEngineering = await tx.category.create({
        data: { userId: demoUser.id, name: 'Engineering', color: '#818CF8', icon: 'code', isDefault: true },
      });
      const catPortfolio = await tx.category.create({
        data: { userId: demoUser.id, name: 'Portfolio', color: '#34D399', icon: 'briefcase', isDefault: false },
      });
      const catCareer = await tx.category.create({
        data: { userId: demoUser.id, name: 'Career', color: '#FBBF24', icon: 'award', isDefault: false },
      });
      const catPersonal = await tx.category.create({
        data: { userId: demoUser.id, name: 'Personal', color: '#F472B6', icon: 'user', isDefault: false },
      });

      // Goals
      const goalSemester = await tx.goal.create({
        data: {
          userId: demoUser.id,
          title: 'Excel in Semester 6 Computer Science Modules',
          description: 'Complete all coursework, CATs, and lab exercises on schedule.',
          goalType: GoalType.MEDIUM_TERM,
          startDate: new Date(`${twoDaysAgo}T00:00:00.000Z`),
          targetDate: new Date(`${inSevenDays}T00:00:00.000Z`),
          status: GoalStatus.ACTIVE,
        },
      });
      const goalCareer = await tx.goal.create({
        data: {
          userId: demoUser.id,
          title: 'Launch Software Engineering Internship Portfolio',
          description: 'Ship DAYFLOW milestones and publish personal developer portfolio.',
          goalType: GoalType.LONG_TERM,
          startDate: new Date(`${yesterday}T00:00:00.000Z`),
          targetDate: new Date(`${inSevenDays}T00:00:00.000Z`),
          status: GoalStatus.ACTIVE,
        },
      });

      // 4 Projects
      const projUniversity = await tx.project.create({
        data: {
          userId: demoUser.id,
          goalId: goalSemester.id,
          name: 'University Assignment Management',
          description: 'Manage university assignments and submission deadlines.',
          status: ProjectStatus.ACTIVE,
          startDate: new Date(`${twoDaysAgo}T00:00:00.000Z`),
          deadline: new Date(`${inFiveDays}T00:00:00.000Z`),
        },
      });
      const projPortfolio = await tx.project.create({
        data: {
          userId: demoUser.id,
          goalId: goalCareer.id,
          name: 'Personal Portfolio Website',
          description: 'Build a professional developer portfolio.',
          status: ProjectStatus.ACTIVE,
          startDate: new Date(`${yesterday}T00:00:00.000Z`),
          deadline: new Date(`${inSevenDays}T00:00:00.000Z`),
        },
      });
      const projDayflow = await tx.project.create({
        data: {
          userId: demoUser.id,
          goalId: goalCareer.id,
          name: 'DAYFLOW Application',
          description: 'Develop an AI-powered personal productivity platform.',
          status: ProjectStatus.ACTIVE,
          startDate: new Date(`${twoDaysAgo}T00:00:00.000Z`),
          deadline: new Date(`${inFiveDays}T00:00:00.000Z`),
        },
      });
      const projLearning = await tx.project.create({
        data: {
          userId: demoUser.id,
          goalId: goalCareer.id,
          name: 'Learning & Career Development',
          description: 'Improve software engineering and technical skills. (Planning)',
          status: ProjectStatus.ON_HOLD,
          startDate: new Date(`${tomorrow}T00:00:00.000Z`),
          deadline: new Date(`${inSevenDays}T00:00:00.000Z`),
        },
      });

      // 18 Realistic Tasks across statuses, priorities, deadlines, and projects
      const tSwEngAssign = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projUniversity.id,
          goalId: goalSemester.id,
          categoryId: catUniversity.id,
          title: 'Complete Software Engineering Assignment',
          description: 'Finalize UML sequence diagrams and submit PDF report to LMS.',
          priority: TaskPriority.HIGH,
          status: TaskStatus.COMPLETED,
          planningTier: PlanningTier.MUST_DO,
          estimatedMinutes: 90,
          actualMinutes: 85,
          dueAt: localDateTimeToUtc(yesterday, '20:00', DEMO_TIMEZONE),
          completedAt: localDateTimeToUtc(yesterday, '19:30', DEMO_TIMEZONE),
        },
      });
      const tDbNotes = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projUniversity.id,
          goalId: goalSemester.id,
          categoryId: catUniversity.id,
          title: 'Review Database Management lecture notes',
          description: 'Summarize B-Tree indexing and transaction isolation levels.',
          priority: TaskPriority.MEDIUM,
          status: TaskStatus.COMPLETED,
          estimatedMinutes: 45,
          actualMinutes: 40,
          dueAt: localDateTimeToUtc(yesterday, '17:00', DEMO_TIMEZONE),
          completedAt: localDateTimeToUtc(yesterday, '16:40', DEMO_TIMEZONE),
        },
      });
      await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projLearning.id,
          categoryId: catCareer.id,
          title: 'Study Java OOP concepts',
          description: 'Review polymorphism, interfaces, and SOLID design patterns.',
          priority: TaskPriority.MEDIUM,
          status: TaskStatus.COMPLETED,
          estimatedMinutes: 50,
          actualMinutes: 50,
          dueAt: localDateTimeToUtc(today, '11:00', DEMO_TIMEZONE),
          completedAt: localDateTimeToUtc(today, '10:50', DEMO_TIMEZONE),
        },
      });
      await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projDayflow.id,
          categoryId: catEngineering.id,
          title: 'Test task creation functionality',
          description: 'Verify priority, category, and due date persistence in PostgreSQL.',
          priority: TaskPriority.LOW,
          status: TaskStatus.COMPLETED,
          estimatedMinutes: 25,
          actualMinutes: 20,
          dueAt: localDateTimeToUtc(today, '12:00', DEMO_TIMEZONE),
          completedAt: localDateTimeToUtc(today, '11:45', DEMO_TIMEZONE),
        },
      });
      await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projDayflow.id,
          categoryId: catEngineering.id,
          title: 'Review calendar events',
          description: 'Check week and day view timezone rendering in Asia/Colombo.',
          priority: TaskPriority.LOW,
          status: TaskStatus.COMPLETED,
          estimatedMinutes: 20,
          actualMinutes: 20,
          completedAt: localDateTimeToUtc(today, '13:00', DEMO_TIMEZONE),
        },
      });

      // Overdue tasks (2)
      const tStatsCat = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projUniversity.id,
          goalId: goalSemester.id,
          categoryId: catUniversity.id,
          title: 'Prepare for Applied Statistics CAT',
          description: 'Work through hypothesis testing and ANOVA past paper problems.',
          priority: TaskPriority.HIGH,
          status: TaskStatus.PENDING,
          planningTier: PlanningTier.MUST_DO,
          estimatedMinutes: 75,
          dueAt: localDateTimeToUtc(yesterday, '21:00', DEMO_TIMEZONE),
        },
      });
      await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projUniversity.id,
          categoryId: catUniversity.id,
          title: 'Complete pending programming exercises',
          description: 'Finish Lab 04 recursion and dynamic programming problems.',
          priority: TaskPriority.MEDIUM,
          status: TaskStatus.PENDING,
          estimatedMinutes: 60,
          dueAt: localDateTimeToUtc(twoDaysAgo, '18:00', DEMO_TIMEZONE),
        },
      });

      // In Progress tasks (3)
      const tDashboard = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projDayflow.id,
          goalId: goalCareer.id,
          categoryId: catEngineering.id,
          title: 'Finish DAYFLOW Dashboard improvements',
          description: 'Refine task completion stats, upcoming events, and empty states.',
          priority: TaskPriority.HIGH,
          status: TaskStatus.IN_PROGRESS,
          planningTier: PlanningTier.MUST_DO,
          estimatedMinutes: 90,
          dueAt: localDateTimeToUtc(today, '20:00', DEMO_TIMEZONE),
        },
      });
      const tAuthFix = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projDayflow.id,
          categoryId: catEngineering.id,
          title: 'Fix authentication validation issue',
          description: 'Ensure IANA timezone validation and password strength feedback match.',
          priority: TaskPriority.CRITICAL,
          status: TaskStatus.IN_PROGRESS,
          planningTier: PlanningTier.MUST_DO,
          estimatedMinutes: 45,
          dueAt: localDateTimeToUtc(today, '22:00', DEMO_TIMEZONE),
        },
      });
      const tPortfolio = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projPortfolio.id,
          goalId: goalCareer.id,
          categoryId: catPortfolio.id,
          title: 'Update personal portfolio',
          description: 'Add DAYFLOW case study screenshots and responsive project cards.',
          priority: TaskPriority.MEDIUM,
          status: TaskStatus.IN_PROGRESS,
          estimatedMinutes: 60,
          dueAt: localDateTimeToUtc(inThreeDays, '18:00', DEMO_TIMEZONE),
        },
      });

      // Scheduled tasks for Calendar events & Tomorrow's Planner (6)
      const tLecture = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projUniversity.id,
          categoryId: catUniversity.id,
          title: 'University Lecture',
          description: 'Distributed Systems & Cloud Architecture — Week 8.',
          priority: TaskPriority.HIGH,
          status: TaskStatus.SCHEDULED,
          estimatedMinutes: 90,
          dueAt: localDateTimeToUtc(today, '11:30', DEMO_TIMEZONE),
        },
      });
      const tGroupMeeting = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projUniversity.id,
          categoryId: catUniversity.id,
          title: 'Software Engineering Group Meeting',
          description: 'Sprint sync and API contract review with project teammates.',
          priority: TaskPriority.HIGH,
          status: TaskStatus.SCHEDULED,
          estimatedMinutes: 60,
          dueAt: localDateTimeToUtc(today, '15:00', DEMO_TIMEZONE),
        },
      });
      const tDevSession = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projDayflow.id,
          categoryId: catEngineering.id,
          title: 'Project Development Session',
          description: 'Deep work block on DAYFLOW planner and calendar scheduling.',
          priority: TaskPriority.HIGH,
          status: TaskStatus.SCHEDULED,
          estimatedMinutes: 90,
          dueAt: localDateTimeToUtc(today, '19:30', DEMO_TIMEZONE),
        },
      });
      const tAssignSub = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projUniversity.id,
          categoryId: catUniversity.id,
          title: 'Assignment Submission',
          description: 'Upload final Database Management ER schema and SQL scripts.',
          priority: TaskPriority.CRITICAL,
          status: TaskStatus.SCHEDULED,
          planningTier: PlanningTier.MUST_DO,
          estimatedMinutes: 45,
          dueAt: localDateTimeToUtc(tomorrow, '12:00', DEMO_TIMEZONE),
        },
      });
      const tAiRevision = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projUniversity.id,
          categoryId: catUniversity.id,
          title: 'Complete AI module revision',
          description: 'Revise search heuristics, A*, and constraint satisfaction.',
          priority: TaskPriority.HIGH,
          status: TaskStatus.SCHEDULED,
          planningTier: PlanningTier.SHOULD_DO,
          estimatedMinutes: 75,
          dueAt: localDateTimeToUtc(tomorrow, '17:00', DEMO_TIMEZONE),
        },
      });
      const tPersonalAppt = await tx.task.create({
        data: {
          userId: demoUser.id,
          categoryId: catPersonal.id,
          title: 'Personal Appointment',
          description: 'Dental checkup at Colombo Medical Center.',
          priority: TaskPriority.MEDIUM,
          status: TaskStatus.SCHEDULED,
          estimatedMinutes: 60,
          dueAt: localDateTimeToUtc(inTwoDays, '11:00', DEMO_TIMEZONE),
        },
      });

      // Pending backlog / upcoming tasks (4, including 2 without deadlines)
      const tPrReview = await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projDayflow.id,
          categoryId: catEngineering.id,
          title: 'Review GitHub pull requests',
          description: 'Inspect open PRs and verify CI test results.',
          priority: TaskPriority.MEDIUM,
          status: TaskStatus.PENDING,
          planningTier: PlanningTier.SHOULD_DO,
          estimatedMinutes: 30,
          dueAt: localDateTimeToUtc(tomorrow, '18:00', DEMO_TIMEZONE),
        },
      });
      await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projLearning.id,
          categoryId: catCareer.id,
          title: "Prepare tomorrow's study schedule",
          description: 'Prioritize Statistics CAT and AI module blocks at 9:00 PM.',
          priority: TaskPriority.MEDIUM,
          status: TaskStatus.PENDING,
          planningTier: PlanningTier.COULD_DO,
          estimatedMinutes: 20,
          dueAt: localDateTimeToUtc(today, '21:15', DEMO_TIMEZONE),
        },
      });
      await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projDayflow.id,
          categoryId: catEngineering.id,
          title: 'Organize project documentation',
          description: 'Update architecture notes and API endpoint examples.',
          priority: TaskPriority.LOW,
          status: TaskStatus.PENDING,
          estimatedMinutes: 40,
        },
      });
      await tx.task.create({
        data: {
          userId: demoUser.id,
          projectId: projLearning.id,
          categoryId: catCareer.id,
          title: 'Review weekly progress',
          description: 'Check completed goals, habit streaks, and focus hours.',
          priority: TaskPriority.LOW,
          status: TaskStatus.PENDING,
          estimatedMinutes: 30,
        },
      });

      // 10 Non-overlapping Calendar Events (TaskSchedules) in Asia/Colombo
      const schedulesData = [
        {
          taskId: tDbNotes.id,
          startAt: localDateTimeToUtc(yesterday, '10:00', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(yesterday, '11:00', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.COMPLETED,
        },
        {
          taskId: tSwEngAssign.id,
          startAt: localDateTimeToUtc(yesterday, '18:00', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(yesterday, '19:30', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.COMPLETED,
        },
        {
          taskId: tLecture.id,
          startAt: localDateTimeToUtc(today, '09:30', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(today, '11:00', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.CONFIRMED,
        },
        {
          taskId: tGroupMeeting.id,
          startAt: localDateTimeToUtc(today, '14:00', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(today, '15:00', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.CONFIRMED,
        },
        {
          taskId: tDevSession.id,
          startAt: localDateTimeToUtc(today, '18:00', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(today, '19:30', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.PLANNED,
        },
        {
          taskId: tAssignSub.id,
          startAt: localDateTimeToUtc(tomorrow, '09:30', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(tomorrow, '10:15', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.CONFIRMED,
        },
        {
          taskId: tAiRevision.id,
          startAt: localDateTimeToUtc(tomorrow, '14:00', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(tomorrow, '15:15', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.PLANNED,
        },
        {
          taskId: tStatsCat.id,
          startAt: localDateTimeToUtc(tomorrow, '16:00', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(tomorrow, '17:15', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.PLANNED,
        },
        {
          taskId: tPersonalAppt.id,
          startAt: localDateTimeToUtc(inTwoDays, '10:00', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(inTwoDays, '11:00', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.CONFIRMED,
        },
        {
          taskId: tPortfolio.id,
          startAt: localDateTimeToUtc(inTwoDays, '18:00', DEMO_TIMEZONE),
          endAt: localDateTimeToUtc(inTwoDays, '19:00', DEMO_TIMEZONE),
          scheduleStatus: ScheduleStatus.PLANNED,
        },
      ];
      await tx.taskSchedule.createMany({
        data: schedulesData.map((s) => ({ ...s, userId: demoUser.id })),
      });

      // Reminders (already marked sent or scheduled cleanly for future without spam)
      await tx.taskReminder.createMany({
        data: [
          {
            taskId: tAssignSub.id,
            remindAt: localDateTimeToUtc(tomorrow, '09:00', DEMO_TIMEZONE),
            channel: 'IN_APP',
            enabled: true,
          },
          {
            taskId: tGroupMeeting.id,
            remindAt: localDateTimeToUtc(today, '13:45', DEMO_TIMEZONE),
            channel: 'IN_APP',
            enabled: true,
            sentAt: localDateTimeToUtc(today, '13:45', DEMO_TIMEZONE),
          },
          {
            taskId: tAiRevision.id,
            remindAt: localDateTimeToUtc(tomorrow, '13:45', DEMO_TIMEZONE),
            channel: 'IN_APP',
            enabled: true,
          },
          {
            taskId: tAuthFix.id,
            remindAt: localDateTimeToUtc(today, '20:30', DEMO_TIMEZONE),
            channel: 'IN_APP',
            enabled: true,
          },
          {
            taskId: tPersonalAppt.id,
            remindAt: localDateTimeToUtc(inTwoDays, '09:30', DEMO_TIMEZONE),
            channel: 'IN_APP',
            enabled: true,
          },
        ],
      });

      // Demo Notifications (marked with demo: dedupeKey, pushStatus: NOT_APPLICABLE — no real push/email)
      await tx.notification.createMany({
        data: [
          {
            userId: demoUser.id,
            taskId: tAssignSub.id,
            title: 'Assignment deadline reminder [DEMO]',
            body: 'Database Management assignment submission is scheduled for tomorrow morning.',
            notificationType: 'TASK_REMINDER',
            dedupeKey: `demo:${demoUser.id}:assign_deadline:${today}`,
            scheduledAt: localDateTimeToUtc(today, '09:00', DEMO_TIMEZONE),
            sentAt: localDateTimeToUtc(today, '09:00', DEMO_TIMEZONE),
            status: NotificationStatus.SENT,
            pushStatus: PushDeliveryStatus.NOT_APPLICABLE,
          },
          {
            userId: demoUser.id,
            taskId: tGroupMeeting.id,
            title: 'Upcoming meeting reminder [DEMO]',
            body: 'Software Engineering Group Meeting starts at 14:00 (Asia/Colombo).',
            notificationType: 'TASK_REMINDER',
            dedupeKey: `demo:${demoUser.id}:meeting:${today}`,
            scheduledAt: localDateTimeToUtc(today, '13:45', DEMO_TIMEZONE),
            sentAt: localDateTimeToUtc(today, '13:45', DEMO_TIMEZONE),
            status: NotificationStatus.SENT,
            pushStatus: PushDeliveryStatus.NOT_APPLICABLE,
          },
          {
            userId: demoUser.id,
            taskId: tAiRevision.id,
            title: 'Study session reminder [DEMO]',
            body: 'AI Module Study Session planned for tomorrow at 14:00.',
            notificationType: 'TASK_REMINDER',
            dedupeKey: `demo:${demoUser.id}:study:${today}`,
            scheduledAt: localDateTimeToUtc(today, '16:00', DEMO_TIMEZONE),
            sentAt: localDateTimeToUtc(today, '16:00', DEMO_TIMEZONE),
            status: NotificationStatus.SENT,
            pushStatus: PushDeliveryStatus.NOT_APPLICABLE,
          },
          {
            userId: demoUser.id,
            title: '9:00 PM Daily Planning [DEMO]',
            body: 'Review today, handle unfinished tasks, and confirm tomorrow’s priorities.',
            notificationType: 'DAILY_PLANNING',
            dedupeKey: `demo:${demoUser.id}:daily_planning:${today}`,
            scheduledAt: localDateTimeToUtc(today, '21:00', DEMO_TIMEZONE),
            sentAt: localDateTimeToUtc(today, '21:00', DEMO_TIMEZONE),
            status: NotificationStatus.SENT,
            pushStatus: PushDeliveryStatus.NOT_APPLICABLE,
          },
          {
            userId: demoUser.id,
            taskId: tStatsCat.id,
            title: 'Task deadline reminder [DEMO]',
            body: 'Prepare for Applied Statistics CAT is overdue and needs rescheduling.',
            notificationType: 'OVERDUE_ALERT',
            dedupeKey: `demo:${demoUser.id}:overdue_cat:${today}`,
            scheduledAt: localDateTimeToUtc(today, '10:00', DEMO_TIMEZONE),
            sentAt: localDateTimeToUtc(today, '10:00', DEMO_TIMEZONE),
            status: NotificationStatus.READ,
            readAt: localDateTimeToUtc(today, '10:15', DEMO_TIMEZONE),
            pushStatus: PushDeliveryStatus.NOT_APPLICABLE,
          },
          {
            userId: demoUser.id,
            taskId: tPersonalAppt.id,
            title: 'Personal reminder [DEMO]',
            body: 'Personal Appointment scheduled in 2 days at 10:00.',
            notificationType: 'TASK_REMINDER',
            dedupeKey: `demo:${demoUser.id}:personal:${today}`,
            scheduledAt: localDateTimeToUtc(today, '08:30', DEMO_TIMEZONE),
            sentAt: localDateTimeToUtc(today, '08:30', DEMO_TIMEZONE),
            status: NotificationStatus.READ,
            readAt: localDateTimeToUtc(today, '08:45', DEMO_TIMEZONE),
            pushStatus: PushDeliveryStatus.NOT_APPLICABLE,
          },
        ],
      });

      // Daily Reviews (yesterday + today)
      await tx.dailyReview.createMany({
        data: [
          {
            userId: demoUser.id,
            reviewDate: new Date(`${yesterday}T00:00:00.000Z`),
            reflection: 'Completed Software Engineering assignment ahead of deadline.',
            achievements: 'Submitted UML diagrams and finished DB indexing notes.',
            challenges: 'Statistics CAT revision got pushed to tomorrow.',
            energyLevel: 4,
            plannedMinutes: 180,
            actualMinutes: 165,
            completionRate: 80,
            tomorrowPlanned: true,
          },
          {
            userId: demoUser.id,
            reviewDate: new Date(`${today}T00:00:00.000Z`),
            reflection: 'Good momentum on DAYFLOW dashboard and Java OOP revision.',
            achievements: 'Completed 3 tasks and attended Distributed Systems lecture.',
            challenges: 'Need to finish auth validation fix before evening.',
            energyLevel: 4,
            plannedMinutes: 195,
            actualMinutes: 120,
            completionRate: 62.5,
            tomorrowPlanned: true,
          },
        ],
      });

      // Habits + Logs
      const habitDeepWork = await tx.habit.create({
        data: {
          userId: demoUser.id,
          name: 'Deep Work Session (90m)',
          description: 'Complete at least one distraction-free engineering or study block.',
          frequency: HabitFrequency.DAILY,
          targetValue: 1,
          unit: 'session',
          reminderTime: '09:00',
          isActive: true,
        },
      });
      const habitAlgorithms = await tx.habit.create({
        data: {
          userId: demoUser.id,
          name: 'Algorithm Practice',
          description: 'Solve 2 coding problems for technical interview prep.',
          frequency: HabitFrequency.DAILY,
          targetValue: 2,
          unit: 'problems',
          reminderTime: '17:00',
          isActive: true,
        },
      });
      const habitPlanning = await tx.habit.create({
        data: {
          userId: demoUser.id,
          name: '9 PM Daily Planning',
          description: 'Review today and schedule tomorrow realistically.',
          frequency: HabitFrequency.DAILY,
          targetValue: 1,
          unit: 'review',
          reminderTime: '21:00',
          isActive: true,
        },
      });

      await tx.habitLog.createMany({
        data: [
          {
            habitId: habitDeepWork.id,
            logDate: new Date(`${yesterday}T00:00:00.000Z`),
            status: HabitLogStatus.COMPLETED,
            value: 1,
          },
          {
            habitId: habitDeepWork.id,
            logDate: new Date(`${today}T00:00:00.000Z`),
            status: HabitLogStatus.COMPLETED,
            value: 1,
          },
          {
            habitId: habitAlgorithms.id,
            logDate: new Date(`${yesterday}T00:00:00.000Z`),
            status: HabitLogStatus.COMPLETED,
            value: 2,
          },
          {
            habitId: habitPlanning.id,
            logDate: new Date(`${yesterday}T00:00:00.000Z`),
            status: HabitLogStatus.COMPLETED,
            value: 1,
          },
        ],
      });

      // Focus Sessions
      await tx.focusSession.createMany({
        data: [
          {
            userId: demoUser.id,
            taskId: tSwEngAssign.id,
            projectId: projUniversity.id,
            startedAt: localDateTimeToUtc(yesterday, '18:00', DEMO_TIMEZONE),
            endedAt: localDateTimeToUtc(yesterday, '18:50', DEMO_TIMEZONE),
            plannedMinutes: 50,
            durationMinutes: 50,
            sessionType: FocusSessionType.DEEP_50,
            status: FocusSessionStatus.COMPLETED,
            distractionCount: 1,
          },
          {
            userId: demoUser.id,
            taskId: tDashboard.id,
            projectId: projDayflow.id,
            startedAt: localDateTimeToUtc(today, '11:15', DEMO_TIMEZONE),
            endedAt: localDateTimeToUtc(today, '12:05', DEMO_TIMEZONE),
            plannedMinutes: 50,
            durationMinutes: 50,
            sessionType: FocusSessionType.DEEP_50,
            status: FocusSessionStatus.COMPLETED,
            distractionCount: 0,
          },
          {
            userId: demoUser.id,
            taskId: tPrReview.id,
            projectId: projDayflow.id,
            startedAt: localDateTimeToUtc(today, '12:20', DEMO_TIMEZONE),
            endedAt: localDateTimeToUtc(today, '12:45', DEMO_TIMEZONE),
            plannedMinutes: 25,
            durationMinutes: 25,
            sessionType: FocusSessionType.POMODORO_25,
            status: FocusSessionStatus.COMPLETED,
            distractionCount: 0,
          },
        ],
      });

      // Notes
      await tx.note.createMany({
        data: [
          {
            userId: demoUser.id,
            projectId: projUniversity.id,
            title: 'Semester 6 Exam & CAT Checklist',
            content: '1. Applied Statistics CAT (ANOVA & t-tests)\n2. AI Search Heuristics\n3. DB Indexing',
            noteType: NoteType.ACADEMIC,
            tags: ['university', 'exams'],
          },
          {
            userId: demoUser.id,
            projectId: projDayflow.id,
            title: 'DAYFLOW Demo Scope Notes',
            content: 'Phases 01-09 active. Multi-model AI Hub is scheduled for Phase 28.',
            noteType: NoteType.PROJECT,
            tags: ['dayflow', 'architecture'],
          },
        ],
      });

      return { alreadySeeded: false };
    });

    const status = await this.getStatus(DEMO_USER_EMAIL);
    return { ...status, alreadySeeded: result.alreadySeeded };
  }

  async resetDemoData(): Promise<DemoStatusResponse> {
    this.assertDemoEnabled();

    await this.prisma.$transaction(async (tx) => {
      const demoUser = await tx.user.findUnique({
        where: { email: DEMO_USER_EMAIL },
        select: { id: true },
      });
      if (!demoUser) return;

      const uid = demoUser.id;
      await tx.proactiveRecommendation.deleteMany({ where: { userId: uid } });
      await tx.proactivePreference.deleteMany({ where: { userId: uid } });
      await tx.calendarSyncProposal.deleteMany({ where: { userId: uid } });
      await tx.externalCalendarEvent.deleteMany({ where: { userId: uid } });
      await tx.externalCalendarCursor.deleteMany({ where: { userId: uid } });
      await tx.emailCommitment.deleteMany({ where: { userId: uid } });
      await tx.emailMessage.deleteMany({ where: { userId: uid } });
      await tx.emailSyncCursor.deleteMany({ where: { userId: uid } });
      await tx.integrationSyncLog.deleteMany({ where: { userId: uid } });
      await tx.integrationOAuthState.deleteMany({ where: { userId: uid } });
      await tx.integrationConnection.deleteMany({ where: { userId: uid } });
      await tx.aiToolExecutionLog.deleteMany({ where: { userId: uid } });
      await tx.aiActionProposal.deleteMany({ where: { userId: uid } });
      await tx.aiMessage.deleteMany({ where: { userId: uid } });
      await tx.aiConversation.deleteMany({ where: { userId: uid } });
      await tx.notification.deleteMany({ where: { userId: uid } });
      await tx.attendanceRecord.deleteMany({ where: { userId: uid } });
      await tx.taskReminder.deleteMany({ where: { task: { userId: uid } } });
      await tx.taskSchedule.deleteMany({ where: { userId: uid } });
      await tx.timeLog.deleteMany({ where: { userId: uid } });
      await tx.focusSession.deleteMany({ where: { userId: uid } });
      await tx.note.deleteMany({ where: { userId: uid } });
      await tx.attachment.deleteMany({ where: { userId: uid } });
      await tx.habitLog.deleteMany({ where: { habit: { userId: uid } } });
      await tx.habit.deleteMany({ where: { userId: uid } });
      await tx.dailyReview.deleteMany({ where: { userId: uid } });
      await tx.taskDependency.deleteMany({ where: { task: { userId: uid } } });
      await tx.task.deleteMany({ where: { userId: uid } });
      await tx.recurringRule.deleteMany({ where: { userId: uid } });
      await tx.milestone.deleteMany({ where: { userId: uid } });
      await tx.project.deleteMany({ where: { userId: uid } });
      await tx.goal.deleteMany({ where: { userId: uid } });
      await tx.category.deleteMany({ where: { userId: uid } });
    });

    return this.getStatus(DEMO_USER_EMAIL);
  }

  async regenerateDemoData(): Promise<DemoStatusResponse & { alreadySeeded: boolean }> {
    await this.resetDemoData();
    return this.seedDemoData();
  }

  async loginDemo() {
    this.assertDemoEnabled();
    await this.seedDemoData();
    const demoUser = await this.prisma.user.findUnique({
      where: { email: DEMO_USER_EMAIL },
      select: { id: true },
    });
    if (!demoUser) {
      throw new ForbiddenException('Unable to initialize demo account');
    }
    return this.authService.issueDemoSession(demoUser.id);
  }
}
