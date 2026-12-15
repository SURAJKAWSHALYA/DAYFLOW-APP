import { doIntervalsOverlap } from '../common/domain/scheduling-logic.util';
import {
  addDaysToDateString,
  localDateTimeToUtc,
  toLocalDateString,
  toLocalTimeString,
} from '../common/domain/timezone.util';

export type ProactiveRecommendationType =
  | 'DAILY_BRIEFING'
  | 'UPCOMING_DEADLINE'
  | 'SCHEDULE_CONFLICT'
  | 'OVERDUE_ANALYSIS'
  | 'WORKLOAD_WARNING'
  | 'FREE_TIME_WINDOW'
  | 'MISSED_COMMITMENT'
  | 'WEEKLY_INSIGHT'
  | 'RESCHEDULE_SUGGESTION'
  | 'INCOMPLETE_PROJECT'
  | 'STUDY_PLAN_SUGGESTION'
  | 'RELEVANT_REMINDER';

export interface ProactiveSignalCandidate {
  type: ProactiveRecommendationType;
  dedupeKey: string;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  message: string;
  explanation: string;
  evidence: Record<string, unknown>;
  suggestedAction?: {
    actionType: 'BOOK_FOCUS_BLOCK' | 'OPEN_PLANNER' | 'OPEN_CALENDAR' | 'OPEN_EMAIL_TRIAGE';
    requiresApproval: boolean;
    label: string;
    taskId?: string;
    startAt?: string;
    endAt?: string;
    route?: string;
  };
}

export interface FreeTimeWindow {
  startAt: Date;
  endAt: Date;
  durationMinutes: number;
  localStart: string;
  localEnd: string;
  label: string;
}

export interface ProactiveSnapshotInput {
  userId: string;
  now: Date;
  timezone: string;
  workDayStart: string;
  workDayEnd: string;
  tasks: Array<{
    id: string;
    title: string;
    priority: string;
    status: string;
    estimatedMinutes: number | null;
    dueAt: Date | null;
    projectId: string | null;
  }>;
  schedules: Array<{
    id: string;
    taskId: string;
    taskTitle: string;
    startAt: Date;
    endAt: Date;
    scheduleStatus: string;
    taskStatus: string;
  }>;
  externalEvents: Array<{
    id: string;
    provider: string;
    title: string;
    startAt: Date;
    endAt: Date;
  }>;
  projects: Array<{
    id: string;
    name: string;
    status: string;
    deadline: Date | null;
    totalTasks: number;
    completedTasks: number;
  }>;
  pendingEmailCommitments: Array<{
    id: string;
    eventTitle: string;
    actionStatus: string;
  }>;
  weeklyAnalytics: {
    productivityScore: number;
    completedTasks: number;
    totalTasks: number;
    taskCompletionRate: number;
    timeCompletionRate: number;
    totalFocusMinutes: number;
  };
  tomorrowPlanned: boolean;
}

