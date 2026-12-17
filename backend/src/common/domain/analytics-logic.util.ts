import { HabitLogStatus, TaskStatus } from '../../shared';
import { addDaysToDateString } from './timezone.util';

export interface AnalyticsTaskInput {
  status: TaskStatus;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
}

export interface CompletionMetrics {
  totalEligibleTasks: number;
  completedTasks: number;
  cancelledTasks: number;
  taskCompletionRate: number;
  totalEligiblePlannedMinutes: number;
  completedPlannedMinutes: number;
  timeCompletionRate: number;
}

/**
 * Computes Task Completion Rate and Time Completion Rate per SRS FR-12:
 * - Excludes CANCELLED tasks from eligible denominators.
 * - Keeps task count percentage and time-weighted percentage strictly distinct.
 */
export function computeCompletionMetrics(tasks: AnalyticsTaskInput[]): CompletionMetrics {
  const cancelledTasks = tasks.filter((t) => t.status === TaskStatus.CANCELLED).length;
  const eligible = tasks.filter((t) => t.status !== TaskStatus.CANCELLED);
  const completed = eligible.filter((t) => t.status === TaskStatus.COMPLETED);

  const totalEligibleTasks = eligible.length;
  const completedTasks = completed.length;

  const taskCompletionRate =
    totalEligibleTasks === 0
      ? 0
      : Number(((completedTasks / totalEligibleTasks) * 100).toFixed(2));

  const totalEligiblePlannedMinutes = eligible.reduce(
    (sum, t) => sum + (t.estimatedMinutes ?? 0),
    0,
  );
  const completedPlannedMinutes = completed.reduce(
    (sum, t) => sum + (t.estimatedMinutes ?? 0),
    0,
  );

  const timeCompletionRate =
    totalEligiblePlannedMinutes === 0
      ? 0
      : Number(((completedPlannedMinutes / totalEligiblePlannedMinutes) * 100).toFixed(2));

  return {
    totalEligibleTasks,
    completedTasks,
    cancelledTasks,
    taskCompletionRate,
    totalEligiblePlannedMinutes,
    completedPlannedMinutes,
    timeCompletionRate,
  };
}

