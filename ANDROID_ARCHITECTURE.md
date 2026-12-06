# DAYFLOW – Phase 11 Android Preparation Plan

## 1. Shared Backend & API Reuse
The NestJS REST API (`/api/v1`) and `@dayflow/shared` package are already platform-agnostic:
- **Authentication:** Mobile app uses `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, and stores tokens in `expo-secure-store`.
- **Business Logic:** All task transitions, recurring task generation, conflict detection, daily planning suggestions, habit streaks, and analytics are computed server-side in NestJS.

## 2. Planned Expo App Structure (`apps/mobile`)
- **Framework:** React Native + Expo (Managed Workflow) + NativeWind (Tailwind styling matching `THEME_PALETTES` in `@dayflow/shared`).
- **Bottom Navigation (SRS Section 7.4):**
  1. `Home` (Dashboard)
  2. `Tasks`
  3. `Calendar`
  4. `Focus`
  5. `More` (Daily Planner, Habits, Goals, Projects, Analytics, Notes, Settings)

## 3. Android Notifications & Offline Sync
- **Expo Notifications:** Register Expo Push Token via a future `POST /api/v1/notifications/expo-subscribe` endpoint and schedule local 9:00 PM daily planning notifications respecting `user.timezone`.
- **Offline Queue:** Cache GET responses in `AsyncStorage` / SQLite and queue offline task mutations (`complete`, `check-in`) with idempotency keys to sync when connectivity returns (SRS TC-10, TC-11).
