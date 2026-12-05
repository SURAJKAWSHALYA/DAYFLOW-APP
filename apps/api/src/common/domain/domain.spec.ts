import {
  HabitLogStatus,
  PlanningTier,
  RecurrenceFrequency,
  TaskPriority,
  TaskStatus,
} from '@dayflow/shared';
import {
  computeCompletionMetrics,
  computeHabitStreaks,
  computeWeeklyProductivityScore,
} from './analytics-logic.util';
import {
  doIntervalsOverlap,
  findConflictingBlocks,
  generateRealisticSchedule,
} from './scheduling-logic.util';
import {
  computeNextOccurrenceDate,
  isTaskOverdue,
  isValidTaskTransition,
} from './task-logic.util';
import {
  addDaysToDateString,
  getLocalDayBoundsUtc,
  isWithinQuietHours,
  localDateTimeToUtc,
  toLocalDateString,
} from './timezone.util';

describe('DAYFLOW Core Domain Logic', () => {
  describe('Timezone Utilities (Asia/Colombo)', () => {
    it('formats UTC timestamp into Asia/Colombo local date across midnight', () => {
      // 2026-12-05T19:00:00Z is 2026-12-06T00:30:00+05:30 in Asia/Colombo
      const utcDate = new Date('2026-12-05T19:00:00.000Z');
      expect(toLocalDateString(utcDate, 'Asia/Colombo')).toBe('2026-12-06');
    });

    it('computes exact UTC bounds for a local day in Asia/Colombo', () => {
      const { startUtc, endUtc } = getLocalDayBoundsUtc('2026-12-05', 'Asia/Colombo');
      expect(startUtc.toISOString()).toBe('2026-12-04T18:30:00.000Z');
      expect(endUtc.toISOString()).toBe('2026-12-05T18:29:59.999Z');
    });

    it('converts 21:00 Asia/Colombo to 15:30 UTC', () => {
      const utc = localDateTimeToUtc('2026-12-05', '21:00', 'Asia/Colombo');
      expect(utc.toISOString()).toBe('2026-12-05T15:30:00.000Z');
    });

    it('detects overnight quiet hours correctly', () => {
      expect(isWithinQuietHours('23:30', '22:00', '07:00')).toBe(true);
      expect(isWithinQuietHours('06:15', '22:00', '07:00')).toBe(true);
      expect(isWithinQuietHours('14:00', '22:00', '07:00')).toBe(false);
    });
  });

  describe('Task Lifecycle & Recurring Rules', () => {
    it('validates allowed and disallowed task status transitions', () => {
      expect(isValidTaskTransition(TaskStatus.PENDING, TaskStatus.COMPLETED)).toBe(true);
      expect(isValidTaskTransition(TaskStatus.COMPLETED, TaskStatus.PENDING)).toBe(true);
      expect(isValidTaskTransition(TaskStatus.COMPLETED, TaskStatus.IN_PROGRESS)).toBe(false);
      expect(isValidTaskTransition(TaskStatus.CANCELLED, TaskStatus.COMPLETED)).toBe(false);
    });

    it('derives overdue only for non-completed, non-cancelled past-due tasks', () => {
      const now = new Date('2026-12-05T12:00:00.000Z');
      const past = new Date('2026-12-05T10:00:00.000Z');
      const future = new Date('2026-12-06T10:00:00.000Z');

      expect(isTaskOverdue(past, TaskStatus.PENDING, now)).toBe(true);
      expect(isTaskOverdue(past, TaskStatus.COMPLETED, now)).toBe(false);
      expect(isTaskOverdue(past, TaskStatus.CANCELLED, now)).toBe(false);
      expect(isTaskOverdue(future, TaskStatus.PENDING, now)).toBe(false);
      expect(isTaskOverdue(null, TaskStatus.PENDING, now)).toBe(false);
    });

    it('clamps monthly recurring task crossing month boundary (Jan 31 -> Feb 28/29)', () => {
      const jan31 = new Date('2026-01-31T00:00:00.000Z');
      const febNext = computeNextOccurrenceDate({
        currentDate: jan31,
        frequency: RecurrenceFrequency.MONTHLY,
        interval: 1,
      });
      expect(febNext.toISOString().slice(0, 10)).toBe('2026-02-28');

      // Leap year 2028
      const jan31Leap = new Date('2028-01-31T00:00:00.000Z');
      const febLeap = computeNextOccurrenceDate({
        currentDate: jan31Leap,
        frequency: RecurrenceFrequency.MONTHLY,
        interval: 1,
      });
      expect(febLeap.toISOString().slice(0, 10)).toBe('2028-02-29');
    });
  });

  describe('Scheduling Conflict Detection & Daily Planning', () => {
    it('detects overlapping intervals and ignores touching intervals', () => {
      const aStart = new Date('2026-12-05T09:00:00Z');
      const aEnd = new Date('2026-12-05T10:00:00Z');
      const bStart = new Date('2026-12-05T09:30:00Z');
      const bEnd = new Date('2026-12-05T10:30:00Z');
      const cStart = new Date('2026-12-05T10:00:00Z');
      const cEnd = new Date('2026-12-05T11:00:00Z');

      expect(doIntervalsOverlap(aStart, aEnd, bStart, bEnd)).toBe(true);
      expect(doIntervalsOverlap(aStart, aEnd, cStart, cEnd)).toBe(false);

      const conflicts = findConflictingBlocks(bStart, bEnd, [
        { id: '1', startAt: aStart, endAt: aEnd },
        { id: '2', startAt: cStart, endAt: cEnd },
      ]);
      expect(conflicts).toHaveLength(2);
    });

    it('caps daily plan at 85% of available time and inserts break buffers', () => {
      const workStartUtc = new Date('2026-12-06T08:00:00Z');
      const workEndUtc = new Date('2026-12-06T12:00:00Z'); // 240 mins -> max realistic 204 mins

      const result = generateRealisticSchedule({
        workStartUtc,
        workEndUtc,
        existingBlocks: [],
        candidates: [
          {
            taskId: 't1',
            title: 'Deep Study',
            priority: TaskPriority.HIGH,
            planningTier: PlanningTier.MUST_DO,
            estimatedMinutes: 120,
          },
          {
            taskId: 't2',
            title: 'Project Coding',
            priority: TaskPriority.MEDIUM,
            planningTier: PlanningTier.SHOULD_DO,
            estimatedMinutes: 120,
          },
        ],
      });

      expect(result.availableMinutes).toBe(240);
      expect(result.maxRealisticMinutes).toBe(204);
      expect(result.suggestedBlocks).toHaveLength(1);
      expect(result.overflowTasks).toHaveLength(1);
      expect(result.overflowTasks[0].taskId).toBe('t2');
    });
  });

  describe('Analytics & Habit Streak Formulas', () => {
    it('distinguishes task completion rate from time completion rate and excludes cancelled tasks', () => {
      const metrics = computeCompletionMetrics([
        { status: TaskStatus.COMPLETED, estimatedMinutes: 5, actualMinutes: 5 },
        { status: TaskStatus.PENDING, estimatedMinutes: 240, actualMinutes: null },
        { status: TaskStatus.CANCELLED, estimatedMinutes: 60, actualMinutes: null },
      ]);

      expect(metrics.totalEligibleTasks).toBe(2);
      expect(metrics.cancelledTasks).toBe(1);
      expect(metrics.taskCompletionRate).toBe(50);
      // 5 / 245 * 100 = 2.04%
      expect(metrics.timeCompletionRate).toBe(2.04);
    });

    it('calculates habit streaks accurately without counting missed days', () => {
      const today = '2026-12-05';
      const logs = [
        { logDate: addDaysToDateString(today, -4), status: HabitLogStatus.COMPLETED },
        { logDate: addDaysToDateString(today, -3), status: HabitLogStatus.MISSED },
        { logDate: addDaysToDateString(today, -2), status: HabitLogStatus.COMPLETED },
        { logDate: addDaysToDateString(today, -1), status: HabitLogStatus.COMPLETED },
        { logDate: today, status: HabitLogStatus.COMPLETED },
      ];
      const streaks = computeHabitStreaks({ logs, todayLocalDate: today });
      expect(streaks.currentStreak).toBe(3);
      expect(streaks.bestStreak).toBe(3);
    });

    it('computes weighted weekly productivity score', () => {
      const score = computeWeeklyProductivityScore({
        taskCompletionRate: 80,
        timeCompletionRate: 60,
        habitConsistencyRate: 100,
      });
      // 0.4*80 + 0.35*60 + 0.25*100 = 32 + 21 + 25 = 78
      expect(score).toBe(78);
    });
  });
});
