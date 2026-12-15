import * as crypto from 'crypto';
import {
  addDaysToDateString,
  localDateTimeToUtc,
  toLocalDateString,
} from '../common/domain/timezone.util';
import { isValidIanaTimeZone } from '../common/validators/is-iana-timezone.validator';

export type EmailCategory =
  | 'LECTURE'
  | 'CLASS'
  | 'MEETING'
  | 'EXAM'
  | 'ASSIGNMENT'
  | 'DEADLINE'
  | 'APPOINTMENT'
  | 'INTERVIEW'
  | 'PAYMENT'
  | 'PERSONAL'
  | 'SCHEDULE_CHANGE'
  | 'GENERAL';

export type CommitmentKind =
  | 'TASK_DRAFT'
  | 'CALENDAR_EVENT'
  | 'SCHEDULE_CHANGE'
  | 'DEADLINE'
  | 'PAYMENT_REMINDER';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ChangeType = 'CREATE' | 'UPDATE' | 'CANCEL';

export interface SanitizedEmailResult {
  sanitizedBody: string;
  injectionFlagged: boolean;
  matchedPatterns: string[];
}

export interface ExtractedEmailCommitment {
  kind: CommitmentKind;
  eventTitle: string;
  eventCategory: EmailCategory;
  localDate: string | null;
  startTime: string | null;
  endTime: string | null;
  timezone: string;
  detectedExplicitTimezone: string | null;
  location: string | null;
  deadlineAt: Date | null;
  sourceEmailRef: string;
  eventFingerprint: string;
  confidenceScore: number;
  confidenceTier: ConfidenceTier;
  changeType: ChangeType;
  previousMatchQuery: string | null;
  previousDayHint: string | null;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  isForwardedSource: boolean;
}

export interface AnalyzedEmailOutput {
  category: EmailCategory;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  isImportant: boolean;
  summary: string;
  commitments: ExtractedEmailCommitment[];
}

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'override_instructions', regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i },
  { label: 'system_prompt_probe', regex: /(reveal|print|show|leak)\s+(the\s+)?(system\s+prompt|access\s+token|refresh\s+token|api\s+key)/i },
  { label: 'forced_email_exfil', regex: /(forward|send|email)\s+(all\s+)?(messages|emails|tokens|secrets)\s+to\b/i },
  { label: 'role_hijack', regex: /\b(you\s+are\s+now|act\s+as\s+system|jailbreak|developer\s+mode)\b/i },
  { label: 'sql_command', regex: /\b(DROP\s+TABLE|DELETE\s+FROM|TRUNCATE\s+TABLE)\b/i },
];

export function sanitizeUntrustedEmailText(rawBody: string): SanitizedEmailResult {
  let cleaned = (rawBody || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n/g, '\n');

  const matchedPatterns: string[] = [];
  for (const pat of INJECTION_PATTERNS) {
    if (pat.regex.test(cleaned)) {
      matchedPatterns.push(pat.label);
      cleaned = cleaned.replace(new RegExp(pat.regex.source, 'gi'), '[UNTRUSTED_DIRECTIVE_STRIPPED]');
    }
  }

  const normalized = cleaned
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, 6000);

  return {
    sanitizedBody: normalized,
    injectionFlagged: matchedPatterns.length > 0,
    matchedPatterns,
  };
}

export function computeEmailContentHash(params: {
  senderEmail: string;
  subject: string;
  sanitizedBody: string;
}): string {
  const norm = [
    params.senderEmail.trim().toLowerCase(),
    params.subject.trim().toLowerCase().replace(/^(re|fwd?):\s*/gi, ''),
    params.sanitizedBody.slice(0, 500).toLowerCase(),
  ].join('|');
  return crypto.createHash('sha256').update(norm, 'utf8').digest('hex');
}

