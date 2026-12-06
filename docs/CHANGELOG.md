# DAYFLOW — Changelog

All notable changes to `D:\PROJECTS\DAYFLOW-APP` are documented here.

---

## [Unreleased] — 2026-12-06

### Phase 03 — Core Logic & Settings Repair
- **DST & Multi-Timezone Engine (`backend/src/common/domain/timezone.util.ts`):**
  - Fixed `getLocalDayBoundsUtc` to compute the next local day's midnight (`23h`/`25h` DST transitions) instead of adding a fixed 24 hours.
  - Upgraded `localDateTimeToUtc` to 2-pass offset convergence across DST boundaries and added explicit `YYYY-MM-DD` / `HH:mm` input validation.
  - Added `isWithinScheduleWindow` (15-minute catch-up window) for 9 PM daily planning and morning summary notifications (`NotificationsService.processScheduledNotifications`).
- **Recurring Tasks Across DST (`backend/src/tasks/tasks.service.ts`, `tasks.controller.ts`):**
  - Updated `TasksService.complete` & `update` to accept user `timezone` and preserve local `HH:mm` due times across DST transitions without creating duplicate occurrences.
- **Frontend Timezone, Preferences & Calendar (`frontend/src/`):**
  - Added `frontend/src/lib/date-utils.ts` with `detectBrowserTimeZone()`, pure `YYYY-MM-DD` arithmetic, DST-safe `localDateTimeToUtcIso`, and `12H`/`24H` time formatting.
  - Removed hardcoded `'Asia/Colombo'` defaults from `login/page.tsx`, `auth-context.tsx`, and `settings/page.tsx`.
  - Expanded `settings/page.tsx` to persist `weekStartsOn` (`MONDAY`/`SUNDAY`), `timeFormat` (`12H`/`24H`), `workDayStart`, `workDayEnd`, `morningSummaryTime`, `habitRemindersEnabled`, `overdueAlertsEnabled`, `weeklyReviewEnabled`, and `soundEnabled`.
  - Updated `AppShell.tsx` header theme toggle to persist to `PATCH /users/me` and Quick Add to broadcast `dayflow:data-changed` with error handling.
  - Fixed `calendar/page.tsx` UTC date-shift bug, wired `weekStartsOn` and `12H`/`24H` display, and added loading/error states.
- **Tests:** Added `backend/src/phase3-timezone-logic.spec.ts` covering DST spring-forward/fall-back, multi-timezone date boundaries, recurring DST time preservation, duplicate prevention, and notification timing windows.

### Phase 02 — Security & Data Integrity
- Added global `AllExceptionsFilter` (sanitized Prisma `P2002`/`P2025`/`P2003` mapping) and `LoggingInterceptor`.
- Added strict DTO validation (`AnalyticsSummaryQueryDto`, `AnalyticsTrendsQueryDto`, `ListNotesQueryDto`, `ListHabitsQueryDto`, `PushSubscriptionDto` nested keys + `@IsUrl`, `daysOfWeek` `0..6`).
- Added `@Throttle` limits on sensitive user endpoints (`PATCH /users/me/password`, `DELETE /users/me`), cleaned backend secrets from `frontend/.env.local`, and documented `docs/SECURITY.md`.
- Added Supertest HTTP suites `security-http.spec.ts` and `controllers-http.spec.ts`.

### Phase 01 — Initial Security, Integrity & Audit Baseline
- Fixed cross-user IDORs (`TasksService.update`, `ProjectsService`, `NotesService`, `NotificationsService`), `ListTasksQueryDto` boolean parsing, `@IsIanaTimeZone()`, JWT secret enforcement, `devResetToken` gating, Settings `PATCH /users/me` vs `/users/me/notifications` split, `Serializable` schedule transactions, Focus concurrent/duplicate guards, 2-query `AnalyticsService.getTrends`, and `services.spec.ts` `$transaction` mocks.
- Created `docs/PROJECT_AUDIT.md`, `docs/ARCHITECTURE.md`, and `docs/IMPLEMENTATION_PLAN.md`.
