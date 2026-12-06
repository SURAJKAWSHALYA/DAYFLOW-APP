# DAYFLOW — System Architecture

**Last Updated:** 2026-12-06  
**Canonical Repository:** `D:\PROJECTS\DAYFLOW-APP`

---

## 1. High-Level Architecture

DAYFLOW uses a **modular three-tier client–API–database architecture**:

```text
┌──────────────────────────────────────────────────────────────────────┐
│  Frontend: Next.js 15 App Router (React 19 + TypeScript + Tailwind) │
│  Canonical Directory: frontend/                                      │
│  • AuthProvider + ThemeProvider + single-flight apiFetch()           │
│  • 13 App Router pages + AppShell + Recharts + Web Push SW           │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ HTTPS / REST JSON (/api/v1)
                                   │ JWT Bearer Auth
┌──────────────────────────────────▼───────────────────────────────────┐
│  Backend API: NestJS 10 (Node.js + TypeScript + class-validator)     │
│  Canonical Directory: backend/                                       │
│  • Global ValidationPipe (whitelist, forbidNonWhitelisted)           │
│  • Global ThrottlerGuard + Helmet + CORS + @Cron Scheduler           │
│  • 14 Domain Modules + Pure Domain Utilities (common/domain/)        │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ Prisma ORM 6.5
┌──────────────────────────────────▼───────────────────────────────────┐
│  Database: PostgreSQL (localhost:5432/dayflow, schema: public)       │
│  • 21 Prisma Models, 17 Enums, UTC TIMESTAMPTZ + Local DATE storage  │
└──────────────────────────────────────────────────────────────────────┘
```

> **Legacy State Note:** `apps/api/` and `apps/web/` are unmaintained monorepo remnants referencing a deleted `packages/shared` directory. All active runtime, build, and test workflows live in `backend/` and `frontend/`.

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
| `notifications` | Idempotent `dedupeKey` notifications, minute-by-minute `@Cron`, Web Push (VAPID) | `GET /notifications`, `GET /notifications/vapid-public-key`, `POST /notifications/push-subscribe`, `PATCH /notifications/:id/{read,dismiss}` |

### Pure Domain Layer (`backend/src/common/domain/` & Filters/Interceptors)
Framework-agnostic, unit-tested business logic and cross-cutting HTTP layers:
- `timezone.util.ts`: IANA timezone formatting (`toLocalDateString`, `toLocalTimeString`), DST-safe 2-pass `localDateTimeToUtc` & `getLocalDayBoundsUtc` (handles 23h/25h DST days), `isWithinQuietHours`, `isWithinScheduleWindow`.
- `task-logic.util.ts`: `isValidTaskTransition`, `isTaskOverdue`, `computeNextOccurrenceDate` (including `MONTHLY` month-end clamping; `TasksService.complete` preserves local time-of-day across DST).
- `scheduling-logic.util.ts`: `doIntervalsOverlap`, `findConflictingBlocks`, `generateRealisticSchedule` (85% capacity cap, 10-min break buffers).
- `analytics-logic.util.ts`: `computeCompletionMetrics`, `computeHabitStreaks`, `computeWeeklyProductivityScore`.
- `common/filters/all-exceptions.filter.ts` & `common/interceptors/logging.interceptor.ts`: Sanitized error mapping (`P2002`/`P2025`/`P2003`) and structured HTTP request logging.

---

## 3. Frontend Architecture (`frontend/src/`)

- **App Router Pages (`src/app/`):** `/`, `/login`, `/dashboard`, `/tasks`, `/calendar`, `/planner`, `/focus`, `/habits`, `/goals`, `/projects`, `/analytics`, `/notes`, `/settings`.
- **State, Date & Networking (`src/lib/`):**
  - `api.ts`: Centralized `apiFetch` with Bearer token injection and single-flight `refreshPromise` deduplication on HTTP `401`.
  - `auth-context.tsx`: `AuthProvider` with `localStorage` user profile hydration (`dayflow_user`), offline/5xx resilience, and browser-detected default timezone.
  - `theme-context.tsx`: `ThemeProvider` supporting `DARK`, `LIGHT`, and `SYSTEM` CSS variable palettes (`globals.css`), persisted to `PATCH /users/me`.
  - `date-utils.ts`: Browser IANA timezone detection (`detectBrowserTimeZone`), pure `YYYY-MM-DD` calendar math, 2-pass DST-safe `localDateTimeToUtcIso`, and `12H`/`24H` + `weekStartsOn` formatting.
- **Layout (`src/components/AppShell.tsx`):** Responsive desktop sidebar + mobile drawer + mobile bottom navigation + Quick Add modal.

---

## 4. Target Expansion Architecture (AI & Integrations)

Future commercial capabilities will extend—never replace—this architecture:
- **Centralized AI Module (`AiModule`):** Single authenticated orchestrator using structured tool/function calling over existing NestJS services (`TasksService`, `SchedulesService`, `PlanningService`, `AnalyticsService`, etc.) with strict `userId` scoping.
- **Hybrid Automation & Approval Queue:** Low-risk actions (categorization, draft tasks, summaries, conflict alerts) auto-run when opted in; high-risk/irreversible actions (sending emails, deleting/modifying key events, external actions) enter an `AiActionProposal` approval queue.
- **OAuth Integrations (`IntegrationsModule`):** Encrypted OAuth 2.0 token storage for Gmail/Outlook and Google Calendar, treating all external email/document content as untrusted input with prompt-injection isolation.