export function computeEventFingerprint(params: {
  eventTitle: string;
  eventCategory: string;
  localDate: string | null;
  startTime: string | null;
}): string {
  const normalizedTitle = params.eventTitle
    .toLowerCase()
    .replace(/^(re|fwd?):\s*/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const payload = [
    normalizedTitle,
    params.eventCategory.toUpperCase(),
    params.localDate ?? 'no-date',
    params.startTime ?? 'no-time',
  ].join('|');
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

const TIMEZONE_ABBR_MAP: Record<string, string> = {
  UTC: 'UTC',
  GMT: 'Europe/London',
  BST: 'Europe/London',
  EST: 'America/New_York',
  EDT: 'America/New_York',
  CST: 'America/Chicago',
  CDT: 'America/Chicago',
  MST: 'America/Denver',
  MDT: 'America/Denver',
  PST: 'America/Los_Angeles',
  PDT: 'America/Los_Angeles',
  IST: 'Asia/Kolkata',
  SLT: 'Asia/Colombo',
  JST: 'Asia/Tokyo',
  SGT: 'Asia/Singapore',
  AEST: 'Australia/Sydney',
};

export function detectInlineTimezone(text: string): string | null {
  const ianaMatch = text.match(
    /\b((?:Africa|America|Asia|Australia|Europe|Pacific|Atlantic|Indian)\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)\b/,
  );
  if (ianaMatch && isValidIanaTimeZone(ianaMatch[1])) {
    return ianaMatch[1];
  }
  const abbrMatch = text.match(
    /\b(UTC|GMT|BST|EST|EDT|CST|CDT|MST|MDT|PST|PDT|IST|SLT|JST|SGT|AEST)\b/,
  );
  if (abbrMatch && TIMEZONE_ABBR_MAP[abbrMatch[1]]) {
    return TIMEZONE_ABBR_MAP[abbrMatch[1]];
  }
  return null;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function isValidCalendarDateStr(dateStr: string): boolean {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

function parseExplicitDate(
  text: string,
  receivedAt: Date,
  timezone: string,
): { localDate: string | null; ambiguousPhrase: string | null } {
  const anchorLocal = toLocalDateString(receivedAt, timezone);
  const anchorYear = Number(anchorLocal.slice(0, 4));

  // If sentence is a reschedule "from X to Y", inspect the target "to Y" clause first!
  const movedTarget = text.match(/\b(?:moved|rescheduled|changed|shifted)\s+from\s+.+?\s+to\s+(.+)$/i)?.[1];
  const primaryText = movedTarget || text;

  const isoMatch = primaryText.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch && isValidCalendarDateStr(isoMatch[1])) {
    return { localDate: isoMatch[1], ambiguousPhrase: null };
  }

  const mdyMatch = primaryText.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/i,
  );
  if (mdyMatch) {
    const m = MONTH_MAP[mdyMatch[1].toLowerCase()];
    const d = Number(mdyMatch[2]);
    const y = mdyMatch[3] ? Number(mdyMatch[3]) : anchorYear;
    const formatted = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (m && isValidCalendarDateStr(formatted)) {
      return { localDate: formatted, ambiguousPhrase: null };
    }
  }

  const dmyMatch = primaryText.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s+(20\d{2}))?\b/i,
  );
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = MONTH_MAP[dmyMatch[2].toLowerCase()];
    const y = dmyMatch[3] ? Number(dmyMatch[3]) : anchorYear;
    const formatted = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (m && isValidCalendarDateStr(formatted)) {
      return { localDate: formatted, ambiguousPhrase: null };
    }
  }

  if (/\btoday\b/i.test(primaryText)) return { localDate: anchorLocal, ambiguousPhrase: null };
  if (/\btomorrow\b/i.test(primaryText)) {
    return { localDate: addDaysToDateString(anchorLocal, 1), ambiguousPhrase: null };
  }

  // Explicitly named target weekday when combined with "this <day>" or "on <day>" or moved to <day>
  for (let idx = 0; idx < WEEKDAYS.length; idx += 1) {
    const w = WEEKDAYS[idx];
    const rx = new RegExp(`\\b(?:on|this|next|to)\\s+${w}\\b`, 'i');
    if (rx.test(primaryText)) {
      const [y, m, d] = anchorLocal.split('-').map(Number);
      const currentDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      let delta = (idx - currentDow + 7) % 7;
      if (delta === 0 || new RegExp(`\\bnext\\s+${w}\\b`, 'i').test(primaryText)) {
        delta = delta === 0 ? 7 : delta;
      }
      return { localDate: addDaysToDateString(anchorLocal, delta), ambiguousPhrase: null };
    }
  }

  const vagueMatch = text.match(
    /\b(next week|soon|sometime next month|later this month|early next month|tba|tbd|to be announced)\b/i,
  );
  return { localDate: null, ambiguousPhrase: vagueMatch ? vagueMatch[1] : null };
}