export function getDayOfWeekFromDateString(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function getWeekBucketKey(dateStr: string): string {
  const dow = getDayOfWeekFromDateString(dateStr);
  // Anchor to Monday of the week (Sunday -> go back 6 days)
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDaysToDateString(dateStr, offset);
}

export function isHabitScheduledOnDate(
  dateStr: string,
  frequency?: string,
  daysOfWeek?: number[] | null,
): boolean {
  const freq = (frequency ?? 'DAILY').toUpperCase();
  if (freq === 'CUSTOM' && Array.isArray(daysOfWeek) && daysOfWeek.length > 0) {
    return daysOfWeek.includes(getDayOfWeekFromDateString(dateStr));
  }
  return true;
}

/**
 * Computes current and best habit streaks from YYYY-MM-DD local log dates.
 * Supports DAILY, WEEKLY (consecutive weeks with completions), and CUSTOM (daysOfWeek).
 * Missed habits are never counted as completed.
 */
export function computeHabitStreaks(params: {
  logs: Array<{ logDate: string; status: HabitLogStatus }>;
  todayLocalDate: string;
  frequency?: string;
  daysOfWeek?: number[] | null;
}): { currentStreak: number; bestStreak: number } {
  const completedDates = new Set(
    params.logs
      .filter((l) => l.status === HabitLogStatus.COMPLETED)
      .map((l) => l.logDate),
  );
  const skippedDates = new Set(
    params.logs
      .filter((l) => l.status === HabitLogStatus.SKIPPED)
      .map((l) => l.logDate),
  );

  if (completedDates.size === 0) {
    return { currentStreak: 0, bestStreak: 0 };
  }

  const freq = (params.frequency ?? 'DAILY').toUpperCase();

  if (freq === 'WEEKLY') {
    const completedWeeks = new Set(Array.from(completedDates).map(getWeekBucketKey));
    const currentWeek = getWeekBucketKey(params.todayLocalDate);
    const prevWeek = addDaysToDateString(currentWeek, -7);

    let currentStreak = 0;
    let weekCursor = completedWeeks.has(currentWeek)
      ? currentWeek
      : completedWeeks.has(prevWeek)
        ? prevWeek
        : '';

    while (weekCursor && completedWeeks.has(weekCursor)) {
      currentStreak += 1;
      weekCursor = addDaysToDateString(weekCursor, -7);
    }

    const sortedWeeks = Array.from(completedWeeks).sort();
    let bestStreak = 0;
    let running = 0;
    let prev: string | null = null;
    for (const wk of sortedWeeks) {
      running = prev && addDaysToDateString(prev, 7) === wk ? running + 1 : 1;
      if (running > bestStreak) bestStreak = running;
      prev = wk;
    }

    return { currentStreak, bestStreak };
  }

  if (freq === 'CUSTOM' && Array.isArray(params.daysOfWeek) && params.daysOfWeek.length > 0) {
    const scheduledDays = new Set(params.daysOfWeek);
    let currentStreak = 0;
    let cursor = params.todayLocalDate;
    let lookedDays = 0;

    // If today is scheduled and not yet completed, start streak inspection from yesterday
    if (
      scheduledDays.has(getDayOfWeekFromDateString(cursor)) &&
      !completedDates.has(cursor) &&
      !skippedDates.has(cursor)
    ) {
      cursor = addDaysToDateString(cursor, -1);
    }

    while (lookedDays < 365) {
      lookedDays += 1;
      const dow = getDayOfWeekFromDateString(cursor);
      if (scheduledDays.has(dow)) {
        if (completedDates.has(cursor)) {
          currentStreak += 1;
        } else if (!skippedDates.has(cursor)) {
          break;
        }
      }
      cursor = addDaysToDateString(cursor, -1);
    }

    const sortedCompleted = Array.from(completedDates).sort();
    let bestStreak = 0;
    if (sortedCompleted.length > 0) {
      const startDate = sortedCompleted[0];
      let walk = startDate;
      let running = 0;
      let guard = 0;
      while (walk <= params.todayLocalDate && guard < 730) {
        guard += 1;
        if (scheduledDays.has(getDayOfWeekFromDateString(walk))) {
          if (completedDates.has(walk)) {
            running += 1;
            if (running > bestStreak) bestStreak = running;
          } else if (!skippedDates.has(walk)) {
            running = 0;
          }
        }
        walk = addDaysToDateString(walk, 1);
      }
    }

    return { currentStreak, bestStreak: Math.max(bestStreak, currentStreak) };
  }

  // DAILY default: start from today if completed, otherwise yesterday
  let currentStreak = 0;
  let cursor = completedDates.has(params.todayLocalDate)
    ? params.todayLocalDate
    : addDaysToDateString(params.todayLocalDate, -1);

  while (completedDates.has(cursor)) {
    currentStreak += 1;
    cursor = addDaysToDateString(cursor, -1);
  }

  // Best streak across all sorted completed dates
  const sortedDates = Array.from(completedDates).sort();
  let bestStreak = 0;
  let running = 0;
  let prevDate: string | null = null;

  for (const dateStr of sortedDates) {
    if (prevDate && addDaysToDateString(prevDate, 1) === dateStr) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) {
      bestStreak = running;
    }
    prevDate = dateStr;
  }

  return { currentStreak, bestStreak };
}

/**
 * Weekly Productivity Score (0-100):
 * 40% Task Completion Rate + 35% Time Completion Rate + 25% Habit Consistency.
 */
export function computeWeeklyProductivityScore(params: {
  taskCompletionRate: number;
  timeCompletionRate: number;
  habitConsistencyRate: number;
}): number {
  const score =
    0.4 * params.taskCompletionRate +
    0.35 * params.timeCompletionRate +
    0.25 * params.habitConsistencyRate;
  return Number(Math.min(100, Math.max(0, score)).toFixed(2));
}
