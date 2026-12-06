# DAYFLOW – Testing Plan

## 1. Testing Strategy
- **Unit Tests (Jest):** Pure business logic — task state machine, recurring date calculation (including month boundaries), scheduling conflict detection, daily planning suggestion engine, timezone day-boundary helpers, habit streak calculator, and analytics formulas.
- **Integration & API Tests (Jest + Supertest + PGlite/PostgreSQL):** End-to-end HTTP request/response testing with real SQL/Prisma transactions, JWT authentication, and cross-user isolation checks.
- **Frontend Verification:** TypeScript compilation (`tsc --noEmit`), production Next.js build (`next build`), and responsive UI/theme checks.

---

## 2. Critical Edge Cases & Acceptance Test Matrix

| Test ID | Scenario | Expected Outcome |
|---|---|---|
| **TC-01** | Create a task with category, priority, estimated minutes, due date | Task persisted in DB with `PENDING` status and user ownership |
| **TC-02** | Complete a task | Status transitions to `COMPLETED`, `completed_at` set, dashboard stats update |
| **TC-02b** | Complete an already completed task | Returns `409 Conflict` (`TASK_ALREADY_COMPLETED`) |
| **TC-02c** | Complete a task blocked by incomplete dependency | Returns `400 Bad Request` (`BLOCKED_BY_DEPENDENCY`) |
| **TC-03** | Create & complete a recurring task crossing month boundary (e.g., Jan 31 → Feb) | Next occurrence generated for Feb 28/29; duplicate generation prevented by `(recurring_rule_id, occurrence_date)` |
| **TC-04** | Schedule two overlapping tasks | Conflict detector returns `409` with conflicting block details; succeeds only when `allowOverlap: true` |
| **TC-04b** | Reschedule a task that has an existing reminder | Schedule updated and reminder remains valid/updated |
| **TC-05** | 9:00 PM planning reminder in `Asia/Colombo` | Trigger fires at 21:00 `Asia/Colombo`, respects quiet hours, and `dedupe_key` prevents duplicate notifications |
| **TC-06** | Complete 5-stage Daily Review & Confirm Plan | `daily_reviews`, `task_schedules`, and `task_reminders` saved atomically; overflow flagged if plan exceeds 85% available time |
| **TC-07** | Weekly analytics calculation | Task completion rate != Time completion rate when task durations differ (e.g., 5m vs 240m); `CANCELLED` tasks excluded |
| **TC-08** | Switch theme (Dark / Light / System) | Theme persists in `user_preferences` and updates CSS variables |
| **TC-09** | Cross-user data access attempt | User B attempting to read/edit/delete User A's task/note/habit receives `403`/`404` |
| **TC-10** | Habit streak across midnight in `Asia/Colombo` | Consecutive local dates increment streak; missed day resets streak; duplicate check-in on same date updates idempotently |
| **TC-11** | Delete a category containing tasks | Category deleted; tasks remain intact with `category_id = NULL` |
| **TC-12** | Export personal data | JSON export contains only the authenticated user's records |
