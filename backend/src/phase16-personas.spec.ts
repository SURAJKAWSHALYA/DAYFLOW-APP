import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  aggregateProjectTrackedMinutes,
  computeAttendanceSummary,
  computeWorkflowSeparation,
  PERSONA_PROFILES,
} from './personas/personas.config';
import { PersonasService } from './personas/personas.service';
import { AttendanceStatus, PersonaMode, WorkflowSpace } from './shared';

describe('Phase 16 — Multi-Persona Productivity Modes', () => {
  describe('Pure Domain Helpers & Persona Configs', () => {
    it('defines all 5 persona modes cleanly without assuming student by default', () => {
      expect(Object.keys(PERSONA_PROFILES)).toEqual(
        expect.arrayContaining([
          PersonaMode.GENERAL,
          PersonaMode.STUDENT,
          PersonaMode.EMPLOYEE,
          PersonaMode.FREELANCER,
          PersonaMode.ENTREPRENEUR,
        ]),
      );
      expect(PERSONA_PROFILES[PersonaMode.GENERAL].defaultWorkflowSpace).toBe(
        WorkflowSpace.PERSONAL,
      );
      expect(PERSONA_PROFILES[PersonaMode.STUDENT].itemTags).toContain('EXAM');
      expect(PERSONA_PROFILES[PersonaMode.EMPLOYEE].itemTags).toContain('TEAM_COMMITMENT');
      expect(PERSONA_PROFILES[PersonaMode.FREELANCER].itemTags).toContain('DELIVERABLE');
      expect(PERSONA_PROFILES[PersonaMode.ENTREPRENEUR].itemTags).toContain('BUSINESS_TASK');
    });

    it('separates Personal and Professional tasks while reporting combined workload', () => {
      const now = new Date('2026-12-17T08:00:00.000Z');
      const sep = computeWorkflowSeparation(
        [
          {
            workflowSpace: WorkflowSpace.PROFESSIONAL,
            status: 'PENDING',
            dueAt: new Date('2026-12-16T10:00:00.000Z'), // overdue
            estimatedMinutes: 90,
          },
          {
            workflowSpace: WorkflowSpace.PROFESSIONAL,
            status: 'COMPLETED',
            dueAt: null,
            estimatedMinutes: 60,
          },
          {
            workflowSpace: WorkflowSpace.PERSONAL,
            status: 'IN_PROGRESS',
            dueAt: new Date('2026-12-18T10:00:00.000Z'),
            estimatedMinutes: 45,
          },
          {
            workflowSpace: WorkflowSpace.PERSONAL,
            status: 'CANCELLED',
            dueAt: null,
            estimatedMinutes: 120,
          },
        ],
        now,
      );

      expect(sep.professional).toEqual({
        openCount: 1,
        overdueCount: 1,
        completedCount: 1,
        estimatedMinutesOpen: 90,
      });
      expect(sep.personal).toEqual({
        openCount: 1,
        overdueCount: 0,
        completedCount: 0,
        estimatedMinutesOpen: 45,
      });
      expect(sep.combinedOpen).toBe(2);
    });

    it('computes overall and per-subject attendance percentages excluding EXCUSED absences', () => {
      const summary = computeAttendanceSummary([
        { subjectProjectId: 'sub-1', courseTitle: 'Algorithms', status: AttendanceStatus.PRESENT },
        { subjectProjectId: 'sub-1', courseTitle: 'Algorithms', status: AttendanceStatus.LATE },
        { subjectProjectId: 'sub-1', courseTitle: 'Algorithms', status: AttendanceStatus.ABSENT },
        { subjectProjectId: 'sub-1', courseTitle: 'Algorithms', status: AttendanceStatus.EXCUSED },
      ]);

      expect(summary.totalSessions).toBe(4);
      expect(summary.presentCount).toBe(1);
      expect(summary.lateCount).toBe(1);
      expect(summary.absentCount).toBe(1);
      expect(summary.excusedCount).toBe(1);
      // 2 attended out of 3 non-excused => 67%
      expect(summary.attendanceRatePercentage).toBe(67);
      expect(summary.bySubject[0].ratePercentage).toBe(67);
    });

    it('aggregates freelancer tracked time per client project without double counting', () => {
      const rows = aggregateProjectTrackedMinutes({
        projects: [
          {
            id: 'p-client-1',
            name: 'Acme Redesign',
            projectKind: 'CLIENT_PROJECT',
            metadataJson: { clientName: 'Acme Corp' },
          },
        ],
        timeLogs: [
          { durationMinutes: 90, task: { projectId: 'p-client-1' } },
          { durationMinutes: 30, task: { projectId: 'p-client-1' } },
        ],
        orphanProjectFocusSessions: [{ projectId: 'p-client-1', durationMinutes: 60 }],
      });

      expect(rows).toEqual([
        {
          projectId: 'p-client-1',
          projectName: 'Acme Redesign',
          projectKind: 'CLIENT_PROJECT',
          clientName: 'Acme Corp',
          trackedMinutes: 180,
          trackedHours: 3,
        },
      ]);
    });
  });

  describe('PersonasService Behavior & Ownership Enforcement', () => {
    function buildPersonasService() {
      const createdCategories: Array<Record<string, unknown>> = [];
      let storedPref: Record<string, unknown> = {
        userId: 'u1',
        activePersona: PersonaMode.GENERAL,
        enabledPersonas: [PersonaMode.GENERAL],
        workflowSpaceFilter: 'ALL',
        personaSettings: {},
      };

      const mockPrisma: any = {
        $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(mockPrisma)),
        userPreference: {
          findUnique: jest.fn(async () => storedPref),
          upsert: jest.fn(async ({ create, update }: any) => {
            storedPref = { ...storedPref, ...(storedPref ? update : create) };
            return storedPref;
          }),
        },
        category: {
          findMany: jest.fn(async () => [{ name: 'Personal Tasks' }]),
          createMany: jest.fn(async ({ data }: any) => {
            createdCategories.push(...data);
            return { count: data.length };
          }),
        },
        project: {
          findFirst: jest.fn(async ({ where }: any) =>
            where.id === 'sub-valid' && where.userId === 'u1' ? { id: 'sub-valid' } : null,
          ),
          findMany: jest.fn(async () => []),
        },
        taskSchedule: {
          findFirst: jest.fn(async () => null),
          findMany: jest.fn(async () => []),
        },
        attendanceRecord: {
          create: jest.fn(async ({ data }: any) => ({ id: 'att-1', ...data })),
          findMany: jest.fn(async () => []),
          findFirst: jest.fn(async () => null),
          delete: jest.fn(async () => ({ id: 'att-1' })),
        },
        task: { findMany: jest.fn(async () => []) },
        milestone: { findMany: jest.fn(async () => []) },
        note: { findMany: jest.fn(async () => []) },
        timeLog: { findMany: jest.fn(async () => []) },
        focusSession: { findMany: jest.fn(async () => []) },
      };

      const service = new PersonasService(
        mockPrisma as any,
        {
          getSummary: jest.fn(async () => ({
            productivityScore: 84,
            focusMinutes: 150,
            focusHours: 2.5,
            metrics: { taskCompletionRate: 80, timeCompletionRate: 75 },
          })),
        } as any,
        { findAll: jest.fn(async () => []) } as any,
        { findAll: jest.fn(async () => []) } as any,
      );

      return { service, mockPrisma, createdCategories, getStoredPref: () => storedPref };
    }

    it('defaults to GENERAL mode (never assumes every user is a student)', async () => {
      const { service } = buildPersonasService();
      const cfg = await service.getConfig('u1');
      expect(cfg.activePersona).toBe(PersonaMode.GENERAL);
      expect(cfg.availablePersonas).toHaveLength(5);
    });

    it('switches modes, combines workflows, and seeds only missing starter categories', async () => {
      const { service, createdCategories } = buildPersonasService();
      const res = await service.updateMode('u1', {
        activePersona: PersonaMode.STUDENT,
        enabledPersonas: [PersonaMode.GENERAL],
        workflowSpaceFilter: 'ALL',
        seedStarterCategories: true,
      });

      expect(res.activePersona).toBe(PersonaMode.STUDENT);
      expect(res.enabledPersonas).toEqual(
        expect.arrayContaining([PersonaMode.STUDENT, PersonaMode.GENERAL]),
      );
      expect(createdCategories.length).toBeGreaterThanOrEqual(4);
    });

    it('rejects foreign subjectProjectId and missing attendance delete cleanly', async () => {
      const { service } = buildPersonasService();

      await expect(
        service.recordAttendance('u1', {
          courseTitle: 'Distributed Systems',
          subjectProjectId: '11111111-1111-4111-8111-111111111111',
          sessionDate: '2026-12-17',
          status: AttendanceStatus.PRESENT,
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.deleteAttendance('u1', '11111111-1111-4111-8111-111111111111'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