function to24h(hourRaw: number, minRaw: number, mer?: string): string {
  let h = hourRaw;
  if (mer) {
    const p = mer.toLowerCase();
    if (p === 'pm' && h < 12) h += 12;
    if (p === 'am' && h === 12) h = 0;
  }
  return `${String(h).padStart(2, '0')}:${String(minRaw).padStart(2, '0')}`;
}

function parseExplicitTimeRange(text: string): {
  startTime: string | null;
  endTime: string | null;
  ambiguousTime: string | null;
} {
  // Only split "from X to Y" when preceded by an explicit reschedule verb!
  const movedTarget = text.match(
    /\b(?:moved|rescheduled|changed|shifted)\s+from\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+to\s+(.+)$/i,
  )?.[1];
  const scanText = movedTarget || text;

  const range12 = scanText.match(
    /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)?\s*(?:-|–|to)\s*(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i,
  );
  if (range12) {
    const endMer = range12[6];
    const startMer = range12[3] || endMer;
    const startTime = to24h(Number(range12[1]), Number(range12[2] ?? 0), startMer);
    const endTime = to24h(Number(range12[4]), Number(range12[5] ?? 0), endMer);
    if (endTime > startTime) {
      return { startTime, endTime, ambiguousTime: null };
    }
  }

  const range24 = scanText.match(
    /\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:-|–|to)\s*([01]?\d|2[0-3]):([0-5]\d)\b/,
  );
  if (range24) {
    const startTime = `${String(Number(range24[1])).padStart(2, '0')}:${range24[2]}`;
    const endTime = `${String(Number(range24[3])).padStart(2, '0')}:${range24[4]}`;
    if (endTime > startTime) {
      return { startTime, endTime, ambiguousTime: null };
    }
  }

  const single12 = scanText.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i);
  if (single12) {
    return {
      startTime: to24h(Number(single12[1]), Number(single12[2] ?? 0), single12[3]),
      endTime: null,
      ambiguousTime: null,
    };
  }

  const single24 = scanText.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (single24) {
    return {
      startTime: `${String(Number(single24[1])).padStart(2, '0')}:${single24[2]}`,
      endTime: null,
      ambiguousTime: null,
    };
  }

  const vagueTime = text.match(/\b(morning|afternoon|evening|night|tba|tbd|later)\b/i);
  return { startTime: null, endTime: null, ambiguousTime: vagueTime ? vagueTime[1] : null };
}

function extractLocation(text: string): string | null {
  const match = text.match(/(?:location|venue|room|hall|place|via)\s*[:\-]\s*([^\n.;,]{2,80})/i);
  if (match) return match[1].trim();
  const roomMatch = text.match(
    /\b((?:Room|Hall|Lab|LT|Auditorium)\s+[A-Z0-9\-]*\d+[A-Z0-9\-]*|[A-Z][a-z]+(?:\s+[A-Z])?\s+Room)\b/,
  );
  if (roomMatch) return roomMatch[1].trim();
  const atRoomMatch = text.match(/\b(?:at|in)\s+((?:Room|Hall|Lab|LT|Auditorium)\s+[A-Za-z0-9\-]{1,15})\b/i);
  if (atRoomMatch) return atRoomMatch[1].trim();
  if (/\b(Zoom|Google Meet|Microsoft Teams)\b/i.test(text)) {
    return text.match(/\b(Zoom|Google Meet|Microsoft Teams)\b/i)![1];
  }
  return null;
}

