# DAYFLOW — Phased Implementation Plan

**Canonical Repository:** `D:\PROJECTS\DAYFLOW-APP`  
**Strategy:** Incremental upgrades on `backend/` + `frontend/` + PostgreSQL/Prisma, preserving all existing features and user data.

---

## Phase 1 — Critical Security, Data Integrity & Core Bug Fixes *(Completed — Pending Commit)*
- Fixed cross-user IDORs (`TasksService.update`, `ProjectsService`, `NotesService`, `NotificationsService.registerPushSubscription`).
- Fixed `ListTasksQueryDto` boolean query parsing (`"false"` → `false`), added `@IsIanaTimeZone()` validation, gated `devResetToken`, removed insecure JWT fallback secrets, added auth `@Throttle`, production Swagger guard, and safe CORS parsing.
- Fixed Settings Save bug (`frontend/src/app/settings/page.tsx`) by splitting `PATCH /users/me` and `PATCH /users/me/notifications` with validation and error handling.
- Added `Serializable` schedule transactions, Focus concurrent-session & duplicate-completion guards, Planning conflict checks, timezone-aware recurring `occurrenceDate`, `softDelete` cascade, 2-query `AnalyticsService.getTrends`, and resilient notification cron handling.
- Fixed `services.spec.ts` `$transaction` mocks and added `phase1-security-integrity.spec.ts` (`30/30` Jest tests passing; backend & frontend typechecks and builds passing).

---

## Phase 2 — Workspace Consolidation, Platform Standards & Core UX Reliability *(Next)*
**Goal:** Establish a single clean codebase, production error/logging standards, and fix broken/incomplete core user flows.

1. **Repository & Docs Consolidation:**
   - Update root `package.json` workspaces/scripts to target `backend/` and `frontend/`.
   - Retire stale `apps/api`, `apps/web`, and unused `backend/src/shared/src/`.
   - Clean `frontend/.env.local` (frontend-only `NEXT_PUBLIC_*` vars) and populate `README.md` + remaining `docs/` (`DATABASE_DESIGN.md`, `API_DOCUMENTATION.md`, `SECURITY.md`, `TESTING.md`, `DEPLOYMENT.md`, `CHANGELOG.md`).
2. **Backend Platform Standards & DB Indexes:**
   - Add global `HttpExceptionFilter` + structured request/error logging.
   - Prepare non-destructive Prisma index migration (for review) on `tasks`, `task_reminders`, `focus_sessions`, `milestones`, and `attachments`.
3. **Core UX & Feature Fixes:**
   - **Notifications & 9 PM Routine:** Build Notifications Drawer (`markRead`/`dismiss`), add reminder Start/Snooze/Skip endpoints + global 9 PM prompt modal, catch-up window in cron, and quiet-hours deferred delivery.
   - **Calendar:** Fix timezone date-shift bug, build visual Day/Week/Month grids, and wire `PATCH /schedules/:id` editing.
   - **Focus Room:** Recover `activeSession` on reload, use timestamp-based countdown (no drift), add completion chime & break auto-transition.
   - **Shared UI Resilience:** Add `<LoadingState>`, `<ErrorBanner>`, `<EmptyState>`, `<ConfirmDialog>`, `try/catch` across all pages, theme DB persistence, and WCAG label/dialog fixes.
4. **Integration Testing:** Add Supertest API integration specs for Auth, IDOR isolation, Tasks, Schedules, Planning, and Settings.

---

## Phase 3 — Feature Completeness & Commercial Polish
**Goal:** Close all remaining gaps between documented features and the UI/backend.

- **Tasks & Categories:** Task Edit/Postpone drawer, Subtasks, Dependencies, RecurringRule management UI, Categories CRUD in Settings, search debouncing, and pagination controls.
- **Habits, Goals, Projects & Notes:** `WEEKLY`/`CUSTOM` `daysOfWeek` streak math, habit edit & history calendar, Goal/Milestone/Project/Note edit flows, `Note.goalId` migration, `categoryBreakdown` & `focusMinutes` charts with dark-mode Recharts theming.
- **Account & Backup:** Change Password (`PATCH /users/me/password`), Delete Account (`DELETE /users/me`), `POST /users/me/restore` JSON import, and CSV report export.
- **PWA & E2E:** Add 192×192 / 512×512 PNG PWA icons, global `sw.js` registration, and Playwright E2E suite.

---

## Phase 4 — AI Readiness & Centralized DAYFLOW AI System
**Goal:** Build one centralized, tool-calling AI assistant with strict user isolation and prompt-injection defense.

- **Schema & Context:** Add cognitive/energy metadata (`energyRequired`, `focusDepth`, `deferralCount`), `TaskSchedule` (`isFixed`, `source`, `actualStartAt`/`actualEndAt`), `AiInteractionLog`, and read-only `/ai/context` snapshot endpoint.
- **Centralized `AiModule`:** Natural-language task creation, AI daily planning proposals, intelligent prioritization, personalized productivity insights, and AI weekly reviews—all routed through validated schemas and authenticated backend services.
- **Documentation:** Maintain `docs/AI_SYSTEM.md`.

---

## Phase 5 — Hybrid Automation & External Integrations
**Goal:** Connect external email & calendars safely under the Hybrid Automation Policy.

- **OAuth 2.0 Integrations (`IntegrationsModule`):** Encrypted credential storage for Gmail / Outlook and Google Calendar two-way sync.
- **Hybrid Automation Engine:**
  - *Low-risk (auto-executable when opted in):* Email categorization, draft task extraction, daily summaries, conflict detection, revised schedule suggestions.
  - *Approval-required:* Sending emails, deleting/modifying key events, sharing data, uncertain dates/recipients—managed via an `AiActionProposal` review queue (Approve / Reject / History / Revoke).
- **Documentation:** Maintain `docs/AUTOMATION_POLICY.md` and `docs/SECURITY.md`.
