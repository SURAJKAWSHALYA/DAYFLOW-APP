# DAYFLOW – REST API Specification

**Base URL:** `/api/v1`  
**Authentication:** Bearer JWT (`Authorization: Bearer <accessToken>`)  
**Swagger UI:** `/api/docs` (auto-generated via `@nestjs/swagger`)

---

## 1. Auth & User Management (`/auth`, `/users`)
- `POST /auth/register` — Create user account, seed 7 default categories, default preferences, and default notification preferences (`201`).
- `POST /auth/login` — Authenticate with email + password, return `accessToken`, `refreshToken`, and user profile (`200`).
- `POST /auth/refresh` — Rotate refresh token and issue new `accessToken` (`200`).
- `POST /auth/logout` — Revoke active refresh token (`200`).
- `POST /auth/forgot-password` — Generate secure time-limited reset token (`200`).
- `POST /auth/reset-password` — Verify reset token and update password hash (`200`).
- `GET /users/me` — Get current user profile, preferences, and notification preferences (`200`).
- `PATCH /users/me` — Update display name, timezone (`Asia/Colombo`), and preferences (`200`).
- `PATCH /users/me/password` — Change password (`200`).
- `GET /users/me/export` — Export all user-owned data as JSON (`200`).
- `POST /users/me/restore` — Restore exported JSON backup (`200`).
- `DELETE /users/me` — Permanently delete user account and all owned data (`200`).

## 2. Categories (`/categories`)
- `GET /categories` — List user's categories with task counts.
- `POST /categories` — Create custom category (`name`, `color`, `icon`).
- `PATCH /categories/:id` — Update category.
- `DELETE /categories/:id` — Delete category (nullifies `tasks.category_id`, never deletes tasks).

## 3. Tasks (`/tasks`)
- `GET /tasks` — Paginated, filterable list (`status`, `priority`, `categoryId`, `projectId`, `goalId`, `overdue`, `search`, `dueDate`). Includes derived `isOverdue`.
- `POST /tasks` — Create task (with optional subtasks, reminder, recurring rule, dependencies).
- `GET /tasks/:id` — Get task details, subtasks, schedules, reminders, dependencies, time logs.
- `PATCH /tasks/:id` — Update task fields and validate status transitions.
- `POST /tasks/:id/complete` — Complete task (validates dependencies, records `completed_at`, triggers next recurring instance).
- `POST /tasks/:id/reopen` — Reopen completed/cancelled task.
- `POST /tasks/:id/postpone` — Defer or move due date/schedule.
- `DELETE /tasks/:id` — Soft-delete task (`deleted_at`).

## 4. Calendar & Schedules (`/schedules`)
- `GET /schedules?start=...&end=...` — Get scheduled time blocks and deadlines in range.
- `POST /schedules` — Create time block; detects overlaps and returns `409` unless `allowOverlap=true`.
- `PATCH /schedules/:id` — Reschedule time block with conflict check.
- `DELETE /schedules/:id` — Remove time block.

## 5. Daily Planning (`/planning`)
- `GET /planning/today` — Stage 1 & 2 data: today's review metrics, completed/unfinished/overdue tasks.
- `POST /planning/unfinished` — Stage 2 actions: carry forward, reschedule, split, backlog, cancel.
- `POST /planning/suggest` — Stage 4: generate realistic tomorrow schedule (85% cap, break buffers, priority ordering, conflict-free).
- `POST /planning/confirm` — Stage 5: transactionally save `daily_reviews`, schedules, and reminders.
- `GET /planning/reviews` — History of daily reviews.

## 6. Dashboard (`/dashboard`)
- `GET /dashboard` — Real-time computed summary: today's date (in user timezone), completion %, time completion %, counts (completed/pending/overdue), upcoming deadlines, next scheduled task, available minutes, streak, weekly productivity score, goal progress, focus summary, habit progress.

## 7. Focus & Time Tracking (`/focus`)
- `GET /focus/sessions` — Focus session history & today's total vs target.
- `POST /focus/sessions/start` — Start Pomodoro (`25/5`), Deep (`50/10`), or Custom session.
- `POST /focus/sessions/:id/complete` — Complete session, log `time_logs`, update `task.actual_minutes`.
- `POST /focus/sessions/:id/interrupt` — Mark interrupted and record actual elapsed minutes + distraction count.
- `POST /focus/time-logs` — Manual time log entry.

## 8. Habits (`/habits`)
- `GET /habits` — List habits with current streak, best streak, consistency %, today's log.
- `POST /habits` — Create habit.
- `PATCH /habits/:id` — Edit or archive (`isActive: false`) habit.
- `POST /habits/:id/check-in` — Idempotent daily check-in (`logDate`, `status`, `value`, `notes`).
- `GET /habits/:id/history` — Calendar log history & monthly stats.

## 9. Goals & Milestones (`/goals`)
- `GET /goals` — List goals with computed progress %, milestones, linked projects/tasks.
- `POST /goals` — Create goal with optional initial milestones.
- `PATCH /goals/:id` — Update goal.
- `DELETE /goals/:id` — Delete goal.
- `POST /goals/:id/milestones` — Add milestone.
- `PATCH /milestones/:id` — Toggle/update milestone.

## 10. Projects (`/projects`)
- `GET /projects` — List projects with computed progress %, task counts, milestones.
- `POST /projects` — Create project.
- `GET /projects/:id` — Project overview, Kanban columns, milestones, calendar tasks, notes.
- `PATCH /projects/:id` — Update project.
- `DELETE /projects/:id` — Delete project.

## 11. Analytics & Life Balance (`/analytics`)
- `GET /analytics/summary?period=daily|weekly|monthly&date=...` — Task completion rate, time completion rate, planned vs actual, category breakdown, focus hours, overdue stats, habit consistency.
- `GET /analytics/trends?days=30` — Multi-day time series for Recharts.
- `GET /analytics/life-balance` — Life Balance Wheel (per category), Eisenhower Matrix (Urgent/Important quadrants), Deadline Heatmap, Energy/Time audit.

## 12. Notes & Journal (`/notes`)
- `GET /notes?type=...&search=...&tag=...` — Searchable notes and journal entries.
- `POST /notes` — Create note or daily journal entry.
- `PATCH /notes/:id` — Update note.
- `DELETE /notes/:id` — Delete note.

## 13. Notifications (`/notifications`)
- `GET /notifications` — List user's notifications & unread count.
- `PATCH /notifications/:id/read` — Mark notification as read.
- `PATCH /notifications/:id/dismiss` — Dismiss notification.
- `POST /notifications/push-subscribe` — Register Web Push VAPID subscription.
- `GET /notifications/vapid-public-key` — Return public VAPID key if configured.