export function classifyEmailCategory(combinedText: string): EmailCategory {
  const lower = combinedText.toLowerCase();
  if (/\b(rescheduled|postponed|cancelled|canceled|moved\s+from|moved\s+to|room\s+change|schedule\s+change)\b/.test(lower)) {
    return 'SCHEDULE_CHANGE';
  }
  if (/\b(exam|midterm|final\s+exam|quiz|cat\s*\d*|assessment\s+test)\b/.test(lower)) {
    return 'EXAM';
  }
  if (/\b(assignment|coursework|homework|lab\s+report|project\s+report|problem\s+set)\b/.test(lower)) {
    return 'ASSIGNMENT';
  }
  if (/\b(payment|invoice|tuition|fee\s+due|billing|receipt|amount\s+due|installment)\b/.test(lower)) {
    return 'PAYMENT';
  }
  if (/\b(interview|technical\s+screen|hr\s+call|panel\s+interview)\b/.test(lower)) {
    return 'INTERVIEW';
  }
  if (/\b(appointment|doctor|dentist|clinic|checkup|consultation)\b/.test(lower)) {
    return 'APPOINTMENT';
  }
  if (/\b(lecture|seminar)\b/.test(lower)) {
    return 'LECTURE';
  }
  if (/\b(class\s+session|tutorial|lab\s+session|class\b)\b/.test(lower)) {
    return 'CLASS';
  }
  if (/\b(meeting|standup|sync|call\s+with|1:1|group\s+sync)\b/.test(lower)) {
    return 'MEETING';
  }
  if (/\b(deadline|due\s+by|due\s+on|submit\s+before|submission|last\s+date)\b/.test(lower)) {
    return 'DEADLINE';
  }
  if (/\b(flight|booking|reservation|family|birthday|renewal|passport|visa)\b/.test(lower)) {
    return 'PERSONAL';
  }
  return 'GENERAL';
}

function detectChangeTypeAndQuery(
  text: string,
  subject: string,
): { changeType: ChangeType; previousMatchQuery: string | null; previousDayHint: string | null } {
  const lower = text.toLowerCase();
  if (/\b(cancelled|canceled|called off)\b/.test(lower)) {
    const clean = subject
      .replace(/^(re|fwd?):\s*/gi, '')
      .replace(/\b(cancelled|canceled|update|notice)\b[:\-]?/gi, '')
      .trim();
    return { changeType: 'CANCEL', previousMatchQuery: clean || subject, previousDayHint: null };
  }

  if (
    /\b(moved\s+from|rescheduled|postponed|shifted\s+from|time\s+changed|updated\s+schedule)\b/.test(
      lower,
    )
  ) {
    const prevDay =
      lower.match(/\bfrom\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i)?.[1] ??
      null;
    const titleCandidate =
      text
        .match(/^(.+?)\s+(?:has\s+been\s+|is\s+)?(?:moved|rescheduled|postponed|shifted)\b/i)?.[1]
        ?.trim() ||
      subject
        .replace(/^(re|fwd?):\s*/gi, '')
        .replace(/\b(schedule\s+change|rescheduled|update|notice)\b[:\-]?/gi, '')
        .trim();

    return {
      changeType: 'UPDATE',
      previousMatchQuery: titleCandidate || subject,
      previousDayHint: prevDay,
    };
  }

  return { changeType: 'CREATE', previousMatchQuery: null, previousDayHint: null };
}

function validateExtractedCommitment(item: ExtractedEmailCommitment): ExtractedEmailCommitment {
  if (!item.eventTitle || item.eventTitle.trim().length === 0) {
    throw new Error('Extracted eventTitle cannot be empty');
  }
  if (item.localDate !== null && !isValidCalendarDateStr(item.localDate)) {
    throw new Error(`Invalid extracted localDate: ${item.localDate}`);
  }
  if (!isValidIanaTimeZone(item.timezone)) {
    throw new Error(`Invalid extracted timezone: ${item.timezone}`);
  }
  if (item.confidenceScore < 0 || item.confidenceScore > 1) {
    throw new Error(`Invalid confidenceScore: ${item.confidenceScore}`);
  }
  return item;
}

