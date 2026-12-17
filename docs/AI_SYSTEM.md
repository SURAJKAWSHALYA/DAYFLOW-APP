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

## 5. AI Event & Deadline Extraction Pipeline (Phases 12 & 14)

`EmailIntelligenceModule` (`backend/src/email-intelligence/`) connects to `GMAIL` and `MICROSOFT_OUTLOOK` via `IntegrationsService`:
- **Incremental Sync & Push:** Tracks per-connection sync cursors (`EmailSyncCursor.historyIdOrDeltaLink` for Gmail `historyId` / Outlook `@odata.deltaLink`) plus authenticated webhook triggers (`/email-intelligence/webhooks/{gmail,outlook}`) and a 10-minute `@Cron` fallback so full inboxes are never scanned repeatedly.
- **12-Step Validated Extraction Pipeline (`email-extractor.util.ts` & `email-intelligence.service.ts`):**
  1. Receive authorized email event & retrieve body cleanly.
  2. Strip HTML/scripts and neutralize prompt-injection directives (`sanitizeUntrustedEmailText`).
  3. Normalize forwarded email blocks (`Fwd:` / `---------- Forwarded message ---------`) and multi-line announcements.
  4. Classify across 10+ categories (`LECTURE`, `CLASS`, `MEETING`, `EXAM`, `ASSIGNMENT`, `DEADLINE`, `APPOINTMENT`, `INTERVIEW`, `PAYMENT`, `PERSONAL`, `SCHEDULE_CHANGE`).
  5. Extract multiple validated JSON commitments per email (`eventTitle`, `localDate`, `startTime`, `endTime`, `location`, `deadlineAt`, `sourceEmailRef`).
  6. Validate calendar dates (`YYYY-MM-DD`) and times strictly without inventing missing values.
  7. Detect explicit inline timezones (`EST`, `GMT`, `America/New_York`, `Asia/Colombo`) before falling back to user timezone.
  8. Score confidence (`HIGH` ≥ 0.85, `MEDIUM` 0.65–0.84, `LOW` < 0.65 or missing/ambiguous details).
  9. Deduplicate across provider IDs, `contentHash`, and `eventFingerprint`.
  10. Detect overlapping conflicts against existing `TaskSchedule` and `ExternalCalendarEvent` slots.
  11. Detect schedule changes (`UPDATE` / `CANCEL`, e.g., Monday → Tuesday), link `targetScheduleId` & `previousDetails`, and preserve `sourceHistory`.
  12. Enforce Hybrid Confidence Policy (`LOW` → `CLARIFICATION_NEEDED`; `MEDIUM` → `PENDING_APPROVAL`; `HIGH` → eligible for explicitly opted-in trusted auto-schedule rules only when non-conflicting and non-modifying).
  - *Strictly Disabled:* sending, replying, forwarding, or deleting remote emails automatically.

---

## 6. Proactive AI Intelligence Engine (Phase 15)

`ProactiveModule` (`backend/src/proactive/`) upgrades DAYFLOW from a reactive assistant to a proactive briefing and decision-support system backed strictly by authorized user records (`Task`, `TaskSchedule`, `ExternalCalendarEvent`, `Project`, `EmailCommitment`, `DailyReview`, `AnalyticsService`).

### 6.1 Implemented Signals (12 Detectors)
`analyzeProactiveSignals` (`backend/src/proactive/proactive-analyzer.util.ts`) evaluates real snapshots in the user's configured IANA timezone across all 12 categories:
1. `DAILY_BRIEFING` — Summarizes today's scheduled blocks, 48h deadlines, free capacity, and high/critical tasks due or scheduled tomorrow (e.g., *"You have 3 important tasks tomorrow"*).
2. `UPCOMING_DEADLINE` — Flags tasks due within 48 hours (`CRITICAL` within 12h).
3. `SCHEDULE_CONFLICT` — Detects overlapping `TaskSchedule` blocks and synced `ExternalCalendarEvent` intervals (`CRITICAL`).
4. `OVERDUE_ANALYSIS` — Totals incomplete past-due tasks and estimated recovery effort.
5. `WORKLOAD_WARNING` — Compares due/overdue remaining minutes against today's remaining free capacity before `workDayEnd`.
6. `FREE_TIME_WINDOW` — Computes ≥60-minute open gaps between scheduled/external busy intervals (e.g., *"You have a free 2-hour period this afternoon"*).
7. `RESCHEDULE_SUGGESTION` — Pairs a priority overdue/upcoming task with an open slot (`BOOK_FOCUS_BLOCK`, explicit approval required by default).
8. `MISSED_COMMITMENT` — Identifies earlier scheduled blocks today whose end time has passed while the task remains incomplete.
9. `INCOMPLETE_PROJECT` — Flags active projects with remaining tasks whose deadline is within 7 days.
10. `WEEKLY_INSIGHT` — Summarizes 7-day productivity score, completion counts/time percentages, and focus minutes.
11. `STUDY_PLAN_SUGGESTION` — Prompts evening planning after 18:00 local time if tomorrow's `DailyReview` is not marked planned.
12. `RELEVANT_REMINDER` — Surfaces `PENDING_APPROVAL` / `CLARIFICATION_NEEDED` email commitments awaiting user review.

