# DAYFLOW

> **Your Life. Your Time. Your Progress.**  
> Full-stack personal productivity, planning, calendar synchronization, and proactive AI intelligence platform.

---

## Project Structure

```text
DAYFLOW-APP/
├── .github/workflows/
│   └── ci.yml                  # CI pipeline (typecheck, unit/integration tests, builds)
├── backend/                    # Canonical NestJS 10 + Prisma + PostgreSQL REST API
│   ├── prisma/                 # Schema, migrations, and demo seed runner
│   ├── src/                    # 20 NestJS feature modules + common domain/security utilities
│   ├── test/                   # Supertest real-DB E2E specs (dayflow_test)
│   ├── .env.example
│   ├── nest-cli.json
│   ├── package.json
│   └── tsconfig.json
├── frontend/                   # Canonical Next.js 15 App Router + React 19 + Tailwind CSS UI
│   ├── public/                 # PWA icons, manifest, and service worker
│   ├── src/
│   │   ├── app/                # App Router pages (dashboard, tasks, calendar, planner, AI, etc.)
│   │   ├── components/         # Shared UI primitives, AppShell, NotificationsBell, Proactive panel
│   │   ├── lib/                # apiFetch, AuthProvider, ThemeProvider, timezone-safe date utils
│   │   ├── shared/             # Frontend shared enums & constants
│   │   ├── types/              # Ambient TypeScript declarations
│   │   └── __tests__/          # Vitest + React Testing Library test suites
│   ├── .env.example
│   ├── next.config.ts
│   ├── package.json
│   ├── postcss.config.mjs
│   ├── tailwind.config.ts
│   ├── tsconfig.json
│   ├── vitest.config.mts
│   └── vitest.setup.ts
├── docs/                       # System documentation & changelogs
├── .env.example                # Reference environment variables
├── .gitignore
├── docker-compose.yml          # PostgreSQL 16 local container setup
└── package.json                # Root orchestration scripts for backend & frontend
```

---

## Tech Stack

- **Frontend (`frontend/`):** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Recharts, Lucide icons, Vitest + React Testing Library.
- **Backend (`backend/`):** NestJS 10, Prisma ORM 6.5, PostgreSQL 16, Passport JWT (SHA-256 rotating refresh tokens), `class-validator`, `@nestjs/schedule` (`@Cron`), `@nestjs/throttler`, Helmet, `web-push`, Jest + Supertest.

---

## Getting Started

### 1. Prerequisites
- **Node.js** 20+ (CI uses Node 22)
- **PostgreSQL** 16 running locally (or via Docker)

### 2. Database & Environment Setup
```powershell
# Optional: start PostgreSQL with Docker
docker compose up -d

# Install dependencies in each app
cd backend && npm install && cd ..
cd frontend && npm install && cd ..

# Configure environment files
copy backend\.env.example backend\.env
copy frontend\.env.example frontend\.env.local
```

Update `backend/.env` with your `DATABASE_URL` and secure `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` values (32+ characters). For integration tests, create a separate `dayflow_test` database and configure `TEST_DATABASE_URL`.

### 3. Run Database Migrations & Optional Demo Seed
```powershell
npm run prisma:generate
npm run prisma:migrate

# Optional: seed isolated development demo workspace (requires DAYFLOW_DEMO_MODE="true")
npm run prisma:seed
```

### 4. Start Development Servers
```powershell
# Terminal 1 — Backend API (http://localhost:4000/api/v1)
npm run dev:api

# Terminal 2 — Frontend Web App (http://localhost:3000)
npm run dev:web
```

---

## Common Scripts (Root `package.json`)

| Script | Description |
|---|---|
| `npm run dev:api` | Start NestJS backend in watch mode |
| `npm run dev:web` | Start Next.js frontend dev server |
| `npm run build` | Build backend and frontend for production |
| `npm run test` | Run backend Jest unit tests and frontend Vitest tests |
| `npm run test:integration` | Run backend Supertest E2E suite against `dayflow_test` |
| `npm run typecheck` | Run TypeScript checks across backend and frontend |
| `npm run prisma:generate` | Regenerate Prisma client |
| `npm run prisma:migrate` | Apply Prisma schema migrations |

---

## Documentation Index

- [Architecture Overview](docs/ARCHITECTURE.md)
- [AI Assistant, Email Extraction & Proactive AI](docs/AI_SYSTEM.md)
- [External Calendar Synchronization](docs/CALENDAR_SYNC.md)
- [Security Architecture](docs/SECURITY.md)
- [Design System](docs/DESIGN_SYSTEM.md)
- [Testing Guide](docs/TESTING.md)
- [Demo Mode Guide](docs/DEMO_MODE.md)
- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [Changelog](docs/CHANGELOG.md)
- [Project Audit](docs/PROJECT_AUDIT.md)