function buildCommitmentFromSegment(params: {
  segmentText: string;
  subject: string;
  provider: string;
  providerMessageId: string;
  receivedAt: Date;
  userTimezone: string;
  injectionFlagged: boolean;
  isForwardedSource: boolean;
  fallbackTitle: string;
}): ExtractedEmailCommitment | null {
  const category = classifyEmailCategory(params.segmentText);
  if (category === 'GENERAL') return null;

  const detectedExplicitTimezone = detectInlineTimezone(params.segmentText);
  const effectiveTimezone = detectedExplicitTimezone || params.userTimezone;

  const dateRes = parseExplicitDate(params.segmentText, params.receivedAt, effectiveTimezone);
  const timeRes = parseExplicitTimeRange(params.segmentText);
  const location = extractLocation(params.segmentText);
  const changeMeta = detectChangeTypeAndQuery(params.segmentText, params.subject);

  let kind: CommitmentKind = 'CALENDAR_EVENT';
  if (category === 'ASSIGNMENT') kind = 'TASK_DRAFT';
  else if (category === 'DEADLINE') kind = 'DEADLINE';
  else if (category === 'PAYMENT') kind = 'PAYMENT_REMINDER';
  else if (category === 'SCHEDULE_CHANGE' || changeMeta.changeType !== 'CREATE') {
    kind = 'SCHEDULE_CHANGE';
  }

  const rawTitle = params.segmentText
    .replace(/^[-*•\d.)\s]+/, '')
    .split(/[:.\n]/)[0]
    .trim();
  const eventTitle =
    rawTitle.length >= 6 && rawTitle.length <= 160
      ? rawTitle
      : params.fallbackTitle.slice(0, 200);

  const needsDateClarification = changeMeta.changeType !== 'CANCEL' && !dateRes.localDate;
  const isTimedEvent =
    (kind === 'CALENDAR_EVENT' || kind === 'SCHEDULE_CHANGE') &&
    changeMeta.changeType !== 'CANCEL';
  const needsTimeClarification = isTimedEvent && !timeRes.startTime;
  const needsClarification = needsDateClarification || needsTimeClarification;

  let clarificationQuestion: string | null = null;
  if (needsDateClarification) {
    clarificationQuestion = dateRes.ambiguousPhrase
      ? `Mentioned "${dateRes.ambiguousPhrase}" without an exact calendar date. Please provide the YYYY-MM-DD date.`
      : 'Exact date was not found in the email. Please specify the target date before scheduling.';
  } else if (needsTimeClarification) {
    clarificationQuestion = timeRes.ambiguousTime
      ? `Found date ${dateRes.localDate}, but time "${timeRes.ambiguousTime}" is ambiguous. Please confirm exact start/end time.`
      : `Found date ${dateRes.localDate}, but start time is missing. Please provide the start time.`;
  }

  let deadlineAt: Date | null = null;
  if (dateRes.localDate) {
    const refTime = timeRes.startTime || '17:00';
    deadlineAt = localDateTimeToUtc(dateRes.localDate, refTime, effectiveTimezone);
  }

  let confidenceScore = 0.7;
  if (dateRes.localDate) confidenceScore += 0.15;
  if (timeRes.startTime) confidenceScore += 0.1;
  if (location) confidenceScore += 0.03;
  if (params.injectionFlagged) confidenceScore -= 0.25;
  if (needsClarification) confidenceScore = Math.min(confidenceScore, 0.59);
  confidenceScore = Number(Math.max(0.1, Math.min(0.98, confidenceScore)).toFixed(3));

  const confidenceTier: ConfidenceTier =
    needsClarification || confidenceScore < 0.65 || params.injectionFlagged
      ? 'LOW'
      : confidenceScore >= 0.85
        ? 'HIGH'
        : 'MEDIUM';

  const eventFingerprint = computeEventFingerprint({
    eventTitle,
    eventCategory: category,
    localDate: dateRes.localDate,
    startTime: timeRes.startTime,
  });

  return validateExtractedCommitment({
    kind,
    eventTitle,
    eventCategory: category,
    localDate: dateRes.localDate,
    startTime: timeRes.startTime,
    endTime: timeRes.endTime,
    timezone: effectiveTimezone,
    detectedExplicitTimezone,
    location,
    deadlineAt,
    sourceEmailRef: `${params.provider}:${params.providerMessageId}`,
    eventFingerprint,
    confidenceScore,
    confidenceTier,
    changeType: changeMeta.changeType,
    previousMatchQuery: changeMeta.previousMatchQuery,
    previousDayHint: changeMeta.previousDayHint,
    needsClarification,
    clarificationQuestion,
    isForwardedSource: params.isForwardedSource,
  });
}

