# DAYFLOW Central AI Assistant (`docs/AI_SYSTEM.md`)

Phase 10 introduces a centralized, security-hardened AI Assistant integrated directly into the existing DAYFLOW NestJS backend and Next.js frontend.

## 1. Architecture Overview

- **Backend Module:** `backend/src/ai/`
  - `AiController` (`/api/v1/ai/*`) — JWT-authenticated REST + SSE streaming endpoints (`GET/POST/DELETE /ai/conversations`, `POST /ai/chat`, `POST /ai/chat/stream`, `POST /ai/proposals/:id/approve`, `POST /ai/proposals/:id/reject`, `GET /ai/audit-logs`).
  - `AiService` — Manages persistent conversations (`AiConversation`, `AiMessage`), builds bounded user context snapshots, separates retrieved facts from suggestions and pending/executed proposals, and appends execution confirmations only after backend tools confirm success.
  - `AiToolsService` — Strictly typed, validated tool registry delegating directly to existing application services (`TasksService`, `SchedulesService`, `ProjectsService`, `GoalsService`, `NotesService`, `HabitsService`, `FocusService`, `NotificationsService`, `PlanningService`, `AnalyticsService`, `DashboardService`).
  - `AiProviderService` — Model-agnostic provider router (`gemini`, `openai` compatible, and `dayflow-local` deterministic NL planner fallback).
  - `ai-nl-parser.util.ts` — Timezone-aware natural-language intent & date/time parser (`tomorrow`, `next week`, `4 PM`, priorities, durations).
- **Database Models (`backend/prisma/schema.prisma`):**
  - `AiConversation`
  - `AiMessage` (`sectionsJson` + `providerMeta`)
  - `AiActionProposal` (`PENDING | EXECUTED | FAILED | REJECTED`, `argsJson`, `previewJson`, `resultJson`)
  - `AiToolExecutionLog` (`toolName`, `toolType: READ | WRITE`, `status: SUCCESS | FAILED | DENIED`, `durationMs`, `inputSummary`, `outputSummary`)
- **Frontend UI:** `frontend/src/app/assistant/page.tsx` (`/assistant`), accessible via the **AI Assistant** sidebar link in `AppShell`.

## 2. Typed Tools & Service Delegation

### Read Tools (Grounded Workspace Retrieval)
| Tool | Underlying Service | Purpose |
|---|---|---|
| `listTasks` | `TasksService.list` | Search, filter overdue/status/priority tasks |
| `getCalendarEvents` | `SchedulesService.getRange` | Query scheduled blocks and deadlines |
| `listProjects` | `ProjectsService.findAll` | Inspect project progress and statuses |
| `listGoals` | `GoalsService.findAll` | Inspect goals and milestones |
| `listNotes` | `NotesService.findAll` | Search notes |
| `listHabits` | `HabitsService.findAll` | Inspect habits, streaks, today's check-in |
| `getFocusOverview` | `FocusService.getOverview` | Inspect active & completed focus minutes |
| `listNotifications` | `NotificationsService.findAll` | Review alerts and reminders |
| `getDailyPlannerOverview` | `PlanningService.getTodayOverview` | Retrieve today/tomorrow planner state |
| `getProductivityAnalytics` | `AnalyticsService.getSummary` + `DashboardService.getDashboard` | Summarize daily/weekly/monthly productivity |

### Write Tools (Require Action Preview + Explicit User Approval)
- `createTask`, `updateTask`, `completeTask`
- `createCalendarEvent`, `updateCalendarEvent` (enforces overlap/conflict detection)
- `createProject`, `createGoal`, `updateGoal`, `createNote`
- `createHabit`, `checkInHabit`
- `startFocusSession`, `completeFocusSession`
- `snoozeNotification`, `dismissNotification`
- `confirmDailyPlan` (via `PlanningService.suggestSchedule` -> `PlanningService.confirmPlan`)

## 3. Security Controls

1. **Authentication & Ownership:** Every `/ai/*` endpoint requires `JwtAuthGuard`. Every conversation lookup, proposal approval/rejection, and tool call scopes queries to `@CurrentUser().userId` (`404` on cross-user access).
2. **Strict Parameter Validation:** All tool arguments undergo UUID regex validation, ISO date checks, enum whitelisting, and string length bounds. Arbitrary SQL queries and arbitrary code execution are impossible.
3. **Untrusted Content Isolation:** User prompts and retrieved records are framed as untrusted data (`untrustedUserMessage`) in provider system prompts.
4. **No Premature Claims:** Write actions create `PENDING` proposals with explicit `previewJson`; mutations run only after `POST /ai/proposals/:id/approve` succeeds.
5. **Immutable Audit Logging:** Every tool execution is recorded in `ai_tool_execution_logs`.

## 4. Provider Configuration & Resilience

Configure optional external providers via environment variables (no keys are ever hardcoded):
- `AI_PROVIDER`: `gemini` | `openai` | `dayflow-local` (defaults to `dayflow-local` when no key is set)
- `GEMINI_API_KEY` or `OPENAI_API_KEY` / `AI_API_KEY`
- `AI_MODEL`, `AI_BASE_URL`, `AI_TIMEOUT_MS` (default `12000`ms)

On provider timeouts, HTTP `429` rate limits, or upstream errors, `AiProviderService` automatically falls back to `dayflow-local` and records `fallbackUsed: true` and `fallbackReason` in `providerMeta` along with estimated token/cost metadata.

---

## 5. Email Intelligence Extraction & Hybrid Automation (Phase 12)

`EmailIntelligenceModule` (`backend/src/email-intelligence/`) connects to `GMAIL` and `MICROSOFT_OUTLOOK` via `IntegrationsService`:
- **Incremental Sync & Push:** Tracks per-connection sync cursors (`EmailSyncCursor.historyIdOrDeltaLink` for Gmail `historyId` / Outlook `@odata.deltaLink`) plus authenticated webhook triggers (`/email-intelligence/webhooks/{gmail,outlook}`) and a 10-minute `@Cron` fallback so full inboxes are never scanned repeatedly.
- **Structured Extraction Without Hallucination (`email-extractor.util.ts`):** Classifies emails (`ASSIGNMENT`, `EXAM`, `LECTURE`, `MEETING`, `DEADLINE`, `SCHEDULE_CHANGE`, `PAYMENT`, `GENERAL`), summarizes content, detects duplicates (`contentHash` + `providerMessageId`), and extracts explicit dates/times/locations/deadlines. Missing or ambiguous dates/times are never invented — commitments are marked `CLARIFICATION_NEEDED` with a user prompt.
- **Hybrid Automation:**
  - *Automatic:* categorization, summary generation, duplicate detection, and draft task creation (`autoDraftTasks`).
  - *Approval Required by Default:* calendar events (`PENDING_APPROVAL`) and resolving ambiguous commitments. Trusted auto-scheduling executes only when users explicitly opt in (`autoCreateTrustedEvents: true`) for matching categories above confidence thresholds.
  - *Strictly Disabled:* sending, replying, forwarding, or deleting remote emails automatically.
