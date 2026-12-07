# DAYFLOW — Automated Testing Guide & Results

**Last Updated:** 2026-12-07  
**Canonical Directories:** `backend/`, `frontend/`

---

## 1. Testing Architecture & Frameworks

| Layer | Framework | Scope | Config / Location |
|---|---|---|---|
| **Backend Unit & HTTP Suites** | Jest `^29.7.0` + `ts-jest` + Supertest `^7.0.0` | Domain logic, service rules, DST/timezones, DTO validation, IDOR/auth/rate-limit HTTP tests | `backend/package.json` (`src/**/*.spec.ts`) |
| **Backend Real-DB Integration & E2E** | Jest + Supertest + PostgreSQL (`dayflow_test`) | Full `AppModule` HTTP journeys against an isolated PostgreSQL test database | `backend/test/jest-integration.json`, `backend/test/app-integration.e2e-spec.ts` |
| **Frontend Unit & Component Tests** | Vitest `^5.1.2` + React Testing Library + `jsdom` | `date-utils.ts`, `LoginPage`, `SettingsPage` validation & split-endpoint persistence | `frontend/vitest.config.mts`, `frontend/src/__tests__/` |
| **CI Pipeline** | GitHub Actions | TypeScript, ESLint (`next lint`), unit tests, real-DB integration tests, production builds | `.github/workflows/ci.yml` |

---

## 2. Database Test Isolation (`dayflow_test`)

Integration tests **never** touch the development/production `dayflow` database:
- `backend/test/setup-test-db.ts` resolves `TEST_DATABASE_URL` (or derives `/dayflow_test` from `DATABASE_URL`).
- **Safety guard:** `resolveTestDatabaseUrl()` and `cleanTestDatabase()` **abort with an error** unless the target database name ends with `_test`.
- Before and after integration suites, `cleanTestDatabase(prisma)` truncates only `dayflow_test` tables (`TRUNCATE TABLE "users" RESTART IDENTITY CASCADE`).

### Running Locally

```powershell
# 1. Backend unit & HTTP controller tests (no DB required)
cd backend
npm test

# 2. Backend real-DB integration & E2E tests (requires PostgreSQL dayflow_test migrated)
cd backend
npx prisma migrate deploy --schema=prisma/schema.prisma   # with DATABASE_URL pointing to dayflow_test
npm run test:integration

# 3. Frontend unit & component tests
cd frontend
npm test

# 4. TypeScript & builds
cd backend; npm run typecheck; npm run build
cd frontend; npm run typecheck; npm run build
```

---

## 3. Observed Test Results (2026-12-07)

| Check | Command | Observed Result |
|---|---|---|
| **Backend Unit & HTTP Suites** | `cd backend; npx jest --no-cache` | **PASS** — `6/6` suites, `50/50` tests passed (`domain.spec.ts`, `services.spec.ts`, `phase1-security-integrity.spec.ts`, `phase3-timezone-logic.spec.ts`, `controllers-http.spec.ts`, `security-http.spec.ts`) |
| **Backend Real-DB Integration & E2E** | `cd backend; npm run test:integration` | **PASS** — `1/1` suite, `2/2` full E2E journeys passed against PostgreSQL `dayflow_test` |
| **Frontend Unit & Component Tests** | `cd frontend; npm test` | **PASS** — `3/3` test files, `10/10` tests passed (`date-utils.test.ts`, `login-page.test.tsx`, `settings-page.test.tsx`) |
| **Frontend Typecheck** | `cd frontend; npm run typecheck` | **PASS** — `tsc --noEmit` exited with code `0` |
| **Backend Typecheck & Build** | `cd backend; npm run typecheck; npm run build` | **Verified** — see Phase 04 report for final exit status |

---

## 4. Known Gaps / Future Additions
- Browser-driven E2E (`Playwright`) is not yet installed; live browser testing is currently manual or via Chrome DevTools.
- `frontend/npm run lint` (`next lint`) requires an initial `.eslintrc.json` / `eslint.config.mjs` setup in `frontend/` if non-interactive CI lint is run for the first time.
