# DAYFLOW – Project Implementation Plan

**Tagline:** Your Life. Your Time. Your Progress.  
**Version:** 1.0  
**Default Timezone:** `Asia/Colombo`  
**Status:** Phase 0 – Planning Complete, Ready for Phase 1

---

## 1. Executive Summary

DAYFLOW is a comprehensive Personal Life Management & Productivity System designed to unify daily task execution, realistic time-block scheduling, a 9:00 PM daily planning routine, focus/Pomodoro tracking, habit building, goal & milestone tracking, project management, notes/journaling, and evidence-based productivity analytics.

---

## 2. Workspace Inspection & Baseline Findings

### Existing Workspace State
- **Documentation found:**
  - `DAYFLOW.pdf` (30-page SRS & Technical Design Document v1.0)
  - `DAYFLOW - Project Documentation v1.0.pdf`
- **Source code found:** None (greenfield repository).
- **Environment capabilities:**
  - Node.js `v24.14.0`, npm `11.9.0`, Git `2.53.0`, Python `3.14.2`.
  - Docker and local `psql` are not installed on PATH; therefore, automated database/integration tests will use an embedded PostgreSQL engine (`@electric-sql/pglite`) or Prisma against a configured `DATABASE_URL` in `.env`.

### Resolved Contradictions & Architectural Decisions
| Topic | SRS (`DAYFLOW.pdf`) | Master Instructions | Resolution |
|---|---|---|---|
| **Multi-user support** | Single-user initially, multi-user out of scope | Multi-user accounts required with strict data isolation | Implement full multi-user registration/login/reset and strict `user_id` ownership isolation from Phase 2, matching both the Master Instructions and the SRS DB schema (`user_id` FK on all tables). |
| **Task statuses** | `Backlog`, `Scheduled`, `In Progress`, `Completed`, `Cancelled`, `Deferred` | At minimum: `Pending`, `In Progress`, `Completed`, `Cancelled`; `Overdue` derived | Support `PENDING`, `SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `DEFERRED`. `OVERDUE` is strictly derived at query/UI time (`due_at < now()` and status not `COMPLETED`/`CANCELLED`). |
| **Authentication** | Supabase Auth | Supabase Auth or well-justified solution | Implement self-contained JWT (access + refresh tokens) + Argon2/bcrypt password hashing in NestJS backed by PostgreSQL `users`, with optional `auth_user_id` column for future Supabase Auth integration. Works 100% locally and in production without external vendor lock-in. |
| **Monorepo structure** | Web (Next.js) + Backend (NestJS) + Future Android (Expo) | Maintainable monorepo if appropriate | Use npm workspaces monorepo: `apps/web` (Next.js 15 + React + TypeScript + Tailwind CSS), `apps/api` (NestJS + Prisma + TypeScript), `packages/shared` (shared TypeScript types, Zod/validation contracts, date/analytics constants). |

---

## 3. Phased Implementation Roadmap

### Phase 0 – Workspace Inspection and Planning (Current)
- [x] Inspect workspace and read `DAYFLOW.pdf` (all 30 pages).
- [x] Verify local toolchain (Node 24, npm 11, Git).
- [x] Create `PROJECT_PLAN.md`, `SYSTEM_ARCHITECTURE.md`, `SYSTEM_LOGIC.md`, `DATABASE_DESIGN.md`, `API_SPECIFICATION.md`, `TESTING_PLAN.md`, `DEVELOPMENT_PROGRESS.md`.

### Phase 1 – System Logic and Database Foundation
- Initialize npm workspaces monorepo (`apps/api`, `apps/web`, `packages/shared`).
- Finalize Prisma schema (`apps/api/prisma/schema.prisma`) covering all entities, constraints, indexes, and cascade rules.
- Generate initial Prisma migration and validate schema integrity.
- Implement core domain utilities (timezone conversion, task state machine, scheduling conflict detector, analytics formulas).

### Phase 2 – Project Foundation and Authentication
- Configure NestJS backend with global validation pipes, exception filters, rate limiting, CORS, and Swagger/OpenAPI docs.
- Implement Auth module: register, login, logout, refresh token, password reset, profile, preferences, default category seeding (`Academic`, `Career Development`, `Projects`, `Personal`, `Health & Fitness`, `Finance`, `Other`).
- Configure Next.js frontend with Tailwind CSS, Dark/Light/System theme system (matching exact SRS color palettes), responsive sidebar/mobile navigation, and Auth pages.

### Phase 3 – Core Task Management
- Task CRUD, subtasks, priorities (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`), statuses, categories CRUD, deadlines, estimated/actual minutes, recurring rules, task dependencies, and attachments metadata.
- Backend unit & integration tests for task lifecycle, ownership isolation, and recurring task generation.

