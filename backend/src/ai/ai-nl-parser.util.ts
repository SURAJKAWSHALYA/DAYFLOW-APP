import {
  addDaysToDateString,
  localDateTimeToUtc,
  toLocalDateString,
  toLocalTimeString,
} from '../common/domain/timezone.util';
import {
  AiActionProposalDraft,
  AiPlanTurnInput,
  AiReadToolCall,
} from './ai.types';

export interface ParsedTimeOfDay {
  hour: number;
  minute: number;
  hhmm: string;
}

export function extractTimeOfDay(text: string): ParsedTimeOfDay | null {
  // 12-hour format like "4 PM", "4:30 pm", "11am"
  const match12 = text.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i);
  if (match12) {
    let hour = Number(match12[1]);
    const minute = match12[2] ? Number(match12[2]) : 0;
    const period = match12[3].toLowerCase();
    if (period === 'pm' && hour < 12) hour += 12;
    if (period === 'am' && hour === 12) hour = 0;
    return {
      hour,
      minute,
      hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    };
  }

  // 24-hour format like "16:00" or "09:30"
  const match24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (match24) {
    const hour = Number(match24[1]);
    const minute = Number(match24[2]);
    return {
      hour,
      minute,
      hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    };
  }

  return null;
}

export function extractDurationMinutes(text: string): number | null {
  const minMatch = text.match(/\b(\d{1,3})\s*(?:min|mins|minutes)\b/i);
  if (minMatch) return Math.max(5, Math.min(480, Number(minMatch[1])));
  const hrMatch = text.match(/\b(\d(?:\.\d)?)\s*(?:hr|hrs|hour|hours)\b/i);
  if (hrMatch) return Math.max(15, Math.min(480, Math.round(Number(hrMatch[1]) * 60)));
  return null;
}

export function extractPriority(text: string): 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | undefined {
  const lower = text.toLowerCase();
  if (/\b(critical|urgent|asap)\b/.test(lower)) return 'CRITICAL';
  if (/\bhigh\s+priority\b|\bimportant\b/.test(lower)) return 'HIGH';
  if (/\blow\s+priority\b/.test(lower)) return 'LOW';
  if (/\bmedium\s+priority\b/.test(lower)) return 'MEDIUM';
  return undefined;
}

export function resolveRelativeLocalDate(
  text: string,
  timezone: string,
  now: Date = new Date(),
): string | null {
  const lower = text.toLowerCase();
  const todayLocal = toLocalDateString(now, timezone);

  const isoMatch = lower.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  if (/\btoday\b|\btonight\b/.test(lower)) return todayLocal;
  if (/\btomorrow\b/.test(lower)) return addDaysToDateString(todayLocal, 1);

  const inDaysMatch = lower.match(/\bin\s+(\d{1,2})\s+days?\b/);
  if (inDaysMatch) return addDaysToDateString(todayLocal, Number(inDaysMatch[1]));

  const weekdays = [
    'sunday',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
  ];
  for (let idx = 0; idx < weekdays.length; idx += 1) {
    if (lower.includes(weekdays[idx])) {
      const [y, m, d] = todayLocal.split('-').map(Number);
      const currentDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      let delta = (idx - currentDow + 7) % 7;
      if (delta === 0 || lower.includes(`next ${weekdays[idx]}`)) {
        delta = delta === 0 ? 7 : delta;
      }
      return addDaysToDateString(todayLocal, delta);
    }
  }

  return null;
}

