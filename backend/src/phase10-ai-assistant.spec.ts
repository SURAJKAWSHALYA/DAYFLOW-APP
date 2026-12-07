import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { planDeterministicTurn } from './ai/ai-nl-parser.util';
import { AiProviderService } from './ai/ai-provider.service';
import { AiToolsService } from './ai/ai-tools.service';

describe('Phase 10 — DAYFLOW Central AI Assistant', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('Natural Language Parser & Timezone Resolution', () => {
    it('parses example commands accurately in user timezone', () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-07T04:00:00.000Z')); // 09:30 Asia/Colombo (Monday)

      const taskTurn = planDeterministicTurn({
        userId: 'u1',
        timezone: 'Asia/Colombo',
        timeFormat: '24H',
        weekStartsOn: 'MONDAY',
        message: 'Create a task to finish my assignment tomorrow.',
        history: [],
      });
      expect(taskTurn.actionProposals).toHaveLength(1);
      expect(taskTurn.actionProposals[0].toolName).toBe('createTask');
      expect(taskTurn.actionProposals[0].args.title).toMatch(/finish my assignment/i);
      expect(taskTurn.actionProposals[0].preview.localDate).toBe('2026-12-08');

      const calTurn = planDeterministicTurn({
        userId: 'u1',
        timezone: 'Asia/Colombo',
        timeFormat: '24H',
        weekStartsOn: 'MONDAY',
        message: 'Show my schedule for next week.',
        history: [],
      });
      expect(calTurn.readTools[0].toolName).toBe('getCalendarEvents');
      expect(calTurn.readTools[0].args.rangeLabel).toContain('2026-12-14 to 2026-12-20');

      const moveTurn = planDeterministicTurn({
        userId: 'u1',
        timezone: 'Asia/Colombo',
        timeFormat: '24H',
        weekStartsOn: 'MONDAY',
        message: 'Move my Mathematics study session to 4 PM.',
        history: [],
        userSnapshot: {
          tasks: [],
          schedules: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              taskId: '22222222-2222-4222-8222-222222222222',
              taskTitle: 'Mathematics study session',
              startAt: '2026-12-07T04:30:00.000Z', // 10:00 Colombo
              endAt: '2026-12-07T05:30:00.000Z',   // 11:00 Colombo
            },
          ],
          projects: [],
          goals: [],
          habits: [],
          notifications: [],
          activeFocusSessionId: null,
        },
      });
      expect(moveTurn.actionProposals[0].toolName).toBe('updateCalendarEvent');
      // 16:00 Asia/Colombo (UTC+5:30) = 10:30:00.000Z
      expect(moveTurn.actionProposals[0].args.startAt).toBe('2026-12-07T10:30:00.000Z');
      expect(moveTurn.actionProposals[0].args.endAt).toBe('2026-12-07T11:30:00.000Z');

      const projectTurn = planDeterministicTurn({
        userId: 'u1',
        timezone: 'Asia/Colombo',
        timeFormat: '24H',
        weekStartsOn: 'MONDAY',
        message: 'Create a project for my final year research.',
        history: [],
      });
      expect(projectTurn.actionProposals[0].toolName).toBe('createProject');
      expect(projectTurn.actionProposals[0].args.name).toMatch(/final year research/i);

      const analyticsTurn = planDeterministicTurn({
        userId: 'u1',
        timezone: 'Asia/Colombo',
        timeFormat: '24H',
        weekStartsOn: 'MONDAY',
        message: 'Summarize my productivity this week.',
        history: [],
      });
      expect(analyticsTurn.readTools.map((t) => t.toolName)).toContain('getProductivityAnalytics');

      const plannerTurn = planDeterministicTurn({
        userId: 'u1',
        timezone: 'Asia/Colombo',
        timeFormat: '24H',
        weekStartsOn: 'MONDAY',
        message: 'Help me plan tomorrow.',
        history: [],
      });
      expect(plannerTurn.readTools.map((t) => t.toolName)).toContain('getDailyPlannerOverview');
    });
  });

  describe('AiToolsService Security & Validation', () => {
    it('rejects malformed UUIDs, invalid dates, and logs failed executions', async () => {
      const logCreate = jest.fn().mockResolvedValue({});
      const prisma = { aiToolExecutionLog: { create: logCreate } } as any;
      const tools = new AiToolsService(
        prisma,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );

      await expect(
        tools.executeWriteTool(
          { userId: 'u1', timezone: 'UTC' },
          'updateTask',
          { taskId: 'not-a-uuid; DROP TABLE tasks;' },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        tools.executeReadTool(
          { userId: 'u1', timezone: 'UTC' },
          'getCalendarEvents',
          { start: 'invalid-date', end: '2026-12-08T00:00:00.000Z' },
        ),
      ).rejects.toThrow(BadRequestException);

      expect(logCreate).toHaveBeenCalledTimes(2);
      expect(logCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'FAILED', userId: 'u1' }),
        }),
      );
    });
  });

  describe('AiProviderService Fallback & Rate-Limit Resilience', () => {
    it('falls back cleanly to dayflow-local when external provider returns 429', async () => {
      const config = {
        get: jest.fn((key: string) => {
          if (key === 'GEMINI_API_KEY') return 'test-key-placeholder';
          if (key === 'AI_PROVIDER') return 'gemini';
          return undefined;
        }),
      } as unknown as ConfigService;

      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        status: 429,
        ok: false,
      } as Response);

      const provider = new AiProviderService(config);
      const result = await provider.planTurn({
        userId: 'u1',
        timezone: 'UTC',
        timeFormat: '24H',
        weekStartsOn: 'MONDAY',
        message: 'Create a task to write unit tests tomorrow',
        history: [],
      });

      expect(result.providerMeta.provider).toBe('dayflow-local');
      expect(result.providerMeta.fallbackUsed).toBe(true);
      expect(result.providerMeta.fallbackReason).toContain('429');
      expect(result.actionProposals[0].toolName).toBe('createTask');
    });
  });
});
