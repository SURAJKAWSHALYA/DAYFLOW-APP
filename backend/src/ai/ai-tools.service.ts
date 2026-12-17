import { BadRequestException, Injectable } from '@nestjs/common';
import {
  FocusSessionType,
  GoalStatus,
  GoalType,
  HabitFrequency,
  HabitLogStatus,
  NoteType,
  PlanningTier,
  ProjectStatus,
  TaskPriority,
  TaskStatus,
  WorkflowSpace,
} from '../shared';
import { AnalyticsService } from '../analytics/analytics.service';
import { DashboardService } from '../dashboard/dashboard.service';
import { FocusService } from '../focus/focus.service';
import { GoalsService } from '../goals/goals.service';
import { HabitsService } from '../habits/habits.service';
import { NotesService } from '../notes/notes.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PlanningService } from '../planning/planning.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { SchedulesService } from '../schedules/schedules.service';
import { TasksService } from '../tasks/tasks.service';
import { AiReadToolName, AiWriteToolName } from './ai.types';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertNonEmptyString(val: unknown, field: string, maxLen = 250): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new BadRequestException(`${field} must be a non-empty string`);
  }
  return val.trim().slice(0, maxLen);
}

function assertOptionalUuid(val: unknown, field: string): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val !== 'string' || !UUID_REGEX.test(val)) {
    throw new BadRequestException(`${field} must be a valid UUID`);
  }
  return val;
}

function assertUuid(val: unknown, field: string): string {
  const id = assertOptionalUuid(val, field);
  if (!id) throw new BadRequestException(`${field} is required`);
  return id;
}

function assertIsoDate(val: unknown, field: string): string {
  if (typeof val !== 'string' || Number.isNaN(new Date(val).getTime())) {
    throw new BadRequestException(`${field} must be a valid ISO date string`);
  }
  return val;
}

