import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { cleanTestDatabase, resolveTestDatabaseUrl } from './setup-test-db';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { NotificationsService } from '../src/notifications/notifications.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationType } from '../src/shared';

describe('DAYFLOW Real-DB Integration & E2E Journeys (dayflow_test)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let notificationsService: NotificationsService;

  beforeAll(async () => {
    resolveTestDatabaseUrl();
    process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'integration-access-secret-32-chars';
    process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'integration-refresh-secret-32-chars';
    process.env.NODE_ENV = 'development';
    process.env.ENABLE_DEV_RESET_TOKEN = 'true';
    process.env.SKIP_DB_CONNECT = 'false';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    notificationsService = app.get(NotificationsService);
    await cleanTestDatabase(prisma);
  });

  afterAll(async () => {
    if (prisma) {
      await cleanTestDatabase(prisma);
    }
    await app.close();
  });

  it('completes full auth lifecycle: register, login, refresh rotation, logout revocation, password reset', async () => {
    const email = 'auth_e2e@dayflow.test';
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'Password123!',
        displayName: 'Auth E2E',
        timezone: 'America/New_York',
      })
      .expect(201);

    expect(reg.body.accessToken).toBeDefined();
    expect(reg.body.refreshToken).toBeDefined();
    expect(reg.body.user.timezone).toBe('America/New_York');

    // Duplicate registration rejected
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'Password123!', displayName: 'Dup' })
      .expect(409);

    // Refresh rotation
    const refreshed = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: reg.body.refreshToken })
      .expect(200);
    expect(refreshed.body.accessToken).toBeDefined();

    // Logout revokes refresh token
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshed.body.refreshToken })
      .expect(401);

    // Forgot & reset password
    const forgot = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    expect(forgot.body.devResetToken).toBeDefined();

    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({
        email,
        token: forgot.body.devResetToken,
        newPassword: 'NewPassword123!',
      })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'NewPassword123!' })
      .expect(200);

    // Session info & OAuth providers
    const sessionRes = await request(app.getHttpServer())
      .get('/api/v1/auth/session')
      .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
      .expect(200);
    expect(sessionRes.body.email).toBe(email);
    expect(sessionRes.body.hasActiveRefreshSession).toBe(true);
    expect(sessionRes.body.refreshTokenHash).toBeUndefined();

    const providersRes = await request(app.getHttpServer())
      .get('/api/v1/auth/providers')
      .expect(200);
    expect(providersRes.body.providers).toEqual([]);

    // Email verification flow
    const reqVerify = await request(app.getHttpServer())
      .post('/api/v1/auth/request-verification')
      .send({ email })
      .expect(200);
    expect(reqVerify.body.devVerificationToken).toBeDefined();

    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: reqVerify.body.devVerificationToken })
      .expect(200);
    expect(verifyRes.body.verified).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: 'invalid-verification-token' })
      .expect(400);
  });

  it('enforces multi-user isolation (IDOR) and executes full productivity E2E journey', async () => {
    const userA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'journey_a@dayflow.test',
        password: 'Password123!',
        displayName: 'User A',
        timezone: 'America/New_York',
      })
      .expect(201);

    const userB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'journey_b@dayflow.test',
        password: 'Password123!',
        displayName: 'User B',
        timezone: 'Europe/London',
      })
      .expect(201);

    const tokenA = userA.body.accessToken as string;
    const tokenB = userB.body.accessToken as string;

    // 1. Settings persistence (split endpoints + validation)
    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ displayName: 'A', planningTime: '21:00' })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        timezone: 'America/New_York',
        weekStartsOn: 'SUNDAY',
        timeFormat: '12H',
        dailyFocusTarget: 90,
      })
      .expect(200);

    await request(app.getHttpServer())
      .patch('/api/v1/users/me/notifications')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ planningTime: '20:30', soundEnabled: false })
      .expect(200);

    const meA = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(meA.body.preferences.timeFormat).toBe('12H');
    expect(meA.body.preferences.weekStartsOn).toBe('SUNDAY');
    expect(meA.body.notificationPreferences.planningTime).toBe('20:30');

    // 2. Category + Project + Recurring Task + Dependency + Soft Delete Cascade
    const cat = await request(app.getHttpServer())
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Deep Engineering', color: '#22C55E' })
      .expect(201);

    const proj = await request(app.getHttpServer())
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Dayflow Core' })
      .expect(201);

    const blocker = await request(app.getHttpServer())
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Prerequisite Task',
        categoryId: cat.body.id,
        projectId: proj.body.id,
        estimatedMinutes: 30,
      })
      .expect(201);

    const recurring = await request(app.getHttpServer())
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'DST Daily Review',
        priority: 'HIGH',
        estimatedMinutes: 25,
        dueAt: '2026-03-07T14:00:00.000Z', // 09:00 EST
        dependsOnTaskIds: [blocker.body.id],
        recurringRule: {
          frequency: 'DAILY',
          interval: 1,
          startsAt: '2026-03-07T14:00:00.000Z',
        },
      })
      .expect(201);

    // Blocked by incomplete dependency
    await request(app.getHttpServer())
      .post(`/api/v1/tasks/${recurring.body.id}/complete`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(400);

    // Complete blocker, then complete recurring task -> preserves 09:00 local across DST
    await request(app.getHttpServer())
      .post(`/api/v1/tasks/${blocker.body.id}/complete`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);

    const completedRec = await request(app.getHttpServer())
      .post(`/api/v1/tasks/${recurring.body.id}/complete`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);
    expect(completedRec.body.nextRecurringTask.dueAt).toBe('2026-03-08T13:00:00.000Z');

    const nextTaskId = completedRec.body.nextRecurringTask.id as string;

    // 3. Cross-user IDOR checks by User B
    await request(app.getHttpServer())
      .get(`/api/v1/tasks/${nextTaskId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    await request(app.getHttpServer())
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Hijack', goalId: '11111111-1111-4111-8111-111111111111' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/notes')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'IDOR Note', content: 'x', taskId: nextTaskId, projectId: proj.body.id })
      .expect(400);

    // 4. Calendar scheduling, 409 overlap, and delete reverting status
    const sched1 = await request(app.getHttpServer())
      .post('/api/v1/schedules')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        taskId: nextTaskId,
        startAt: '2026-12-10T14:00:00.000Z',
        endAt: '2026-12-10T15:00:00.000Z',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/schedules')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        taskId: nextTaskId,
        startAt: '2026-12-10T14:30:00.000Z',
        endAt: '2026-12-10T15:30:00.000Z',
      })
      .expect(409);

    await request(app.getHttpServer())
      .delete(`/api/v1/schedules/${sched1.body.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const taskAfterSchedDel = await request(app.getHttpServer())
      .get(`/api/v1/tasks/${nextTaskId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(taskAfterSchedDel.body.status).toBe('PENDING');

    // 5. Focus session concurrency & completion rollup
    const fs1 = await request(app.getHttpServer())
      .post('/api/v1/focus/sessions/start')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ taskId: nextTaskId, sessionType: 'POMODORO_25' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/focus/sessions/start')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ taskId: nextTaskId })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/api/v1/focus/sessions/${fs1.body.id}/complete`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ durationMinutes: 25 })
      .expect(201);

    // Duplicate completion rejected
    await request(app.getHttpServer())
      .post(`/api/v1/focus/sessions/${fs1.body.id}/complete`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ durationMinutes: 25 })
      .expect(409);

    // 6. Notifications idempotency & read/dismiss
    const n1 = await notificationsService.createIdempotentNotification({
      userId: userA.body.user.id,
      title: '9:00 PM Daily Planning',
      body: 'Plan tomorrow',
      notificationType: NotificationType.DAILY_PLANNING,
      dedupeKey: `daily_plan:${userA.body.user.id}:2026-12-07`,
      scheduledAt: new Date(),
      timezone: 'America/New_York',
    });
    const n2 = await notificationsService.createIdempotentNotification({
      userId: userA.body.user.id,
      title: '9:00 PM Daily Planning',
      body: 'Plan tomorrow',
      notificationType: NotificationType.DAILY_PLANNING,
      dedupeKey: `daily_plan:${userA.body.user.id}:2026-12-07`,
      scheduledAt: new Date(),
      timezone: 'America/New_York',
    });
    expect(n1.id).toBe(n2.id);

    await request(app.getHttpServer())
      .patch(`/api/v1/notifications/${n1.id}/read`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    // 7. Dashboard, Analytics & Export
    await request(app.getHttpServer())
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const trends = await request(app.getHttpServer())
      .get('/api/v1/analytics/trends?days=7')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(trends.body).toHaveLength(7);

    const exported = await request(app.getHttpServer())
      .get('/api/v1/users/me/export')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(exported.body.user.email).toBe('journey_a@dayflow.test');

    // 8. Subtasks progress, sorting, recurring schedule series & PATCH /schedules/:id
    const parentTask = await request(app.getHttpServer())
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'AAA Parent', priority: 'HIGH', estimatedMinutes: 60 })
      .expect(201);

    const sub1 = await request(app.getHttpServer())
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Sub 1', parentTaskId: parentTask.body.id })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Sub 2', parentTaskId: parentTask.body.id })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/tasks/${sub1.body.id}/complete`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);

    const sortedList = await request(app.getHttpServer())
      .get('/api/v1/tasks?sortBy=title&sortOrder=asc')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    const parentInList = sortedList.body.items.find(
      (t: { id: string }) => t.id === parentTask.body.id,
    );
    expect(parentInList.subtaskStats).toEqual({
      total: 2,
      completed: 1,
      progressPercentage: 50,
    });

    const seriesRes = await request(app.getHttpServer())
      .post('/api/v1/schedules')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        taskId: parentTask.body.id,
        startAt: '2026-12-15T14:00:00.000Z',
        endAt: '2026-12-15T15:00:00.000Z',
        remindAt: '2026-12-15T13:45:00.000Z',
        repeatFrequency: 'WEEKLY',
        repeatCount: 2,
      })
      .expect(201);
    expect(seriesRes.body.createdSeriesCount).toBe(2);

    await request(app.getHttpServer())
      .patch(`/api/v1/schedules/${seriesRes.body.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ scheduleStatus: 'CONFIRMED' })
      .expect(200);

    // 9. Daily planner overview & notification snooze flow
    const planningRes = await request(app.getHttpServer())
      .get('/api/v1/planning/today')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(Array.isArray(planningRes.body.tomorrowSchedules)).toBe(true);
    expect(Array.isArray(planningRes.body.upcomingDeadlines)).toBe(true);

    const notif = await prisma.notification.create({
      data: {
        userId: userA.body.user.id,
        notificationType: 'DAILY_PLANNING',
        title: 'Time to plan tomorrow',
        body: 'Review today and prepare tomorrow.',
        scheduledAt: new Date(),
        status: 'SENT',
        pushStatus: 'SKIPPED',
        dedupeKey: `e2e_planning_${Date.now()}`,
      },
    });

    const snoozed = await request(app.getHttpServer())
      .post(`/api/v1/notifications/${notif.id}/snooze`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ minutes: 15 })
      .expect(201);
    expect(snoozed.body.status).toBe('PENDING');

    // 10. Demo Mode: seed idempotently, verify dashboard/tasks/calendar/planner, reset without affecting userA
    const demoLogin = await request(app.getHttpServer())
      .post('/api/v1/demo/login')
      .expect(200);
    expect(demoLogin.body.user.email).toBe('demo@dayflow.local');
    expect(demoLogin.body.user.displayName).toBe('Alex Morgan');
    expect(demoLogin.body.user.timezone).toBe('Asia/Colombo');
    const demoToken = demoLogin.body.accessToken as string;

    // Seed twice -> second call must be idempotent (no duplicate projects/tasks)
    const firstStatus = await request(app.getHttpServer())
      .get('/api/v1/demo/me-status')
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(200);
    expect(firstStatus.body.counts.projects).toBe(4);
    expect(firstStatus.body.counts.tasks).toBe(20);
    expect(firstStatus.body.counts.schedules).toBe(10);
    expect(firstStatus.body.counts.notifications).toBe(6);

    const secondSeed = await request(app.getHttpServer())
      .post('/api/v1/demo/seed')
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(200);
    expect(secondSeed.body.alreadySeeded).toBe(true);
    expect(secondSeed.body.counts.tasks).toBe(20);

    // Verify dashboard, planner, and non-overlapping calendar schedules
    const demoDashboard = await request(app.getHttpServer())
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(200);
    expect(demoDashboard.body.activeProjects.length).toBeGreaterThanOrEqual(3);

    const demoPlanner = await request(app.getHttpServer())
      .get('/api/v1/planning/today')
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(200);
    expect(demoPlanner.body.tomorrowSchedules.length).toBeGreaterThanOrEqual(1);

    // Reset demo data and verify userA's real tasks are untouched
    const resetRes = await request(app.getHttpServer())
      .post('/api/v1/demo/reset')
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(200);
    expect(resetRes.body.counts.total).toBe(0);

    const userATasks = await request(app.getHttpServer())
      .get('/api/v1/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(userATasks.body.items.length).toBeGreaterThanOrEqual(1);

    // Regenerate demo data cleanly
    const regenRes = await request(app.getHttpServer())
      .post('/api/v1/demo/regenerate')
      .set('Authorization', `Bearer ${demoToken}`)
      .expect(200);
    expect(regenRes.body.counts.projects).toBe(4);
    expect(regenRes.body.counts.tasks).toBe(20);

    // 11. Central AI Assistant: tool proposals, multi-user isolation, approval execution & SSE stream
    const aiChatRes = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ message: 'Create a task to finish my AI assignment tomorrow.' })
      .expect(200);

    expect(aiChatRes.body.proposals).toHaveLength(1);
    expect(aiChatRes.body.proposals[0].toolName).toBe('createTask');
    expect(aiChatRes.body.proposals[0].status).toBe('PENDING');

    const convId = aiChatRes.body.conversationId as string;
    const proposalId = aiChatRes.body.proposals[0].id as string;

    // Cross-user isolation: User B cannot view User A's conversation or approve User A's proposal
    await request(app.getHttpServer())
      .get(`/api/v1/ai/conversations/${convId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/v1/ai/proposals/${proposalId}/approve`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    // User A approves the proposal -> creates real task and logs tool execution
    const approveRes = await request(app.getHttpServer())
      .post(`/api/v1/ai/proposals/${proposalId}/approve`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(approveRes.body.proposal.status).toBe('EXECUTED');
    expect(approveRes.body.proposal.resultJson.title).toMatch(/finish my AI assignment/i);

    // Verify User B can use AI independently in their own isolated account
    const aiStreamRes = await request(app.getHttpServer())
      .post('/api/v1/ai/chat/stream')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ message: 'Summarize my productivity this week.' })
      .expect(200);
    expect(aiStreamRes.text).toContain('event: status');
    expect(aiStreamRes.text).toContain('event: delta');
    expect(aiStreamRes.text).toContain('event: complete');

    // Verify audit logs recorded for User A
    const auditLogsRes = await request(app.getHttpServer())
      .get('/api/v1/ai/audit-logs')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(auditLogsRes.body.some((l: { toolName: string }) => l.toolName === 'createTask')).toBe(
      true,
    );

    // 12. Smart Integration Center: catalog verification, unconfigured OAuth rejection & isolation
    const intList = await request(app.getHttpServer())
      .get('/api/v1/integrations')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(intList.body.integrations).toHaveLength(4);
    expect(intList.body.planned.length).toBeGreaterThanOrEqual(4);

    // Unconfigured provider must fail cleanly (not return fake OAuth URL or tokens)
    const gmailItem = intList.body.integrations.find(
      (i: { provider: string }) => i.provider === 'GMAIL',
    );
    if (!gmailItem.configured) {
      await request(app.getHttpServer())
        .post('/api/v1/integrations/GMAIL/authorize')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({})
        .expect(400);
    }

    await request(app.getHttpServer())
      .get('/api/v1/integrations/sync-history')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    // 13. Email Intelligence: dashboard endpoint & webhook auth guard
    const emailDash = await request(app.getHttpServer())
      .get('/api/v1/email-intelligence/dashboard')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(emailDash.body.metrics.totalEmails).toBe(0);
    expect(Array.isArray(emailDash.body.emails)).toBe(true);

    // Unauthenticated webhook without valid secret must fail with 401
    await request(app.getHttpServer())
      .post('/api/v1/email-intelligence/webhooks/gmail')
      .send({ emailAddress: 'victim@dayflow.test' })
      .expect(401);

    // 14. External Calendar Sync: overview, permission enforcement & webhook guard
    const calSyncOverview = await request(app.getHttpServer())
      .get('/api/v1/calendar-sync/overview')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(Array.isArray(calSyncOverview.body.calendars)).toBe(true);
    expect(Array.isArray(calSyncOverview.body.events)).toBe(true);

    // Webhook without valid token fails 401
    await request(app.getHttpServer())
      .post('/api/v1/calendar-sync/webhooks/google')
      .send({})
      .expect(401);

    // 15. Proactive AI Intelligence: briefing, recommendation feedback, multi-user IDOR & preferences
    const briefingRes = await request(app.getHttpServer())
      .get('/api/v1/proactive/briefing')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(briefingRes.body.briefing).toBeDefined();
    expect(Array.isArray(briefingRes.body.recommendations)).toBe(true);
    expect(briefingRes.body.recommendations.length).toBeGreaterThan(0);
    expect(briefingRes.body.usefulnessMetrics).toBeDefined();

    const firstRecId = briefingRes.body.recommendations[0].id as string;

    // User B cannot view/modify/apply User A's proactive recommendation
    await request(app.getHttpServer())
      .post(`/api/v1/proactive/recommendations/${firstRecId}/feedback`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ feedback: 'DISMISSED' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/v1/proactive/recommendations/${firstRecId}/apply`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    // User A records HELPFUL feedback and measures actual usefulness
    const feedbackRes = await request(app.getHttpServer())
      .post(`/api/v1/proactive/recommendations/${firstRecId}/feedback`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ feedback: 'HELPFUL', note: 'Useful morning brief' })
      .expect(200);
    expect(feedbackRes.body.feedback).toBe('HELPFUL');

    const updatedBriefing = await request(app.getHttpServer())
      .get('/api/v1/proactive/briefing?refresh=false')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(updatedBriefing.body.usefulnessMetrics.helpfulCount).toBe(1);
    expect(updatedBriefing.body.usefulnessMetrics.helpfulRatePercentage).toBe(100);

    // Preferences opt-in toggle persists cleanly
    const prefRes = await request(app.getHttpServer())
      .patch('/api/v1/proactive/preferences')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ autoBookFocusSlots: true, notifyHighPriorityOnly: false })
      .expect(200);
    expect(prefRes.body.autoBookFocusSlots).toBe(true);
    expect(prefRes.body.notifyHighPriorityOnly).toBe(false);

    // 16. Multi-Persona Productivity Modes: default GENERAL, combined workflows, student attendance, freelancer tracking & IDOR isolation
    const initialPersonaCfg = await request(app.getHttpServer())
      .get('/api/v1/personas/config')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(initialPersonaCfg.body.activePersona).toBe('GENERAL');

    // Create a Student subject project + assignment + personal errand to verify workflow separation
    const subjectProj = await request(app.getHttpServer())
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Distributed Systems CS401',
        workflowSpace: 'PROFESSIONAL',
        projectKind: 'SUBJECT',
        metadataJson: { moduleCode: 'CS401' },
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Submit Raft Consensus Assignment',
        priority: 'HIGH',
        workflowSpace: 'PROFESSIONAL',
        personaTag: 'ASSIGNMENT',
        projectId: subjectProj.body.id,
        estimatedMinutes: 90,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Renew Gym Membership',
        priority: 'LOW',
        workflowSpace: 'PERSONAL',
        personaTag: 'PERSONAL_ERRAND',
      })
      .expect(201);

    // Switch User A to STUDENT while keeping GENERAL combined + seed starter categories
    const modeRes = await request(app.getHttpServer())
      .patch('/api/v1/personas/mode')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        activePersona: 'STUDENT',
        enabledPersonas: ['STUDENT', 'GENERAL'],
        workflowSpaceFilter: 'ALL',
        seedStarterCategories: true,
      })
      .expect(200);
    expect(modeRes.body.activePersona).toBe('STUDENT');
    expect(modeRes.body.enabledPersonas).toEqual(expect.arrayContaining(['STUDENT', 'GENERAL']));

    // Record student attendance linked to subject project
    const attRes = await request(app.getHttpServer())
      .post('/api/v1/personas/attendance')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        courseTitle: 'CS401 Lecture 12',
        subjectProjectId: subjectProj.body.id,
        sessionDate: '2026-12-17',
        status: 'PRESENT',
      })
      .expect(201);
    expect(attRes.body.status).toBe('PRESENT');

    // User B cannot delete User A's attendance record
    await request(app.getHttpServer())
      .delete(`/api/v1/personas/attendance/${attRes.body.id}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    // Verify persona overview returns all 5 persona projections + separation counts + student attendance %
    const personaOverview = await request(app.getHttpServer())
      .get('/api/v1/personas/overview')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(personaOverview.body.activePersona).toBe('STUDENT');
    expect(personaOverview.body.separation.professional.openCount).toBeGreaterThanOrEqual(1);
    expect(personaOverview.body.separation.personal.openCount).toBeGreaterThanOrEqual(1);
    expect(personaOverview.body.personaViews.STUDENT.attendance.attendanceRatePercentage).toBe(100);
    expect(personaOverview.body.personaViews.STUDENT.assignments.length).toBeGreaterThanOrEqual(1);

    // 17. Voice-Enabled AI: uncertain speech withheld vs high-confidence voice reminder + explicit approval & IDOR protection
    const lowConfidenceVoice = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        message: 'Add a task for tomorrow.',
        inputMode: 'VOICE',
        speechConfidence: 0.42,
        speechLanguage: 'en-US',
      })
      .expect(200);
    expect(lowConfidenceVoice.body.proposals).toHaveLength(0);
    expect(lowConfidenceVoice.body.providerMeta.voiceSafetyBlocked).toBe(true);

    const voiceReminderChat = await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        conversationId: lowConfidenceVoice.body.conversationId,
        message: 'Remind me to prepare for my meeting.',
        inputMode: 'VOICE',
        speechConfidence: 0.94,
        speechLanguage: 'en-US',
      })
      .expect(200);
    expect(voiceReminderChat.body.proposals).toHaveLength(1);
    const voiceProposalId = voiceReminderChat.body.proposals[0].id as string;

    // User B cannot approve User A's voice-generated proposal
    await request(app.getHttpServer())
      .post(`/api/v1/ai/proposals/${voiceProposalId}/approve`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    // User A approves proposal and creates the real task + reminder
    const approvedVoice = await request(app.getHttpServer())
      .post(`/api/v1/ai/proposals/${voiceProposalId}/approve`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(approvedVoice.body.proposal.status).toBe('EXECUTED');
    expect(approvedVoice.body.proposal.resultJson.reminders.length).toBeGreaterThanOrEqual(1);
  });
});
