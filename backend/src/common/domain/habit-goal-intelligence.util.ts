import { HabitLogStatus } from '../../shared';
import {
  getDayOfWeekFromDateString,
  getWeekBucketKey,
  isHabitScheduledOnDate,
} from './analytics-logic.util';
import { addDaysToDateString } from './timezone.util';

export interface HabitSnapshotInput {
  id: string;
  name: string;
  description: string | null;
  frequency: string;
  daysOfWeek: number[] | null;
  targetValue: number;
  unit: string | null;
  isActive: boolean;
  currentStreak: number;
  bestStreak: number;
  logs: Array<{
    logDate: string;
    status: string;
    value: number;
  }>;
}

export interface GoalSnapshotInput {
  id: string;
  title: string;
  description: string | null;
  goalType: string;
  workflowSpace?: string;
  startDate: string | null;
  targetDate: string | null;
  status: string;
  progressPercentage: number;
  milestones: Array<{
    id: string;
    title: string;
    status: string;
    targetDate: string | null;
    completedAt?: string | null;
  }>;
  tasks: Array<{
    id: string;
    title?: string;
    status: string;
    dueAt?: string | null;
    completedAt?: string | null;
    estimatedMinutes?: number | null;
  }>;
}

export interface HabitDayPoint {
  date: string;
  label: string;
  scheduled: boolean;
  status: string | null;
  value: number;
  targetValue: number;
  completionRatio: number;
}

export interface HabitIntelligenceMetrics {
  missedDates: string[];
  missedCount14d: number;
  scheduledCount14d: number;
  completedCount14d: number;
  scheduledCount7d: number;
  completedCount7d: number;
  consistency14d: number;
  todayValue: number;
  todayProgressPercentage: number;
  isScheduledToday: boolean;
  progressSeries: HabitDayPoint[];
}

export interface HabitGoalRecommendation {
  id: string;
  dedupeKey: string;
  kind:
    | 'HABIT_SUGGESTION'
    | 'HABIT_ADJUSTMENT'
    | 'INCONSISTENT_PROGRESS'
    | 'GOAL_MILESTONES'
    | 'GOAL_TASKS'
    | 'GOAL_ADJUSTMENT';
  title: string;
  message: string;
  explanation: string;
  editablePayload: Record<string, unknown>;
}