export function resolveDateRangeForQuery(
  text: string,
  timezone: string,
  weekStartsOn: string,
  now: Date = new Date(),
): { startDate: string; endDate: string; label: string } {
  const lower = text.toLowerCase();
  const todayLocal = toLocalDateString(now, timezone);

  if (/\btomorrow\b/.test(lower)) {
    const tmrw = addDaysToDateString(todayLocal, 1);
    return { startDate: tmrw, endDate: tmrw, label: `tomorrow (${tmrw})` };
  }

  if (/\btoday\b/.test(lower)) {
    return { startDate: todayLocal, endDate: todayLocal, label: `today (${todayLocal})` };
  }

  const [y, m, d] = todayLocal.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const offsetToStart = weekStartsOn === 'SUNDAY' ? -dow : dow === 0 ? -6 : 1 - dow;
  const thisWeekStart = addDaysToDateString(todayLocal, offsetToStart);

  if (/\bnext\s+week\b/.test(lower)) {
    const nextStart = addDaysToDateString(thisWeekStart, 7);
    const nextEnd = addDaysToDateString(nextStart, 6);
    return { startDate: nextStart, endDate: nextEnd, label: `next week (${nextStart} to ${nextEnd})` };
  }

  if (/\bthis\s+week\b|\bweek\b/.test(lower)) {
    const weekEnd = addDaysToDateString(thisWeekStart, 6);
    return { startDate: thisWeekStart, endDate: weekEnd, label: `this week (${thisWeekStart} to ${weekEnd})` };
  }

  // Default 7-day rolling agenda
  return {
    startDate: todayLocal,
    endDate: addDaysToDateString(todayLocal, 6),
    label: `upcoming 7 days (${todayLocal} to ${addDaysToDateString(todayLocal, 6)})`,
  };
}

