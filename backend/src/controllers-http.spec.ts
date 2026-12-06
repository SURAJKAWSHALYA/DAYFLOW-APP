import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtStrategy } from './auth/jwt.strategy';
import { CategoriesController } from './categories/categories.controller';
import { CategoriesService } from './categories/categories.service';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { FocusController } from './focus/focus.controller';
import { FocusService } from './focus/focus.service';
import { GoalsController } from './goals/goals.controller';
import { GoalsService } from './goals/goals.service';
import { HabitsController } from './habits/habits.controller';
import { HabitsService } from './habits/habits.service';
import { PlanningController } from './planning/planning.controller';
import { PlanningService } from './planning/planning.service';
import { PrismaService } from './prisma/prisma.service';
import { ProjectsController } from './projects/projects.controller';
import { ProjectsService } from './projects/projects.service';
import { SchedulesController } from './schedules/schedules.controller';
import { SchedulesService } from './schedules/schedules.service';

const TEST_ACCESS_SECRET = 'test-access-secret-controllers-32-chars';

describe('Phase 2 Remaining Controllers HTTP Suite', () => {
  let app: INestApplication;
  let tokenUserA: string;
  let mockPrisma: Record<string, Record<string, jest.Mock> | jest.Mock>;

  beforeAll(async () => {
    process.env.JWT_ACCESS_SECRET = TEST_ACCESS_SECRET;

    mockPrisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-a',
          email: 'a@dayflow.app',
          timezone: 'Asia/Colombo',
        }),
      },
      category: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      task: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      taskSchedule: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      focusSession: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      habit: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      goal: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      project: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      dailyReview: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      userPreference: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    };
    mockPrisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn(mockPrisma),
    );

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PassportModule,
        JwtModule.register({}),
      ],
      controllers: [
        CategoriesController,
        SchedulesController,
        PlanningController,
        FocusController,
        HabitsController,
        GoalsController,
        ProjectsController,
      ],
      providers: [
        JwtStrategy,
        CategoriesService,
        SchedulesService,
        PlanningService,
        FocusService,
        HabitsService,
        GoalsService,
        ProjectsService,
        { provide: PrismaService, useValue: mockPrisma },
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

    const jwtService = moduleRef.get(JwtService);
    tokenUserA = await jwtService.signAsync(
      { sub: 'user-a', email: 'a@dayflow.app' },
      { secret: TEST_ACCESS_SECRET, expiresIn: '15m' },
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('requires authentication across categories, schedules, planning, focus, habits, goals, and projects', async () => {
    for (const route of [
      '/api/v1/categories',
      '/api/v1/schedules?start=2026-12-06T00:00:00Z&end=2026-12-07T00:00:00Z',
      '/api/v1/planning/today',
      '/api/v1/focus/sessions',
      '/api/v1/habits',
      '/api/v1/goals',
      '/api/v1/projects',
    ]) {
      await request(app.getHttpServer()).get(route).expect(401);
    }
  });

  it('validates ParseUUIDPipe and DTO inputs across schedules, planning, habits, and categories', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/categories/not-a-uuid')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ name: 'Work' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/planning/suggest')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ targetDate: 'invalid-date', candidates: [] })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/habits')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ name: 'Read', daysOfWeek: [0, 7] })
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/habits?includeArchived=notabool')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/habits?includeArchived=false')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(200);
    expect((mockPrisma.habit as Record<string, jest.Mock>).findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-a', isActive: true },
      }),
    );
  });

  it('returns 409 on schedule overlap and concurrent active focus session', async () => {
    (mockPrisma.task as Record<string, jest.Mock>).findFirst.mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      userId: 'user-a',
      status: 'PENDING',
    });
    (mockPrisma.taskSchedule as Record<string, jest.Mock>).findMany.mockResolvedValueOnce([
      {
        id: 's1',
        taskId: '22222222-2222-4222-8222-222222222222',
        startAt: new Date('2026-12-06T09:00:00Z'),
        endAt: new Date('2026-12-06T10:00:00Z'),
        task: { id: '22222222-2222-4222-8222-222222222222', title: 'Existing' },
      },
    ]);

    await request(app.getHttpServer())
      .post('/api/v1/schedules')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({
        taskId: '11111111-1111-4111-8111-111111111111',
        startAt: '2026-12-06T09:30:00Z',
        endAt: '2026-12-06T10:30:00Z',
      })
      .expect(409);

    (mockPrisma.focusSession as Record<string, jest.Mock>).findFirst.mockResolvedValueOnce({
      id: 'fs-active',
    });
    await request(app.getHttpServer())
      .post('/api/v1/focus/sessions/start')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({})
      .expect(409);
  });

  it('returns 404 when accessing non-existent or foreign goals and projects', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/projects/11111111-1111-4111-8111-111111111111')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(404);

    await request(app.getHttpServer())
      .delete('/api/v1/goals/11111111-1111-4111-8111-111111111111')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .expect(404);
  });
});
