import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ScheduleStatus as PrismaScheduleStatus } from '@prisma/client';
import { PlanningTier } from '../shared';
import { addDaysToDateString, toLocalDateString, toLocalTimeString } from '../common/domain/timezone.util';
import { PlanningService } from '../planning/planning.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiProviderService } from './ai-provider.service';
import { AiToolsService } from './ai-tools.service';
import {
  AiActionProposalDraft,
  AiAssistantSections,
  AiPlanTurnInput,
  AiRetrievedFact,
  AiWriteToolName,
} from './ai.types';

const UNCERTAIN_VOICE_CONFIDENCE_THRESHOLD = 0.7;

@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providerService: AiProviderService,
    private readonly toolsService: AiToolsService,
    private readonly planningService: PlanningService,
  ) {}

  async listConversations(userId: string) {
    return this.prisma.aiConversation.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: {
        id: true,
        title: true,
        provider: true,
        model: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async createConversation(userId: string, title?: string) {
    const cfg = this.providerService.getActiveProviderConfig();
    return this.prisma.aiConversation.create({
      data: {
        userId,
        title: (title?.trim() || 'New Assistant Session').slice(0, 200),
        provider: cfg.provider,
        model: cfg.model,
      },
    });
  }

  async getConversation(userId: string, conversationId: string) {
    const conv = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, userId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
          include: {
            proposals: { orderBy: { createdAt: 'asc' } },
          },
        },
        proposals: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!conv) throw new NotFoundException('Conversation not found');
    return conv;
  }

  async deleteConversation(userId: string, conversationId: string) {
    const conv = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    if (!conv) throw new NotFoundException('Conversation not found');
    await this.prisma.aiConversation.delete({ where: { id: conv.id } });
    return { deleted: true };
  }

  async getAuditLogs(userId: string) {
    return this.prisma.aiToolExecutionLog.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  private async buildUserSnapshot(
    userId: string,
    timezone: string,
  ): Promise<AiPlanTurnInput['userSnapshot']> {
    const now = new Date();
    const horizonStart = new Date(now.getTime() - 24 * 3600_000);
    const horizonEnd = new Date(now.getTime() + 14 * 24 * 3600_000);

    const [tasks, schedules, projects, goals, habits, notifications, activeFocus] =
      await Promise.all([
        this.prisma.task.findMany({
          where: { userId, deletedAt: null },
          orderBy: [{ updatedAt: 'desc' }],
          take: 40,
          select: { id: true, title: true, status: true, priority: true, dueAt: true },
        }),
        this.prisma.taskSchedule.findMany({
          where: {
            userId,
            scheduleStatus: { not: PrismaScheduleStatus.CANCELLED },
            endAt: { gte: horizonStart },
            startAt: { lte: horizonEnd },
          },
          orderBy: { startAt: 'asc' },
          take: 40,
          include: { task: { select: { id: true, title: true } } },
        }),
        this.prisma.project.findMany({
          where: { userId },
          take: 20,
          select: { id: true, name: true, status: true },
        }),
        this.prisma.goal.findMany({
          where: { userId },
          take: 20,
          select: { id: true, title: true, status: true },
        }),
        this.prisma.habit.findMany({
          where: { userId, isActive: true },
          take: 20,
          select: { id: true, name: true },
        }),
        this.prisma.notification.findMany({
          where: { userId, status: { not: 'DISMISSED' } },
          orderBy: { scheduledAt: 'desc' },
          take: 10,
          select: { id: true, title: true, status: true, notificationType: true },
        }),
        this.prisma.focusSession.findFirst({
          where: { userId, status: 'ACTIVE' },
          select: { id: true },
        }),
      ]);

    void timezone;
    return {
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueAt: t.dueAt ? t.dueAt.toISOString() : null,
      })),
      schedules: schedules.map((s) => ({
        id: s.id,
        taskId: s.taskId,
        taskTitle: s.task.title,
        startAt: s.startAt.toISOString(),
        endAt: s.endAt.toISOString(),
      })),
      projects,
      goals,
      habits: habits.map((h) => ({
        id: h.id,
        name: h.name,
        todayStatus: null,
        currentStreak: 0,
      })),
      notifications,
      activeFocusSessionId: activeFocus?.id ?? null,
    };
  }

  async chat(
    userId: string,
    timezone: string,
    dto: {
      conversationId?: string;
      message: string;
      inputMode?: 'TEXT' | 'VOICE';
      speechConfidence?: number;
      speechLanguage?: string;
    },
    onStatus?: (statusText: string) => void,
  ) {
    const userRecord = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { preferences: true },
    });
    if (!userRecord) throw new NotFoundException('User not found');
    const safeTz = userRecord.timezone || timezone || 'Asia/Colombo';
    const timeFormat = userRecord.preferences?.timeFormat || '24H';
    const weekStartsOn = userRecord.preferences?.weekStartsOn || 'MONDAY';

    let conversation = dto.conversationId
      ? await this.prisma.aiConversation.findFirst({
          where: { id: dto.conversationId, userId },
        })
      : null;

    if (dto.conversationId && !conversation) {
      throw new NotFoundException('Conversation not found');
    }

    if (!conversation) {
      conversation = await this.createConversation(userId, dto.message.trim().slice(0, 70));
    }

    const userMessage = await this.prisma.aiMessage.create({
      data: {
        conversationId: conversation.id,
        userId,
        role: 'user',
        content: dto.message.trim(),
      },
    });

    onStatus?.('Loading workspace context...');
    const [recentMessages, snapshot] = await Promise.all([
      this.prisma.aiMessage.findMany({
        where: { conversationId: conversation.id, userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { role: true, content: true },
      }),
      this.buildUserSnapshot(userId, safeTz),
    ]);

    onStatus?.('Understanding request & preparing tool calls...');
    const plan = await this.providerService.planTurn({
      userId,
      timezone: safeTz,
      timeFormat,
      weekStartsOn,
      message: dto.message.trim(),
      inputMode: dto.inputMode,
      speechConfidence: dto.speechConfidence,
      speechLanguage: dto.speechLanguage,
      history: recentMessages.reverse(),
      userSnapshot: snapshot,
    });

    const retrievedData: AiRetrievedFact[] = [];
    const suggestions = [...plan.suggestions];
    let proposalsDraft: AiActionProposalDraft[] = [...plan.actionProposals];
    let voiceSafetyBlocked = false;

    const isUncertainVoice =
      dto.inputMode === 'VOICE' &&
      typeof dto.speechConfidence === 'number' &&
      dto.speechConfidence < UNCERTAIN_VOICE_CONFIDENCE_THRESHOLD;

    if (isUncertainVoice && proposalsDraft.length > 0) {
      proposalsDraft = [];
      voiceSafetyBlocked = true;
      suggestions.unshift(
        `Uncertain speech (${Math.round((dto.speechConfidence ?? 0) * 100)}% confidence): withheld sensitive/write actions for recognized text "${dto.message.trim()}". Review or type your command to confirm.`,
      );
    }

    for (const call of plan.readTools) {
      onStatus?.(`Retrieving ${call.toolName}...`);
      try {
        const data = await this.toolsService.executeReadTool(
          { userId, timezone: safeTz, conversationId: conversation.id },
          call.toolName,
          call.args ?? {},
        );
        retrievedData.push({
          toolName: call.toolName,
          label: this.describeReadTool(call.toolName, call.args),
          data,
        });
      } catch (err) {
        suggestions.push(
          `Could not retrieve ${call.toolName}: ${err instanceof Error ? err.message : 'Unknown error'}`,
        );
      }
    }

    // If user asked to plan tomorrow and we got getDailyPlannerOverview, build concrete schedule proposal
    const plannerFact = retrievedData.find((f) => f.toolName === 'getDailyPlannerOverview');
    if (plannerFact && proposalsDraft.length === 0 && !voiceSafetyBlocked) {
      const overview = plannerFact.data as {
        todayLocal: string;
        tomorrowLocal: string;
        unfinishedToday?: Array<{ id: string; title: string }>;
        overdueTasks?: Array<{ id: string; title: string }>;
        backlogTasks?: Array<{ id: string; title: string; priority: string; estimatedMinutes: number | null }>;
      };
      const candidates = [
        ...(overview.overdueTasks ?? []).slice(0, 2).map((t) => ({
          taskId: t.id,
          planningTier: PlanningTier.MUST_DO,
        })),
        ...(overview.unfinishedToday ?? []).slice(0, 2).map((t) => ({
          taskId: t.id,
          planningTier: PlanningTier.MUST_DO,
        })),
        ...(overview.backlogTasks ?? []).slice(0, 3).map((t) => ({
          taskId: t.id,
          planningTier: PlanningTier.SHOULD_DO,
        })),
      ];
      // Deduplicate by taskId
      const uniqueMap = new Map<string, { taskId: string; planningTier: PlanningTier }>();
      for (const c of candidates) {
        if (!uniqueMap.has(c.taskId)) uniqueMap.set(c.taskId, c);
      }
      const uniqueCandidates = Array.from(uniqueMap.values());
      if (uniqueCandidates.length > 0) {
        onStatus?.('Generating realistic schedule for tomorrow...');
        const suggested = await this.planningService.suggestSchedule(userId, safeTz, {
          targetDate: overview.tomorrowLocal,
          candidates: uniqueCandidates,
        });
        if (suggested.suggestedBlocks.length > 0) {
          proposalsDraft.push({
            toolName: 'confirmDailyPlan',
            summary: `Confirm ${suggested.suggestedBlocks.length} scheduled block(s) for tomorrow (${overview.tomorrowLocal}, ${suggested.plannedMinutes}m total)`,
            args: {
              reviewDate: overview.todayLocal,
              targetDate: overview.tomorrowLocal,
              reflection: 'Prepared with DAYFLOW AI Assistant',
              blocks: suggested.suggestedBlocks.map((b) => ({
                taskId: b.taskId,
                startAt: b.startAt,
                endAt: b.endAt,
                planningTier: uniqueMap.get(b.taskId)?.planningTier ?? 'SHOULD_DO',
              })),
            },
            preview: {
              targetDate: overview.tomorrowLocal,
              plannedMinutes: suggested.plannedMinutes,
              maxRealisticMinutes: suggested.maxRealisticMinutes,
              blocks: suggested.suggestedBlocks.map((b) => ({
                title: b.title,
                localStart: toLocalTimeString(new Date(b.startAt), safeTz),
                localEnd: toLocalTimeString(new Date(b.endAt), safeTz),
                minutes: b.estimatedMinutes,
              })),
            },
          });
        }
      }
    }

    const enrichedProviderMeta = {
      ...plan.providerMeta,
      ...(dto.inputMode ? { inputMode: dto.inputMode } : {}),
      ...(typeof dto.speechConfidence === 'number'
        ? { speechConfidence: dto.speechConfidence }
        : {}),
      ...(dto.speechLanguage ? { speechLanguage: dto.speechLanguage } : {}),
      ...(voiceSafetyBlocked ? { voiceSafetyBlocked: true } : {}),
    };

    const replyText = voiceSafetyBlocked
      ? `**Uncertain Speech Detected (${Math.round((dto.speechConfidence ?? 0) * 100)}% confidence):** I recognized *"${dto.message.trim()}"*, so no sensitive task, reminder, or calendar action was queued. Please confirm or edit the text and try again.`
      : plan.replyText.trim() ||
        this.composeGroundedReply({
          timezone: safeTz,
          retrievedData,
          suggestions,
          proposals: proposalsDraft,
        });

    const sections: AiAssistantSections = {
      retrievedData,
      suggestions,
      completedActions: [],
    };

    const assistantMessage = await this.prisma.aiMessage.create({
      data: {
        conversationId: conversation.id,
        userId,
        role: 'assistant',
        content: replyText,
        sectionsJson: sections as unknown as Prisma.InputJsonValue,
        providerMeta: enrichedProviderMeta as unknown as Prisma.InputJsonValue,
      },
    });

    const proposals = [];
    for (const draft of proposalsDraft) {
      const created = await this.prisma.aiActionProposal.create({
        data: {
          conversationId: conversation.id,
          messageId: assistantMessage.id,
          userId,
          toolName: draft.toolName,
          summary: draft.summary.slice(0, 300),
          argsJson: draft.args as Prisma.InputJsonValue,
          previewJson: draft.preview as Prisma.InputJsonValue,
          status: 'PENDING',
        },
      });
      proposals.push(created);
    }

    await this.prisma.aiConversation.update({
      where: { id: conversation.id },
      data: {
        updatedAt: new Date(),
        provider: plan.providerMeta.provider,
        model: plan.providerMeta.model,
      },
    });

    return {
      conversationId: conversation.id,
      userMessage,
      assistantMessage: {
        ...assistantMessage,
        proposals,
      },
      proposals,
      sections,
      providerMeta: enrichedProviderMeta,
    };
  }

  async approveProposal(userId: string, timezone: string, proposalId: string) {
    const proposal = await this.prisma.aiActionProposal.findFirst({
      where: { id: proposalId, userId },
    });
    if (!proposal) throw new NotFoundException('Action proposal not found');
    if (proposal.status !== 'PENDING') {
      throw new BadRequestException(`Proposal has already been ${proposal.status.toLowerCase()}`);
    }

    const userRecord = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    const safeTz = userRecord?.timezone || timezone || 'Asia/Colombo';

    try {
      const result = await this.toolsService.executeWriteTool(
        {
          userId,
          timezone: safeTz,
          conversationId: proposal.conversationId,
          proposalId: proposal.id,
        },
        proposal.toolName as AiWriteToolName,
        (proposal.argsJson as Record<string, unknown>) ?? {},
      );

      const updated = await this.prisma.aiActionProposal.update({
        where: { id: proposal.id },
        data: {
          status: 'EXECUTED',
          resultJson: result as Prisma.InputJsonValue,
          executedAt: new Date(),
        },
      });

      const sections: AiAssistantSections = {
        retrievedData: [],
        suggestions: [],
        completedActions: [
          {
            proposalId: updated.id,
            toolName: updated.toolName as AiWriteToolName,
            summary: updated.summary,
            status: 'EXECUTED',
            result,
          },
        ],
      };

      const confirmationMessage = await this.prisma.aiMessage.create({
        data: {
          conversationId: proposal.conversationId,
          userId,
          role: 'assistant',
          content: `Confirmed and executed: ${updated.summary}`,
          sectionsJson: sections as unknown as Prisma.InputJsonValue,
        },
      });

      return { proposal: updated, confirmationMessage };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Tool execution failed';
      const failed = await this.prisma.aiActionProposal.update({
        where: { id: proposal.id },
        data: {
          status: 'FAILED',
          errorMessage: errMsg,
        },
      });

      const sections: AiAssistantSections = {
        retrievedData: [],
        suggestions: ['Adjust the parameters or try a different time slot and re-propose.'],
        completedActions: [
          {
            proposalId: failed.id,
            toolName: failed.toolName as AiWriteToolName,
            summary: failed.summary,
            status: 'FAILED',
            errorMessage: errMsg,
          },
        ],
      };

      const confirmationMessage = await this.prisma.aiMessage.create({
        data: {
          conversationId: proposal.conversationId,
          userId,
          role: 'assistant',
          content: `Action failed (${failed.summary}): ${errMsg}`,
          sectionsJson: sections as unknown as Prisma.InputJsonValue,
        },
      });

      return { proposal: failed, confirmationMessage };
    }
  }

  async rejectProposal(userId: string, proposalId: string) {
    const proposal = await this.prisma.aiActionProposal.findFirst({
      where: { id: proposalId, userId },
    });
    if (!proposal) throw new NotFoundException('Action proposal not found');
    if (proposal.status !== 'PENDING') {
      throw new BadRequestException(`Proposal has already been ${proposal.status.toLowerCase()}`);
    }

    const updated = await this.prisma.aiActionProposal.update({
      where: { id: proposal.id },
      data: { status: 'REJECTED' },
    });

    const sections: AiAssistantSections = {
      retrievedData: [],
      suggestions: [],
      completedActions: [
        {
          proposalId: updated.id,
          toolName: updated.toolName as AiWriteToolName,
          summary: updated.summary,
          status: 'REJECTED',
        },
      ],
    };

    const confirmationMessage = await this.prisma.aiMessage.create({
      data: {
        conversationId: proposal.conversationId,
        userId,
        role: 'assistant',
        content: `Skipped action: ${updated.summary}`,
        sectionsJson: sections as unknown as Prisma.InputJsonValue,
      },
    });

    return { proposal: updated, confirmationMessage };
  }

  private describeReadTool(toolName: string, args: Record<string, unknown>): string {
    if (toolName === 'getCalendarEvents' && typeof args?.rangeLabel === 'string') {
      return `Calendar events (${args.rangeLabel})`;
    }
    const map: Record<string, string> = {
      listTasks: 'Tasks from your workspace',
      getCalendarEvents: 'Calendar events & deadlines',
      listProjects: 'Projects',
      listGoals: 'Goals',
      listNotes: 'Notes',
      listHabits: 'Habits & streaks',
      getFocusOverview: 'Focus sessions',
      listNotifications: 'Notifications & reminders',
      getDailyPlannerOverview: 'Daily planner overview',
      getProductivityAnalytics: 'Productivity analytics & dashboard summary',
    };
    return map[toolName] ?? toolName;
  }

  private composeGroundedReply(params: {
    timezone: string;
    retrievedData: AiRetrievedFact[];
    suggestions: string[];
    proposals: AiActionProposalDraft[];
  }): string {
    const parts: string[] = [];
    const { timezone, retrievedData, suggestions, proposals } = params;

    for (const fact of retrievedData) {
      if (fact.toolName === 'getCalendarEvents') {
        const cal = fact.data as {
          schedules?: Array<{ startAt: string; endAt: string; task?: { title: string } }>;
          deadlineTasks?: Array<{ title: string; dueAt: string }>;
        };
        const scheds = cal.schedules ?? [];
        const deadlines = cal.deadlineTasks ?? [];
        if (scheds.length === 0 && deadlines.length === 0) {
          parts.push(`No scheduled events or task deadlines found for ${fact.label}.`);
        } else {
          if (scheds.length > 0) {
            const lines = scheds.slice(0, 8).map((s) => {
              const d = toLocalDateString(new Date(s.startAt), timezone);
              const t1 = toLocalTimeString(new Date(s.startAt), timezone);
              const t2 = toLocalTimeString(new Date(s.endAt), timezone);
              return `- ${d} ${t1}–${t2}: ${s.task?.title ?? 'Scheduled Block'}`;
            });
            parts.push(`**Retrieved Schedule (${fact.label}):**\n${lines.join('\n')}`);
          }
          if (deadlines.length > 0) {
            parts.push(
              `**Deadlines in Range (${deadlines.length}):** ${deadlines
                .slice(0, 5)
                .map((d) => `${d.title} (${toLocalDateString(new Date(d.dueAt), timezone)})`)
                .join(', ')}`,
            );
          }
        }
      } else if (fact.toolName === 'getProductivityAnalytics') {
        const res = fact.data as {
          period: string;
          analytics: {
            productivityScore: number;
            completedTasks: number;
            totalTasks: number;
            totalFocusMinutes: number;
            habitCompletionRate: number;
          };
        };
        const a = res.analytics;
        parts.push(
          `**Retrieved ${res.period} Productivity Metrics (${timezone}):** Score ${a.productivityScore}/100, ${a.completedTasks}/${a.totalTasks} tasks completed, ${a.totalFocusMinutes} focus minutes, and ${a.habitCompletionRate}% habit consistency.`,
        );
      } else if (fact.toolName === 'listTasks') {
        const res = fact.data as {
          items?: Array<{ title: string; status: string; priority: string; isOverdue?: boolean }>;
          total?: number;
        };
        const items = res.items ?? [];
        const overdue = items.filter((t) => t.isOverdue).length;
        parts.push(
          `**Retrieved Tasks:** Found ${res.total ?? items.length} task(s)${
            overdue > 0 ? ` (${overdue} overdue)` : ''
          }.`,
        );
      } else if (fact.toolName === 'getDailyPlannerOverview') {
        const ov = fact.data as {
          todayLocal: string;
          tomorrowLocal: string;
          completedToday?: unknown[];
          unfinishedToday?: unknown[];
          overdueTasks?: unknown[];
        };
        parts.push(
          `**Daily Planner Context (${ov.todayLocal} -> ${ov.tomorrowLocal}):** ${
            ov.completedToday?.length ?? 0
          } completed today, ${ov.unfinishedToday?.length ?? 0} unfinished today, ${
            ov.overdueTasks?.length ?? 0
          } overdue.`,
        );
      } else if (fact.toolName === 'listProjects') {
        const projs = fact.data as Array<{ name: string; status: string }>;
        parts.push(`**Retrieved Projects:** ${projs.length} project(s) in your workspace.`);
      } else if (fact.toolName === 'listHabits') {
        const habits = fact.data as Array<{ name: string; currentStreak: number }>;
        parts.push(`**Retrieved Habits:** ${habits.length} active habit(s).`);
      } else if (fact.toolName === 'getFocusOverview') {
        const focus = fact.data as { todayCompletedMinutes: number; dailyFocusTarget: number };
        parts.push(
          `**Focus Summary:** ${focus.todayCompletedMinutes}m completed today (target: ${focus.dailyFocusTarget}m).`,
        );
      }
    }

    if (proposals.length > 0) {
      parts.push(
        `**Pending Approval (${proposals.length}):** Review the proposed action preview below and click **Approve & Execute** to apply changes. Nothing has been modified yet.`,
      );
    }

    if (suggestions.length > 0 && parts.length === 0) {
      parts.push(suggestions.join('\n'));
    }

    if (parts.length === 0) {
      const today = toLocalDateString(new Date(), timezone);
      const tomorrow = addDaysToDateString(today, 1);
      parts.push(
        `Ready to assist for ${today} (${timezone}). Ask me to create tasks, view next week's schedule, reschedule events, track goals, or plan tomorrow (${tomorrow}).`,
      );
    }

    return parts.join('\n\n');
  }
}