function cleanEntityTitle(raw: string): string {
  return raw
    .replace(/\b(today|tomorrow|tonight|next week|this week)\b/gi, '')
    .replace(/\b(at\s+(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm)|at\s+(?:[01]?\d|2[0-3]):[0-5]\d)\b/gi, '')
    .replace(/\b(with\s+(?:critical|high|medium|low)\s+priority)\b/gi, '')
    .replace(/\bfor\s+\d+\s*(?:min|mins|minutes|hr|hrs|hour|hours)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-:,"']+|[\s\-:,"'.]+$/g, '')
    .trim();
}

function toSentenceTitle(raw: string): string {
  const cleaned = cleanEntityTitle(raw);
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function planDeterministicTurn(input: AiPlanTurnInput): {
  readTools: AiReadToolCall[];
  actionProposals: AiActionProposalDraft[];
  suggestions: string[];
  intentSummary: string;
} {
  const text = input.message.trim();
  const lower = text.toLowerCase();
  const tz = input.timezone || 'Asia/Colombo';
  const todayLocal = toLocalDateString(new Date(), tz);
  const tomorrowLocal = addDaysToDateString(todayLocal, 1);

  const readTools: AiReadToolCall[] = [];
  const actionProposals: AiActionProposalDraft[] = [];
  const suggestions: string[] = [];

  // 1. Move / Reschedule an existing calendar event
  if (
    /\b(move|reschedule|shift)\b/.test(lower) &&
    (/\b(to|at)\b/.test(lower) || extractTimeOfDay(text) !== null || resolveRelativeLocalDate(text, tz) !== null)
  ) {
    const startRange = addDaysToDateString(todayLocal, -1);
    const endRange = addDaysToDateString(todayLocal, 14);
    readTools.push({
      toolName: 'getCalendarEvents',
      args: {
        start: localDateTimeToUtc(startRange, '00:00', tz).toISOString(),
        end: localDateTimeToUtc(endRange, '23:59', tz).toISOString(),
      },
    });
    readTools.push({ toolName: 'listTasks', args: { limit: 50 } });

    const newTime = extractTimeOfDay(text);
    const newDate = resolveRelativeLocalDate(text, tz);
    const schedules = input.userSnapshot?.schedules ?? [];

    // Try matching quoted or phrase target
    const quoted = text.match(/["']([^"']+)["']/)?.[1];
    const targetPhrase =
      quoted ||
      text
        .replace(/^(please\s+)?(move|reschedule|shift)\s+(my\s+)?/i, '')
        .replace(/\s+(to|at)\s+.*$/i, '')
        .trim();

    const matchedSchedule = schedules.find((s) =>
      targetPhrase ? s.taskTitle.toLowerCase().includes(targetPhrase.toLowerCase()) : false,
    ) ?? schedules.find((s) =>
      s.taskTitle
        .toLowerCase()
        .split(/\s+/)
        .some((word) => word.length >= 4 && lower.includes(word)),
    );

    if (matchedSchedule && (newTime || newDate)) {
      const existingStart = new Date(matchedSchedule.startAt);
      const existingEnd = new Date(matchedSchedule.endAt);
      const durationMs = Math.max(15 * 60_000, existingEnd.getTime() - existingStart.getTime());
      const targetDateStr = newDate ?? toLocalDateString(existingStart, tz);
      const targetTimeStr = newTime?.hhmm ?? toLocalTimeString(existingStart, tz);
      const nextStartUtc = localDateTimeToUtc(targetDateStr, targetTimeStr, tz);
      const nextEndUtc = new Date(nextStartUtc.getTime() + durationMs);

      actionProposals.push({
        toolName: 'updateCalendarEvent',
        summary: `Move "${matchedSchedule.taskTitle}" to ${targetDateStr} at ${targetTimeStr} (${tz})`,
        args: {
          scheduleId: matchedSchedule.id,
          startAt: nextStartUtc.toISOString(),
          endAt: nextEndUtc.toISOString(),
        },
        preview: {
          title: matchedSchedule.taskTitle,
          previousStartAt: matchedSchedule.startAt,
          previousEndAt: matchedSchedule.endAt,
          newStartAt: nextStartUtc.toISOString(),
          newEndAt: nextEndUtc.toISOString(),
          timezone: tz,
        },
      });
      suggestions.push('Conflict detection will run automatically upon approval before updating your calendar.');
    } else if (!matchedSchedule) {
      suggestions.push(
        `No scheduled event matching "${targetPhrase || 'that title'}" was found in the next 14 days. Check your upcoming events below or specify the exact event name.`,
      );
    }

    return {
      readTools,
      actionProposals,
      suggestions,
      intentSummary: 'reschedule_calendar_event',
    };
  }

  // 2. Plan tomorrow / daily planning
  if (/\bplan\b/.test(lower) && /\b(tomorrow|today|day|daily)\b/.test(lower)) {
    readTools.push({ toolName: 'getDailyPlannerOverview', args: {} });
    readTools.push({ toolName: 'listTasks', args: { limit: 30 } });
    suggestions.push(
      'Review any overdue or unfinished tasks first, then approve the proposed tomorrow schedule blocks below.',
    );
    return {
      readTools,
      actionProposals,
      suggestions,
      intentSummary: 'daily_planning',
    };
  }

  // 3. Productivity analysis / summary
  if (
    /\b(summarize|summary|analy[sz]e|productivity|progress|report|how am i doing)\b/.test(lower)
  ) {
    const period = /\bmonth\b/.test(lower)
      ? 'monthly'
      : /\b(today|daily)\b/.test(lower)
        ? 'daily'
        : 'weekly';
    readTools.push({ toolName: 'getProductivityAnalytics', args: { period } });
    readTools.push({ toolName: 'listTasks', args: { limit: 50 } });
    readTools.push({ toolName: 'listHabits', args: {} });
    readTools.push({ toolName: 'getFocusOverview', args: {} });
    return {
      readTools,
      actionProposals,
      suggestions,
      intentSummary: 'productivity_analysis',
    };
  }

  // 4. Show / list Calendar events / schedule
  if (
    /\b(show|list|view|what('?s| is)|check|get)\b/.test(lower) &&
    /\b(schedule|calendar|events?|meetings?|lectures?|agenda|week)\b/.test(lower)
  ) {
    const range = resolveDateRangeForQuery(text, tz, input.weekStartsOn || 'MONDAY');
    readTools.push({
      toolName: 'getCalendarEvents',
      args: {
        start: localDateTimeToUtc(range.startDate, '00:00', tz).toISOString(),
        end: localDateTimeToUtc(range.endDate, '23:59', tz).toISOString(),
        rangeLabel: range.label,
      },
    });
    return {
      readTools,
      actionProposals,
      suggestions: [`Showing events and task deadlines for ${range.label} (${tz}).`],
      intentSummary: 'list_calendar',
    };
  }

  // 5. Show / list Tasks
  if (/\b(show|list|find|what|check|get)\b/.test(lower) && /\btasks?|overdue|todo\b/.test(lower)) {
    const overdueOnly = /\boverdue\b/.test(lower);
    readTools.push({
      toolName: 'listTasks',
      args: { ...(overdueOnly ? { overdueOnly: true } : {}), limit: 30 },
    });
    return { readTools, actionProposals, suggestions, intentSummary: 'list_tasks' };
  }

  // 6. Create Project
  if (/\b(create|start|new|add)\b/.test(lower) && /\bproject\b/.test(lower)) {
    const afterFor = text.match(/\bproject\b\s+(?:for|called|named|to)?\s*(.+)$/i)?.[1] ?? text;
    const name = toSentenceTitle(afterFor) || 'New DAYFLOW Project';
    readTools.push({ toolName: 'listProjects', args: {} });
    actionProposals.push({
      toolName: 'createProject',
      summary: `Create project "${name}"`,
      args: {
        name,
        status: 'ACTIVE',
        description: `Created via DAYFLOW AI Assistant from prompt: "${text.slice(0, 120)}"`,
      },
      preview: { name, status: 'ACTIVE' },
    });
    return { readTools, actionProposals, suggestions, intentSummary: 'create_project' };
  }

  // 7. Create Calendar Event / Schedule block
  if (
    /\b(schedule|book|create|add)\b/.test(lower) &&
    /\b(event|meeting|lecture|session|calendar|appointment)\b/.test(lower)
  ) {
    const time = extractTimeOfDay(text) ?? { hour: 10, minute: 0, hhmm: '10:00' };
    const dateStr = resolveRelativeLocalDate(text, tz) ?? tomorrowLocal;
    const durationMinutes = extractDurationMinutes(text) ?? 60;
    const startUtc = localDateTimeToUtc(dateStr, time.hhmm, tz);
    const endUtc = new Date(startUtc.getTime() + durationMinutes * 60_000);

    const rawTitle =
      text.match(/\b(?:schedule|book|create|add)\s+(?:a|an|my)?\s*(.+)$/i)?.[1] ?? text;
    const title = toSentenceTitle(rawTitle) || 'Scheduled Session';

    readTools.push({
      toolName: 'getCalendarEvents',
      args: {
        start: localDateTimeToUtc(dateStr, '00:00', tz).toISOString(),
        end: localDateTimeToUtc(dateStr, '23:59', tz).toISOString(),
      },
    });
    actionProposals.push({
      toolName: 'createCalendarEvent',
      summary: `Schedule "${title}" on ${dateStr} ${time.hhmm} (${durationMinutes}m, ${tz})`,
      args: {
        title,
        startAt: startUtc.toISOString(),
        endAt: endUtc.toISOString(),
        estimatedMinutes: durationMinutes,
      },
      preview: {
        title,
        date: dateStr,
        startAt: startUtc.toISOString(),
        endAt: endUtc.toISOString(),
        durationMinutes,
        timezone: tz,
      },
    });
    return { readTools, actionProposals, suggestions, intentSummary: 'create_calendar_event' };
  }

  // 8. Create Note
  if (/\b(create|write|save|add|take)\b/.test(lower) && /\bnote\b/.test(lower)) {
    const contentRaw =
      text.match(/\bnote\b\s*(?:about|titled|for|:|that)?\s*(.+)$/i)?.[1] ?? text;
    const title = toSentenceTitle(contentRaw).slice(0, 80) || 'Quick Note';
    actionProposals.push({
      toolName: 'createNote',
      summary: `Create note "${title}"`,
      args: {
        title,
        content: contentRaw.trim(),
        noteType: 'QUICK',
      },
      preview: { title, content: contentRaw.trim(), noteType: 'QUICK' },
    });
    return { readTools, actionProposals, suggestions, intentSummary: 'create_note' };
  }

  // 9. Habit check-in or create
  if (/\bhabit\b|\bcheck\s*in\b/.test(lower)) {
    readTools.push({ toolName: 'listHabits', args: {} });
    const habits = input.userSnapshot?.habits ?? [];
    const matchedHabit = habits.find((h) => lower.includes(h.name.toLowerCase()));
    if (matchedHabit && /\b(check\s*in|complete|done|log)\b/.test(lower)) {
      actionProposals.push({
        toolName: 'checkInHabit',
        summary: `Check in habit "${matchedHabit.name}" for ${todayLocal}`,
        args: { habitId: matchedHabit.id, status: 'COMPLETED', logDate: todayLocal },
        preview: { habitName: matchedHabit.name, logDate: todayLocal, status: 'COMPLETED' },
      });
    } else if (/\b(create|add|new)\b/.test(lower)) {
      const nameRaw = text.match(/\bhabit\b\s*(?:for|to|called|named)?\s*(.+)$/i)?.[1] ?? text;
      const name = toSentenceTitle(nameRaw) || 'Daily Habit';
      actionProposals.push({
        toolName: 'createHabit',
        summary: `Create daily habit "${name}"`,
        args: { name, frequency: 'DAILY', targetValue: 1 },
        preview: { name, frequency: 'DAILY', targetValue: 1 },
      });
    }
    return { readTools, actionProposals, suggestions, intentSummary: 'habits' };
  }

  // 10. Focus session start / stop / overview
  if (/\b(focus|pomodoro|timer)\b/.test(lower)) {
    readTools.push({ toolName: 'getFocusOverview', args: {} });
    if (/\b(start|begin)\b/.test(lower)) {
      const mins = extractDurationMinutes(text) ?? 25;
      const sessionType = mins >= 45 ? 'DEEP_50' : 'POMODORO_25';
      actionProposals.push({
        toolName: 'startFocusSession',
        summary: `Start ${mins}-minute focus session (${sessionType})`,
        args: { sessionType, plannedMinutes: mins },
        preview: { sessionType, plannedMinutes: mins },
      });
    } else if (/\b(complete|finish|stop|end)\b/.test(lower) && input.userSnapshot?.activeFocusSessionId) {
      actionProposals.push({
        toolName: 'completeFocusSession',
        summary: 'Complete active focus session',
        args: { sessionId: input.userSnapshot.activeFocusSessionId, distractionCount: 0 },
        preview: { sessionId: input.userSnapshot.activeFocusSessionId },
      });
    }
    return { readTools, actionProposals, suggestions, intentSummary: 'focus' };
  }

  // 11. Goal tracking / update
  if (/\bgoal\b/.test(lower)) {
    readTools.push({ toolName: 'listGoals', args: {} });
    if (/\b(create|add|new)\b/.test(lower)) {
      const titleRaw = text.match(/\bgoal\b\s*(?:to|for|called|named)?\s*(.+)$/i)?.[1] ?? text;
      const title = toSentenceTitle(titleRaw) || 'Personal Productivity Goal';
      actionProposals.push({
        toolName: 'createGoal',
        summary: `Create goal "${title}"`,
        args: { title, goalType: 'SHORT_TERM' },
        preview: { title, goalType: 'SHORT_TERM' },
      });
    } else if (/\b(complete|finish|mark|update)\b/.test(lower)) {
      const goals = input.userSnapshot?.goals ?? [];
      const matched = goals.find((g) => lower.includes(g.title.toLowerCase()));
      if (matched) {
        actionProposals.push({
          toolName: 'updateGoal',
          summary: `Mark goal "${matched.title}" as COMPLETED`,
          args: { goalId: matched.id, status: 'COMPLETED' },
          preview: { goalId: matched.id, title: matched.title, status: 'COMPLETED' },
        });
      }
    }
    return { readTools, actionProposals, suggestions, intentSummary: 'goals' };
  }

  // 12. List or Snooze Notifications / Alerts (skip creation commands like "create/set/add reminder")
  if (
    /\b(notification|reminder|alert)s?\b/.test(lower) &&
    !/\b(create|add|set|new|make)\b/.test(lower) &&
    !/\bremind\s+me\b/.test(lower)
  ) {
    readTools.push({ toolName: 'listNotifications', args: {} });
    const latest = input.userSnapshot?.notifications?.[0];
    if (latest && /\bsnooze\b/.test(lower)) {
      actionProposals.push({
        toolName: 'snoozeNotification',
        summary: `Snooze "${latest.title}" for 15 minutes`,
        args: { notificationId: latest.id, minutes: 15 },
        preview: { notificationId: latest.id, title: latest.title, minutes: 15 },
      });
    }
    return { readTools, actionProposals, suggestions, intentSummary: 'notifications' };
  }

  // 13. Complete or update existing task
  if (/\b(complete|finish|done|mark)\b/.test(lower) && /\btask\b/.test(lower)) {
    readTools.push({ toolName: 'listTasks', args: { limit: 30 } });
    const tasks = input.userSnapshot?.tasks ?? [];
    const matched = tasks.find(
      (t) => t.status !== 'COMPLETED' && lower.includes(t.title.toLowerCase()),
    );
    if (matched) {
      actionProposals.push({
        toolName: 'completeTask',
        summary: `Complete task "${matched.title}"`,
        args: { taskId: matched.id },
        preview: { taskId: matched.id, title: matched.title, newStatus: 'COMPLETED' },
      });
      return { readTools, actionProposals, suggestions, intentSummary: 'complete_task' };
    }
  }

  // 14. Create Task or Reminder (e.g. "Add a task for tomorrow.", "Remind me to prepare for my meeting.")
  if (
    /\b(create|add|new|set|remind me|need to)\b/.test(lower) &&
    (/\btask\b|\bremind\b|\breminder\b|\bneed to\b/.test(lower) || !/\b(show|list|what|check|get)\b/.test(lower))
  ) {
    const isReminderRequest = /\b(remind me|reminder)\b/.test(lower);
    const rawBody =
      text
        .replace(/^(?:please\s+)?(?:create|add|make|set)\s+(?:a\s+)?(?:new\s+)?(?:task|reminder)\s+(?:to|for|about|called|named)?\s*/i, '')
        .replace(/^(?:please\s+)?(?:remind me(?:\s+to)?|i need to)\s+/i, '')
        .trim() || text;
    const title =
      toSentenceTitle(rawBody) ||
      (isReminderRequest ? 'Scheduled Reminder' : 'New Task');
    const dateStr = resolveRelativeLocalDate(text, tz);
    const time = extractTimeOfDay(text);
    const priority = extractPriority(text) ?? 'MEDIUM';
    const estimatedMinutes = extractDurationMinutes(text) ?? 30;
    const effectiveDate = dateStr ?? (isReminderRequest || time ? todayLocal : null);
    const dueAt = effectiveDate
      ? localDateTimeToUtc(effectiveDate, time?.hhmm ?? '17:00', tz).toISOString()
      : undefined;
    const remindAt = isReminderRequest
      ? dueAt ??
        new Date(Date.now() + 60 * 60_000).toISOString()
      : undefined;

    readTools.push({ toolName: 'listProjects', args: {} });
    actionProposals.push({
      toolName: 'createTask',
      summary: `${isReminderRequest ? 'Create task & reminder' : 'Create task'} "${title}"${effectiveDate ? ` due ${effectiveDate}` : ''} (${priority})`,
      args: {
        title,
        priority,
        estimatedMinutes,
        ...(dueAt ? { dueAt } : {}),
        ...(remindAt ? { remindAt } : {}),
      },
      preview: {
        title,
        priority,
        estimatedMinutes,
        ...(dueAt ? { dueAt, localDate: effectiveDate, timezone: tz } : {}),
        ...(remindAt ? { remindAt } : {}),
      },
    });
    return {
      readTools,
      actionProposals,
      suggestions,
      intentSummary: isReminderRequest ? 'create_reminder' : 'create_task',
    };
  }

  // Default contextual overview
  readTools.push({ toolName: 'listTasks', args: { limit: 15 } });
  readTools.push({
    toolName: 'getCalendarEvents',
    args: {
      start: localDateTimeToUtc(todayLocal, '00:00', tz).toISOString(),
      end: localDateTimeToUtc(tomorrowLocal, '23:59', tz).toISOString(),
    },
  });
  suggestions.push(
    'Try commands like "Create a task to finish my assignment tomorrow.", "Show my schedule for next week.", or "Summarize my productivity this week."',
  );
  return { readTools, actionProposals, suggestions, intentSummary: 'general_context' };
}
