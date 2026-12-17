export enum TaskPriority {
  CRITICAL = 'CRITICAL',
  HIGH = 'HIGH',
  MEDIUM = 'MEDIUM',
  LOW = 'LOW',
}

export enum TaskStatus {
  PENDING = 'PENDING',
  SCHEDULED = 'SCHEDULED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  DEFERRED = 'DEFERRED',
}

export enum PlanningTier {
  MUST_DO = 'MUST_DO',
  SHOULD_DO = 'SHOULD_DO',
  COULD_DO = 'COULD_DO',
}

export enum RecurrenceFrequency {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
  CUSTOM = 'CUSTOM',
}

export enum ScheduleStatus {
  PLANNED = 'PLANNED',
  CONFIRMED = 'CONFIRMED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum ThemePreference {
  DARK = 'DARK',
  LIGHT = 'LIGHT',
  SYSTEM = 'SYSTEM',
}

export enum ProjectStatus {
  ACTIVE = 'ACTIVE',
  ON_HOLD = 'ON_HOLD',
  COMPLETED = 'COMPLETED',
  ARCHIVED = 'ARCHIVED',
}

export enum GoalType {
  SHORT_TERM = 'SHORT_TERM',
  MEDIUM_TERM = 'MEDIUM_TERM',
  LONG_TERM = 'LONG_TERM',
}

export enum GoalStatus {
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  ARCHIVED = 'ARCHIVED',
}

export enum MilestoneStatus {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
}

export enum HabitFrequency {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  CUSTOM = 'CUSTOM',
}

export enum HabitLogStatus {
  COMPLETED = 'COMPLETED',
  SKIPPED = 'SKIPPED',
  MISSED = 'MISSED',
}

export enum FocusSessionType {
  POMODORO_25 = 'POMODORO_25',
  DEEP_50 = 'DEEP_50',
  CUSTOM = 'CUSTOM',
  BREAK = 'BREAK',
}

export enum FocusSessionStatus {
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  INTERRUPTED = 'INTERRUPTED',
}

export enum NoteType {
  QUICK = 'QUICK',
  JOURNAL = 'JOURNAL',
  ACADEMIC = 'ACADEMIC',
  PROJECT = 'PROJECT',
}

export enum NotificationType {
  TASK_REMINDER = 'TASK_REMINDER',
  DEADLINE_ALERT = 'DEADLINE_ALERT',
  DAILY_PLANNING = 'DAILY_PLANNING',
  MORNING_SUMMARY = 'MORNING_SUMMARY',
  HABIT_REMINDER = 'HABIT_REMINDER',
  FOCUS_SESSION = 'FOCUS_SESSION',
  OVERDUE_ALERT = 'OVERDUE_ALERT',
  WEEKLY_REVIEW = 'WEEKLY_REVIEW',
}

export enum NotificationStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  READ = 'READ',
  DISMISSED = 'DISMISSED',
}

export enum PushDeliveryStatus {
  NOT_APPLICABLE = 'NOT_APPLICABLE',
  DELIVERED = 'DELIVERED',
  SKIPPED = 'SKIPPED',
  FAILED = 'FAILED',
}

export enum PersonaMode {
  GENERAL = 'GENERAL',
  STUDENT = 'STUDENT',
  EMPLOYEE = 'EMPLOYEE',
  FREELANCER = 'FREELANCER',
  ENTREPRENEUR = 'ENTREPRENEUR',
}

export enum WorkflowSpace {
  PERSONAL = 'PERSONAL',
  PROFESSIONAL = 'PROFESSIONAL',
}

export enum AttendanceStatus {
  PRESENT = 'PRESENT',
  ABSENT = 'ABSENT',
  EXCUSED = 'EXCUSED',
  LATE = 'LATE',
}
