import { HabitLogStatus, TaskStatus } from '@dayflow/shared';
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

/**
 * Computes current and best habit streaks from YYYY-MM-DD local log dates.
 * Missed habits are never counted as completed.
 */
export function computeHabitStreaks(params: {
  logs: Array<{ logDate: string; status: HabitLogStatus }>;
  todayLocalDate: string;
}): { currentStreak: number; bestStreak: number } {
  const completedDates = new Set(
    params.logs
      .filter((l) => l.status === HabitLogStatus.COMPLETED)
      .map((l) => l.logDate),
  );

  if (completedDates.size === 0) {
    return { currentStreak: 0, bestStreak: 0 };
  }

  // Current streak: start from today if completed, otherwise yesterday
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
