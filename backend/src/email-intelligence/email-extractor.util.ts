import * as crypto from 'crypto';
import {
  addDaysToDateString,
  localDateTimeToUtc,
  toLocalDateString,
} from '../common/domain/timezone.util';

export type EmailCategory =
  | 'ASSIGNMENT'
  | 'EXAM'
  | 'LECTURE'
  | 'MEETING'
  | 'DEADLINE'
  | 'SCHEDULE_CHANGE'
  | 'PAYMENT'
  | 'GENERAL';

export type CommitmentKind =
  | 'TASK_DRAFT'
  | 'CALENDAR_EVENT'
  | 'SCHEDULE_CHANGE'
  | 'DEADLINE'
  | 'PAYMENT_REMINDER';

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
  location: string | null;
  deadlineAt: Date | null;
  sourceEmailRef: string;
  confidenceScore: number;
  needsClarification: boolean;
  clarificationQuestion: string | null;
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
    .slice(0, 4000);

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

function parseExplicitDate(
  text: string,
  receivedAt: Date,
  timezone: string,
): { localDate: string | null; ambiguousPhrase: string | null } {
  const anchorLocal = toLocalDateString(receivedAt, timezone);
  const anchorYear = Number(anchorLocal.slice(0, 4));

  // 1. YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    return { localDate: isoMatch[1], ambiguousPhrase: null };
  }

  // 2. Month DD(, YYYY) e.g. "Dec 18" or "December 18, 2026"
  const mdyMatch = text.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/i,
  );
  if (mdyMatch) {
    const m = MONTH_MAP[mdyMatch[1].toLowerCase()];
    const d = Number(mdyMatch[2]);
    const y = mdyMatch[3] ? Number(mdyMatch[3]) : anchorYear;
    if (m && d >= 1 && d <= 31) {
      return {
        localDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        ambiguousPhrase: null,
      };
    }
  }

  // 3. DD Month(, YYYY) e.g. "18 December 2026"
  const dmyMatch = text.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s+(20\d{2}))?\b/i,
  );
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = MONTH_MAP[dmyMatch[2].toLowerCase()];
    const y = dmyMatch[3] ? Number(dmyMatch[3]) : anchorYear;
    if (m && d >= 1 && d <= 31) {
      return {
        localDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        ambiguousPhrase: null,
      };
    }
  }

  // 4. Relative "today" / "tomorrow" anchored strictly to receivedAt in user timezone
  if (/\btoday\b/i.test(text)) return { localDate: anchorLocal, ambiguousPhrase: null };
  if (/\btomorrow\b/i.test(text)) {
    return { localDate: addDaysToDateString(anchorLocal, 1), ambiguousPhrase: null };
  }

  // 5. Vague date expressions -> flag ambiguity, never invent a date!
  const vagueMatch = text.match(/\b(next week|soon|later this month|early next month|tba|tbd)\b/i);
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
  // Range like "2:00 PM - 3:30 PM" or "14:00 to 15:30" or "9 AM - 11 AM"
  const range12 = text.match(
    /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)?\s*(?:-|–|to)\s*(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i,
  );
  if (range12) {
    const endMer = range12[6];
    const startMer = range12[3] || endMer;
    return {
      startTime: to24h(Number(range12[1]), Number(range12[2] ?? 0), startMer),
      endTime: to24h(Number(range12[4]), Number(range12[5] ?? 0), endMer),
      ambiguousTime: null,
    };
  }

  const range24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:-|–|to)\s*([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (range24) {
    return {
      startTime: `${String(Number(range24[1])).padStart(2, '0')}:${range24[2]}`,
      endTime: `${String(Number(range24[3])).padStart(2, '0')}:${range24[4]}`,
      ambiguousTime: null,
    };
  }

  // Single time like "14:30" or "4 PM"
  const single12 = text.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i);
  if (single12) {
    return {
      startTime: to24h(Number(single12[1]), Number(single12[2] ?? 0), single12[3]),
      endTime: null,
      ambiguousTime: null,
    };
  }

  const single24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (single24) {
    return {
      startTime: `${String(Number(single24[1])).padStart(2, '0')}:${single24[2]}`,
      endTime: null,
      ambiguousTime: null,
    };
  }

  const vagueTime = text.match(/\b(morning|afternoon|evening|night|tba|tbd)\b/i);
  return { startTime: null, endTime: null, ambiguousTime: vagueTime ? vagueTime[1] : null };
}

function extractLocation(text: string): string | null {
  const match = text.match(
    /(?:location|venue|room|hall|place|via)\s*[:\-]\s*([^\n.;,]{2,80})/i,
  );
  if (match) return match[1].trim();
  const roomMatch = text.match(/\b((?:Room|Hall|Lab|LT|Auditorium)\s+[A-Z0-9\-]{1,12})\b/i);
  if (roomMatch) return roomMatch[1].trim();
  if (/\b(Zoom|Google Meet|Microsoft Teams)\b/i.test(text)) {
    return text.match(/\b(Zoom|Google Meet|Microsoft Teams)\b/i)![1];
  }
  return null;
}

