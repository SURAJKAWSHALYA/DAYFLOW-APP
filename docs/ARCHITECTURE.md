# DAYFLOW — System Architecture

**Last Updated:** 2026-12-15  
**Canonical Repository:** `D:\PROJECTS\DAYFLOW-APP`

---

## 1. High-Level Architecture

DAYFLOW uses a **modular three-tier client–API–database architecture**:

```text
┌──────────────────────────────────────────────────────────────────────┐
│  Frontend: Next.js 15 App Router (React 19 + TypeScript + Tailwind) │
│  Canonical Directory: frontend/                                      │
│  • AuthProvider + ThemeProvider + single-flight apiFetch()           │
│  • 16 App Router pages + AppShell + Recharts + Web Push SW           │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ HTTPS / REST JSON (/api/v1)
                                   │ JWT Bearer Auth
┌──────────────────────────────────▼───────────────────────────────────┐
│  Backend API: NestJS 10 (Node.js + TypeScript + class-validator)     │
│  Canonical Directory: backend/                                       │
│  • Global ValidationPipe (whitelist, forbidNonWhitelisted)           │
│  • Global ThrottlerGuard + Helmet + CORS + @Cron Scheduler           │
│  • 21 Feature Modules + Pure Domain Utilities (common/domain/)       │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ Prisma ORM 6.5
┌──────────────────────────────────▼───────────────────────────────────┐
│  Database: PostgreSQL (localhost:5432/dayflow, schema: public)       │
│  • Prisma Schema & Migrations (`backend/prisma/`)                    │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 2. Backend Module Architecture (`backend/src/`)

| Module | Responsibility | Key Endpoints (`/api/v1/...`) |
|---|---|---|
| `auth` | Registration, login, SHA-256 rotating refresh tokens, logout, password reset | `POST /auth/{register,login,refresh,logout,forgot-password,reset-password}` |
| `users` | Profile, preferences, notification settings, password change, JSON export, account deletion | `GET/PATCH/DELETE /users/me`, `PATCH /users/me/{notifications,password}`, `GET /users/me/export` |
| `categories` | User-scoped task categories (`SetNull` on delete) | `GET/POST /categories`, `PATCH/DELETE /categories/:id` |
| `tasks` | Task CRUD, state machine, subtasks, dependencies, recurring rules, soft delete | `GET/POST /tasks`, `GET/PATCH/DELETE /tasks/:id`, `POST /tasks/:id/{complete,reopen,postpone}` |
| `schedules` | Time-block scheduling with `Serializable` overlap detection | `GET/POST /schedules`, `PATCH/DELETE /schedules/:id` |
| `planning` | 5-stage 9 PM planning workflow, unfinished handling, 85%-cap schedule suggestion, atomic confirm | `GET /planning/{today,reviews}`, `POST /planning/{unfinished,suggest,confirm}` |
| `dashboard` | Real-time aggregated daily productivity overview | `GET /dashboard` |
| `focus` | Pomodoro/deep-work/break sessions, concurrent-session guard, `TimeLog` rollup | `GET /focus/sessions`, `POST /focus/sessions/{start,:id/complete,:id/interrupt}`, `POST /focus/time-logs` |
| `habits` | Habit definitions, idempotent daily check-in, streak & consistency metrics | `GET/POST /habits`, `PATCH /habits/:id`, `POST /habits/:id/check-in`, `GET /habits/:id/history` |
| `goals` | Goals & milestones with automatic progress computation | `GET/POST /goals`, `PATCH/DELETE /goals/:id`, `POST /goals/:id/milestones`, `PATCH /milestones/:id` |
| `projects` | Projects, milestones, and Kanban task grouping | `GET/POST /projects`, `GET/PATCH/DELETE /projects/:id`, `POST /projects/:id/milestones` |
| `analytics` | Period summaries, 2-query multi-day trends, Life Balance Wheel, Eisenhower Matrix | `GET /analytics/{summary,trends,life-balance}` |
| `notes` | Quick, journal, academic, and project notes with tag/text search | `GET/POST /notes`, `PATCH/DELETE /notes/:id` |
| `notifications` | Idempotent `dedupeKey` notifications, minute-by-minute `@Cron`, Web Push (VAPID), snooze | `GET /notifications`, `POST /notifications/:id/snooze`, `PATCH /notifications/:id/{read,dismiss}` |
| `demo` | Isolated development-only demo workspace (`demo@dayflow.local`, production-guarded) | `GET /demo/{status,me-status}`, `POST /demo/{login,seed,reset,regenerate}` |
| `ai` | Centralized AI Assistant (`AiService`, `AiProviderService`, typed `AiToolsService`, SSE streaming, approval queue) | `GET/POST/DELETE /ai/conversations`, `POST /ai/chat{/stream}`, `POST /ai/proposals/:id/{approve,reject}` |
| `integrations` | Extensible OAuth 2.0 + PKCE Integration Center (Gmail, Google Calendar, Outlook, M365 Calendar) | `GET /integrations`, `POST /integrations/:provider/{authorize,callback,refresh,health,sync,recover,revoke}`, `PATCH /integrations/:provider/{settings,permissions}`, `DELETE /integrations/:provider` |
| `email-intelligence` | Incremental email sync, categorization, 12-step commitment/event extraction & approval triage | `GET/POST /email-intelligence/*`, `POST /email-intelligence/webhooks/{gmail,outlook}` |
| `calendar-sync` | Two-way Google Calendar & Microsoft Outlook external event sync, conflicts & webhooks | `GET/POST/PATCH/DELETE /calendar-sync/*`, `POST /calendar-sync/webhooks/{google,microsoft}` |
| `proactive` | 12-signal proactive briefing engine, feedback learning, quiet-hours delivery & approval-gated slot booking | `GET /proactive/briefing`, `POST /proactive/recommendations/:id/{feedback,apply}`, `PATCH /proactive/preferences` |
| `personas` | Configurable multi-persona productivity modes (`GENERAL`, `STUDENT`, `EMPLOYEE`, `FREELANCER`, `ENTREPRENEUR`), workflow separation & student attendance | `GET /personas/{config,overview}`, `PATCH /personas/mode`, `GET/POST/DELETE /personas/attendance` |

### Pure Domain Layer (`backend/src/common/domain/` & Filters/Interceptors)
Framework-agnostic, unit-tested business logic and cross-cutting HTTP layers:
- `timezone.util.ts`: IANA timezone formatting (`toLocalDateString`, `toLocalTimeString`), DST-safe 2-pass `localDateTimeToUtc` & `getLocalDayBoundsUtc` (handles 23h/25h DST days), `isWithinQuietHours`, `isWithinScheduleWindow`.
- `task-logic.util.ts`: `isValidTaskTransition`, `isTaskOverdue`, `computeNextOccurrenceDate` (including `MONTHLY` month-end clamping; `TasksService.complete` preserves local time-of-day across DST).
- `scheduling-logic.util.ts`: `doIntervalsOverlap`, `findConflictingBlocks`, `generateRealisticSchedule` (85% capacity cap, 10-min break buffers).
- `analytics-logic.util.ts`: `computeCompletionMetrics`, `computeHabitStreaks`, `computeWeeklyProductivityScore`.
- `common/filters/all-exceptions.filter.ts` & `common/interceptors/logging.interceptor.ts`: Sanitized error mapping (`P2002`/`P2025`/`P2003`) and structured HTTP request logging.

---

## 3. Frontend Architecture (`frontend/src/`)

- **App Router Pages (`src/app/`):** `/`, `/login`, `/dashboard`, `/assistant`, `/tasks`, `/calendar`, `/planner`, `/focus`, `/habits`, `/goals`, `/projects`, `/analytics`, `/notes`, `/integrations`, `/email-intelligence`, `/settings`.
- **State, Date & Networking (`src/lib/`):**
  - `api.ts`: Centralized `apiFetch` with Bearer token injection and single-flight `refreshPromise` deduplication on HTTP `401`.
  - `auth-context.tsx`: `AuthProvider` with `localStorage` user profile hydration (`dayflow_user`), offline/5xx resilience, and browser-detected default timezone.
  - `theme-context.tsx`: `ThemeProvider` supporting `DARK`, `LIGHT`, and `SYSTEM` CSS variable palettes (`globals.css`), persisted to `PATCH /users/me`.
  - `date-utils.ts`: Browser IANA timezone detection (`detectBrowserTimeZone`), pure `YYYY-MM-DD` calendar math, 2-pass DST-safe `localDateTimeToUtcIso`, and `12H`/`24H` + `weekStartsOn` formatting.
- **Layout (`src/components/AppShell.tsx`):** Responsive desktop sidebar + mobile drawer + mobile bottom navigation + Quick Add modal.

---

## 4. Phase 10–11 & Extensible Roadmap Architecture

- **Centralized AI Module (`backend/src/ai/`):** Implemented in Phase 10 with persistent `AiConversation`, `AiMessage`, `AiActionProposal`, and `AiToolExecutionLog` models. Uses `AiProviderService` (Gemini, OpenAI-compatible, or local deterministic fallback) and `AiToolsService` delegating strictly to existing NestJS services with explicit preview/approval before write actions execute.
- **Smart Integration Center (`backend/src/integrations/`):** Implemented in Phase 11 with extensible `IntegrationProviderAdapter` adapters (`GmailProviderAdapter`, `GoogleCalendarProviderAdapter`, `MicrosoftOutlookProviderAdapter`, `MicrosoftCalendarProviderAdapter`) and planned adapter slots for IMAP/SMTP, CalDAV, Cloud Documents, and Communication Services. Persists connections in `IntegrationConnection`, short-lived PKCE/CSRF state in `IntegrationOAuthState`, and execution history in `IntegrationSyncLog` with AES-256-GCM credential encryption at rest (`backend/src/common/crypto/token-crypto.util.ts`).
- **Multi-Persona Productivity Modes (`backend/src/personas/`):** Implemented in Phase 16 on top of core `Task`, `TaskSchedule`, `Project`, `Goal`, `Milestone`, `Habit`, `FocusSession`, `TimeLog`, `Note`, and `AttendanceRecord` entities (`WorkflowSpace`: `PERSONAL` vs `PROFESSIONAL`; default `GENERAL` persona so student mode is opt-in; combined personal + work/academic workflows supported across Dashboard, Tasks, Projects, Settings, Notifications, and AI).
- **Smart Integration Center (`backend/src/integrations/`):** Implemented in Phase 11 with extensible `IntegrationProviderAdapter` adapters (`GmailProviderAdapter`, `GoogleCalendarProviderAdapter`, `MicrosoftOutlookProviderAdapter`, `MicrosoftCalendarProviderAdapter`) and planned adapter slots for IMAP/SMTP, CalDAV, Cloud Documents, and Communication Services. Persists connections in `IntegrationConnection`, short-lived PKCE/CSRF state in `IntegrationOAuthState`, and execution history in `IntegrationSyncLog` with AES-256-GCM credential encryption at rest (`backend/src/common/crypto/token-crypto.util.ts`).
