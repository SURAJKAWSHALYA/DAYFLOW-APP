import { planDeterministicTurn } from './ai/ai-nl-parser.util';
import { AiProviderService } from './ai/ai-provider.service';
import { AiService } from './ai/ai.service';

describe('Phase 17 — Voice-Enabled DAYFLOW AI', () => {
  describe('Natural-Language Voice Command Parsing', () => {
    it('parses "Add a task for tomorrow." into a tomorrow createTask proposal', () => {
      const plan = planDeterministicTurn({
        userId: 'u1',
        timezone: 'Asia/Colombo',
        timeFormat: '24H',
        weekStartsOn: 'MONDAY',
        message: 'Add a task for tomorrow.',
        history: [],
      });

      expect(plan.intentSummary).toBe('create_task');
      expect(plan.actionProposals).toHaveLength(1);
      expect(plan.actionProposals[0].toolName).toBe('createTask');
      expect(plan.actionProposals[0].args.dueAt).toBeDefined();
    });

    it('parses "What is my schedule today?" as read-only getCalendarEvents query', () => {
      const plan = planDeterministicTurn({
        userId: 'u1',
        timezone: 'America/New_York',
        timeFormat: '12H',
        weekStartsOn: 'SUNDAY',
        message: 'What is my schedule today?',
        history: [],
      });

      expect(plan.intentSummary).toBe('list_calendar');
      expect(plan.readTools.some((t) => t.toolName === 'getCalendarEvents')).toBe(true);
      expect(plan.actionProposals).toHaveLength(0);
    });

    it('parses "Remind me to prepare for my meeting." with a real remindAt timestamp', () => {
      const plan = planDeterministicTurn({
        userId: 'u1',
        timezone: 'Asia/Colombo',
        timeFormat: '24H',
        weekStartsOn: 'MONDAY',
        message: 'Remind me to prepare for my meeting.',
        history: [],
      });

      expect(plan.intentSummary).toBe('create_reminder');
      expect(plan.actionProposals).toHaveLength(1);
      expect(plan.actionProposals[0].toolName).toBe('createTask');
      expect(plan.actionProposals[0].args.title).toContain('Prepare for my meeting');
      expect(typeof plan.actionProposals[0].args.remindAt).toBe('string');
    });
  });

  describe('Uncertain Speech Guardrail & Authorization Parity (AiService)', () => {
    function buildAiService() {
      const createdProposals: Array<Record<string, unknown>> = [];
      const createdMessages: Array<Record<string, unknown>> = [];

      const mockPrisma: any = {
        user: {
          findUnique: jest.fn(async () => ({
            id: 'u1',
            timezone: 'Asia/Colombo',
            preferences: { timeFormat: '24H', weekStartsOn: 'MONDAY' },
          })),
        },
        aiConversation: {
          findFirst: jest.fn(async () => null),
          create: jest.fn(async ({ data }: any) => ({ id: 'conv-voice-1', ...data })),
          update: jest.fn(async () => ({ id: 'conv-voice-1' })),
        },
        aiMessage: {
          findMany: jest.fn(async () => []),
          create: jest.fn(async ({ data }: any) => {
            const msg = { id: `msg-${createdMessages.length + 1}`, ...data };
            createdMessages.push(msg);
            return msg;
          }),
        },
        aiActionProposal: {
          create: jest.fn(async ({ data }: any) => {
            const p = { id: `prop-${createdProposals.length + 1}`, ...data };
            createdProposals.push(p);
            return p;
          }),
        },
        task: { findMany: jest.fn(async () => []) },
        taskSchedule: { findMany: jest.fn(async () => []) },
        project: { findMany: jest.fn(async () => []) },
        goal: { findMany: jest.fn(async () => []) },
        habit: { findMany: jest.fn(async () => []) },
        notification: { findMany: jest.fn(async () => []) },
        focusSession: { findFirst: jest.fn(async () => null) },
      };

      const providerService = new AiProviderService();
      const toolsService: any = {
        executeReadTool: jest.fn(async (_ctx, toolName) => {
          if (toolName === 'listProjects') return [];
          if (toolName === 'getCalendarEvents') return { schedules: [], deadlineTasks: [] };
          return {};
        }),
      };
      const planningService: any = { suggestSchedule: jest.fn(async () => ({ suggestedBlocks: [] })) };

      const aiService = new AiService(mockPrisma, providerService, toolsService, planningService);
      return { aiService, createdProposals };
    }

    it('withholds write proposals when voice speechConfidence is uncertain (< 0.70)', async () => {
      const { aiService, createdProposals } = buildAiService();

      const res = await aiService.chat('u1', 'Asia/Colombo', {
        message: 'Add a task for tomorrow.',
        inputMode: 'VOICE',
        speechConfidence: 0.45,
        speechLanguage: 'en-US',
      });

      expect(createdProposals).toHaveLength(0);
      expect(res.proposals).toHaveLength(0);
      expect((res.providerMeta as any).voiceSafetyBlocked).toBe(true);
      expect(res.assistantMessage.content).toContain('Uncertain Speech Detected');
    });

    it('allows read-only calendar queries smoothly via voice and records multilingual metadata without audio', async () => {
      const { aiService, createdProposals } = buildAiService();

      const res = await aiService.chat('u1', 'Asia/Colombo', {
        message: 'What is my schedule today?',
        inputMode: 'VOICE',
        speechConfidence: 0.88,
        speechLanguage: 'si-LK',
      });

      expect(createdProposals).toHaveLength(0);
      expect((res.providerMeta as any).inputMode).toBe('VOICE');
      expect((res.providerMeta as any).speechLanguage).toBe('si-LK');
      expect((res.providerMeta as any).voiceSafetyBlocked).toBeUndefined();
    });

    it('creates PENDING approval proposal (never auto-executes) when high-confidence voice creates a reminder', async () => {
      const { aiService, createdProposals } = buildAiService();

      const res = await aiService.chat('u1', 'Asia/Colombo', {
        message: 'Remind me to prepare for my meeting.',
        inputMode: 'VOICE',
        speechConfidence: 0.94,
        speechLanguage: 'en-US',
      });

      expect(createdProposals).toHaveLength(1);
      expect(res.proposals[0].status).toBe('PENDING');
      expect(res.proposals[0].toolName).toBe('createTask');
    });
  });
});
