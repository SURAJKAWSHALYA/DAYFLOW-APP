import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import * as request from 'supertest';
import { AnalyticsController } from './analytics/analytics.controller';
import { AnalyticsService } from './analytics/analytics.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { JwtStrategy } from './auth/jwt.strategy';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { NotesController } from './notes/notes.controller';
import { NotesService } from './notes/notes.service';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';
import { PrismaService } from './prisma/prisma.service';
import { TasksController } from './tasks/tasks.controller';
import { TasksService } from './tasks/tasks.service';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

const TEST_ACCESS_SECRET = 'test-access-secret-32-chars-minimum';
const TEST_REFRESH_SECRET = 'test-refresh-secret-32-chars-minimum';

describe('Phase 2 Security & Data Integrity HTTP Suite', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let mockPrisma: {
    user: { findUnique: jest.Mock; update: jest.Mock };
    task: { findFirst: jest.Mock; findMany: jest.Mock; count: jest.Mock; update: jest.Mock };
    category: { findFirst: jest.Mock };
    project: { findFirst: jest.Mock };
    goal: { findFirst: jest.Mock };
    note: { findMany: jest.Mock; create: jest.Mock };
    pushSubscription: { findUnique: jest.Mock; create: jest.Mock };
    $transaction: jest.Mock;
  };

  let tokenUserB: string;

  beforeAll(async () => {
    process.env.JWT_ACCESS_SECRET = TEST_ACCESS_SECRET;
    process.env.JWT_REFRESH_SECRET = TEST_REFRESH_SECRET;
    process.env.NODE_ENV = 'test';

    mockPrisma = {
      user: {
        findUnique: jest.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
          if (where.id === 'user-b') {
            return { id: 'user-b', email: 'b@dayflow.app', timezone: 'UTC', refreshTokenHash: null };
          }
          if (where.email === 'existing@dayflow.app') {
            return { id: 'user-a', email: 'existing@dayflow.app' };
          }
          return null;
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      task: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn().mockResolvedValue({}),
      },
      category: { findFirst: jest.fn().mockResolvedValue(null) },
      project: { findFirst: jest.fn().mockResolvedValue(null) },
      goal: { findFirst: jest.fn().mockResolvedValue(null) },
      note: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
      },
      pushSubscription: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(mockPrisma)),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PassportModule,
        JwtModule.register({}),
        ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
      ],
      controllers: [
        AuthController,
        UsersController,
        TasksController,
        NotesController,
        AnalyticsController,
        NotificationsController,
      ],
      providers: [
        AuthService,
        JwtStrategy,
        UsersService,
        TasksService,
        NotesService,
        AnalyticsService,
        NotificationsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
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

    jwtService = moduleRef.get(JwtService);
    tokenUserB = await jwtService.signAsync(
      { sub: 'user-b', email: 'b@dayflow.app' },
      { secret: TEST_ACCESS_SECRET, expiresIn: '15m' },
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects unauthorized and tampered JWT requests with 401', async () => {
    await request(app.getHttpServer()).get('/api/v1/tasks').expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .expect(401);
  });

  it('rejects expired access tokens and revoked refresh tokens with 401', async () => {
    const expiredAccess = await jwtService.signAsync(
      { sub: 'user-b', email: 'b@dayflow.app' },
      { secret: TEST_ACCESS_SECRET, expiresIn: '-10s' },
    );
    await request(app.getHttpServer())
      .get('/api/v1/tasks')
      .set('Authorization', `Bearer ${expiredAccess}`)
      .expect(401);

    const refreshToken = await jwtService.signAsync(
      { sub: 'user-b', email: 'b@dayflow.app' },
      { secret: TEST_REFRESH_SECRET, expiresIn: '7d' },
    );
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken })
      .expect(401);
  });

  it('blocks cross-user access attempts (IDOR) across tasks, notes, and push subscriptions', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/tasks/11111111-1111-4111-8111-111111111111')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .expect(404);

    mockPrisma.task.findFirst.mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      userId: 'user-b',
      status: 'PENDING',
      completedAt: null,
    });
    await request(app.getHttpServer())
      .patch('/api/v1/tasks/11111111-1111-4111-8111-111111111111')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .send({ categoryId: '22222222-2222-4222-8222-222222222222' })
      .expect(400);

    mockPrisma.pushSubscription.findUnique.mockResolvedValueOnce({
      id: 'sub-a',
      userId: 'user-a',
    });
    await request(app.getHttpServer())
      .post('/api/v1/notifications/push-subscribe')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .send({
        endpoint: 'https://push.example.com/user-a-device',
        keys: { p256dh: 'key1', auth: 'auth1' },
      })
      .expect(403);
  });

  it('rejects mass-assignment fields and invalid query/body inputs with 400', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .send({ displayName: 'B', planningTime: '21:00' })
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/tasks?overdueOnly=not-a-boolean')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/tasks?overdueOnly=false')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .expect(200);
    expect(mockPrisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({ dueAt: expect.anything() }),
      }),
    );

    await request(app.getHttpServer())
      .get('/api/v1/analytics/summary?period=yearly')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/analytics/trends?days=999')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/notes?type=INVALID_TYPE')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/notifications/push-subscribe')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .send({ endpoint: 'not-a-url', keys: { p256dh: '', auth: 'x' } })
      .expect(400);
  });

  it('returns 409 for duplicate records and 400 for invalid Prisma relations without leaking SQL', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'existing@dayflow.app',
        password: 'Password123!',
        displayName: 'Existing',
      })
      .expect(409);

    mockPrisma.note.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed on users_email_key', {
        code: 'P2002',
        clientVersion: '6.5.0',
      }),
    );
    const p2002Res = await request(app.getHttpServer())
      .post('/api/v1/notes')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .send({ title: 'Dup', content: 'Body' })
      .expect(409);
    expect(p2002Res.body.code).toBe('DUPLICATE_RECORD');
    expect(JSON.stringify(p2002Res.body)).not.toContain('users_email_key');

    mockPrisma.note.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Foreign key constraint failed on notes_task_id_fkey', {
        code: 'P2003',
        clientVersion: '6.5.0',
      }),
    );
    const p2003Res = await request(app.getHttpServer())
      .post('/api/v1/notes')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .send({ title: 'Rel', content: 'Body' })
      .expect(400);
    expect(p2003Res.body.code).toBe('INVALID_RELATION');
    expect(JSON.stringify(p2003Res.body)).not.toContain('notes_task_id_fkey');
  });

  it('hides raw database transaction errors behind a generic 500 response', async () => {
    mockPrisma.$transaction.mockRejectedValueOnce(
      new Error('FATAL: password authentication failed for user "postgres"'),
    );
    const res = await request(app.getHttpServer())
      .post('/api/v1/tasks/11111111-1111-4111-8111-111111111111/complete')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .send({})
      .expect(500);
    expect(res.body.message).toBe('Internal server error');
    expect(JSON.stringify(res.body)).not.toContain('postgres');
  });

  it('enforces stricter rate limiting (429) on sensitive auth endpoints', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'nobody@dayflow.app' })
        .expect(200);
    }
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nobody@dayflow.app' })
      .expect(429);
  });
});