### 6.2 Deduplication, Quiet Hours, Feedback Learning & Controls
- **Zero-Duplicate Persistence:** Each recommendation uses a deterministic `dedupeKey` (`proactive:<userId>:<type>:<localDate>[:<entityId>]`) stored on `ProactiveRecommendation` so dismissed/applied alerts are never re-created in the same window.
- **Fact-Grounded Transparency:** Every recommendation persists a human-readable `explanation` ("Why this recommendation was generated") alongside structured `evidenceJson`, avoiding sensitive personal inferences or ungrounded predictions.
- **Feedback Learning & Real Usefulness Metrics:** Users rate recommendations with `HELPFUL`, `NOT_HELPFUL`, or `DISMISSED`. `ProactivePreference.typeFeedbackStats` records per-type counts and suppresses non-`CRITICAL` types once `notHelpful >= 2 && helpful === 0`. Usefulness (`helpfulRatePercentage`) is calculated strictly from real explicit user ratings, never fabricated AI accuracy scores.
- **Notification & Quiet-Hours Compliance:** The 10-minute `@Cron` job respects `NotificationPreference.overdueAlertsEnabled`, `notifyHighPriorityOnly`, and routes proactive notifications through `NotificationsService.createIdempotentNotification` so quiet hours queue alerts as `PENDING` instead of disturbing the user.
- **Hybrid Automation Guardrail:** Important schedule modifications always require explicit approval (`POST /api/v1/proactive/recommendations/:id/apply`). Only low-risk empty focus-slot booking (`autoBookFocusSlots`) can be explicitly opted into via `PATCH /api/v1/proactive/preferences`.

---

## 7. Voice-Enabled AI Interface (Phase 17)

`Voice` is an optional frontend + guardrailed API interface layered onto the existing `AiModule` (`POST /api/v1/ai/chat`, `POST /api/v1/ai/chat/stream`, `POST /api/v1/ai/proposals/:id/approve`), reusing all core task, schedule, planner, reminder, and notification services.

- **Modular Browser Integration (`frontend/src/lib/voice-service.ts`):**
  - Uses Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) and `window.speechSynthesis` (`SpeechSynthesisUtterance`) with selectable `speechLanguage` (`en-US`, `en-GB`, `si-LK`, `ta-IN`, `es-ES`, `fr-FR`, `de-DE`, `hi-IN`, `ja-JP`).
  - Checks `getVoiceCapabilities()` dynamically; when browser speech services are unavailable or microphone permission is denied, the Assistant continues operating seamlessly via text fallback.
  - **No Audio Recording Persistence:** `requestExplicitMicPermission()` requests microphone access strictly on explicit user gesture and immediately stops all media tracks; raw audio streams/recordings are never saved client-side or uploaded to the backend.
- **Safety, Uncertain Speech Protection & Authorization Parity:**
  - Frontend displays live recording indicators (`Listening`), explicit cancellation (`Cancel Recording`), and a **Verify Recognized Speech** review card before sending sensitive commands or low-confidence (`< 0.72`) speech.
  - Backend (`AiChatDto` + `AiService.chat`) accepts optional `inputMode` (`TEXT` | `VOICE`), `speechConfidence` (`0..1`), and `speechLanguage`. If `inputMode === 'VOICE'` and `speechConfidence < 0.70`, write/sensitive proposals are withheld automatically (`voiceSafetyBlocked: true`) until the user confirms via text. High-confidence voice commands for tasks, schedules, daily planning, or reminders still create `PENDING` `AiActionProposal` previews subject to explicit user approval and `userId` ownership checks.

---

## 8. Habit & Goal Intelligence (Phase 18)

Reuses existing `Habit`, `HabitLog`, `Goal`, `Milestone`, `Task`, `FocusSession`, and `ProactiveRecommendation` models (`backend/src/common/domain/habit-goal-intelligence.util.ts`, `analytics-logic.util.ts`, `HabitsService`, `GoalsService`):
- **Custom & Weekly Schedules:** `computeHabitStreaks` supports `DAILY`, `WEEKLY` (consecutive completed weeks), and `CUSTOM` (`daysOfWeek`, ensuring unscheduled days and `SKIPPED` rest days never break streaks).
- **Flexible Targets & Progress Charts:** `computeHabitMetricsAndSeries` generates 14/30-day progress chart series, partial value completion percentages (`todayValue / targetValue`), and non-shaming missed scheduled-date detection.
- **Editable & Rejectable AI Recommendations:** `GET /api/v1/habits/intelligence` and `GET /api/v1/goals/intelligence` produce realistic starter habits, supportive frequency/target adjustments (never shaming users), multi-milestone breakdowns, goal-linked task suggestions, timeline adjustments, and factual 7-day progress summaries. Users can modify fields or reject (`POST .../intelligence/reject`) any recommendation cleanly.