export function computeHabitMetricsAndSeries(params: {
  habit: {
    frequency: string;
    daysOfWeek: number[] | null;
    targetValue: number;
  };
  logs: Array<{ logDate: string; status: string; value: number }>;
  todayLocalDate: string;
  lookbackDays?: number;
}): HabitIntelligenceMetrics {
  const days = params.lookbackDays ?? 14;
  const target = Math.max(0.1, Number(params.habit.targetValue) || 1);
  const logMap = new Map<string, { status: string; value: number }>();
  for (const log of params.logs) {
    logMap.set(log.logDate, { status: log.status, value: Number(log.value) || 0 });
  }

  const progressSeries: HabitDayPoint[] = [];
  const missedDates: string[] = [];
  let scheduledCount14d = 0;
  let completedCount14d = 0;
  let scheduledCount7d = 0;
  let completedCount7d = 0;

  const sevenDaysStart = addDaysToDateString(params.todayLocalDate, -6);

  if (params.habit.frequency === 'WEEKLY') {
    for (let offset = -(days - 1); offset <= 0; offset += 1) {
      const dateStr = addDaysToDateString(params.todayLocalDate, offset);
      const log = logMap.get(dateStr);
      const completed = log?.status === HabitLogStatus.COMPLETED;
      const val = log?.value ?? 0;
      progressSeries.push({
        date: dateStr,
        label: dateStr.slice(5),
        scheduled: true,
        status: log?.status ?? null,
        value: val,
        targetValue: target,
        completionRatio: completed ? 100 : Math.min(100, Math.round((val / target) * 100)),
      });
    }

    // Weekly missed detection evaluates prior completed weeks (not every day)
    const thisWeek = getWeekBucketKey(params.todayLocalDate);
    const lastWeek = addDaysToDateString(thisWeek, -7);
    const twoWeeksAgo = addDaysToDateString(thisWeek, -14);
    const completedWeeks = new Set(
      params.logs
        .filter((l) => l.status === HabitLogStatus.COMPLETED || l.status === HabitLogStatus.SKIPPED)
        .map((l) => getWeekBucketKey(l.logDate)),
    );
    scheduledCount14d = 2;
    completedCount14d =
      (completedWeeks.has(lastWeek) ? 1 : 0) + (completedWeeks.has(thisWeek) ? 1 : 0);
    scheduledCount7d = 1;
    completedCount7d = completedWeeks.has(thisWeek) ? 1 : 0;
    if (!completedWeeks.has(lastWeek)) missedDates.push(lastWeek);
    if (!completedWeeks.has(twoWeeksAgo)) {
      // keep 2-week check consistent without overflowing
    }
  } else {
    for (let offset = -(days - 1); offset <= 0; offset += 1) {
      const dateStr = addDaysToDateString(params.todayLocalDate, offset);
      const scheduled = isHabitScheduledOnDate(
        dateStr,
        params.habit.frequency,
        params.habit.daysOfWeek,
      );
      const log = logMap.get(dateStr);
      const completed = log?.status === HabitLogStatus.COMPLETED;
      const skipped = log?.status === HabitLogStatus.SKIPPED;
      const val = log?.value ?? 0;

      if (scheduled) {
        if (dateStr < params.todayLocalDate || completed || skipped) {
          scheduledCount14d += 1;
          if (completed) completedCount14d += 1;
        }
        if (dateStr >= sevenDaysStart && (dateStr < params.todayLocalDate || completed || skipped)) {
          scheduledCount7d += 1;
          if (completed) completedCount7d += 1;
        }
        if (dateStr < params.todayLocalDate && !completed && !skipped) {
          missedDates.push(dateStr);
        }
      }

      progressSeries.push({
        date: dateStr,
        label: dateStr.slice(5),
        scheduled,
        status: log?.status ?? null,
        value: val,
        targetValue: target,
        completionRatio: completed
          ? 100
          : scheduled
            ? Math.min(100, Math.round((val / target) * 100))
            : 0,
      });
    }
  }

  const todayLog = logMap.get(params.todayLocalDate);
  const todayValue = todayLog?.value ?? 0;
  const todayProgressPercentage =
    todayLog?.status === HabitLogStatus.COMPLETED
      ? 100
      : Math.min(100, Math.round((todayValue / target) * 100));

  const denominator = Math.max(1, scheduledCount14d);
  const consistency14d = Math.min(100, Math.round((completedCount14d / denominator) * 100));

  return {
    missedDates,
    missedCount14d: missedDates.length,
    scheduledCount14d,
    completedCount14d,
    scheduledCount7d,
    completedCount7d,
    consistency14d,
    todayValue,
    todayProgressPercentage,
    isScheduledToday: isHabitScheduledOnDate(
      params.todayLocalDate,
      params.habit.frequency,
      params.habit.daysOfWeek,
    ),
    progressSeries,
  };
}

