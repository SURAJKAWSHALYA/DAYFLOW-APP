import {
  analyzeAndExtractEmail,
  sanitizeUntrustedEmailText,
} from './email-intelligence/email-extractor.util';
import {
  DEFAULT_EMAIL_AUTOMATION_PREFS,
  EmailIntelligenceService,
} from './email-intelligence/email-intelligence.service';

describe('Phase 14 — AI Event & Deadline Extraction Engine', () => {
  const receivedAt = new Date('2026-12-15T06:00:00.000Z'); // Tuesday Dec 15, 2026

  it('flags ambiguous dates and vague times as LOW confidence requiring clarification without inventing values', () => {
    const res = analyzeAndExtractEmail({
      provider: 'GMAIL',
      providerMessageId: 'ambig-1',
      subject: 'Midterm Exam Scheduling Notice',
      senderEmail: 'dept@uni.edu',
      sanitizedBody: 'Our Applied Physics Midterm Exam will be held next week in the morning. Exact date TBA.',
      receivedAt,
      userTimezone: 'Asia/Colombo',
    });

    expect(res.category).toBe('EXAM');
    expect(res.commitments).toHaveLength(1);
    const item = res.commitments[0];
    expect(item.localDate).toBeNull();
    expect(item.startTime).toBeNull();
    expect(item.confidenceTier).toBe('LOW');
    expect(item.needsClarification).toBe(true);
    expect(item.clarificationQuestion).toBeTruthy();
  });

  it('extracts multiple distinct events & deadlines from a single multi-item email', () => {
    const body = [
      'Weekly Academic & Career Bulletin:',
      '- Distributed Systems Lecture on 2026-12-17 at 09:30 - 11:00 at Room LT-102.',
      '- Software Engineering Technical Interview on 2026-12-18 at 14:00 - 14:45 via Zoom.',
      '- Semester Tuition Payment Deadline on 2026-12-21 at 17:00.',
    ].join('\n');

    const res = analyzeAndExtractEmail({
      provider: 'MICROSOFT_OUTLOOK',
      providerMessageId: 'multi-1',
      subject: 'Weekly Bulletin',
      senderEmail: 'advisor@uni.edu',
      sanitizedBody: body,
      receivedAt,
      userTimezone: 'Asia/Colombo',
    });

    expect(res.commitments).toHaveLength(3);
    expect(res.commitments.map((c) => c.eventCategory)).toEqual(
      expect.arrayContaining(['LECTURE', 'INTERVIEW', 'PAYMENT']),
    );
    const lecture = res.commitments.find((c) => c.eventCategory === 'LECTURE')!;
    expect(lecture.localDate).toBe('2026-12-17');
    expect(lecture.startTime).toBe('09:30');
    expect(lecture.endTime).toBe('11:00');
    expect(lecture.location).toBe('Room LT-102');
    expect(lecture.confidenceTier).toBe('HIGH');

    const interview = res.commitments.find((c) => c.eventCategory === 'INTERVIEW')!;
    expect(interview.localDate).toBe('2026-12-18');
    expect(interview.location).toBe('Zoom');
  });

  it('detects explicit inline timezones (EST, Europe/London) and converts accurately to UTC', () => {
    const estEmail = analyzeAndExtractEmail({
      provider: 'GMAIL',
      providerMessageId: 'tz-est',
      subject: 'Remote Engineering Interview at 10:00 AM EST',
      senderEmail: 'recruiting@company.com',
      sanitizedBody: 'Your panel interview is confirmed for 2026-12-18 from 10:00 AM to 11:00 AM EST via Google Meet.',
      receivedAt,
      userTimezone: 'Asia/Colombo',
    });

    expect(estEmail.commitments[0].timezone).toBe('America/New_York');
    expect(estEmail.commitments[0].detectedExplicitTimezone).toBe('America/New_York');
    // 10:00 EST (UTC-5) => 15:00Z
    expect(estEmail.commitments[0].deadlineAt?.toISOString()).toBe('2026-12-18T15:00:00.000Z');
  });

  it('normalizes forwarded emails cleanly without breaking commitment extraction', () => {
    const raw = `
      <div>---------- Forwarded message ---------</div>
      <div>From: Academic Office &lt;office@uni.edu&gt;</div>
      <div>Date: Tue, Dec 15, 2026 at 10:00 AM</div>
      <div>Subject: Fwd: Database Lab Class Session</div>
      <p>Your Database Lab Class Session is scheduled on Dec 19, 2026 at 13:00 - 15:00 at Lab CS-3.</p>
    `;
    const sanitized = sanitizeUntrustedEmailText(raw);
    const res = analyzeAndExtractEmail({
      provider: 'GMAIL',
      providerMessageId: 'fwd-1',
      subject: 'Fwd: Database Lab Class Session',
      senderEmail: 'friend@uni.edu',
      sanitizedBody: sanitized.sanitizedBody,
      receivedAt,
      userTimezone: 'Asia/Colombo',
    });

    expect(res.commitments).toHaveLength(1);
    expect(res.commitments[0].isForwardedSource).toBe(true);
    expect(res.commitments[0].eventCategory).toBe('CLASS');
    expect(res.commitments[0].localDate).toBe('2026-12-19');
    expect(res.commitments[0].startTime).toBe('13:00');
    expect(res.commitments[0].location).toBe('Lab CS-3');
  });

  it('detects schedule change (Monday -> Tuesday), links original event, flags conflicts, and updates after approval', async () => {
    const commitmentCreate = jest.fn().mockImplementation(({ data }) =>
      Promise.resolve({ id: 'comm-chg-1', ...data }),
    );
    const scheduleUpdate = jest.fn().mockResolvedValue({ id: 'sched-orig' });
    const commitmentUpdate = jest.fn().mockImplementation(({ data }) =>
      Promise.resolve({ id: 'comm-chg-1', ...data }),
    );

    const prisma = {
      emailMessage: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ id: 'em-chg-1' }),
      },
      emailCommitment: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null) // no duplicate fingerprint
          .mockResolvedValueOnce({
            id: 'comm-chg-1',
            userId: 'u1',
            eventTitle: 'CS301 Lecture',
            eventCategory: 'SCHEDULE_CHANGE',
            changeType: 'UPDATE',
            targetScheduleId: 'sched-orig',
            localDate: '2026-12-22',
            startTime: '10:00',
            endTime: '11:30',
            timezone: 'Asia/Colombo',
            actionStatus: 'PENDING_APPROVAL',
            sourceHistory: [{ sourceEmailRef: 'GMAIL:msg-chg', subject: 'CS301 Lecture Moved' }],
            emailMessage: { subject: 'CS301 Lecture Moved' },
          }),
        create: commitmentCreate,
        update: commitmentUpdate,
      },
      taskSchedule: {
        findMany: jest
          .fn()
          // 1st call: findMatchingOriginalSchedule
          .mockResolvedValueOnce([
            {
              id: 'sched-orig',
              taskId: 'task-orig',
              startAt: new Date('2026-12-21T04:30:00.000Z'), // Mon Dec 21 10:00 Colombo
              endAt: new Date('2026-12-21T06:00:00.000Z'),
              task: { id: 'task-orig', title: 'CS301 Lecture' },
            },
          ])
          // 2nd call: detectTimeSlotConflicts at Tuesday Dec 22 10:00 Colombo
          .mockResolvedValueOnce([
            {
              id: 'sched-conflict',
              taskId: 'task-conflict',
              startAt: new Date('2026-12-22T05:00:00.000Z'), // 10:30 Colombo
              endAt: new Date('2026-12-22T06:00:00.000Z'),   // 11:30 Colombo
              task: { id: 'task-conflict', title: 'Dentist Appointment' },
            },
          ]),
      },
      externalCalendarEvent: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({ timezone: 'Asia/Colombo' }),
      },
    } as any;

    const service = new EmailIntelligenceService(
      prisma,
      {} as any,
      { create: jest.fn() } as any,
      { update: scheduleUpdate } as any,
    );

    // Even if autoCreateTrustedEvents = true, UPDATE & conflict must stay PENDING_APPROVAL!
    await service.ingestSingleEmail({
      userId: 'u1',
      connectionId: 'conn-1',
      provider: 'GMAIL',
      timezone: 'Asia/Colombo',
      prefs: { ...DEFAULT_EMAIL_AUTOMATION_PREFS, autoCreateTrustedEvents: true },
      raw: {
        providerMessageId: 'msg-chg',
        subject: 'Schedule Change: CS301 Lecture',
        senderEmail: 'prof@uni.edu',
        receivedAt,
        rawBody: 'CS301 Lecture moved from Monday to Tuesday 2026-12-22 at 10:00 - 11:30.',
        hasAttachments: false,
        attachmentNames: [],
      },
    });

    expect(commitmentCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          changeType: 'UPDATE',
          targetScheduleId: 'sched-orig',
          actionStatus: 'PENDING_APPROVAL',
          conflictDetails: expect.objectContaining({
            conflicts: expect.arrayContaining([
              expect.objectContaining({ title: 'Dentist Appointment' }),
            ]),
          }),
        }),
      }),
    );

    // User approves -> updates ONLY targetScheduleId and preserves sourceHistory
    await service.approveCommitment('u1', 'comm-chg-1', {});
    expect(scheduleUpdate).toHaveBeenCalledWith(
      'u1',
      'sched-orig',
      expect.objectContaining({
        startAt: '2026-12-22T04:30:00.000Z',
        endAt: '2026-12-22T06:00:00.000Z',
      }),
    );
    expect(commitmentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actionStatus: 'APPROVED_EXECUTED',
          sourceHistory: expect.arrayContaining([
            expect.objectContaining({ sourceEmailRef: 'GMAIL:msg-chg' }),
            expect.objectContaining({ action: 'SCHEDULE_UPDATED' }),
          ]),
        }),
      }),
    );
  });
});
