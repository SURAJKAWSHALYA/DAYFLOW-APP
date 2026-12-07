# DAYFLOW Demo Mode & Sample Data Guide

DAYFLOW includes an isolated **Demo Workspace** for testing and demonstrating **Phases 01–09**.

## 1. Safety & Data Isolation

- **Dedicated Demo User:** All demo records belong exclusively to `demo@dayflow.local` (**Alex Morgan**, timezone `Asia/Colombo`, Dark Mode).
- **Zero Impact on Real Users:** Seeding, resetting, and regenerating demo data execute inside database transactions scoped strictly to `demo@dayflow.local`'s `userId`. Real user accounts and records are never modified or deleted.
- **Production Protection:** Demo endpoints (`/api/v1/demo/*`) and CLI seeding are **disabled automatically when `NODE_ENV=production`** unless `DAYFLOW_DEMO_MODE=true` is explicitly configured.
- **No Real External Notifications:** Demo notifications use `demo:` `dedupeKey` prefixes and `pushStatus: NOT_APPLICABLE`, so no real emails, SMS messages, or web push notifications are sent.

## 2. How to Enable & Use Demo Mode

### Option A — Via the UI (Development)

1. Start the backend and frontend dev servers.
2. Open `/login` and click **Try Demo Workspace (Alex Morgan)**.
   - This automatically seeds the isolated demo dataset (if not already seeded) and signs you into the Demo Workspace.
   - A **DEMO DATA** badge appears in the top bar while the Demo Workspace is active.
3. Open **Settings → Demo Workspace & Sample Data** (`/settings#demo`) to:
   - View Demo Mode status (`ACTIVE` / `INACTIVE`), record counts, and last seed timestamp.
   - **Seed Demo Data** (idempotent — safe to run multiple times without creating duplicates).
   - **Regenerate Demo Data** (resets and freshly seeds relative to today's date in `Asia/Colombo`).
   - **Reset Demo Data** (requires explicit confirmation in a dialog).

### Option B — Via CLI

From `backend/`:

```bash
# Seed demo data (idempotent)
npm run prisma:seed

# Reset only demo@dayflow.local records
npx ts-node prisma/seed.ts --reset

# Reset and regenerate fresh demo data
npx ts-node prisma/seed.ts --regenerate
```

## 3. Included Features (Phases 01–09)

- **User & Preferences:** Alex Morgan (`demo@dayflow.local`), `Asia/Colombo`, Dark Mode, `24H` time format, `21:00` Daily Planning reminder, `07:30` Morning Summary, quiet hours `22:30`–`06:30`.
- **4 Projects & 2 Goals:** University Assignment Management, Personal Portfolio Website, DAYFLOW Application, and Learning & Career Development.
- **18 Realistic Tasks:** Completed, Overdue, In-Progress, Scheduled, and Pending tasks (with and without deadlines) across priorities and projects.
- **10 Non-Overlapping Calendar Events (`TaskSchedule`):** Lectures, group meetings, study sessions, development blocks, and appointments across yesterday, today, tomorrow, and +2 days.
- **Daily Planner (`DailyReview` + Tomorrow's Schedules):** Yesterday & today reviews, today's completed/incomplete tasks, and tomorrow's planned blocks.
- **Habits, Focus Sessions, Notes, and In-App Notifications:** Real database records powering all Dashboard metrics.

## 4. Features Not Implemented Yet

- **Full AI Assistant & Multi-Model AI Hub (Phase 28):** Not yet implemented. Dashboard insights are deterministic rule-based calculations from real database records, not external LLM API calls.