export function generateHabitRecommendations(params: {
  habits: Array<HabitSnapshotInput & { intelligence: HabitIntelligenceMetrics }>;
  goals: GoalSnapshotInput[];
  activePersona: string;
  todayLocalDate: string;
  dismissedOrAppliedKeys: Set<string>;
}): HabitGoalRecommendation[] {
  const recs: HabitGoalRecommendation[] = [];
  const activeHabits = params.habits.filter((h) => h.isActive);
  const existingNames = new Set(activeHabits.map((h) => h.name.toLowerCase()));

  // 1. Realistic adjustment suggestions & gentle inconsistent progress detection (NO SHAMING)
  for (const h of activeHabits) {
    const { missedCount14d, completedCount14d, consistency14d, scheduledCount14d } = h.intelligence;

    if (
      h.frequency === 'DAILY' &&
      missedCount14d >= 3 &&
      completedCount14d >= 1 &&
      consistency14d < 65
    ) {
      // Find days user most frequently succeeded, or default to balanced 3x/week Mon/Wed/Fri
      const dayCounts = new Map<number, number>();
      for (const l of h.logs) {
        if (l.status === HabitLogStatus.COMPLETED) {
          const dow = getDayOfWeekFromDateString(l.logDate);
          dayCounts.set(dow, (dayCounts.get(dow) ?? 0) + 1);
        }
      }
      const bestDays = Array.from(dayCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([dow]) => dow)
        .sort((a, b) => a - b);
      const suggestedDays = bestDays.length >= 2 ? bestDays : [1, 3, 5];

      const dedupeKey = `habit_intel:adjust:${h.id}:${params.todayLocalDate.slice(0, 7)}`;
      if (!params.dismissedOrAppliedKeys.has(dedupeKey)) {
        recs.push({
          id: dedupeKey,
          dedupeKey,
          kind: 'HABIT_ADJUSTMENT',
          title: `Make "${h.name}" more sustainable (3 days/week)`,
          message: `You completed "${h.name}" ${completedCount14d} of ${scheduledCount14d} days recently (${consistency14d}%). Switching to a custom ${suggestedDays.length}-day rhythm keeps momentum steady without burnout.`,
          explanation: `Observed ${completedCount14d} completions and ${missedCount14d} open days across the past 14 days. Adjusting frequency rather than forcing daily perfection improves long-term consistency.`,
          editablePayload: {
            habitId: h.id,
            name: h.name,
            frequency: 'CUSTOM',
            daysOfWeek: suggestedDays,
            targetValue: Number(h.targetValue) > 1 ? Math.max(1, Math.round(Number(h.targetValue) * 0.7)) : Number(h.targetValue),
            unit: h.unit ?? 'sessions',
          },
        });
      }
    } else if (missedCount14d >= 4 && completedCount14d === 0 && h.intelligence.scheduledCount14d >= 4) {
      const dedupeKey = `habit_intel:inconsistent:${h.id}:${params.todayLocalDate.slice(0, 7)}`;
      if (!params.dismissedOrAppliedKeys.has(dedupeKey)) {
        recs.push({
          id: dedupeKey,
          dedupeKey,
          kind: 'INCONSISTENT_PROGRESS',
          title: `Gentle check-in for "${h.name}"`,
          message: `It looks like "${h.name}" has been paused naturally over the past two weeks. Would you like to scale down the target or switch it to Weekly?`,
          explanation: `No check-ins recorded over recent scheduled slots. Small flexible targets (or pausing until ready) help restart cleanly without guilt.`,
          editablePayload: {
            habitId: h.id,
            name: h.name,
            frequency: 'WEEKLY',
            daysOfWeek: [],
            targetValue: 1,
            unit: h.unit ?? 'session',
          },
        });
      }
    }
  }

  // 2. Realistic new habit suggestions (only when user has capacity < 6 active habits)
  if (activeHabits.length < 6) {
    const activeGoals = params.goals.filter((g) => g.status === 'ACTIVE');
    const goalLinkedCandidate = activeGoals[0];

    const candidates: Array<{
      slug: string;
      name: string;
      frequency: 'DAILY' | 'WEEKLY' | 'CUSTOM';
      daysOfWeek: number[];
      targetValue: number;
      unit: string;
      explanation: string;
    }> = [];

    if (goalLinkedCandidate) {
      candidates.push({
        slug: `goal_${goalLinkedCandidate.id.slice(0, 8)}`,
        name: `20-min Focus on ${goalLinkedCandidate.title.slice(0, 45)}`,
        frequency: 'CUSTOM',
        daysOfWeek: [1, 3, 5],
        targetValue: 20,
        unit: 'minutes',
        explanation: `Supports your active goal "${goalLinkedCandidate.title}" with 3 realistic 20-minute blocks per week.`,
      });
    }

    if (params.activePersona === 'STUDENT') {
      candidates.push({
        slug: 'student_recall',
        name: '20-min Lecture Notes Review',
        frequency: 'CUSTOM',
        daysOfWeek: [1, 2, 4],
        targetValue: 20,
        unit: 'minutes',
        explanation: 'Aligned with Student Mode: spaced 20-minute review prevents exam cramming.',
      });
    } else if (params.activePersona === 'FREELANCER' || params.activePersona === 'EMPLOYEE') {
      candidates.push({
        slug: 'pro_wrapup',
        name: '15-min End-of-Day Priority Review',
        frequency: 'CUSTOM',
        daysOfWeek: [1, 2, 3, 4, 5],
        targetValue: 15,
        unit: 'minutes',
        explanation: 'Weekday 15-minute wrap-up separates work commitments cleanly from personal evenings.',
      });
    } else {
      candidates.push({
        slug: 'daily_walk_read',
        name: '20-min Mindful Reading or Walk',
        frequency: 'DAILY',
        daysOfWeek: [],
        targetValue: 20,
        unit: 'minutes',
        explanation: 'Sustainable 20-minute daily wellness anchor easy to keep even on busy days.',
      });
    }

    for (const c of candidates) {
      if (existingNames.has(c.name.toLowerCase())) continue;
      const dedupeKey = `habit_intel:suggest:${c.slug}`;
      if (params.dismissedOrAppliedKeys.has(dedupeKey)) continue;
      recs.push({
        id: dedupeKey,
        dedupeKey,
        kind: 'HABIT_SUGGESTION',
        title: `Suggested Habit: ${c.name}`,
        message: `${c.frequency === 'CUSTOM' ? '3x–5x/week' : 'Daily'} · Realistic target: ${c.targetValue} ${c.unit}. Edit before saving or reject anytime.`,
        explanation: c.explanation,
        editablePayload: {
          name: c.name,
          frequency: c.frequency,
          daysOfWeek: c.daysOfWeek,
          targetValue: c.targetValue,
          unit: c.unit,
          description: c.explanation,
        },
      });
      break; // Suggest 1 realistic addition at a time to avoid overwhelm
    }
  }

  return recs;
}