function assertEnum<T extends string>(
  val: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (typeof val !== 'string' || !allowed.includes(val as T)) {
    throw new BadRequestException(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return val as T;
}

export interface ToolContext {
  userId: string;
  timezone: string;
  conversationId?: string;
  proposalId?: string;
}

@Injectable()
export class AiToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tasksService: TasksService,
    private readonly schedulesService: SchedulesService,
    private readonly projectsService: ProjectsService,
    private readonly goalsService: GoalsService,
    private readonly notesService: NotesService,
    private readonly habitsService: HabitsService,
    private readonly focusService: FocusService,
    private readonly notificationsService: NotificationsService,
    private readonly planningService: PlanningService,
    private readonly analyticsService: AnalyticsService,
    private readonly dashboardService: DashboardService,
  ) {}

  private async logExecution(params: {
    ctx: ToolContext;
    toolName: string;
    toolType: 'READ' | 'WRITE';
    status: 'SUCCESS' | 'FAILED' | 'DENIED';
    startedAtMs: number;
    inputSummary: Record<string, unknown>;
    outputSummary?: Record<string, unknown>;
    errorMessage?: string;
  }) {
    try {
      await this.prisma.aiToolExecutionLog.create({
        data: {
          userId: params.ctx.userId,
          conversationId: params.ctx.conversationId,
          proposalId: params.ctx.proposalId,
          toolName: params.toolName,
          toolType: params.toolType,
          status: params.status,
          durationMs: Math.max(0, Date.now() - params.startedAtMs),
          inputSummary: params.inputSummary as never,
          outputSummary: (params.outputSummary ?? null) as never,
          errorMessage: params.errorMessage,
        },
      });
    } catch {
      // Never block user flow if audit write fails
    }
  }

  async executeReadTool(
    ctx: ToolContext,
    toolName: AiReadToolName,
    rawArgs: Record<string, unknown>,
  ): Promise<unknown> {
    const startedAtMs = Date.now();
    try {
      let result: unknown;
      switch (toolName) {
        case 'listTasks': {
          const limit =
            typeof rawArgs.limit === 'number'
              ? Math.max(1, Math.min(100, Math.trunc(rawArgs.limit)))
              : 30;
          const overdueOnly = rawArgs.overdueOnly === true;
          const status = rawArgs.status
            ? assertEnum(rawArgs.status, Object.values(TaskStatus), 'status')
            : undefined;
          const priority = rawArgs.priority
            ? assertEnum(rawArgs.priority, Object.values(TaskPriority), 'priority')
            : undefined;
          const search =
            typeof rawArgs.search === 'string' ? rawArgs.search.slice(0, 100) : undefined;
          const workflowSpace = rawArgs.workflowSpace
            ? assertEnum(rawArgs.workflowSpace, Object.values(WorkflowSpace), 'workflowSpace')
            : undefined;
          const personaTag =
            typeof rawArgs.personaTag === 'string' ? rawArgs.personaTag.trim().slice(0, 40) : undefined;
          result = await this.tasksService.list(ctx.userId, {
            limit,
            overdueOnly,
            status,
            priority,
            search,
            workflowSpace,
            personaTag,
          });
          break;
        }
        case 'getCalendarEvents': {
          const start = assertIsoDate(rawArgs.start, 'start');
          const end = assertIsoDate(rawArgs.end, 'end');
          result = await this.schedulesService.getRange(ctx.userId, { start, end });
          break;
        }
        case 'listProjects': {
          result = await this.projectsService.findAll(ctx.userId);
          break;
        }
        case 'listGoals': {
          result = await this.goalsService.findAll(ctx.userId);
          break;
        }
        case 'listNotes': {
          const search =
            typeof rawArgs.search === 'string' ? rawArgs.search.slice(0, 100) : undefined;
          result = await this.notesService.findAll(ctx.userId, { search });
          break;
        }
        case 'listHabits': {
          result = await this.habitsService.findAll(ctx.userId, ctx.timezone);
          break;
        }
        case 'getFocusOverview': {
          result = await this.focusService.getOverview(ctx.userId, ctx.timezone);
          break;
        }
        case 'listNotifications': {
          result = await this.notificationsService.findAll(ctx.userId);
          break;
        }
        case 'getDailyPlannerOverview': {
          result = await this.planningService.getTodayOverview(ctx.userId, ctx.timezone);
          break;
        }
        case 'getProductivityAnalytics': {
          const period = rawArgs.period
            ? assertEnum(rawArgs.period, ['daily', 'weekly', 'monthly'] as const, 'period')
            : 'weekly';
          const [analytics, dashboard] = await Promise.all([
            this.analyticsService.getSummary(ctx.userId, ctx.timezone, period),
            this.dashboardService.getDashboard(ctx.userId, ctx.timezone),
          ]);
          result = { period, analytics, dashboard };
          break;
        }
        default:
          throw new BadRequestException(`Unsupported read tool: ${String(toolName)}`);
      }

      await this.logExecution({
        ctx,
        toolName,
        toolType: 'READ',
        status: 'SUCCESS',
        startedAtMs,
        inputSummary: rawArgs,
        outputSummary: { ok: true },
      });
      return result;
    } catch (err) {
      await this.logExecution({
        ctx,
        toolName,
        toolType: 'READ',
        status: 'FAILED',
        startedAtMs,
        inputSummary: rawArgs,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }

  async executeWriteTool(
    ctx: ToolContext,
    toolName: AiWriteToolName,
    rawArgs: Record<string, unknown>,
  ): Promise<unknown> {
    const startedAtMs = Date.now();
    try {
      let result: unknown;
      switch (toolName) {
        case 'createTask': {
          const title = assertNonEmptyString(rawArgs.title, 'title', 240);
          const priority = rawArgs.priority
            ? assertEnum(rawArgs.priority, Object.values(TaskPriority), 'priority')
            : TaskPriority.MEDIUM;
          const estimatedMinutes =
            typeof rawArgs.estimatedMinutes === 'number'
              ? Math.max(5, Math.min(720, Math.trunc(rawArgs.estimatedMinutes)))
              : 30;
          const dueAt = rawArgs.dueAt ? assertIsoDate(rawArgs.dueAt, 'dueAt') : undefined;
          const remindAt = rawArgs.remindAt ? assertIsoDate(rawArgs.remindAt, 'remindAt') : undefined;
          const projectId = assertOptionalUuid(rawArgs.projectId, 'projectId');
          const categoryId = assertOptionalUuid(rawArgs.categoryId, 'categoryId');
          const description =
            typeof rawArgs.description === 'string'
              ? rawArgs.description.trim().slice(0, 1000)
              : undefined;
          const workflowSpace = rawArgs.workflowSpace
            ? assertEnum(rawArgs.workflowSpace, Object.values(WorkflowSpace), 'workflowSpace')
            : undefined;
          const personaTag =
            typeof rawArgs.personaTag === 'string' ? rawArgs.personaTag.trim().slice(0, 40) : undefined;

          result = await this.tasksService.create(
            ctx.userId,
            {
              title,
              priority,
              estimatedMinutes,
              dueAt,
              remindAt,
              projectId,
              categoryId,
              description,
              workflowSpace,
              personaTag,
            },
            ctx.timezone,
          );
          break;
        }
        case 'updateTask': {
          const taskId = assertUuid(rawArgs.taskId, 'taskId');
          const title =
            rawArgs.title !== undefined
              ? assertNonEmptyString(rawArgs.title, 'title', 240)
              : undefined;
          const priority = rawArgs.priority
            ? assertEnum(rawArgs.priority, Object.values(TaskPriority), 'priority')
            : undefined;
          const status = rawArgs.status
            ? assertEnum(rawArgs.status, Object.values(TaskStatus), 'status')
            : undefined;
          const dueAt = rawArgs.dueAt ? assertIsoDate(rawArgs.dueAt, 'dueAt') : undefined;
          result = await this.tasksService.update(ctx.userId, taskId, {
            title,
            priority,
            status,
            dueAt,
          });
          break;
        }
        case 'completeTask': {
          const taskId = assertUuid(rawArgs.taskId, 'taskId');
          result = await this.tasksService.complete(ctx.userId, taskId, {}, ctx.timezone);
          break;
        }
        case 'createCalendarEvent': {
          const startAt = assertIsoDate(rawArgs.startAt, 'startAt');
          const endAt = assertIsoDate(rawArgs.endAt, 'endAt');
          let taskId = assertOptionalUuid(rawArgs.taskId, 'taskId');
          if (!taskId) {
            const title = assertNonEmptyString(rawArgs.title, 'title', 240);
            const est =
              typeof rawArgs.estimatedMinutes === 'number'
                ? Math.max(10, Math.min(480, Math.trunc(rawArgs.estimatedMinutes)))
                : 60;
            const createdTask = await this.tasksService.create(
              ctx.userId,
              {
                title,
                priority: TaskPriority.MEDIUM,
                estimatedMinutes: est,
                dueAt: endAt,
              },
              ctx.timezone,
            );
            taskId = createdTask.id;
          }
          result = await this.schedulesService.create(
            ctx.userId,
            { taskId, startAt, endAt, allowOverlap: false },
            ctx.timezone,
          );
          break;
        }
        case 'updateCalendarEvent': {
          const scheduleId = assertUuid(rawArgs.scheduleId, 'scheduleId');
          const startAt = assertIsoDate(rawArgs.startAt, 'startAt');
          const endAt = assertIsoDate(rawArgs.endAt, 'endAt');
          result = await this.schedulesService.update(ctx.userId, scheduleId, {
            startAt,
            endAt,
            allowOverlap: false,
          });
          break;
        }
        case 'createProject': {
          const name = assertNonEmptyString(rawArgs.name, 'name', 150);
          const status = rawArgs.status
            ? assertEnum(rawArgs.status, Object.values(ProjectStatus), 'status')
            : ProjectStatus.ACTIVE;
          const description =
            typeof rawArgs.description === 'string'
              ? rawArgs.description.trim().slice(0, 1000)
              : undefined;
          const goalId = assertOptionalUuid(rawArgs.goalId, 'goalId');
          result = await this.projectsService.create(ctx.userId, {
            name,
            status,
            description,
            goalId,
          });
          break;
        }
        case 'createGoal': {
          const title = assertNonEmptyString(rawArgs.title, 'title', 180);
          const goalType = rawArgs.goalType
            ? assertEnum(rawArgs.goalType, Object.values(GoalType), 'goalType')
            : GoalType.SHORT_TERM;
          const description =
            typeof rawArgs.description === 'string'
              ? rawArgs.description.trim().slice(0, 1000)
              : undefined;
          result = await this.goalsService.create(ctx.userId, {
            title,
            goalType,
            description,
          });
          break;
        }
        case 'updateGoal': {
          const goalId = assertUuid(rawArgs.goalId, 'goalId');
          const status = rawArgs.status
            ? assertEnum(rawArgs.status, Object.values(GoalStatus), 'status')
            : undefined;
          const title =
            rawArgs.title !== undefined
              ? assertNonEmptyString(rawArgs.title, 'title', 180)
              : undefined;
          result = await this.goalsService.update(ctx.userId, goalId, { status, title });
          break;
        }
        case 'createNote': {
          const title = assertNonEmptyString(rawArgs.title, 'title', 180);
          const content = assertNonEmptyString(rawArgs.content, 'content', 5000);
          const noteType = rawArgs.noteType
            ? assertEnum(rawArgs.noteType, Object.values(NoteType), 'noteType')
            : NoteType.QUICK;
          result = await this.notesService.create(ctx.userId, {
            title,
            content,
            noteType,
          });
          break;
        }
        case 'createHabit': {
          const name = assertNonEmptyString(rawArgs.name, 'name', 150);
          const frequency = rawArgs.frequency
            ? assertEnum(rawArgs.frequency, Object.values(HabitFrequency), 'frequency')
            : HabitFrequency.DAILY;
          result = await this.habitsService.create(ctx.userId, {
            name,
            frequency,
            targetValue: 1,
          });
          break;
        }
        case 'checkInHabit': {
          const habitId = assertUuid(rawArgs.habitId, 'habitId');
          const status = rawArgs.status
            ? assertEnum(rawArgs.status, Object.values(HabitLogStatus), 'status')
            : HabitLogStatus.COMPLETED;
          const logDate =
            typeof rawArgs.logDate === 'string' ? rawArgs.logDate.slice(0, 10) : undefined;
          result = await this.habitsService.checkIn(ctx.userId, habitId, ctx.timezone, {
            status,
            logDate,
          });
          break;
        }
        case 'startFocusSession': {
          const sessionType = rawArgs.sessionType
            ? assertEnum(rawArgs.sessionType, Object.values(FocusSessionType), 'sessionType')
            : FocusSessionType.POMODORO_25;
          const plannedMinutes =
            typeof rawArgs.plannedMinutes === 'number'
              ? Math.max(5, Math.min(180, Math.trunc(rawArgs.plannedMinutes)))
              : 25;
          const taskId = assertOptionalUuid(rawArgs.taskId, 'taskId');
          result = await this.focusService.startSession(ctx.userId, {
            sessionType,
            plannedMinutes,
            taskId,
          });
          break;
        }
        case 'completeFocusSession': {
          const sessionId = assertUuid(rawArgs.sessionId, 'sessionId');
          result = await this.focusService.completeSession(ctx.userId, sessionId, {
            distractionCount: 0,
          });
          break;
        }
        case 'snoozeNotification': {
          const notificationId = assertUuid(rawArgs.notificationId, 'notificationId');
          const minutes =
            typeof rawArgs.minutes === 'number'
              ? Math.max(5, Math.min(180, Math.trunc(rawArgs.minutes)))
              : 15;
          result = await this.notificationsService.snooze(ctx.userId, notificationId, minutes);
          break;
        }
        case 'dismissNotification': {
          const notificationId = assertUuid(rawArgs.notificationId, 'notificationId');
          result = await this.notificationsService.dismiss(ctx.userId, notificationId);
          break;
        }
        case 'confirmDailyPlan': {
          const reviewDate = assertNonEmptyString(rawArgs.reviewDate, 'reviewDate', 10);
          const targetDate = assertNonEmptyString(rawArgs.targetDate, 'targetDate', 10);
          const blocksRaw = Array.isArray(rawArgs.blocks) ? rawArgs.blocks : [];
          const blocks = blocksRaw.map((b) => {
            const item = b as Record<string, unknown>;
            return {
              taskId: assertUuid(item.taskId, 'blocks.taskId'),
              startAt: assertIsoDate(item.startAt, 'blocks.startAt'),
              endAt: assertIsoDate(item.endAt, 'blocks.endAt'),
              planningTier: assertEnum(
                item.planningTier ?? PlanningTier.SHOULD_DO,
                Object.values(PlanningTier),
                'blocks.planningTier',
              ),
            };
          });
          result = await this.planningService.confirmPlan(ctx.userId, ctx.timezone, {
            reviewDate,
            targetDate,
            reflection:
              typeof rawArgs.reflection === 'string'
                ? rawArgs.reflection.slice(0, 500)
                : 'Planned with DAYFLOW AI Assistant',
            blocks,
          });
          break;
        }
        default:
          throw new BadRequestException(`Unsupported write tool: ${String(toolName)}`);
      }

      await this.logExecution({
        ctx,
        toolName,
        toolType: 'WRITE',
        status: 'SUCCESS',
        startedAtMs,
        inputSummary: rawArgs,
        outputSummary: { ok: true },
      });
      return result;
    } catch (err) {
      await this.logExecution({
        ctx,
        toolName,
        toolType: 'WRITE',
        status: 'FAILED',
        startedAtMs,
        inputSummary: rawArgs,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }
}