export function findFreeTimeWindows(params: {
  now: Date;
  localDate: string;
  timezone: string;
  workDayStart: string;
  workDayEnd: string;
  busyIntervals: Array<{ startAt: Date; endAt: Date }>;
  minDurationMinutes?: number;
}): FreeTimeWindow[] {
  const minMins = params.minDurationMinutes ?? 60;
  const workStartUtc = localDateTimeToUtc(params.localDate, params.workDayStart, params.timezone);
  const workEndUtc = localDateTimeToUtc(params.localDate, params.workDayEnd, params.timezone);
  const effectiveStart = params.now > workStartUtc ? params.now : workStartUtc;

  if (workEndUtc <= effectiveStart) return [];

  const sortedBusy = params.busyIntervals
    .filter((b) => b.endAt > effectiveStart && b.startAt < workEndUtc)
    .map((b) => ({
      start: b.startAt < effectiveStart ? effectiveStart : b.startAt,
      end: b.endAt > workEndUtc ? workEndUtc : b.endAt,
    }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  // Merge overlapping busy intervals
  const merged: Array<{ start: Date; end: Date }> = [];
  for (const iv of sortedBusy) {
    const last = merged[merged.length - 1];
    if (!last || iv.start > last.end) {
      merged.push({ ...iv });
    } else if (iv.end > last.end) {
      last.end = iv.end;
    }
  }

  const freeWindows: FreeTimeWindow[] = [];
  let cursor = effectiveStart;

  const pushGap = (gapStart: Date, gapEnd: Date) => {
    const mins = Math.floor((gapEnd.getTime() - gapStart.getTime()) / 60_000);
    if (mins >= minMins) {
      const localStart = toLocalTimeString(gapStart, params.timezone);
      const localEnd = toLocalTimeString(gapEnd, params.timezone);
      const hour = Number(localStart.slice(0, 2));
      const periodLabel = hour < 12 ? 'this morning' : hour < 17 ? 'this afternoon' : 'this evening';
      freeWindows.push({
        startAt: gapStart,
        endAt: gapEnd,
        durationMinutes: mins,
        localStart,
        localEnd,
        label: periodLabel,
      });
    }
  };

  for (const busy of merged) {
    if (busy.start > cursor) {
      pushGap(cursor, busy.start);
    }
    if (busy.end > cursor) cursor = busy.end;
  }
  if (workEndUtc > cursor) {
    pushGap(cursor, workEndUtc);
  }

  return freeWindows;
}

export function shouldSuppressRecommendationType(
  type: ProactiveRecommendationType,
  priority: string,
  feedbackStats: Record<string, { helpful?: number; notHelpful?: number }> | null | undefined,
): boolean {
  if (priority === 'CRITICAL') return false;
  const stats = feedbackStats?.[type];
  if (!stats) return false;
  const notHelpful = stats.notHelpful ?? 0;
  const helpful = stats.helpful ?? 0;
  return notHelpful >= 2 && helpful === 0;
}

export function analyzeProactiveSignals(input: ProactiveSnapshotInput): {
  localDate: string;
  tomorrowLocal: string;
  freeWindows: FreeTimeWindow[];
  workloadSummary: {
    requiredMinutes: number;
    availableMinutes: number;
    overloaded: boolean;
  };
  briefingSummary: {
    importantTomorrowCount: number;
    todayScheduledCount: number;
    overdueCount: number;
    upcomingDeadlineCount: number;
    freeWindowMinutes: number;
  };
  candidates: ProactiveSignalCandidate[];
} {
  const { now, timezone } = input;
  const localDate = toLocalDateString(now, timezone);
  const tomorrowLocal = addDaysToDateString(localDate, 1);
  const localHour = Number(toLocalTimeString(now, timezone).slice(0, 2));

  const openTasks = input.tasks.filter(
    (t) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED',
  );
  const overdueTasks = openTasks.filter((t) => t.dueAt && t.dueAt < now);
  const upcoming48hCutoff = new Date(now.getTime() + 48 * 3600_000);
  const upcomingDeadlines = openTasks.filter(
    (t) => t.dueAt && t.dueAt >= now && t.dueAt <= upcoming48hCutoff,
  );
  const importantTomorrowTasks = openTasks.filter((t) => {
    const isHigh = t.priority === 'HIGH' || t.priority === 'CRITICAL';
    if (!isHigh) return false;
    if (t.dueAt && toLocalDateString(t.dueAt, timezone) === tomorrowLocal) return true;
    return input.schedules.some(
      (s) => s.taskId === t.id && toLocalDateString(s.startAt, timezone) === tomorrowLocal,
    );
  });

  const busyToday = [
    ...input.schedules.map((s) => ({ startAt: s.startAt, endAt: s.endAt })),
    ...input.externalEvents.map((e) => ({ startAt: e.startAt, endAt: e.endAt })),
  ];
  const freeWindows = findFreeTimeWindows({
    now,
    localDate,
    timezone,
    workDayStart: input.workDayStart,
    workDayEnd: input.workDayEnd,
    busyIntervals: busyToday,
    minDurationMinutes: 60,
  });

  const totalFreeMinutes = freeWindows.reduce((sum, w) => sum + w.durationMinutes, 0);
  const todayScheduled = input.schedules.filter(
    (s) => toLocalDateString(s.startAt, timezone) === localDate,
  );

  // Remaining workload today = tasks due today or scheduled remaining today
  const dueTodayOrOverdueOpen = openTasks.filter(
    (t) =>
      t.dueAt &&
      (toLocalDateString(t.dueAt, timezone) === localDate || t.dueAt < now),
  );
  const requiredMinutes = dueTodayOrOverdueOpen.reduce(
    (sum, t) => sum + (t.estimatedMinutes ?? 30),
    0,
  );
  const overloaded = requiredMinutes > totalFreeMinutes && requiredMinutes > 0;

  const candidates: ProactiveSignalCandidate[] = [];

  // 1. Daily Briefing
  candidates.push({
    type: 'DAILY_BRIEFING',
    dedupeKey: `proactive:${input.userId}:DAILY_BRIEFING:${localDate}`,
    priority: importantTomorrowTasks.length >= 3 || overdueTasks.length > 0 ? 'HIGH' : 'MEDIUM',
    title:
      importantTomorrowTasks.length > 0
        ? `You have ${importantTomorrowTasks.length} important task${importantTomorrowTasks.length === 1 ? '' : 's'} tomorrow`
        : `Daily Briefing for ${localDate}`,
    message: `Today: ${todayScheduled.length} scheduled block(s), ${upcomingDeadlines.length} deadline(s) within 48h, and ${totalFreeMinutes}m of free capacity.`,
    explanation: `Computed from ${todayScheduled.length} schedules today, ${importantTomorrowTasks.length} high/critical tasks for ${tomorrowLocal}, and ${openTasks.length} open tasks in ${timezone}.`,
    evidence: {
      importantTomorrowCount: importantTomorrowTasks.length,
      todayScheduledCount: todayScheduled.length,
      upcomingDeadlinesCount: upcomingDeadlines.length,
    },
    suggestedAction: {
      actionType: 'OPEN_PLANNER',
      requiresApproval: false,
      label: 'Open Daily Planner',
      route: '/planner',
    },
  });

  // 2. Schedule Conflict Detection (TaskSchedule vs TaskSchedule & ExternalCalendarEvent)
  const conflictPairs: Array<{ aTitle: string; bTitle: string; timeStr: string }> = [];
  for (let i = 0; i < input.schedules.length; i += 1) {
    const a = input.schedules[i];
    for (let j = i + 1; j < input.schedules.length; j += 1) {
      const b = input.schedules[j];
      if (doIntervalsOverlap(a.startAt, a.endAt, b.startAt, b.endAt)) {
        conflictPairs.push({
          aTitle: a.taskTitle,
          bTitle: b.taskTitle,
          timeStr: `${toLocalDateString(a.startAt, timezone)} ${toLocalTimeString(a.startAt, timezone)}`,
        });
      }
    }
    for (const ext of input.externalEvents) {
      if (doIntervalsOverlap(a.startAt, a.endAt, ext.startAt, ext.endAt)) {
        conflictPairs.push({
          aTitle: a.taskTitle,
          bTitle: `${ext.title} (${ext.provider})`,
          timeStr: `${toLocalDateString(a.startAt, timezone)} ${toLocalTimeString(a.startAt, timezone)}`,
        });
      }
    }
  }
  if (conflictPairs.length > 0) {
    const first = conflictPairs[0];
    candidates.push({
      type: 'SCHEDULE_CONFLICT',
      dedupeKey: `proactive:${input.userId}:SCHEDULE_CONFLICT:${localDate}`,
      priority: 'CRITICAL',
      title: 'Your schedule contains a possible conflict',
      message: `"${first.aTitle}" overlaps with "${first.bTitle}" around ${first.timeStr} (${conflictPairs.length} total overlap${conflictPairs.length === 1 ? '' : 's'}).`,
      explanation: `Detected overlapping intervals between active schedule blocks / synced external calendar events in ${timezone}.`,
      evidence: { conflicts: conflictPairs.slice(0, 5) },
      suggestedAction: {
        actionType: 'OPEN_CALENDAR',
        requiresApproval: false,
        label: 'Resolve in Calendar',
        route: '/calendar',
      },
    });
  }

  // 3. Upcoming Deadline Detection
  if (upcomingDeadlines.length > 0) {
    const nextDue = [...upcomingDeadlines].sort(
      (a, b) => a.dueAt!.getTime() - b.dueAt!.getTime(),
    )[0];
    const hoursLeft = Math.max(
      1,
      Math.round((nextDue.dueAt!.getTime() - now.getTime()) / 3600_000),
    );
    candidates.push({
      type: 'UPCOMING_DEADLINE',
      dedupeKey: `proactive:${input.userId}:UPCOMING_DEADLINE:${localDate}:${nextDue.id}`,
      priority: hoursLeft <= 12 ? 'CRITICAL' : 'HIGH',
      title: `Deadline approaching: "${nextDue.title}"`,
      message: `Your deadline for "${nextDue.title}" is in ~${hoursLeft}h (${toLocalDateString(nextDue.dueAt!, timezone)} ${toLocalTimeString(nextDue.dueAt!, timezone)}).`,
      explanation: `Task "${nextDue.title}" has status ${nextDue.status}, priority ${nextDue.priority}, and dueAt within the next 48 hours.`,
      evidence: { taskId: nextDue.id, hoursLeft, count: upcomingDeadlines.length },
    });
  }

  // 4. Overdue Task Analysis
  if (overdueTasks.length > 0) {
    const overdueMins = overdueTasks.reduce((s, t) => s + (t.estimatedMinutes ?? 30), 0);
    candidates.push({
      type: 'OVERDUE_ANALYSIS',
      dedupeKey: `proactive:${input.userId}:OVERDUE_ANALYSIS:${localDate}`,
      priority: 'HIGH',
      title: `${overdueTasks.length} overdue task${overdueTasks.length === 1 ? '' : 's'} need recovery`,
      message: `Oldest overdue: "${overdueTasks[0].title}". Estimated recovery effort: ${overdueMins}m across ${overdueTasks.length} task(s).`,
      explanation: `Found ${overdueTasks.length} incomplete task(s) whose dueAt timestamp is earlier than current time (${now.toISOString()}).`,
      evidence: {
        overdueCount: overdueTasks.length,
        estimatedMinutes: overdueMins,
        taskIds: overdueTasks.slice(0, 5).map((t) => t.id),
      },
      suggestedAction: {
        actionType: 'OPEN_PLANNER',
        requiresApproval: false,
        label: 'Triage Overdue Tasks',
        route: '/planner',
      },
    });
  }

  // 5. Workload Analysis
  if (overloaded) {
    candidates.push({
      type: 'WORKLOAD_WARNING',
      dedupeKey: `proactive:${input.userId}:WORKLOAD_WARNING:${localDate}`,
      priority: 'HIGH',
      title: 'Your current workload may exceed your available time',
      message: `Estimated pending work (${requiredMinutes}m) exceeds remaining unscheduled window (${totalFreeMinutes}m before ${input.workDayEnd}).`,
      explanation: `Summed estimatedMinutes across ${dueTodayOrOverdueOpen.length} due/overdue open task(s) vs remaining gap between ${toLocalTimeString(now, timezone)} and ${input.workDayEnd}.`,
      evidence: { requiredMinutes, availableMinutes: totalFreeMinutes },
      suggestedAction: {
        actionType: 'OPEN_PLANNER',
        requiresApproval: false,
        label: 'Reprioritize Today',
        route: '/planner',
      },
    });
  }

  // 6. Time Availability Detection (Free >= 60m window)
  const significantFree = freeWindows.find((w) => w.durationMinutes >= 90) ?? freeWindows[0];
  if (significantFree) {
    const hoursStr =
      significantFree.durationMinutes >= 120
        ? `${Math.floor(significantFree.durationMinutes / 60)}-hour`
        : `${significantFree.durationMinutes}-minute`;
    candidates.push({
      type: 'FREE_TIME_WINDOW',
      dedupeKey: `proactive:${input.userId}:FREE_TIME_WINDOW:${localDate}:${significantFree.localStart}`,
      priority: 'MEDIUM',
      title: `You have a free ${hoursStr} period ${significantFree.label}`,
      message: `Unscheduled window detected from ${significantFree.localStart} to ${significantFree.localEnd} (${timezone}).`,
      explanation: `Analyzed scheduled blocks and external events between ${input.workDayStart} and ${input.workDayEnd} to locate an open ${significantFree.durationMinutes}m gap.`,
      evidence: {
        localStart: significantFree.localStart,
        localEnd: significantFree.localEnd,
        durationMinutes: significantFree.durationMinutes,
      },
    });
  }

  // 7. Smart Rescheduling Suggestion (Pairs top overdue/unscheduled task with detected free window — Approval Required!)
  const candidateTaskForReschedule = overdueTasks[0] ?? upcomingDeadlines[0] ?? openTasks[0];
  if (candidateTaskForReschedule && significantFree) {
    const blockMins = Math.min(
      candidateTaskForReschedule.estimatedMinutes ?? 45,
      significantFree.durationMinutes,
    );
    const blockStart = significantFree.startAt;
    const blockEnd = new Date(blockStart.getTime() + blockMins * 60_000);
    candidates.push({
      type: 'RESCHEDULE_SUGGESTION',
      dedupeKey: `proactive:${input.userId}:RESCHEDULE_SUGGESTION:${localDate}:${candidateTaskForReschedule.id}`,
      priority: overdueTasks.length > 0 ? 'HIGH' : 'MEDIUM',
      title: `Schedule "${candidateTaskForReschedule.title}" into your ${significantFree.localStart} free slot`,
      message: `Reserve ${blockMins}m (${significantFree.localStart}–${toLocalTimeString(blockEnd, timezone)}) to complete "${candidateTaskForReschedule.title}".`,
      explanation: `Paired priority task "${candidateTaskForReschedule.title}" with your open ${significantFree.durationMinutes}m gap. Requires your approval before modifying the calendar.`,
      evidence: {
        taskId: candidateTaskForReschedule.id,
        startAt: blockStart.toISOString(),
        endAt: blockEnd.toISOString(),
      },
      suggestedAction: {
        actionType: 'BOOK_FOCUS_BLOCK',
        requiresApproval: true,
        label: 'Approve & Schedule Block',
        taskId: candidateTaskForReschedule.id,
        startAt: blockStart.toISOString(),
        endAt: blockEnd.toISOString(),
      },
    });
  }

  // 8. Missed Commitment Detection
  const missedBlocks = input.schedules.filter(
    (s) =>
      toLocalDateString(s.startAt, timezone) === localDate &&
      s.endAt < now &&
      s.scheduleStatus !== 'COMPLETED' &&
      s.scheduleStatus !== 'CANCELLED' &&
      s.taskStatus !== 'COMPLETED',
  );
  if (missedBlocks.length > 0) {
    candidates.push({
      type: 'MISSED_COMMITMENT',
      dedupeKey: `proactive:${input.userId}:MISSED_COMMITMENT:${localDate}`,
      priority: 'HIGH',
      title: `${missedBlocks.length} scheduled block${missedBlocks.length === 1 ? '' : 's'} passed without completion`,
      message: `Scheduled time for "${missedBlocks[0].taskTitle}" ended at ${toLocalTimeString(missedBlocks[0].endAt, timezone)}, but the task is still ${missedBlocks[0].taskStatus}.`,
      explanation: `Detected ${missedBlocks.length} planned schedule window(s) earlier today whose end time has passed while the linked task remains open.`,
      evidence: { scheduleIds: missedBlocks.map((m) => m.id) },
      suggestedAction: {
        actionType: 'OPEN_PLANNER',
        requiresApproval: false,
        label: 'Reschedule Missed Work',
        route: '/planner',
      },
    });
  }

  // 9. Incomplete Project Detection
  const deadlineHorizon = new Date(now.getTime() + 7 * 86400_000);
  const incompleteProjects = input.projects.filter(
    (p) =>
      p.status === 'ACTIVE' &&
      p.totalTasks > p.completedTasks &&
      p.deadline &&
      p.deadline <= deadlineHorizon,
  );
  if (incompleteProjects.length > 0) {
    const p = incompleteProjects[0];
    const remaining = p.totalTasks - p.completedTasks;
    candidates.push({
      type: 'INCOMPLETE_PROJECT',
      dedupeKey: `proactive:${input.userId}:INCOMPLETE_PROJECT:${localDate}:${p.id}`,
      priority: 'HIGH',
      title: `Project "${p.name}" has ${remaining} remaining task(s) before deadline`,
      message: `${p.completedTasks}/${p.totalTasks} tasks complete (${p.deadline ? `deadline ${toLocalDateString(p.deadline, timezone)}` : 'active'}).`,
      explanation: `Active project "${p.name}" has a deadline within 7 days and incomplete tasks remaining.`,
      evidence: { projectId: p.id, remainingTasks: remaining },
    });
  }

  // 10. Weekly Productivity Insights
  candidates.push({
    type: 'WEEKLY_INSIGHT',
    dedupeKey: `proactive:${input.userId}:WEEKLY_INSIGHT:${localDate}`,
    priority: 'LOW',
    title: `Weekly Productivity Score: ${input.weeklyAnalytics.productivityScore}/100`,
    message: `Completed ${input.weeklyAnalytics.completedTasks}/${input.weeklyAnalytics.totalTasks} tasks (${input.weeklyAnalytics.taskCompletionRate}% count, ${input.weeklyAnalytics.timeCompletionRate}% time) and ${input.weeklyAnalytics.totalFocusMinutes}m of focus over the last 7 days.`,
    explanation: `Aggregated strictly from your past 7 days of tasks, focus sessions, and habit check-ins.`,
    evidence: { ...input.weeklyAnalytics },
  });

  // 11. Study / Work Planning Suggestions
  if (localHour >= 18 && !input.tomorrowPlanned && openTasks.length > 0) {
    candidates.push({
      type: 'STUDY_PLAN_SUGGESTION',
      dedupeKey: `proactive:${input.userId}:STUDY_PLAN_SUGGESTION:${localDate}`,
      priority: 'MEDIUM',
      title: `Plan tomorrow (${tomorrowLocal}) before wrapping up`,
      message: `You have ${openTasks.length} open task(s) and haven't confirmed tomorrow's plan yet.`,
      explanation: `Local time is after 18:00 (${timezone}), tomorrow's daily review is not marked planned, and open tasks exist.`,
      evidence: { tomorrowLocal, openTasksCount: openTasks.length },
      suggestedAction: {
        actionType: 'OPEN_PLANNER',
        requiresApproval: false,
        label: 'Start Evening Plan',
        route: '/planner',
      },
    });
  }

  // 12. Relevant Reminders (Pending Email Commitments)
  if (input.pendingEmailCommitments.length > 0) {
    candidates.push({
      type: 'RELEVANT_REMINDER',
      dedupeKey: `proactive:${input.userId}:RELEVANT_REMINDER:${localDate}`,
      priority: 'MEDIUM',
      title: `${input.pendingEmailCommitments.length} email commitment(s) await your triage`,
      message: `Extracted "${input.pendingEmailCommitments[0].eventTitle}" (${input.pendingEmailCommitments[0].actionStatus}) needs review before calendar sync.`,
      explanation: `Found ${input.pendingEmailCommitments.length} extracted email commitment(s) in PENDING_APPROVAL or CLARIFICATION_NEEDED status.`,
      evidence: { count: input.pendingEmailCommitments.length },
      suggestedAction: {
        actionType: 'OPEN_EMAIL_TRIAGE',
        requiresApproval: false,
        label: 'Review Email Triage',
        route: '/email-intelligence',
      },
    });
  }

  return {
    localDate,
    tomorrowLocal,
    freeWindows,
    workloadSummary: {
      requiredMinutes,
      availableMinutes: totalFreeMinutes,
      overloaded,
    },
    briefingSummary: {
      importantTomorrowCount: importantTomorrowTasks.length,
      todayScheduledCount: todayScheduled.length,
      overdueCount: overdueTasks.length,
      upcomingDeadlineCount: upcomingDeadlines.length,
      freeWindowMinutes: totalFreeMinutes,
    },
    candidates,
  };
}