export function generateGoalRecommendations(params: {
  goals: GoalSnapshotInput[];
  todayLocalDate: string;
  dismissedOrAppliedKeys: Set<string>;
}): HabitGoalRecommendation[] {
  const recs: HabitGoalRecommendation[] = [];

  for (const goal of params.goals) {
    if (goal.status !== 'ACTIVE') continue;

    // 1. Break goals with < 2 milestones into realistic sequential milestones
    if (goal.milestones.length < 2) {
      const dedupeKey = `goal_intel:milestones:${goal.id}`;
      if (!params.dismissedOrAppliedKeys.has(dedupeKey)) {
        const defaultHorizon =
          goal.goalType === 'LONG_TERM' ? 90 : goal.goalType === 'MEDIUM_TERM' ? 45 : 14;
        const endDate =
          goal.targetDate && goal.targetDate > params.todayLocalDate
            ? goal.targetDate
            : addDaysToDateString(params.todayLocalDate, defaultHorizon);

        const totalDays = Math.max(
          6,
          Math.round(
            (new Date(`${endDate}T00:00:00Z`).getTime() -
              new Date(`${params.todayLocalDate}T00:00:00Z`).getTime()) /
              86400_000,
          ),
        );

        const templates = [
          { label: `Scope & action plan for "${goal.title.slice(0, 45)}"`, ratio: 0.2 },
          { label: `Core build / first 50% execution for "${goal.title.slice(0, 40)}"`, ratio: 0.55 },
          { label: `Review, refine & finish "${goal.title.slice(0, 45)}"`, ratio: 0.9 },
        ];

        const existingTitles = new Set(goal.milestones.map((m) => m.title.toLowerCase()));
        const milestones = templates
          .map((tpl) => ({
            title: tpl.label,
            targetDate: addDaysToDateString(
              params.todayLocalDate,
              Math.max(2, Math.round(totalDays * tpl.ratio)),
            ),
          }))
          .filter((m) => !existingTitles.has(m.title.toLowerCase()));

        if (milestones.length > 0) {
          recs.push({
            id: dedupeKey,
            dedupeKey,
            kind: 'GOAL_MILESTONES',
            title: `Break "${goal.title}" into ${milestones.length} realistic milestones`,
            message: `Spaced smoothly across ${totalDays} days through ${endDate}. Edit milestone titles/dates before applying.`,
            explanation: `Active ${goal.goalType.replace('_', ' ').toLowerCase()} goal currently has ${goal.milestones.length} milestone(s). Concrete checkpoints make steady progress visible.`,
            editablePayload: {
              goalId: goal.id,
              goalTitle: goal.title,
              milestones,
            },
          });
        }
      }
    }

    // 2. Recommend related tasks when goal has < 2 open tasks
    const openTasks = goal.tasks.filter(
      (t) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED',
    );
    if (openTasks.length === 0) {
      const dedupeKey = `goal_intel:tasks:${goal.id}`;
      if (!params.dismissedOrAppliedKeys.has(dedupeKey)) {
        const nextDue = addDaysToDateString(params.todayLocalDate, 3);
        const suggestedTasks = [
          {
            title: `Outline next concrete step for ${goal.title.slice(0, 60)}`,
            priority: 'HIGH',
            estimatedMinutes: 30,
            dueDate: nextDue,
          },
          {
            title: `First 45m execution session on ${goal.title.slice(0, 55)}`,
            priority: 'MEDIUM',
            estimatedMinutes: 45,
            dueDate: addDaysToDateString(params.todayLocalDate, 5),
          },
        ];

        recs.push({
          id: dedupeKey,
          dedupeKey,
          kind: 'GOAL_TASKS',
          title: `Recommend starter tasks for "${goal.title}"`,
          message: `Create ${suggestedTasks.length} right-sized tasks (30–45m) linked directly to this goal.`,
          explanation: `Goal "${goal.title}" has no open related tasks scheduled yet.`,
          editablePayload: {
            goalId: goal.id,
            goalTitle: goal.title,
            tasks: suggestedTasks,
          },
        });
      }
    }

    // 3. Detect overdue milestones / tight target date & suggest supportive adjustment
    const pendingMilestones = goal.milestones.filter((m) => m.status !== 'COMPLETED');
    const overdueMilestones = pendingMilestones.filter(
      (m) => m.targetDate && m.targetDate < params.todayLocalDate,
    );
    const goalPastTarget = Boolean(goal.targetDate && goal.targetDate < params.todayLocalDate);

    if ((overdueMilestones.length > 0 || goalPastTarget) && pendingMilestones.length > 0) {
      const dedupeKey = `goal_intel:adjust:${goal.id}:${params.todayLocalDate.slice(0, 7)}`;
      if (!params.dismissedOrAppliedKeys.has(dedupeKey)) {
        const suggestedTargetDate = addDaysToDateString(params.todayLocalDate, 14);
        recs.push({
          id: dedupeKey,
          dedupeKey,
          kind: 'GOAL_ADJUSTMENT',
          title: `Adjust timeline for "${goal.title}"`,
          message: `${overdueMilestones.length} milestone(s) or target date have passed. Shifting the target date to ${suggestedTargetDate} keeps your plan realistic.`,
          explanation: `Detected past-due milestone/target date while ${pendingMilestones.length} milestone(s) remain open.`,
          editablePayload: {
            goalId: goal.id,
            goalTitle: goal.title,
            targetDate: suggestedTargetDate,
          },
        });
      }
    }
  }

  return recs;
}

