import { TaskPriority, TaskStatus } from './enums';

export const DEFAULT_TIMEZONE = 'Asia/Colombo';
export const DEFAULT_PLANNING_TIME = '21:00';
export const DEFAULT_MORNING_SUMMARY_TIME = '07:30';
export const DEFAULT_DAILY_FOCUS_TARGET_MINUTES = 120;

export interface DefaultCategorySeed {
  name: string;
  color: string;
  icon: string;
}

export const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  { name: 'Academic', color: '#38BDF8', icon: 'graduation-cap' },
  { name: 'Career Development', color: '#818CF8', icon: 'briefcase' },
  { name: 'Projects', color: '#22C55E', icon: 'folder-kanban' },
  { name: 'Personal', color: '#F59E0B', icon: 'user' },
  { name: 'Health & Fitness', color: '#10B981', icon: 'heart-pulse' },
  { name: 'Finance', color: '#14B8A6', icon: 'wallet' },
  { name: 'Other', color: '#94A3B8', icon: 'layers' },
];

export const TASK_PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  [TaskPriority.CRITICAL]: 4,
  [TaskPriority.HIGH]: 3,
  [TaskPriority.MEDIUM]: 2,
  [TaskPriority.LOW]: 1,
};

export const ALLOWED_TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  [TaskStatus.PENDING]: [
    TaskStatus.SCHEDULED,
    TaskStatus.IN_PROGRESS,
    TaskStatus.COMPLETED,
    TaskStatus.CANCELLED,
    TaskStatus.DEFERRED,
  ],
  [TaskStatus.SCHEDULED]: [
    TaskStatus.PENDING,
    TaskStatus.IN_PROGRESS,
    TaskStatus.COMPLETED,
    TaskStatus.CANCELLED,
    TaskStatus.DEFERRED,
  ],
  [TaskStatus.IN_PROGRESS]: [
    TaskStatus.PENDING,
    TaskStatus.SCHEDULED,
    TaskStatus.COMPLETED,
    TaskStatus.CANCELLED,
    TaskStatus.DEFERRED,
  ],
  [TaskStatus.DEFERRED]: [
    TaskStatus.PENDING,
    TaskStatus.SCHEDULED,
    TaskStatus.IN_PROGRESS,
    TaskStatus.COMPLETED,
    TaskStatus.CANCELLED,
  ],
  [TaskStatus.COMPLETED]: [TaskStatus.PENDING, TaskStatus.SCHEDULED],
  [TaskStatus.CANCELLED]: [TaskStatus.PENDING],
};

export const THEME_PALETTES = {
  dark: {
    background: '#0B1120',
    sidebar: '#111827',
    card: '#172033',
    primaryAccent: '#22C55E',
    secondaryAccent: '#38BDF8',
    textMain: '#F8FAFC',
    textSecondary: '#94A3B8',
    warning: '#F59E0B',
    error: '#EF4444',
  },
  light: {
    background: '#F8FAFC',
    sidebar: '#FFFFFF',
    card: '#FFFFFF',
    primaryAccent: '#16A34A',
    secondaryAccent: '#0284C7',
    textMain: '#0F172A',
    textSecondary: '#64748B',
    warning: '#D97706',
    error: '#DC2626',
  },
} as const;