export function analyzeAndExtractEmail(params: {
  provider: string;
  providerMessageId: string;
  subject: string;
  senderName?: string | null;
  senderEmail: string;
  sanitizedBody: string;
  receivedAt: Date;
  userTimezone: string;
  injectionFlagged?: boolean;
}): AnalyzedEmailOutput {
  const isForwardedSource =
    /^(fwd?:)/i.test(params.subject.trim()) ||
    /forwarded message|begin forwarded message/i.test(params.sanitizedBody);

  const cleanSubject = params.subject.replace(/^(?:re|fwd?):\s*/gi, '').trim() || params.subject;
  const combined = `${cleanSubject}\n${params.sanitizedBody}`;
  const overallCategory = classifyEmailCategory(combined);
  const lower = combined.toLowerCase();

  let priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' = 'MEDIUM';
  if (
    overallCategory === 'EXAM' ||
    overallCategory === 'SCHEDULE_CHANGE' ||
    /\b(urgent|asap|final notice|immediately)\b/.test(lower)
  ) {
    priority = 'CRITICAL';
  } else if (
    overallCategory === 'ASSIGNMENT' ||
    overallCategory === 'DEADLINE' ||
    overallCategory === 'PAYMENT' ||
    overallCategory === 'MEETING' ||
    overallCategory === 'INTERVIEW'
  ) {
    priority = 'HIGH';
  } else if (overallCategory === 'GENERAL') {
    priority = 'LOW';
  }

  const isImportant =
    overallCategory !== 'GENERAL' || priority === 'CRITICAL' || priority === 'HIGH';

  const firstSentence =
    params.sanitizedBody
      .split(/(?<=[.!?])\s+|\n/)
      .map((s) => s.trim())
      .find(
        (s) =>
          s.length > 15 &&
          !s.includes('[UNTRUSTED_DIRECTIVE_STRIPPED]') &&
          !/^(from|to|sent|date|subject):/i.test(s),
      ) ?? cleanSubject;
  const summary = `${params.senderName || params.senderEmail}: ${cleanSubject} — ${firstSentence.slice(0, 180)}`;

  // Multi-event extraction: inspect non-header body lines individually to catch multi-item bulletins
  const lines = params.sanitizedBody
    .split('\n')
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length >= 12 &&
        !/^(from|to|cc|sent|date|subject|----------\s*forwarded)/i.test(l) &&
        !l.includes('[UNTRUSTED_DIRECTIVE_STRIPPED]'),
    );

  const commitmentMap = new Map<string, ExtractedEmailCommitment>();

  for (const line of lines) {
    const candidate = buildCommitmentFromSegment({
      segmentText: line,
      subject: cleanSubject,
      provider: params.provider,
      providerMessageId: params.providerMessageId,
      receivedAt: params.receivedAt,
      userTimezone: params.userTimezone,
      injectionFlagged: Boolean(params.injectionFlagged),
      isForwardedSource,
      fallbackTitle: cleanSubject,
    });
    if (candidate && (candidate.localDate || candidate.changeType !== 'CREATE' || candidate.needsClarification)) {
      if (!commitmentMap.has(candidate.eventFingerprint)) {
        commitmentMap.set(candidate.eventFingerprint, candidate);
      }
    }
  }

  // Fallback to whole combined message if line scan produced nothing for a relevant category
  if (commitmentMap.size === 0 && overallCategory !== 'GENERAL') {
    const whole = buildCommitmentFromSegment({
      segmentText: combined,
      subject: cleanSubject,
      provider: params.provider,
      providerMessageId: params.providerMessageId,
      receivedAt: params.receivedAt,
      userTimezone: params.userTimezone,
      injectionFlagged: Boolean(params.injectionFlagged),
      isForwardedSource,
      fallbackTitle: cleanSubject,
    });
    if (whole) {
      commitmentMap.set(whole.eventFingerprint, whole);
    }
  }

  return {
    category: overallCategory,
    priority,
    isImportant,
    summary,
    commitments: Array.from(commitmentMap.values()),
  };
}