### Phase 4 – Dashboard and Calendar
- Real-data Dashboard: today's date & greeting, daily completion %, time completion %, completed/pending/overdue counts, upcoming deadlines, next scheduled task, available time, current streak, weekly productivity score, goal progress, focus summary, habit progress.
- Calendar module: Daily, Weekly, Monthly views in user's timezone (`Asia/Colombo` default), time-block creation, drag-and-drop rescheduling, deadline visualization, conflict detection warnings.

### Phase 5 – Daily Planning and Notifications
- 5-stage Daily Planning workflow (9:00 PM `Asia/Colombo` trigger): Review Today → Review Unfinished Tasks (carry forward / reschedule / split / backlog) → Plan Tomorrow (Must/Should/Could Do) → Schedule Tasks (conflict-free realistic suggestions with break buffers) → Confirm Plan (explicit user approval).
- Notification & Reminder engine: idempotent scheduled jobs, quiet hours, Web Push (VAPID) + in-app notification center, snooze/dismiss.

### Phase 6 – Productivity Features
- Focus Room: Pomodoro (25/5), Deep Work (50/10), Custom timers, task/project linking, distraction logging, time logs, daily focus target.
- Habit Tracking: daily/weekly/custom frequencies, check-in, timezone-aware streak calculation, consistency rate, habit calendar.
- Goals & Milestones: short/medium/long-term goals, milestones, linked tasks/projects, progress calculation.
- Project Management: project CRUD, milestones, Kanban board, project calendar, project notes.

### Phase 7 – Analytics and Personal Insights
- Daily, weekly, monthly analytics with Recharts: Task Completion Rate vs Time Completion Rate, planned vs actual duration, category breakdown, focus hours, overdue stats, habit consistency, productive days, trends.
- Life Balance features: Life Balance Wheel, Eisenhower Matrix, Deadline Heatmap, Energy/Time Audit.

### Phase 8 – Notes, Backup and Final Features
- Notes & Daily Journal with search, tags/note types, and task/project linking.
- Data Export (JSON/CSV) & Backup/Restore, Account deletion.
- Settings page (Theme, Timezone, Notifications, Focus targets, Account).

### Phase 9 – Testing and Stabilization
- Execute full backend unit, integration, and API test suites (covering all edge cases in `TESTING_PLAN.md` and SRS TC-01 through TC-12).
- Verify frontend build, typecheck, and responsive UI across desktop and mobile viewports.

### Phase 10 – PWA and Deployment Preparation
- Configure PWA manifest, service worker, and offline-friendly read/queue behavior.
- Create `README.md`, `.env.example`, Docker Compose for local PostgreSQL, and deployment guides.

### Phase 11 – Android Preparation
- Document shared API contracts and Expo Notifications integration plan for the future React Native / Expo Android app.

---

## 4. Technical Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **No local PostgreSQL/Docker binary** | Cannot run live `psql` locally without external DB | Use `provider = "postgresql"` in Prisma, provide `docker-compose.yml` + `.env.example` for Postgres, and use `@electric-sql/pglite` in integration tests so SQL/Prisma queries are verified against real Postgres semantics. |
| **Timezone drift & DST/midnight bugs** | Incorrect streaks, daily planning dates, or overdue flags | Store all timestamps in UTC (`TIMESTAMPTZ`), store calendar dates as `DATE` (or user-timezone `YYYY-MM-DD`), and centralize all date-boundary calculations in a backend `TimezoneService` using `Intl.DateTimeFormat` / `date-fns-tz`. |
| **Duplicate notifications or recurring tasks** | User annoyance and corrupted analytics | Enforce `dedupe_key` unique constraints on `notifications` and `(recurring_rule_id, occurrence_date)` unique constraints on generated task instances. |
| **Conflicting business logic on frontend & backend** | Inconsistent analytics or invalid state transitions | Keep all state transitions, analytics formulas, conflict detection, and planning suggestions strictly in the NestJS backend; frontend renders server-computed results. |
