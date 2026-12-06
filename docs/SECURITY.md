# DAYFLOW — Security Architecture & Controls

**Last Updated:** 2026-12-06  
**Canonical Directories:** `backend/`, `frontend/`

---

## 1. Authentication & Session Security
- **Password Hashing:** `bcryptjs` with cost factor `10` (`AuthService.register`, `AuthService.resetPassword`, `UsersService.changePassword`); existing `$2a$12$` hashes continue to verify seamlessly.
- **JWT Access & Refresh Tokens:**
  - `JwtStrategy` validates Bearer JWT signatures and expiration (`ignoreExpiration: false`) and loads the user's current `id`, `email`, and `timezone` from PostgreSQL via `PrismaService`.
  - `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are **required** (`AuthService.getRequiredSecret`, `JwtStrategy` constructor); insecure hardcoded fallback secrets have been removed.
  - Refresh tokens are hashed with SHA-256 (`crypto.createHash('sha256')`) and verified with `crypto.timingSafeEqual` (with backwards-compatible `$2` bcrypt fallback) in `AuthService.refresh`.
  - `logout`, `changePassword`, and `resetPassword` clear `users.refreshTokenHash`, revoking refresh sessions.
- **Password Reset:** `forgotPassword` omits `devResetToken` unless `NODE_ENV === 'development' && ENABLE_DEV_RESET_TOKEN === 'true'`.
- **Known Gap:** Access and refresh tokens are currently stored in browser `localStorage` (`frontend/src/lib/api.ts`), and active 15-minute access tokens are not denylisted on logout. Migrating refresh tokens to `HttpOnly; Secure; SameSite=Lax` cookies is planned before commercial release.

---

## 2. Multi-User Authorization & Data Ownership
- **Server-Derived Identity:** All authenticated controllers use `@UseGuards(JwtAuthGuard)` and `@CurrentUser() user: AuthenticatedUser` (`req.user.userId`). Frontend-supplied `userId` values are never trusted.
- **Cross-User IDOR Protections:**
  - `TasksService`: verifies `userId` ownership on `categoryId`, `projectId`, `goalId`, `parentTaskId`, and `dependsOnTaskIds` in both `create` and `update`.
  - `ProjectsService`: verifies `goalId` ownership in `create` and `update`; filters `linkedNotes` by `userId` in `findOne`.
  - `NotesService`: verifies `taskId` (`deletedAt: null`) and `projectId` ownership in `create`.
  - `NotificationsService`: `registerPushSubscription` rejects (`403 Forbidden`) attempts to overwrite or claim a push `endpoint` owned by another user.
  - `FocusService`, `HabitsService`, `GoalsService`, `SchedulesService`, `PlanningService`, `CategoriesService`, `AnalyticsService`, `DashboardService`, and `UsersService` scope all queries and mutations by `userId`.

---

## 3. Input Validation, Mass-Assignment & Error Handling
- **Global `ValidationPipe` (`backend/src/main.ts`):** Configured with `whitelist: true`, `forbidNonWhitelisted: true`, and `transform: true` across all endpoints, blocking mass-assignment of unexpected fields.
- **Validated Query & Body DTOs:**
  - `ListTasksQueryDto` and `ListHabitsQueryDto` use explicit `parseBooleanQuery` transforms (`"false"` → `false`).
  - `RegisterDto` and `UpdateProfileDto` validate IANA timezones via `@IsIanaTimeZone()`.
  - `AnalyticsSummaryQueryDto`, `AnalyticsTrendsQueryDto`, `ListNotesQueryDto`, and `PushSubscriptionDto` (`@IsUrl` + nested `PushSubscriptionKeysDto`) validate all query/body parameters.
- **Centralized Exception Filter (`AllExceptionsFilter`):** Maps Prisma `P2002` (`409`), `P2025` (`404`), `P2003` (`400`), and `RangeError` (`400`) without exposing raw SQL, table/constraint names, or stack traces.

---

## 4. Rate Limiting, CORS, Headers & Environment Hygiene
- **Rate Limiting:** Global `ThrottlerGuard` (`120 req/min`), plus stricter `@Throttle` limits on `/auth/register` (`10/min`), `/auth/login` (`10/min`), `/auth/refresh` (`20/min`), `/auth/forgot-password` (`5/min`), `/auth/reset-password` (`5/min`), `/users/me/password` (`5/min`), and `DELETE /users/me` (`3/min`).
- **Headers & Swagger:** `helmet()` enabled globally; Swagger UI (`/api/docs`) disabled when `NODE_ENV === 'production'`.
- **CORS:** `CORS_ORIGIN` parsed cleanly (trimmed, empty entries filtered, safe default `http://localhost:3000`, `credentials: true`).
- **Environment Secrets:** `frontend/.env.local` contains only `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_NAME` (backend DB/JWT secrets removed). `.env` and `.env.local` are gitignored.

---

## 5. Transactions, File Uploads & Logging
- **Transactions:** `AuthService.register`, `TasksService.create`/`complete`/`softDelete`, `SchedulesService.create`/`update`/`remove` (`Serializable`), `FocusService.startSession`/`completeSession`, and `PlanningService.handleUnfinished`/`confirmPlan` (`Serializable`) execute atomically via `prisma.$transaction`.
- **File Uploads:** No file-upload endpoints or Multer handlers are currently implemented (`Attachment` is schema-only). When implemented, MIME allowlists, size caps, and user-isolated storage will be required.
- **Logging:** `AllExceptionsFilter` logs only HTTP method, sanitized path (query string stripped), status code, and safe error message—never headers, passwords, or JWTs.
- **Migration Risk Note:** No schema changes were applied in Phase 2. Adding recommended composite indexes in a future migration should use non-destructive `CREATE INDEX CONCURRENTLY` or standard `prisma migrate dev` after taking a `pg_dump` backup.