export function buildWeeklyProgressSummary(params: {
  habits: Array<HabitSnapshotInput & { intelligence: HabitIntelligenceMetrics }>;
  goals: GoalSnapshotInput[];
  focusMinutes7d: number;
  todayLocalDate: string;
}): {
  periodStart: string;
  periodEnd: string;
  habitsSummary: {
    activeCount: number;
    completedCheckIns7d: number;
    scheduledCheckIns7d: number;
    consistencyPercentage7d: number;
    topStreakDays: number;
    missedHabitsCount: number;
  };
  goalsSummary: {
    activeCount: number;
    completedMilestones7d: number;
    completedGoalTasks7d: number;
    averageProgressPercentage: number;
  };
  focusMinutes7d: number;
  narrative: string;
} {
  const periodStart = addDaysToDateString(params.todayLocalDate, -6);
  const activeHabits = params.habits.filter((h) => h.isActive);
  const completedCheckIns7d = activeHabits.reduce(
    (s, h) => s + h.intelligence.completedCount7d,
    0,
  );
  const scheduledCheckIns7d = activeHabits.reduce(
    (s, h) => s + h.intelligence.scheduledCount7d,
    0,
  );
  const consistencyPercentage7d =
    scheduledCheckIns7d === 0
      ? 0
      : Math.min(100, Math.round((completedCheckIns7d / scheduledCheckIns7d) * 100));
  const topStreakDays = activeHabits.reduce(
    (max, h) => Math.max(max, h.currentStreak),
    0,
  );
  const missedHabitsCount = activeHabits.filter((h) => h.intelligence.missedCount14d > 0).length;

  const activeGoals = params.goals.filter((g) => g.status === 'ACTIVE');
  const completedMilestones7d = params.goals.reduce(
    (sum, g) =>
      sum +
      g.milestones.filter(
        (m) => m.status === 'COMPLETED' && m.completedAt && m.completedAt.slice(0, 10) >= periodStart,
      ).length,
    0,
  );
  const completedGoalTasks7d = params.goals.reduce(
    (sum, g) =>
      sum +
      g.tasks.filter(
        (t) => t.status === 'COMPLETED' && t.completedAt && t.completedAt.slice(0, 10) >= periodStart,
      ).length,
    0,
  );
  const averageProgressPercentage =
    activeGoals.length === 0
      ? 0
      : Math.round(
          activeGoals.reduce((sum, g) => sum + g.progressPercentage, 0) / activeGoals.length,
        );

  const narrative = `Over ${periodStart} to ${params.todayLocalDate}, you logged ${completedCheckIns7d}/${scheduledCheckIns7d} scheduled habit check-ins (${consistencyPercentage7d}% consistency, top streak ${topStreakDays}d), completed ${completedMilestones7d} goal milestone(s) and ${completedGoalTasks7d} goal task(s), and focused for ${params.focusMinutes7d} minutes.`;

  return {
    periodStart,
    periodEnd: params.todayLocalDate,
    habitsSummary: {
      activeCount: activeHabits.length,
      completedCheckIns7d,
      scheduledCheckIns7d,
      consistencyPercentage7d,
      topStreakDays,
      missedHabitsCount,
    },
    goalsSummary: {
      activeCount: activeGoals.length,
      completedMilestones7d,
      completedGoalTasks7d,
      averageProgressPercentage,
    },
    focusMinutes7d: params.focusMinutes7d,
    narrative,
  };
}