export function classifyEmailCategory(combinedText: string): EmailCategory {
  const lower = combinedText.toLowerCase();
  if (/\b(rescheduled|postponed|cancelled|moved\s+to|room\s+change|schedule\s+change)\b/.test(lower)) {
    return 'SCHEDULE_CHANGE';
  }
  if (/\b(exam|midterm|final\s+exam|quiz|cat\s*\d*|assessment\s+test)\b/.test(lower)) {
    return 'EXAM';
  }
  if (/\b(assignment|coursework|homework|submission|lab\s+report|project\s+report)\b/.test(lower)) {
    return 'ASSIGNMENT';
  }
  if (/\b(payment|invoice|tuition|fee\s+due|billing|receipt|amount\s+due)\b/.test(lower)) {
    return 'PAYMENT';
  }
  if (/\b(lecture|seminar|tutorial|class\s+session|lab\s+session)\b/.test(lower)) {
    return 'LECTURE';
  }
  if (/\b(meeting|standup|sync|call\s+with|interview|1:1)\b/.test(lower)) {
    return 'MEETING';
  }
  if (/\b(deadline|due\s+by|due\s+on|submit\s+before|last\s+date)\b/.test(lower)) {
    return 'DEADLINE';
  }
  return 'GENERAL';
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
}): AnalyzedEmailOutput {
  const combined = `${params.subject}\n${params.sanitizedBody}`;
  const category = classifyEmailCategory(combined);
  const lower = combined.toLowerCase();

  let priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' = 'MEDIUM';
  if (category === 'EXAM' || category === 'SCHEDULE_CHANGE' || /\b(urgent|asap|final notice|immediately)\b/.test(lower)) {
    priority = 'CRITICAL';
  } else if (category === 'ASSIGNMENT' || category === 'DEADLINE' || category === 'PAYMENT' || category === 'MEETING') {
    priority = 'HIGH';
  } else if (category === 'GENERAL') {
    priority = 'LOW';
  }

  const isImportant = category !== 'GENERAL' || priority === 'CRITICAL' || priority === 'HIGH';

  const firstSentence =
    params.sanitizedBody
      .split(/(?<=[.!?])\s+|\n/)
      .map((s) => s.trim())
      .find((s) => s.length > 15 && !s.includes('[UNTRUSTED_DIRECTIVE_STRIPPED]')) ??
    params.subject;
  const summary = `${params.senderName || params.senderEmail}: ${params.subject} — ${firstSentence.slice(0, 180)}`;

  const commitments: ExtractedEmailCommitment[] = [];
  if (category !== 'GENERAL') {
    const dateRes = parseExplicitDate(combined, params.receivedAt, params.userTimezone);
    const timeRes = parseExplicitTimeRange(combined);
    const location = extractLocation(combined);

    let kind: CommitmentKind = 'CALENDAR_EVENT';
    if (category === 'ASSIGNMENT') kind = 'TASK_DRAFT';
    else if (category === 'DEADLINE') kind = 'DEADLINE';
    else if (category === 'SCHEDULE_CHANGE') kind = 'SCHEDULE_CHANGE';
    else if (category === 'PAYMENT') kind = 'PAYMENT_REMINDER';

    const needsDateClarification = !dateRes.localDate;
    const isTimedEvent = kind === 'CALENDAR_EVENT' || kind === 'SCHEDULE_CHANGE';
    const needsTimeClarification = isTimedEvent && !timeRes.startTime;
    const needsClarification = needsDateClarification || needsTimeClarification;

    let clarificationQuestion: string | null = null;
    if (needsDateClarification) {
      clarificationQuestion = dateRes.ambiguousPhrase
        ? `Email mentions "${dateRes.ambiguousPhrase}" without an exact calendar date. Please provide the YYYY-MM-DD date.`
        : 'Exact date was not found in the email. Please specify the target date before scheduling.';
    } else if (needsTimeClarification) {
      clarificationQuestion = timeRes.ambiguousTime
        ? `Found date ${dateRes.localDate}, but time "${timeRes.ambiguousTime}" is ambiguous. Please confirm the exact start/end time.`
        : `Found date ${dateRes.localDate}, but start time is missing. Please provide the start time.`;
    }

    let deadlineAt: Date | null = null;
    if (dateRes.localDate) {
      const refTime = timeRes.startTime || '17:00';
      deadlineAt = localDateTimeToUtc(dateRes.localDate, refTime, params.userTimezone);
    }

    let confidenceScore = 0.70;
    if (dateRes.localDate) confidenceScore += 0.15;
    if (timeRes.startTime) confidenceScore += 0.1;
    if (location) confidenceScore += 0.03;
    confidenceScore = Number(Math.min(0.98, confidenceScore).toFixed(3));

    commitments.push({
      kind,
      eventTitle: params.subject.slice(0, 200),
      eventCategory: category,
      localDate: dateRes.localDate,
      startTime: timeRes.startTime,
      endTime: timeRes.endTime,
      timezone: params.userTimezone,
      location,
      deadlineAt,
      sourceEmailRef: `${params.provider}:${params.providerMessageId}`,
      confidenceScore,
      needsClarification,
      clarificationQuestion,
    });
  }

  return {
    category,
    priority,
    isImportant,
    summary,
    commitments,
  };
}
