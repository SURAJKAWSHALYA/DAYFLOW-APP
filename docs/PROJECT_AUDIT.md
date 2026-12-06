# DAYFLOW — Technical & Active Codebase Audit

**Repository:** `D:\PROJECTS\DAYFLOW-APP`  
**Audit Date:** 2026-12-06  
**Git Branch:** `dev` (latest commit `0577320` + Phase 1 security/integrity working-tree fixes)

---

## 1. Active vs. Diverged Codebases

| Directory | Status | Runtime / Build Evidence |
|---|---|---|
| `backend/` | **Active Canonical Backend** | Has `backend/node_modules`, `backend/.env`, `backend/dist/`, latest auth/security/concurrency fixes, `npx tsc --noEmit` exits `0`, `npm run build` exits `0`, `npx jest --no-cache` passes `3/3` suites (`30/30` tests). |
| `frontend/` | **Active Canonical Frontend** | Has `frontend/node_modules`, `frontend/.env.local`, `frontend/.next/`, latest auth/settings fixes, `npm run typecheck` exits `0`, `npm run build` exits `0` (`16/16` static routes). |
| `apps/api/` | **Stale / Broken Duplicate** | Depends on missing `@dayflow/shared` (`../../packages/shared/src/index.ts`), lacks Phase 1 & login/load fixes, `npx tsc --noEmit` fails (`MODULE_NOT_FOUND`). |
| `apps/web/` | **Stale / Broken Duplicate** | Missing `apps/web/node_modules`, missing `.env.local`, depends on missing `@dayflow/shared`, `npx tsc --noEmit` fails (`MODULE_NOT_FOUND`). |
| `packages/` | **Missing** | Referenced in root `package.json` (`workspaces: ["packages/*", "apps/*"]`), but directory does not exist on disk. |

> **Unused internal duplicate:** `backend/src/shared/src/` is an unused copy of `backend/src/shared/`; nothing imports it.

---

## 2. Actual Technology Stack & Versions

