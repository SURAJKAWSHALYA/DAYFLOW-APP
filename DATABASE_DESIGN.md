# DAYFLOW – Database Design

## 1. Database Technology & Principles
- **Engine:** PostgreSQL
- **ORM:** Prisma ORM (`apps/api/prisma/schema.prisma`)
- **Primary Keys:** UUID (`@default(uuid())`)
- **Timestamps:** All instants stored as `TIMESTAMPTZ` (UTC). Calendar/log dates stored as `DATE`.
- **Ownership & Isolation:** Every entity is owned by `user_id` directly or via its parent entity with cascading or restricted deletes as appropriate.
- **Soft Deletion:** `tasks` uses `deleted_at` (`TIMESTAMPTZ`) to preserve historical analytics integrity.
- **Category Deletion Rule:** Deleting a category sets `tasks.category_id = NULL` (`onDelete: SetNull`) or reassigns to `Other`—never silently deletes tasks.

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--o| USER_PREFERENCES : configures
    USERS ||--o| NOTIFICATION_PREFERENCES : configures
    USERS ||--o{ CATEGORIES : owns
    USERS ||--o{ PROJECTS : manages
    USERS ||--o{ GOALS : defines
    USERS ||--o{ HABITS : tracks
    USERS ||--o{ TASKS : creates
    USERS ||--o{ DAILY_REVIEWS : records
    USERS ||--o{ NOTES : writes
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ PUSH_SUBSCRIPTIONS : registers

    CATEGORIES ||--o{ TASKS : categorizes
    PROJECTS ||--o{ TASKS : contains
    PROJECTS ||--o{ MILESTONES : contains
    GOALS ||--o{ MILESTONES : contains
    GOALS ||--o{ PROJECTS : links
    GOALS ||--o{ TASKS : links

    TASKS ||--o{ TASKS : subtasks
    TASKS ||--o{ TASK_SCHEDULES : scheduled_as
    TASKS ||--o{ TASK_REMINDERS : reminds
    TASKS ||--o{ FOCUS_SESSIONS : focuses_on
    TASKS ||--o{ TIME_LOGS : tracks_time
    TASKS ||--o{ TASK_DEPENDENCIES : depends_on
    RECURRING_RULES ||--o{ TASKS : generates

    HABITS ||--o{ HABIT_LOGS : records
```

---

## 3. Core Tables Summary

1. **`users`**: `id`, `auth_user_id` (nullable), `email` (unique), `password_hash`, `display_name`, `timezone` (default `Asia/Colombo`), `reset_token_hash`, `reset_token_expires_at`, `created_at`, `updated_at`.
2. **`user_preferences`**: `id`, `user_id` (unique FK), `theme` (`DARK | LIGHT | SYSTEM`), `week_starts_on` (`MONDAY | SUNDAY`), `date_format`, `time_format` (`12H | 24H`), `daily_focus_target` (minutes, default 120), `work_day_start` (`08:00`), `work_day_end` (`22:00`), `updated_at`.
3. **`notification_preferences`**: `id`, `user_id` (unique FK), `daily_planning_enabled`, `planning_time` (`21:00`), `morning_summary_enabled`, `morning_summary_time` (`07:30`), `habit_reminders_enabled`, `overdue_alerts_enabled`, `weekly_review_enabled`, `quiet_hours_start`, `quiet_hours_end`, `sound_enabled`.
4. **`categories`**: `id`, `user_id`, `name`, `color`, `icon`, `is_default`, `created_at`. Unique `(user_id, name)`.
5. **`tasks`**: `id`, `user_id`, `category_id` (nullable, `SetNull`), `project_id` (nullable), `goal_id` (nullable), `parent_task_id` (nullable, self-FK), `recurring_rule_id` (nullable), `occurrence_date` (`DATE`, nullable), `title`, `description`, `notes`, `priority` (`CRITICAL | HIGH | MEDIUM | LOW`), `status` (`PENDING | SCHEDULED | IN_PROGRESS | COMPLETED | CANCELLED | DEFERRED`), `planning_tier` (`MUST_DO | SHOULD_DO | COULD_DO`, nullable), `estimated_minutes`, `actual_minutes`, `due_at`, `completed_at`, `deleted_at`, `created_at`, `updated_at`. Unique `(recurring_rule_id, occurrence_date)`.
6. **`task_dependencies`**: `id`, `task_id`, `depends_on_task_id`. Unique `(task_id, depends_on_task_id)`.
7. **`task_schedules`**: `id`, `user_id`, `task_id`, `start_at`, `end_at`, `schedule_status` (`PLANNED | CONFIRMED | COMPLETED | CANCELLED`), `created_at`. Indexed on `(user_id, start_at, end_at)`.
8. **`task_reminders`**: `id`, `task_id`, `remind_at`, `channel` (`IN_APP | WEB_PUSH | BOTH`), `enabled`, `snoozed_until`, `sent_at`, `created_at`.
9. **`recurring_rules`**: `id`, `user_id`, `template_task_id`, `frequency` (`DAILY | WEEKLY | MONTHLY | CUSTOM`), `interval`, `days_of_week` (JSONB), `starts_at`, `ends_at`, `is_active`, `created_at`.
10. **`projects`**: `id`, `user_id`, `goal_id` (nullable), `name`, `description`, `status` (`ACTIVE | ON_HOLD | COMPLETED | ARCHIVED`), `start_date`, `deadline`, `notes`, `created_at`, `updated_at`.
11. **`goals`**: `id`, `user_id`, `title`, `description`, `goal_type` (`SHORT_TERM | MEDIUM_TERM | LONG_TERM`), `start_date`, `target_date`, `status` (`ACTIVE | COMPLETED | ARCHIVED`), `created_at`, `updated_at`.
12. **`milestones`**: `id`, `user_id`, `goal_id` (nullable), `project_id` (nullable), `title`, `target_date`, `status` (`PENDING | COMPLETED`), `completed_at`.
13. **`habits`**: `id`, `user_id`, `name`, `description`, `frequency` (`DAILY | WEEKLY | CUSTOM`), `days_of_week` (JSONB), `target_value`, `unit`, `reminder_time`, `is_active`, `created_at`, `updated_at`.
14. **`habit_logs`**: `id`, `habit_id`, `log_date` (`DATE`), `status` (`COMPLETED | SKIPPED | MISSED`), `value`, `notes`, `created_at`. Unique `(habit_id, log_date)`.
15. **`focus_sessions`**: `id`, `user_id`, `task_id` (nullable), `project_id` (nullable), `started_at`, `ended_at`, `planned_minutes`, `duration_minutes`, `session_type` (`POMODORO_25 | DEEP_50 | CUSTOM | BREAK`), `status` (`ACTIVE | COMPLETED | INTERRUPTED`), `distraction_count`, `notes`.
16. **`time_logs`**: `id`, `user_id`, `task_id`, `started_at`, `ended_at`, `duration_minutes`, `source` (`FOCUS_TIMER | MANUAL`).
17. **`daily_reviews`**: `id`, `user_id`, `review_date` (`DATE`), `reflection`, `achievements`, `challenges`, `energy_level` (1–5), `planned_minutes`, `actual_minutes`, `completion_rate`, `tomorrow_planned`, `created_at`, `updated_at`. Unique `(user_id, review_date)`.
18. **`notifications`**: `id`, `user_id`, `task_id` (nullable), `title`, `body`, `notification_type`, `dedupe_key` (unique), `scheduled_at`, `sent_at`, `read_at`, `status` (`PENDING | SENT | READ | DISMISSED`), `push_status` (`NOT_APPLICABLE | DELIVERED | SKIPPED | FAILED`).
19. **`push_subscriptions`**: `id`, `user_id`, `endpoint` (unique), `p256dh`, `auth`, `user_agent`, `created_at`.
20. **`notes`**: `id`, `user_id`, `task_id` (nullable), `project_id` (nullable), `title`, `content`, `note_type` (`QUICK | JOURNAL | ACADEMIC | PROJECT`), `tags` (String[]), `journal_date` (`DATE`, nullable), `created_at`, `updated_at`.
21. **`attachments`**: `id`, `user_id`, `task_id` (nullable), `project_id` (nullable), `file_name`, `storage_path`, `mime_type`, `size_bytes`, `created_at`.
