import { BadRequestException, NotFoundException } from '@nestjs/common';
import { toLocalDateString } from './common/domain/timezone.util';
import {
  analyzeProactiveSignals,
  findFreeTimeWindows,
  shouldSuppressRecommendationType,
} from './proactive/proactive-analyzer.util';
import { ProactiveService } from './proactive/proactive.service';

describe('Phase 15 — Proactive AI Intelligence', () => {
  describe('Pure Signal Analyzer (analyzeProactiveSignals & helpers)', () => {
    it('detects all 12 proactive signals and generates exact factual explanations', () => {
      // 2026-12-15 19:00 Asia/Colombo (UTC+05:30) => 2026-12-15T13:30:00.000Z
      const now = new Date('2026-12-15T13:30:00.000Z');
      const timezone = 'Asia/Colombo';

      // Busy morning block 09:00-11:00 local (03:30-05:30Z) that ended before 19:00 -> Missed Commitment
      // Busy afternoon conflict at 20:00-21:00 local (14:30-15:30Z) vs external event 20:30-21:30 local (15:00-16:00Z)
      // Leaves 19:00-20:00 (60m) and 21:30-22:00 (30m) => total free = 60m after 19:00!
      // If we make workDayEnd = '22:30' and external end at 20:30? Let's place conflict tomorrow or at 19:00-19:30?
      // Wait: to have a 2-hour free afternoon window, let's set now = 13:00 Colombo (07:30Z) OR adjust!
      // Wait: STUDY_PLAN_SUGGESTION triggers when localHour >= 18!
      // At localHour = 18:00 Colombo (12:30Z), workDayEnd = '22:00':
      // If schedule #1 is 09:00-10:00 (ended before 18:00, incomplete -> MISSED_COMMITMENT),
      // Schedule #2 is tomorrow 10:00-11:00 overlapping external event tomorrow 10:30-11:30 -> SCHEDULE_CONFLICT,
      // Then today 18:00-20:00 is free (120m = 2-hour window!), and 20:00-22:00 can be busy or free!
      const testNow = new Date('2026-12-15T12:30:00.000Z'); // 18:00 Asia/Colombo

      const analysis = analyzeProactiveSignals({
        userId: 'user-1',
        now: testNow,
        timezone,
        workDayStart: '08:00',
        workDayEnd: '22:00',
        tasks: [
          {
            id: 't-overdue',
            title: 'Submit Ethics Form',
            priority: 'HIGH',
            status: 'TODO',
            estimatedMinutes: 180,
            dueAt: new Date('2026-12-14T12:00:00.000Z'), // overdue
            projectId: 'p-1',
          },
          {
            id: 't-soon',
            title: 'Software Engineering Assignment',
            priority: 'CRITICAL',
            status: 'IN_PROGRESS',
            estimatedMinutes: 120,
            dueAt: new Date('2026-12-16T08:00:00.000Z'), // tomorrow morning (< 48h, important tomorrow #1)
            projectId: 'p-1',
          },
          {
            id: 't-tmr-2',
            title: 'Database Lecture Prep',
            priority: 'HIGH',
            status: 'TODO',
            estimatedMinutes: 60,
            dueAt: new Date('2026-12-16T10:00:00.000Z'), // important tomorrow #2
            projectId: 'p-1',
          },
          {
            id: 't-tmr-3',
            title: 'Applied Stats Revision',
            priority: 'HIGH',
            status: 'TODO',
            estimatedMinutes: 60,
            dueAt: new Date('2026-12-16T14:00:00.000Z'), // important tomorrow #3
            projectId: null,
          },
        ],
        schedules: [
          {
            id: 'sched-missed',
            taskId: 't-overdue',
            taskTitle: 'Submit Ethics Form',
            startAt: new Date('2026-12-15T03:30:00.000Z'), // 09:00 Colombo today
            endAt: new Date('2026-12-15T04:30:00.000Z'), // 10:00 Colombo today (< 18:00)
            scheduleStatus: 'PLANNED',
            taskStatus: 'TODO',
          },
          {
            id: 'sched-busy-evening',
            taskId: 't-soon',
            taskTitle: 'Software Engineering Assignment',
            startAt: new Date('2026-12-15T14:30:00.000Z'), // 20:00 Colombo today -> leaves 18:00-20:00 (2h) free!
            endAt: new Date('2026-12-15T16:30:00.000Z'), // 22:00 Colombo today
            scheduleStatus: 'PLANNED',
            taskStatus: 'IN_PROGRESS',
          },
          {
            id: 'sched-tmr',
            taskId: 't-tmr-2',
            taskTitle: 'Database Lecture Prep',
            startAt: new Date('2026-12-16T04:30:00.000Z'), // 10:00 Colombo tomorrow
            endAt: new Date('2026-12-16T05:30:00.000Z'), // 11:00 Colombo tomorrow
            scheduleStatus: 'PLANNED',
            taskStatus: 'TODO',
          },
        ],
        externalEvents: [
          {
            id: 'ext-1',
            provider: 'GOOGLE_CALENDAR',
            title: 'Team Sync',
            startAt: new Date('2026-12-16T05:00:00.000Z'), // overlaps tomorrow 10:30-11:30
            endAt: new Date('2026-12-16T06:00:00.000Z'),
          },
        ],
        projects: [
          {
            id: 'p-1',
            name: 'DAYFLOW Milestone',
            status: 'ACTIVE',
            deadline: new Date('2026-12-19T12:00:00.000Z'),
            totalTasks: 5,
            completedTasks: 2,
          },
        ],
        pendingEmailCommitments: [
          {
            id: 'ec-1',
            eventTitle: 'Final Exam Room Confirmation',
            actionStatus: 'PENDING_APPROVAL',
          },
        ],
        weeklyAnalytics: {
          productivityScore: 78,
          completedTasks: 7,
          totalTasks: 10,
          taskCompletionRate: 70,
          timeCompletionRate: 65,
          totalFocusMinutes: 210,
        },
        tomorrowPlanned: false,
      });

      const types = analysis.candidates.map((c) => c.type);
      expect(types).toEqual(
        expect.arrayContaining([
          'DAILY_BRIEFING',
          'SCHEDULE_CONFLICT',
          'UPCOMING_DEADLINE',
          'OVERDUE_ANALYSIS',
          'WORKLOAD_WARNING',
          'FREE_TIME_WINDOW',
          'RESCHEDULE_SUGGESTION',
          'MISSED_COMMITMENT',
          'INCOMPLETE_PROJECT',
          'WEEKLY_INSIGHT',
          'STUDY_PLAN_SUGGESTION',
          'RELEVANT_REMINDER',
        ]),
      );

      const briefing = analysis.candidates.find((c) => c.type === 'DAILY_BRIEFING')!;
      expect(briefing.title).toContain('3 important tasks tomorrow');

      const freeWin = analysis.candidates.find((c) => c.type === 'FREE_TIME_WINDOW')!;
      expect(freeWin.title).toContain('2-hour');

      const conflict = analysis.candidates.find((c) => c.type === 'SCHEDULE_CONFLICT')!;
      expect(conflict.priority).toBe('CRITICAL');
      expect(conflict.message).toContain('Team Sync (GOOGLE_CALENDAR)');

      const workload = analysis.candidates.find((c) => c.type === 'WORKLOAD_WARNING')!;
      expect(workload.title).toContain('workload may exceed your available time');
      expect(analysis.workloadSummary.overloaded).toBe(true);

      const reschedule = analysis.candidates.find((c) => c.type === 'RESCHEDULE_SUGGESTION')!;
      expect(reschedule.suggestedAction?.actionType).toBe('BOOK_FOCUS_BLOCK');
      expect(reschedule.suggestedAction?.requiresApproval).toBe(true);

      for (const c of analysis.candidates) {
        expect(c.explanation.length).toBeGreaterThan(10);
        expect(c.dedupeKey).toContain(`proactive:user-1:${c.type}:2026-12-15`);
      }
    });

    it('detects afternoon free 2-hour window cleanly in target timezone', () => {
      const windows = findFreeTimeWindows({
        now: new Date('2026-12-15T07:30:00.000Z'), // 13:00 Asia/Colombo
        localDate: '2026-12-15',
        timezone: 'Asia/Colombo',
        workDayStart: '08:00',
        workDayEnd: '17:00',
        busyIntervals: [
          {
            startAt: new Date('2026-12-15T09:30:00.000Z'), // 15:00 Colombo
            endAt: new Date('2026-12-15T11:30:00.000Z'), // 17:00 Colombo
          },
        ],
        minDurationMinutes: 60,
      });

      expect(windows).toHaveLength(1);
      expect(windows[0].localStart).toBe('13:00');
      expect(windows[0].localEnd).toBe('15:00');
      expect(windows[0].durationMinutes).toBe(120);
      expect(windows[0].label).toBe('this afternoon');
    });

    it('suppresses repeated unhelpful non-CRITICAL types while keeping CRITICAL alerts', () => {
      const stats = {
        WEEKLY_INSIGHT: { helpful: 0, notHelpful: 2 },
        SCHEDULE_CONFLICT: { helpful: 0, notHelpful: 5 },
        FREE_TIME_WINDOW: { helpful: 1, notHelpful: 2 },
      };

      expect(shouldSuppressRecommendationType('WEEKLY_INSIGHT', 'LOW', stats)).toBe(true);
      expect(shouldSuppressRecommendationType('SCHEDULE_CONFLICT', 'CRITICAL', stats)).toBe(false);
      expect(shouldSuppressRecommendationType('FREE_TIME_WINDOW', 'MEDIUM', stats)).toBe(false);
    });
  });

  describe('ProactiveService Orchestration, Feedback, Apply & Quiet Hours', () => {
    function buildService(overrides?: {
      feedbackStats?: Record<string, { helpful?: number; notHelpful?: number }>;
      overdueAlertsEnabled?: boolean;
    }) {
      const createdRecs: Array<Record<string, unknown>> = [];
      const updatedRecs: Array<Record<string, unknown>> = [];
      let updatedPrefsData: Record<string, unknown> | null = null;
      const notificationsSent: Array<Record<string, unknown>> = [];
      const schedulesCreated: Array<Record<string, unknown>> = [];

      const existingDedupeKeys = new Set<string>([
        'proactive:u1:DAILY_BRIEFING:' + toLocalDateString(new Date(), 'Asia/Colombo'),
      ]);

      const mockPrisma = {
        proactivePreference: {
          upsert: jest.fn(async () => ({
            id: 'pref-1',
            userId: 'u1',
            enabled: true,
            notifyHighPriorityOnly: true,
            autoBookFocusSlots: false,
            mutedTypes: [],
            typeFeedbackStats: overrides?.feedbackStats ?? {},
          })),
          update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
            updatedPrefsData = data;
            return { id: 'pref-1', userId: 'u1', ...data };
          }),
        },
        user: {
          findUnique: jest.fn(async () => ({
            id: 'u1',
            timezone: 'Asia/Colombo',
            preferences: { workDayStart: '00:00', workDayEnd: '23:59' },
            notificationPreferences: {
              overdueAlertsEnabled: overrides?.overdueAlertsEnabled ?? true,
            },
            proactivePreferences: {
              id: 'pref-1',
              userId: 'u1',
              enabled: true,
              notifyHighPriorityOnly: true,
              autoBookFocusSlots: false,
              mutedTypes: [],
              typeFeedbackStats: overrides?.feedbackStats ?? {},
            },
          })),
          findMany: jest.fn(async () => [
            {
              id: 'u1',
              timezone: 'Asia/Colombo',
              proactivePreferences: {
                enabled: true,
                notifyHighPriorityOnly: true,
                autoBookFocusSlots: false,
                mutedTypes: [],
                typeFeedbackStats: {},
              },
              notificationPreferences: {
                overdueAlertsEnabled: overrides?.overdueAlertsEnabled ?? true,
              },
            },
          ]),
        },
        task: {
          findMany: jest.fn(async () => [
            {
              id: 'task-1',
              title: 'Overdue Task',
              priority: 'HIGH',
              status: 'TODO',
              estimatedMinutes: 45,
              dueAt: new Date(Date.now() - 3600_000),
              projectId: null,
            },
          ]),
        },
        taskSchedule: { findMany: jest.fn(async () => []) },
        externalCalendarEvent: { findMany: jest.fn(async () => []) },
        project: { findMany: jest.fn(async () => []) },
        emailCommitment: { findMany: jest.fn(async () => []) },
        dailyReview: { findUnique: jest.fn(async () => null) },
        proactiveRecommendation: {
          findUnique: jest.fn(async ({ where }: { where: { dedupeKey: string } }) =>
            existingDedupeKeys.has(where.dedupeKey)
              ? { id: 'existing-rec', status: 'DISMISSED', dedupeKey: where.dedupeKey }
              : null,
          ),
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
            createdRecs.push(data);
            return { id: `rec-${createdRecs.length}`, ...data };
          }),
          update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
            updatedRecs.push({ where, data });
            return { id: where.id, ...data };
          }),
          findMany: jest.fn(async (): Promise<any[]> => []),
          findFirst: jest.fn(async (): Promise<any> => ({
            id: 'rec-active-1',
            userId: 'u1',
            type: 'OVERDUE_ANALYSIS',
            dedupeKey: 'proactive:u1:OVERDUE_ANALYSIS:2026-12-15',
            priority: 'HIGH',
            title: '1 overdue task needs recovery',
            message: 'Oldest overdue: Overdue Task',
            status: 'ACTIVE',
            suggestedAction: {
              actionType: 'BOOK_FOCUS_BLOCK',
              taskId: 'task-1',
              startAt: new Date(Date.now() + 3600_000).toISOString(),
              endAt: new Date(Date.now() + 6300_000).toISOString(),
            },
          })),
        },
      };

      const service = new ProactiveService(
        mockPrisma as any,
        {
          create: jest.fn(async (_userId, dto) => {
            schedulesCreated.push(dto);
            return { id: 'sched-created-1', ...dto };
          }),
        } as any,
        {
          getSummary: jest.fn(async () => ({
            productivityScore: 80,
            focusMinutes: 120,
            metrics: {
              completedTasks: 4,
              totalEligibleTasks: 5,
              taskCompletionRate: 80,
              timeCompletionRate: 75,
            },
          })),
        } as any,
        {
          createIdempotentNotification: jest.fn(async (input) => {
            notificationsSent.push(input);
            return { id: 'notif-1', ...input };
          }),
        } as any,
      );

      return {
        service,
        mockPrisma,
        createdRecs,
        updatedRecs,
        notificationsSent,
        schedulesCreated,
        getUpdatedPrefs: () => updatedPrefsData,
      };
    }

    it('preserves DISMISSED recommendations during deduped regeneration', async () => {
      const { service, createdRecs } = buildService();
      const colomboDate = toLocalDateString(new Date(), 'Asia/Colombo');
      await service.generateRecommendationsForUser('u1', 'Asia/Colombo');
      expect(createdRecs.length).toBeGreaterThan(0);
      expect(
        createdRecs.some((r) => r.dedupeKey === `proactive:u1:DAILY_BRIEFING:${colomboDate}`),
      ).toBe(false);
    });

    it('computes actual measured usefulness metrics without fabricating scores', async () => {
      const { service, mockPrisma } = buildService();
      mockPrisma.proactiveRecommendation.findMany = jest.fn(async () => [
        { id: '1', status: 'APPLIED', feedback: 'HELPFUL' },
        { id: '2', status: 'DISMISSED', feedback: 'HELPFUL' },
        { id: '3', status: 'DISMISSED', feedback: 'NOT_HELPFUL' },
        { id: '4', status: 'DISMISSED', feedback: 'DISMISSED' },
      ]);

      const briefing = await service.getBriefing('u1', 'Asia/Colombo', false);
      expect(briefing.usefulnessMetrics).toEqual({
        helpfulCount: 2,
        notHelpfulCount: 1,
        dismissedCount: 1,
        appliedCount: 1,
        totalRated: 4,
        helpfulRatePercentage: 67, // 2 / (2 + 1) rounded
      });
    });

    it('records feedback and increments typeFeedbackStats for learning', async () => {
      const { service, getUpdatedPrefs } = buildService();
      const updated = await service.submitFeedback('u1', 'rec-active-1', {
        feedback: 'NOT_HELPFUL',
        note: 'Already handled offline',
      });

      expect(updated.status).toBe('DISMISSED');
      expect(getUpdatedPrefs()?.typeFeedbackStats).toEqual({
        OVERDUE_ANALYSIS: { helpful: 0, notHelpful: 1 },
      });
    });

    it('approves BOOK_FOCUS_BLOCK recommendation and schedules without overlap', async () => {
      const { service, schedulesCreated, updatedRecs } = buildService();
      const result = await service.applyRecommendation('u1', 'rec-active-1');

      expect(schedulesCreated).toHaveLength(1);
      expect(schedulesCreated[0]).toMatchObject({
        taskId: 'task-1',
        allowOverlap: false,
      });
      expect(result.schedule.id).toBe('sched-created-1');
      expect(updatedRecs.some((u) => (u.data as any).status === 'APPLIED')).toBe(true);
    });

    it('throws NotFoundException or BadRequestException cleanly on invalid apply calls', async () => {
      const { service, mockPrisma } = buildService();
      mockPrisma.proactiveRecommendation.findFirst = jest.fn(async () => null);
      await expect(service.applyRecommendation('u1', 'missing-id')).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.proactiveRecommendation.findFirst = jest.fn(async () => ({
        id: 'rec-2',
        status: 'APPLIED',
        suggestedAction: { actionType: 'BOOK_FOCUS_BLOCK' },
      }));
      await expect(service.applyRecommendation('u1', 'rec-2')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('respects overdueAlertsEnabled=false in cron notification delivery', async () => {
      const disabledCtx = buildService({ overdueAlertsEnabled: false });
      await disabledCtx.service.deliverProactiveRemindersCron();
      expect(disabledCtx.notificationsSent).toHaveLength(0);

      const enabledCtx = buildService({ overdueAlertsEnabled: true });
      await enabledCtx.service.deliverProactiveRemindersCron();
      expect(enabledCtx.notificationsSent).toHaveLength(1);
      expect(enabledCtx.notificationsSent[0].dedupeKey).toBe(
        'proactive:u1:OVERDUE_ANALYSIS:2026-12-15:notif',
      );
    });
  });
});