### Backend (`backend/package.json`)
- **Framework:** NestJS `^10.4.15` (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`), `@nestjs/config` `^3.3.0`, `@nestjs/schedule` `^4.1.2`, `@nestjs/throttler` `^6.2.1`, `@nestjs/swagger` `^7.4.2`
- **Auth & Security:** `@nestjs/jwt` `^10.2.0`, `@nestjs/passport` `^10.0.3`, `passport` `^0.7.0`, `passport-jwt` `^4.0.1`, `bcryptjs` `^2.4.3`, `helmet` `^8.0.0`
- **Validation & Dates:** `class-validator` `^0.14.1`, `class-transformer` `^0.5.1`, `date-fns` `^4.1.0`, `date-fns-tz` `^3.2.0`
- **Database & Push:** Prisma `^6.5.0`, `@prisma/client` `^6.5.0`, `web-push` `^3.6.7`
- **Testing:** Jest `^29.7.0`, `ts-jest` `^29.2.5`, `supertest` `^7.0.0` (installed, no integration specs yet), TypeScript `^5.7.2`

### Frontend (`frontend/package.json`)
- **Framework:** Next.js `^15.1.3` (`15.5.29` resolved), React `^19.0.0`, React DOM `^19.0.0`, TypeScript `^5.7.2`
- **Styling & UI:** Tailwind CSS `^3.4.17`, PostCSS `^8.4.49`, `lucide-react` `^0.468.0`, `recharts` `^2.15.0`
- **Note on `lucide-react` types:** `frontend/node_modules/lucide-react/dist/lucide-react.d.ts` is missing on disk; `frontend/src/types/lucide-react.d.ts` currently bridges typechecking.

### Database & Infrastructure
- **PostgreSQL:** Local `postgres.exe` running on `localhost:5432`, database `dayflow`, schema `public` (`docker-compose.yml` also defines `postgres:16-alpine`).
- **Migrations:** 1 migration (`backend/prisma/migrations/20261205052933_init_dayflow/migration.sql`). `prisma migrate status` confirms **Database schema is up to date!** (21 models, 17 Prisma enums).

---

## 3. Feature & Module Implementation Matrix

### A. Implemented and Working
- **Authentication (`backend/src/auth`, `frontend/src/lib/auth-context.tsx`, `frontend/src/app/login/page.tsx`):** Register (seeds preferences + default categories), Login (returns full user profile, SHA-256 refresh token hash, bcrypt cost 10), single-flight `/auth/refresh` token rotation, Logout, Forgot/Reset Password (with `devResetToken` gated behind `NODE_ENV=development` & `ENABLE_DEV_RESET_TOKEN=true`), strict JWT secret requirement, and auth route `@Throttle` limits.
- **Tasks Core (`backend/src/tasks`, `frontend/src/app/tasks/page.tsx`):** Create, list, filter, complete (with dependency blocking & atomic recurring next-occurrence generation), reopen, soft-delete (cascading to subtasks/reminders/schedules), and state-machine transition validation.
- **Schedules Conflict Detection (`backend/src/schedules`):** `Serializable` transactional overlap detection (`409 SCHEDULE_CONFLICT` unless `allowOverlap: true`) and task status revert on schedule deletion.
- **Daily Planning Engine (`backend/src/planning`, `frontend/src/app/planner/page.tsx`):** 5-stage workflow API (`GET /planning/today`, `POST /planning/unfinished`, `POST /planning/suggest` with 85% capacity cap & `MUST_DO > SHOULD_DO > COULD_DO` prioritization, `POST /planning/confirm` atomic transaction with conflict checks).
- **Dashboard (`backend/src/dashboard`, `frontend/src/app/dashboard/page.tsx`):** Real DB metrics (completion %, time completion %, pending/overdue counts, focus summary, habit check-in, goal progress).
- **Focus Backend (`backend/src/focus`):** Session start (concurrent active session blocked), atomic completion (duplicate completion blocked), `TimeLog` & `task.actualMinutes` rollup, `BREAK` exclusion.
- **Habits, Goals, Projects, Notes & Analytics Backend:** Idempotent daily habit check-in, goal/milestone progress calculation, project Kanban grouping, notes search/filtering, 2-query `AnalyticsService.getTrends`, Life Balance Wheel, Eisenhower Matrix, and JSON export (`GET /users/me/export`).
- **Settings Save (`frontend/src/app/settings/page.tsx`):** Profile/preferences (`PATCH /users/me`) and notification preferences (`PATCH /users/me/notifications`) split cleanly with validation and error/success feedback.

### B. Implemented but Broken or Incomplete
- **Calendar UI (`frontend/src/app/calendar/page.tsx`):**
  - Date navigation uses `new Date(\`\${anchorDate}T00:00:00\`).toISOString().slice(0, 10)`, shifting dates backward in non-UTC timezones (e.g., `Asia/Colombo` UTC+5:30).
  - Daily/Weekly/Monthly toggles only render a flat vertical list (no hour/week/month grids, no drag-and-drop, no edit modal).
- **Focus Room UI (`frontend/src/app/focus/page.tsx`):**
  - Ignores `activeSession` returned by `GET /focus/sessions` (reloading loses active timer state).
  - Uses `setInterval` decrement instead of timestamp delta (drifts in backgrounded tabs), has no completion chime/notification, and no auto-transition to `BREAK`.
- **9 PM Notification Cron (`backend/src/notifications/notifications.service.ts`):**
  - Uses exact `localTime === prefs.planningTime` (`HH:mm`) match, which can miss the 9 PM alert if a minute tick is delayed/restarted.
  - Quiet-hours notifications are saved as `PENDING` + `SKIPPED` with no deferred delivery job after quiet hours end.
- **Habits Streak & Consistency Math (`backend/src/habits/habits.service.ts`, `analytics-logic.util.ts`):**
  - `WEEKLY` and `CUSTOM` (`daysOfWeek`) frequencies are ignored; streaks and consistency hardcode daily `/ 30` math.
- **Frontend Error, Loading & Accessibility States (All pages except `/settings` and partial `/dashboard`/`/tasks`):**
  - `calendar`, `planner`, `focus`, `habits`, `goals`, `projects`, `analytics`, `notes`, and `AppShell` Quick Add lack `try/catch` error banners, loading skeletons, and empty states.
  - Missing `htmlFor`/`id` label associations, missing `aria-label` on icon buttons, non-accessible modals, clickable `<div>` cards (`projects/page.tsx`), and hardcoded dark-mode FOUC (`layout.tsx` `className="dark"`).
- **Theme Toggle Persistence (`frontend/src/components/AppShell.tsx`):** Header theme toggle updates `localStorage` only and never persists via `PATCH /users/me`, reverting on reload.

### C. UI Only (Non-Functional / Stubbed UX)
- **Header Search Bar (`frontend/src/components/AppShell.tsx`):** Renders `<Link href="/tasks">` instead of an actual search input/command palette.
- **Notification Bell (`frontend/src/components/AppShell.tsx`):** Links to `/settings#notifications` instead of opening a Notifications Drawer/center.

### D. Backend Only (Implemented APIs Missing Frontend UI)
- `Categories` full CRUD (`GET/POST/PATCH/DELETE /categories`)
- `PATCH /tasks/:id` (edit task), `POST /tasks/:id/postpone`, subtasks/dependencies/reminders management
- `PATCH /schedules/:id` (reschedule/confirm block)
- `PATCH /users/me/password` (change password) & `DELETE /users/me` (delete account)
- `PATCH /notifications/:id/read` & `PATCH /notifications/:id/dismiss`
- `POST /focus/time-logs` (manual time log)
- `GET /planning/reviews` (past daily reviews), `RESCHEDULE_DATE` & `SPLIT` actions in Stage 2
- `GET /habits/:id/history`, `PATCH /habits/:id` (edit), `GET /habits?includeArchived=true`
- `PATCH /goals/:id` (edit/archive), `PATCH /projects/:id`, `POST /projects/:id/milestones`, `PATCH /notes/:id`
- `Analytics`: `summary.categoryBreakdown` & `trends.focusMinutes` returned by API but not rendered

### E. Placeholder / Schema-Only Features
- `Attachment` model (`schema.prisma:555-573`): no NestJS module, service, or endpoints.
- `User.authUserId` (`schema.prisma:124`): never populated or read.
- `TaskReminder.snoozedUntil` (`schema.prisma:297`): filtered in cron, but no endpoints write to it.
- `NotificationType` values (`OVERDUE_ALERT`, `WEEKLY_REVIEW`, `HABIT_REMINDER`, `DEADLINE_ALERT`, `FOCUS_SESSION`) and corresponding `NotificationPreference` booleans: never generated by cron.

### F. Completely Missing
- **Start / Snooze / Skip** reminder action endpoints & global 9 PM planning modal.
- **Data Restore / Backup Import** (`POST /users/me/restore`) & CSV/PDF report exports.
- **Centralized AI System, Hybrid Automation Policy & Approval Queue** (no AI module, tool-calling layer, `pgvector` embeddings, or `AiInteractionLog`).
- **External OAuth Integrations** (Gmail / Outlook / Google Calendar).
- **Integration & E2E Tests** (0 Supertest API specs, 0 Playwright/RTL tests) & **Empty `README.md`**.

---

## 4. Environment, Build & Test Status

- **Missing Env Hygiene:** `frontend/.env.local` currently contains backend secrets (`DATABASE_URL`, `JWT_*`) alongside `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_NAME`; `apps/web/.env.local` is missing.
- **Root Workspace Scripts (`package.json`):** Broken because `workspaces` and all 6 scripts point to `apps/*` and missing `packages/shared`.
- **Actual Observed Checks (Canonical `backend/` & `frontend/`):**
  - `cd backend; npx jest --no-cache`: **3 passed, 3 total suites (`30/30` tests passed)**.
  - `cd backend; npx tsc --noEmit`: **Passed (exit 0)**.
  - `cd backend; npm run build`: **Passed (exit 0)**.
  - `cd frontend; npm run typecheck`: **Passed (exit 0)**.
  - `cd frontend; npm run build`: **Passed (exit 0, 16/16 static pages)**.

---

## 5. Remaining Security & Database Risks

| Severity | Risk | Location |
|---|---|---|
| **Medium** | JWTs stored in `localStorage` (XSS exposure); `logout` does not invalidate active 15m access tokens | `frontend/src/lib/api.ts`, `backend/src/auth/` |
| **Medium** | Missing composite indexes on `tasks`, `task_reminders`, `focus_sessions`, `milestones`, `attachments` | `backend/prisma/schema.prisma` |
| **Medium** | `frontend/.env.local` holds backend env vars; root `package.json` points to broken `apps/*` | `frontend/.env.local`, `package.json` |
| **Low** | Missing PWA 192×192 and 512×512 PNG icons; `sw.js` not registered globally | `frontend/public/manifest.json`, `sw.js` |

---

## 6. Prioritized Changes Required Before Production Development

1. **Workspace Consolidation:** Point root `package.json` to `backend/` and `frontend/`, retire stale `apps/api` and `apps/web`, remove unused `backend/src/shared/src/`, and clean `frontend/.env.local`.
2. **Global Reliability & Observability:** Add centralized NestJS `HttpExceptionFilter`, structured request logging, and non-destructive Prisma composite index migration (with user approval).
3. **Complete Core Flows (DoD):** Build Notifications Drawer + Start/Snooze/Skip reminder endpoints + 9 PM modal; fix Calendar timezone navigation & add visual grids; fix Focus `activeSession` recovery & timer drift; add Task edit/subtask/dependency UI, Categories CRUD, Change Password, Delete Account, and `POST /users/me/restore`.
4. **Resilient Frontend UX & Accessibility:** Shared `<LoadingState>`, `<ErrorBanner>`, `<EmptyState>`, `<ConfirmDialog>`, `try/catch` everywhere, theme DB persistence, and WCAG label/dialog/keyboard fixes.
5. **Automated Test Suite:** Add Supertest API integration tests (Auth, IDOR isolation, Planning, Schedules, Tasks) and Playwright E2E tests before introducing AI & OAuth modules.
