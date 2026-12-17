export type AiReadToolName =
  | 'listTasks'
  | 'getCalendarEvents'
  | 'listProjects'
  | 'listGoals'
  | 'listNotes'
  | 'listHabits'
  | 'getFocusOverview'
  | 'listNotifications'
  | 'getDailyPlannerOverview'
  | 'getProductivityAnalytics';

export type AiWriteToolName =
  | 'createTask'
  | 'updateTask'
  | 'completeTask'
  | 'createCalendarEvent'
  | 'updateCalendarEvent'
  | 'createProject'
  | 'createGoal'
  | 'updateGoal'
  | 'createNote'
  | 'createHabit'
  | 'checkInHabit'
  | 'startFocusSession'
  | 'completeFocusSession'
  | 'snoozeNotification'
  | 'dismissNotification'
  | 'confirmDailyPlan';

export type AiToolName = AiReadToolName | AiWriteToolName;

export interface AiReadToolCall {
  toolName: AiReadToolName;
  args: Record<string, unknown>;
}

export interface AiActionProposalDraft {
  toolName: AiWriteToolName;
  summary: string;
  args: Record<string, unknown>;
  preview: Record<string, unknown>;
}

export interface AiRetrievedFact {
  toolName: AiReadToolName;
  label: string;
  data: unknown;
}

export interface AiCompletedAction {
  proposalId: string;
  toolName: AiWriteToolName;
  summary: string;
  status: 'EXECUTED' | 'FAILED' | 'REJECTED';
  result?: unknown;
  errorMessage?: string;
}

export interface AiAssistantSections {
  retrievedData: AiRetrievedFact[];
  suggestions: string[];
  completedActions: AiCompletedAction[];
}

export interface AiProviderMeta {
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  fallbackUsed: boolean;
  fallbackReason?: string;
  inputMode?: 'TEXT' | 'VOICE';
  speechConfidence?: number;
  speechLanguage?: string;
  voiceSafetyBlocked?: boolean;
}

export interface AiPlanTurnInput {
  userId: string;
  timezone: string;
  timeFormat: string;
  weekStartsOn: string;
  message: string;
  inputMode?: 'TEXT' | 'VOICE';
  speechConfidence?: number;
  speechLanguage?: string;
  history: Array<{ role: string; content: string }>;
  userSnapshot?: {
    tasks: Array<{ id: string; title: string; status: string; priority: string; dueAt: string | null }>;
    schedules: Array<{ id: string; taskId: string; taskTitle: string; startAt: string; endAt: string }>;
    projects: Array<{ id: string; name: string; status: string }>;
    goals: Array<{ id: string; title: string; status: string }>;
    habits: Array<{ id: string; name: string; todayStatus: string | null; currentStreak: number }>;
    notifications: Array<{ id: string; title: string; status: string; notificationType: string }>;
    activeFocusSessionId: string | null;
  };
}

export interface AiProviderPlanResult {
  replyText: string;
  readTools: AiReadToolCall[];
  actionProposals: AiActionProposalDraft[];
  suggestions: string[];
  providerMeta: AiProviderMeta;
}

export interface AiProvider {
  readonly name: string;
  isConfigured(): boolean;
  planTurn(input: AiPlanTurnInput): Promise<AiProviderPlanResult>;
}
