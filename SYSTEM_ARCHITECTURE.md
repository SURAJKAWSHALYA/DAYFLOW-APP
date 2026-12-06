# DAYFLOW – System Architecture

## 1. High-Level Architecture

DAYFLOW follows a modular **Client–API–Database** architecture designed to serve the Next.js Web/PWA client now and a React Native (Expo) Android client in Phase 11 from a single shared REST API.

```
┌───────────────────────────────────────────┐
│           Clients (Web / PWA / Mobile)    │
│  Next.js 15 + React + TypeScript          │
│  Tailwind CSS + Recharts + Web Push SW    │
└─────────────────────┬─────────────────────┘
                      │ HTTPS / REST (JSON + JWT)
                      ▼
┌───────────────────────────────────────────┐
│          NestJS Backend API               │
│  - Auth & RBAC Guards (JWT)               │
│  - Domain Modules (Tasks, Planning, etc.) │
│  - Scheduling & Conflict Engine           │
│  - Analytics & Aggregation Engine         │
│  - Cron / Notification Worker             │
└─────────────────────┬─────────────────────┘
                      │ Prisma ORM (Transactions)
                      ▼
┌───────────────────────────────────────────┐
│            PostgreSQL Database            │
│  - Normalized Relational Schema           │
│  - UTC Timestamps + User Timezone Config  │
│  - Unique Constraints & Indexes           │
└───────────────────────────────────────────┘
```

---

## 2. Monorepo Structure

```
DAYFLOW-APP/
├── apps/
│   ├── api/                 # NestJS backend + Prisma ORM
│   │   ├── prisma/          # schema.prisma, migrations, seed
│   │   ├── src/
│   │   │   ├── common/      # Guards, decorators, filters, timezone utils
│   │   │   ├── auth/        # Registration, login, JWT, password reset
│   │   │   ├── users/       # Profile, preferences, data export/delete
│   │   │   ├── categories/  # Category CRUD & defaults
│   │   │   ├── tasks/       # Task CRUD, subtasks, dependencies, recurring
│   │   │   ├── schedules/   # Time-blocks, conflict detection, calendar
│   │   │   ├── planning/    # 5-stage Daily Planning & suggestion engine
│   │   │   ├── focus/       # Pomodoro / custom focus sessions & time logs
│   │   │   ├── habits/      # Habit CRUD, check-ins, streak calculation
│   │   │   ├── goals/       # Goals & milestones
│   │   │   ├── projects/    # Projects, milestones, Kanban
│   │   │   ├── analytics/   # Daily/weekly/monthly reports & life balance
│   │   │   ├── notes/       # Notes & daily journal
│   │   │   └── notifications/ # In-app, Web Push, scheduled reminders
│   │   └── test/            # Unit & integration tests
│   └── web/                 # Next.js (App Router) + TypeScript + Tailwind
│       ├── public/          # PWA manifest, icons, sw.js
│       └── src/
│           ├── app/         # Route pages (/dashboard, /tasks, /calendar, etc.)
│           ├── components/  # Reusable UI components & layout shell
│           ├── lib/         # API client, auth context, theme provider
│           └── hooks/       # Data fetching & timer hooks
├── packages/
│   └── shared/              # Shared TypeScript enums, DTO types, constants
├── docker-compose.yml       # Local PostgreSQL service
├── .env.example             # Environment variable template
└── *.md                     # Architecture, logic, DB, API, test, progress docs
```

---

## 3. Core Architectural Principles

1. **Backend as Single Source of Truth:** All validation (`class-validator`), state transitions, scheduling conflict checks, streak calculations, and analytics formulas live in NestJS services.
2. **Strict User Data Isolation:** Every protected endpoint extracts `userId` from the verified JWT (`@CurrentUser()`). All Prisma queries scope by `userId` (or parent entity owned by `userId`) and return `404`/`403` on cross-user access attempts.
3. **UTC Storage, Local Presentation:** All `TIMESTAMPTZ` values are stored in UTC. User-local day boundaries (e.g., "today" in `Asia/Colombo`, 9:00 PM planning trigger, habit check-in dates) are computed using the user's `users.timezone` setting.
4. **Transactional Integrity:** Multi-step operations (e.g., confirming a daily plan, completing a task with a time log, generating recurring task instances, seeding default categories on registration) run inside `prisma.$transaction(...)`.
5. **Idempotent Background Jobs:** Notification generation and recurring task instantiation use deterministic deduplication keys so retries or overlapping cron ticks never create duplicate records.

---

## 4. Theme & UI Architecture (from SRS Section 7)

- **Dark Mode Palette:** Background `#0B1120`, Sidebar `#111827`, Card `#172033`, Primary Accent `#22C55E`, Secondary Accent `#38BDF8`, Text `#F8FAFC`, Secondary Text `#94A3B8`, Warning `#F59E0B`, Error `#EF4444`.
- **Light Mode Palette:** Background `#F8FAFC`, Sidebar `#FFFFFF`, Card `#FFFFFF`, Primary Accent `#16A34A`, Secondary Accent `#0284C7`, Text `#0F172A`, Secondary Text `#64748B`, Warning `#D97706`, Error `#DC2626`.
- **Modes:** `dark`, `light`, `system` persisted in `user_preferences.theme`.
- **Navigation:**
  - Desktop: Persistent Left Sidebar (11 items: Dashboard, My Tasks, Calendar, Daily Planner, Focus Room, Habits, Goals, Projects, Analytics, Notes, Settings) + Top Bar (Global Search, Quick Add, Notifications Bell, Profile).
  - Mobile: Responsive drawer + bottom navigation bar (Home, Tasks, Calendar, Focus, More).
