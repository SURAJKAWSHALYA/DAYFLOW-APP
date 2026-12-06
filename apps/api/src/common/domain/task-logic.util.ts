import {
  ALLOWED_TASK_TRANSITIONS,
  RecurrenceFrequency,
  TaskStatus,
} from '@dayflow/shared';

/**
 * Checks if a task status transition is valid per the DAYFLOW state machine.
 */
export function isValidTaskTransition(from: TaskStatus, to: TaskStatus): boolean {
  if (from === to) return true;
  return ALLOWED_TASK_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Derives whether a task is overdue from its deadline and current status.
 * Overdue is never stored as a permanent status.
 */
export function isTaskOverdue(
  dueAt: Date | null | undefined,
  status: TaskStatus,
  now: Date = new Date(),
): boolean {
  if (!dueAt) return false;
  if (status === TaskStatus.COMPLETED || status === TaskStatus.CANCELLED) {
    return false;
  }
  return dueAt.getTime() < now.getTime();
}

/**
 * Computes the next occurrence date for a recurring task rule,
 * safely clamping month-end dates (e.g., Jan 31 -> Feb 28/29).
 */
export function computeNextOccurrenceDate(params: {
  currentDate: Date;
  frequency: RecurrenceFrequency;
  interval: number;
  daysOfWeek?: number[] | null;
}): Date {
  const { currentDate, frequency, interval, daysOfWeek } = params;
  const safeInterval = Math.max(1, interval);
  const year = currentDate.getUTCFullYear();
  const month = currentDate.getUTCMonth();
  const day = currentDate.getUTCDate();

  if (frequency === RecurrenceFrequency.DAILY) {
    return new Date(Date.UTC(year, month, day + safeInterval));
  }

  if (frequency === RecurrenceFrequency.WEEKLY || frequency === RecurrenceFrequency.CUSTOM) {
    if (daysOfWeek && daysOfWeek.length > 0) {
      const sortedDays = [...new Set(daysOfWeek)].sort((a, b) => a - b);
      const currentDow = currentDate.getUTCDay();
      const nextSameWeek = sortedDays.find((d) => d > currentDow);
      if (nextSameWeek !== undefined) {
        return new Date(Date.UTC(year, month, day + (nextSameWeek - currentDow)));
      }
      // Jump to first selected weekday in interval weeks
      const daysUntilEndOfWeek = 7 - currentDow;
      const weeksOffset = (safeInterval - 1) * 7;
      return new Date(Date.UTC(year, month, day + daysUntilEndOfWeek + weeksOffset + sortedDays[0]));
    }
    return new Date(Date.UTC(year, month, day + 7 * safeInterval));
  }

  if (frequency === RecurrenceFrequency.MONTHLY) {
    const targetMonthIndex = month + safeInterval;
    const targetYear = year + Math.floor(targetMonthIndex / 12);
    const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
    const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
    const clampedDay = Math.min(day, lastDayOfTargetMonth);
    return new Date(Date.UTC(targetYear, normalizedMonth, clampedDay));
  }

  return new Date(Date.UTC(year, month, day + safeInterval));
}
