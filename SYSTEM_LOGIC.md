# DAYFLOW – System Logic & Business Rules

Every core operation below defines its **Input**, **Validation**, **Business Rules**, **Database Changes**, **Output**, **Error Conditions**, and **Edge Cases**.

---

## 1. Task Lifecycle & State Machine

### Task Statuses
- `PENDING` (Backlog / unscheduled to-do)
- `SCHEDULED` (Assigned to a time block or target date)
- `IN_PROGRESS` (Actively being worked on)
- `COMPLETED` (Finished)
- `CANCELLED` (Intentionally dropped; excluded from completion rate denominators)
- `DEFERRED` (Postponed to a later date)

### Valid State Transitions
- `PENDING` → `SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `DEFERRED`
- `SCHEDULED` → `PENDING`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `DEFERRED`
- `IN_PROGRESS` → `SCHEDULED`, `PENDING`, `COMPLETED`, `CANCELLED`, `DEFERRED`
- `DEFERRED` → `PENDING`, `SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`
- `COMPLETED` → `PENDING`, `SCHEDULED` (Reopen/Restore only; clears `completed_at`)
- `CANCELLED` → `PENDING` (Reopen only)

### Derived `isOverdue` Flag
- A task is **overdue** if and only if:
  `task.due_at !== null && task.due_at < now() && !['COMPLETED', 'CANCELLED'].includes(task.status)`
- `OVERDUE` is never stored as a permanent status in the database.

### Complete Task Operation
- **Input:** `taskId`, `userId`, optional `actualMinutes`.
- **Validation:** Task exists, belongs to `userId`, `deleted_at IS NULL`.
- **Business Rules:**
  - If already `COMPLETED`, return `409 Conflict` (`TASK_ALREADY_COMPLETED`).
  - If task has incomplete blocking dependencies (`task_dependencies`), return `400 Bad Request` (`BLOCKED_BY_DEPENDENCY`).
  - Set `status = 'COMPLETED'`, `completed_at = now()`.
  - If `actualMinutes` provided, update `actual_minutes`.
  - If task is linked to a `recurring_rule` that is active, generate the next occurrence if not already generated.
- **Database Changes (Transaction):** Update `tasks`, optionally insert next recurring `tasks` instance, mark pending `task_reminders` as disabled/cancelled.
- **Output:** Updated task + optional next recurring task.

---

## 2. Recurring Task Generation

- **Model:** `recurring_rules` stores the template/rule (`frequency`: `DAILY | WEEKLY | MONTHLY | CUSTOM`, `interval`, `days_of_week`, `starts_at`, `ends_at`).
- **Separation Rule:** The parent/template task or `recurring_rule` is distinct from generated instances. Each generated instance stores `recurring_rule_id` and `occurrence_date` (`DATE`).
- **Uniqueness & Idempotency:** Unique constraint on `(recurring_rule_id, occurrence_date)` prevents duplicate recurring instances.
- **Month-Boundary Edge Case:** For `MONTHLY` recurrence on day `31` (e.g., Jan 31 → Feb), clamp to the last valid day of the target month (e.g., Feb 28 or Feb 29 in leap years).

---

## 3. Calendar Scheduling & Conflict Detection

- **Input:** `taskId`, `startAt` (UTC ISO), `endAt` (UTC ISO), `allowOverlap` (boolean, default `false`).
- **Validation:** `endAt > startAt`, duration <= 24 hours, task belongs to `userId`.
- **Conflict Detection Rule:**
  Two active schedules $A$ and $B$ for the same user overlap if and only if:
  $$A.\text{start\_at} < B.\text{end\_at} \quad \text{AND} \quad A.\text{end\_at} > B.\text{start\_at}$$
  (where `schedule_status != 'CANCELLED'`).
- **Business Rules:**
  - Query overlapping schedules for `userId`.
  - If overlaps exist and `allowOverlap === false`, return `409 Conflict` with the list of conflicting schedule blocks so the UI can warn the user and let them choose to adjust or explicitly confirm.
  - When rescheduling a task that has an existing `task_reminder` relative to its schedule, update or prompt to update the reminder accordingly.

---

## 4. Daily Planning Algorithm (5-Stage Workflow)

Triggered at **9:00 PM** in the user's configured timezone (`Asia/Colombo` default).

### Stage 1 – Review Today
- Aggregate today's planned tasks, completed tasks, incomplete tasks, cancelled tasks, actual focus minutes, task completion rate, and time completion rate.

### Stage 2 – Review Unfinished Tasks
- Present all incomplete tasks scheduled for today or overdue.
- User chooses per task: `CARRY_TO_TOMORROW`, `RESCHEDULE_DATE`, `SPLIT_SUBTASKS`, `MOVE_TO_BACKLOG`, or `CANCEL`.
- **Rule:** Never auto-move or auto-delete without explicit user action.

### Stage 3 – Plan Tomorrow
- User adds new tasks or selects backlog tasks and tags them with Priority (`MUST_DO`, `SHOULD_DO`, `COULD_DO`), Category, Estimated Duration, Preferred Time, Deadline, and Reminder.

### Stage 4 – Realistic Schedule Suggestion Engine
- **Input:** Tomorrow's date, user's working hours (default 08:00–22:00 in user timezone), existing fixed schedules, candidate tasks with `estimated_minutes` and `planning_tier` (`MUST_DO` > `SHOULD_DO` > `COULD_DO`) + `priority` + `due_at`.
- **Algorithm:**
  1. Sort candidate tasks by: `planning_tier` weight → `priority` weight (`CRITICAL` > `HIGH` > `MEDIUM` > `LOW`) → earliest `due_at`.
  2. Build free intervals for tomorrow by subtracting existing fixed `task_schedules` from working hours.
  3. Insert a **10–15 minute break buffer** after every scheduled block ≥ 45 minutes, and reserve a **lunch/rest buffer** (e.g., 12:30–13:30 if free).
  4. Cap total suggested focus/work time at **85% of available free time** so the day is never unrealistically packed to 100%.
  5. Place each task into the earliest fitting free slot. If a task doesn't fit, mark it as `UNSCHEDULED_OVERFLOW` with a warning rather than forcing an overlap.
- **Output:** Proposed schedule + overflow warnings + total planned minutes vs available minutes.

### Stage 5 – Confirm Plan
- **Transaction:** Persist `daily_reviews` record, update task statuses/dates, create `task_schedules`, and create `task_reminders` only after explicit user confirmation.

---

## 5. Notifications & Reminder Engine

- **Idempotency:** Every notification has a `dedupe_key` (e.g., `daily_plan:userId:2026-12-05`, `task_reminder:reminderId:remindAtISO`). Unique index on `dedupe_key` guarantees a notification is never generated twice.
- **Timezone & Quiet Hours:**
  - Evaluate `planning_time` (default `21:00`) and `morning_summary_time` (default `07:30`) in `user.timezone`.
  - If current local time falls inside `[quiet_hours_start, quiet_hours_end]`, defer non-critical notifications until quiet hours end.
- **Delivery Honesty:**
  - In-app notifications are marked `SENT` when persisted for the user's inbox.
  - Web Push notifications are only marked `PUSH_DELIVERED` if the Web Push service returns HTTP 201; if permission is denied or subscription is missing/expired, record `PUSH_SKIPPED` or `PUSH_FAILED`—never claim delivery when unpermitted.

---

## 6. Habit Streak Calculation (Timezone-Aware)

- **Uniqueness:** `habit_logs` has a unique constraint on `(habit_id, log_date)` where `log_date` is `YYYY-MM-DD` in the user's timezone.
- **Streak Formula:**
  - For `DAILY` habits: Walk backward from `todayLocal` (or `yesterdayLocal` if today is not yet logged). Count consecutive days with `status === 'COMPLETED'`. If a day is missed (neither `COMPLETED` nor `SKIPPED_EXCUSED`), the streak breaks.
  - For `WEEKLY` / `CUSTOM` habits (e.g., `targetDaysPerWeek = 3` or specific `days_of_week`): Count consecutive scheduled periods meeting the target.
- **Rule:** Missed habits are never auto-marked as completed.

---

## 7. Analytics & Progress Formulas (SRS FR-12 & Master Rules)

All analytics are computed directly from database records (never hardcoded):

1. **Task Completion Rate (%):**
   $$\text{Task Completion Rate} = \frac{\text{Completed Eligible Tasks}}{\text{Total Eligible Planned Tasks}} \times 100$$
   - *Eligible Tasks* exclude `CANCELLED` tasks.
   - If denominator is `0`, return `0`.

2. **Time Completion Rate (%):**
   $$\text{Time Completion Rate} = \frac{\sum \text{Estimated Minutes of Completed Eligible Tasks}}{\sum \text{Estimated Minutes of All Eligible Planned Tasks}} \times 100$$
   - Tasks without `estimated_minutes` default to `0` in time-weighted sums (or a documented fallback only if explicitly noted; keeping `0` ensures a 5-minute task never equals a 4-hour task).
   - Strictly separate from Task Completion Rate.

3. **Focus Hours:**
   $$\text{Focus Hours} = \frac{\sum \text{focus\_sessions.duration\_minutes (status = COMPLETED)}}{60}$$

4. **Goal Progress (%):**
   - If goal has milestones: `(Completed Milestones / Total Milestones) * 100`.
   - Else if goal has linked projects/tasks: `(Completed Linked Tasks / Total Non-Cancelled Linked Tasks) * 100`.

5. **Project Progress (%):**
   - Weighted by non-cancelled project tasks: `(Completed Project Tasks / Total Non-Cancelled Project Tasks) * 100` (with milestone breakdown also returned).

6. **Weekly Productivity Score (0–100):**
   $$\text{Score} = 0.40 \times \text{TaskCompletionRate} + 0.35 \times \text{TimeCompletionRate} + 0.25 \times \text{HabitConsistencyRate}$$
