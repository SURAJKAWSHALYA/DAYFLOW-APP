import { NotFoundException } from '@nestjs/common';
import { computeHabitStreaks } from './common/domain/analytics-logic.util';
import {
  buildWeeklyProgressSummary,
  computeHabitMetricsAndSeries,
  generateGoalRecommendations,
  generateHabitRecommendations,
} from './common/domain/habit-goal-intelligence.util';
import { GoalsService } from './goals/goals.service';
import { HabitsService } from './habits/habits.service';
import { HabitFrequency, HabitLogStatus } from './shared';

describe('Phase 18 — Habit and Goal Intelligence', () => {
  describe('Custom/Weekly Streaks, Flexible Targets & Missed Detection', () => {
    it('computes CUSTOM schedule streaks across Mon/Wed/Fri without breaking on unscheduled days', () => {
      // 2026-12-18 is Friday; Wed = 16, Mon = 14, Fri prev = 11
      const streaks = computeHabitStreaks({
        todayLocalDate: '2026-12-18',
        frequency: 'CUSTOM',
        daysOfWeek: [1, 3, 5],
        logs: [
          { logDate: '2026-12-11', status: HabitLogStatus.COMPLETED },
          { logDate: '2026-12-14', status: HabitLogStatus.COMPLETED },
          { logDate: '2026-12-16', status: HabitLogStatus.COMPLETED },
          { logDate: '2026-12-18', status: HabitLogStatus.COMPLETED },
        ],
      });

      expect(streaks.currentStreak).toBe(4);
      expect(streaks.bestStreak).toBe(4);
    });

    it('computes WEEKLY habit streaks across consecutive ISO weeks', () => {
      const streaks = computeHabitStreaks({
        todayLocalDate: '2026-12-17', // week of 2026-12-14
        frequency: 'WEEKLY',
        logs: [
          { logDate: '2026-12-01', status: HabitLogStatus.COMPLETED }, // wk Nov 30
          { logDate: '2026-12-09', status: HabitLogStatus.COMPLETED }, // wk Dec 07
          { logDate: '2026-12-15', status: HabitLogStatus.COMPLETED }, // wk Dec 14
        ],
      });

      expect(streaks.currentStreak).toBe(3);
      expect(streaks.bestStreak).toBe(3);
    });

    it('detects missed scheduled dates while computing flexible target partial progress and 14-day chart series', () => {
      const metrics = computeHabitMetricsAndSeries({
        habit: {
          frequency: 'CUSTOM',
          daysOfWeek: [1, 3, 5], // Mon, Wed, Fri
          targetValue: 30,
        },
        logs: [
          { logDate: '2026-12-14', status: 'COMPLETED', value: 30 }, // Mon
          { logDate: '2026-12-18', status: 'SKIPPED', value: 15 }, // Fri partial flexible progress
        ],
        todayLocalDate: '2026-12-18', // Friday
        lookbackDays: 14,
      });

      expect(metrics.progressSeries).toHaveLength(14);
      // Wed 2026-12-16 was scheduled & unlogged => in missedDates; Tue/Thu were unscheduled => NOT missed
      expect(metrics.missedDates).toContain('2026-12-16');
      expect(metrics.missedDates).not.toContain('2026-12-15');
      expect(metrics.todayValue).toBe(15);
      expect(metrics.todayProgressPercentage).toBe(50);
    });
  });

  describe('Supportive Habit & Goal AI Recommendations (Realistic, Editable, Rejectable)', () => {
    it('suggests realistic habit adjustments without shaming users and filters rejected keys', () => {
      const metrics = computeHabitMetricsAndSeries({
        habit: { frequency: 'DAILY', daysOfWeek: null, targetValue: 1 },
        logs: [
          { logDate: '2026-12-14', status: 'COMPLETED', value: 1 },
          { logDate: '2026-12-16', status: 'COMPLETED', value: 1 },
        ],
        todayLocalDate: '2026-12-17',
      });

      const recs = generateHabitRecommendations({
        habits: [
          {
            id: 'h1',
            name: 'Daily Code Practice',
            description: null,
            frequency: 'DAILY',
            daysOfWeek: null,
            targetValue: 1,
            unit: 'session',
            isActive: true,
            currentStreak: 0,
            bestStreak: 2,
            logs: [
              { logDate: '2026-12-14', status: 'COMPLETED', value: 1 },
              { logDate: '2026-12-16', status: 'COMPLETED', value: 1 },
            ],
            intelligence: metrics,
          },
        ],
        goals: [
          {
            id: 'g1',
            title: 'Master Distributed Systems',
            description: null,
            goalType: 'MEDIUM_TERM',
            startDate: null,
            targetDate: '2027-02-01',
            status: 'ACTIVE',
            progressPercentage: 0,
            milestones: [],
            tasks: [],
          },
        ],
        activePersona: 'STUDENT',
        todayLocalDate: '2026-12-17',
        dismissedOrAppliedKeys: new Set(),
      });

      const adjustRec = recs.find((r) => r.kind === 'HABIT_ADJUSTMENT')!;
      expect(adjustRec).toBeDefined();
      expect(adjustRec.editablePayload.frequency).toBe('CUSTOM');
      // Non-shaming tone verification
      const combinedText = `${adjustRec.title} ${adjustRec.message} ${adjustRec.explanation}`.toLowerCase();
      expect(combinedText).not.toMatch(/\b(lazy|fail|failure|bad|pathetic|ashamed)\b/);

      // Filtering out rejected recommendation
      const filtered = generateHabitRecommendations({
        habits: [
          {
            id: 'h1',
            name: 'Daily Code Practice',
            description: null,
            frequency: 'DAILY',
            daysOfWeek: null,
            targetValue: 1,
            unit: 'session',
            isActive: true,
            currentStreak: 0,
            bestStreak: 2,
            logs: [
              { logDate: '2026-12-14', status: 'COMPLETED', value: 1 },
              { logDate: '2026-12-16', status: 'COMPLETED', value: 1 },
            ],
            intelligence: metrics,
          },
        ],
        goals: [],
        activePersona: 'GENERAL',
        todayLocalDate: '2026-12-17',
        dismissedOrAppliedKeys: new Set([adjustRec.dedupeKey]),
      });
      expect(filtered.some((r) => r.dedupeKey === adjustRec.dedupeKey)).toBe(false);
    });

    it('breaks goals into realistic milestones, recommends related tasks, and adjusts past-due targets', () => {
      const recs = generateGoalRecommendations({
        goals: [
          {
            id: 'g-1',
            title: 'Ship Personal Portfolio v2',
            description: null,
            goalType: 'SHORT_TERM',
            startDate: null,
            targetDate: '2026-12-10', // past due with open milestone
            status: 'ACTIVE',
            progressPercentage: 0,
            milestones: [
              {
                id: 'm1',
                title: 'Wireframes',
                status: 'PENDING',
                targetDate: '2026-12-08',
              },
            ],
            tasks: [],
          },
        ],
        todayLocalDate: '2026-12-17',
        dismissedOrAppliedKeys: new Set(),
      });

      expect(recs.some((r) => r.kind === 'GOAL_MILESTONES')).toBe(true);
      expect(recs.some((r) => r.kind === 'GOAL_TASKS')).toBe(true);
      const adj = recs.find((r) => r.kind === 'GOAL_ADJUSTMENT')!;
      expect(adj.editablePayload.targetDate).toBe('2026-12-31');
    });

    it('builds accurate weekly summary strictly from actual activity', () => {
      const summary = buildWeeklyProgressSummary({
        habits: [],
        goals: [
          {
            id: 'g1',
            title: 'Portfolio',
            description: null,
            goalType: 'SHORT_TERM',
            startDate: null,
            targetDate: null,
            status: 'ACTIVE',
            progressPercentage: 50,
            milestones: [
              {
                id: 'm1',
                title: 'Done',
                status: 'COMPLETED',
                targetDate: null,
                completedAt: '2026-12-16T10:00:00.000Z',
              },
            ],
            tasks: [
              {
                id: 't1',
                status: 'COMPLETED',
                completedAt: '2026-12-15T12:00:00.000Z',
              },
            ],
          },
        ],
        focusMinutes7d: 180,
        todayLocalDate: '2026-12-17',
      });

      expect(summary.goalsSummary.completedMilestones7d).toBe(1);
      expect(summary.goalsSummary.completedGoalTasks7d).toBe(1);
      expect(summary.focusMinutes7d).toBe(180);
      expect(summary.narrative).toContain('180 minutes');
    });
  });

  describe('HabitsService & GoalsService Editable Apply / Reject Workflows', () => {
    it('applies user-modified habit suggestion and persists rejection cleanly', async () => {
      let updatedHabitArgs: any = null;
      let upsertedRec: any = null;

      const mockPrisma: any = {
        habit: {
          findFirst: jest.fn(async ({ where }: any) =>
            where.id === 'h-1' && where.userId === 'u1' ? { id: 'h-1', userId: 'u1' } : null,
          ),
          update: jest.fn(async ({ data }: any) => {
            updatedHabitArgs = data;
            return { id: 'h-1', ...data };
          }),
          create: jest.fn(async ({ data }: any) => ({ id: 'h-new', ...data })),
        },
        proactiveRecommendation: {
          upsert: jest.fn(async ({ create }: any) => {
            upsertedRec = create;
            return create;
          }),
        },
      };

      const service = new HabitsService(mockPrisma);
      await service.applyRecommendation('u1', 'UTC', {
        dedupeKey: 'habit_intel:adjust:h-1:2026-12',
        kind: 'HABIT_ADJUSTMENT',
        habitId: 'h-1',
        frequency: HabitFrequency.CUSTOM,
        daysOfWeek: [1, 4],
        targetValue: 20,
      });

      expect(updatedHabitArgs).toMatchObject({
        frequency: 'CUSTOM',
        daysOfWeek: [1, 4],
        targetValue: 20,
      });
      expect(upsertedRec.status).toBe('APPLIED');

      await service.rejectRecommendation('u1', 'UTC', {
        dedupeKey: 'habit_intel:suggest:student_recall',
        reason: 'Prefer existing routine',
      });
      expect(upsertedRec.status).toBe('DISMISSED');
    });

    it('applies edited goal milestones/tasks and rejects unauthorized goal access', async () => {
      const createdMilestones: any[] = [];
      const createdTasks: any[] = [];
      const mockPrisma: any = {
        goal: {
          findFirst: jest.fn(async ({ where }: any) =>
            where.id === 'g-1' && where.userId === 'u1'
              ? { id: 'g-1', userId: 'u1', workflowSpace: 'PERSONAL', title: 'Read 10 Books' }
              : null,
          ),
          update: jest.fn(async () => ({ id: 'g-1' })),
        },
        milestone: {
          createMany: jest.fn(async ({ data }: any) => {
            createdMilestones.push(...data);
            return { count: data.length };
          }),
        },
        task: {
          createMany: jest.fn(async ({ data }: any) => {
            createdTasks.push(...data);
            return { count: data.length };
          }),
        },
        proactiveRecommendation: {
          upsert: jest.fn(async ({ create }: any) => create),
        },
      };

      const goalsService = new GoalsService(mockPrisma);

      await expect(
        goalsService.applyRecommendation('u2', 'UTC', {
          dedupeKey: 'goal_intel:milestones:g-1',
          kind: 'GOAL_MILESTONES',
          goalId: 'g-1',
          milestones: [{ title: 'Pick books', targetDate: '2026-12-20' }],
        }),
      ).rejects.toThrow(NotFoundException);

      await goalsService.applyRecommendation('u1', 'UTC', {
        dedupeKey: 'goal_intel:milestones:g-1',
        kind: 'GOAL_MILESTONES',
        goalId: 'g-1',
        milestones: [
          { title: 'Pick 5 non-fiction books', targetDate: '2026-12-20' },
          { title: 'Finish first 3 books', targetDate: '2026-12-30' },
        ],
      });
      expect(createdMilestones).toHaveLength(2);

      await goalsService.applyRecommendation('u1', 'UTC', {
        dedupeKey: 'goal_intel:tasks:g-1',
        kind: 'GOAL_TASKS',
        goalId: 'g-1',
        tasks: [{ title: 'Order book #1', estimatedMinutes: 15 }],
      });
      expect(createdTasks).toHaveLength(1);
      expect(createdTasks[0].goalId).toBe('g-1');
    });
  });
});
