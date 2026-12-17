import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { TaskStatus as PrismaTaskStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMilestoneDto } from '../goals/goals.dto';
import { CreateProjectDto, UpdateProjectDto } from './projects.dto';

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    const projects = await this.prisma.project.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        goal: { select: { id: true, title: true } },
        milestones: { orderBy: { targetDate: 'asc' } },
        tasks: {
          where: { deletedAt: null, status: { not: PrismaTaskStatus.CANCELLED } },
          select: { id: true, status: true },
        },
      },
    });

    return projects.map((p) => {
      const totalTasks = p.tasks.length;
      const completedTasks = p.tasks.filter(
        (t) => t.status === PrismaTaskStatus.COMPLETED,
      ).length;
      const progressPercentage =
        totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100);

      return {
        ...p,
        totalTasks,
        completedTasks,
        progressPercentage,
      };
    });
  }

  async findOne(userId: string, id: string) {
    const project = await this.prisma.project.findFirst({
      where: { id, userId },
      include: {
        goal: true,
        milestones: { orderBy: { targetDate: 'asc' } },
        tasks: {
          where: { deletedAt: null },
          orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }],
          include: {
            category: { select: { id: true, name: true, color: true } },
            subtasks: { where: { deletedAt: null } },
          },
        },
        linkedNotes: { where: { userId }, orderBy: { updatedAt: 'desc' } },
      },
    });
    if (!project) throw new NotFoundException('Project not found');

    const nonCancelled = project.tasks.filter(
      (t) => t.status !== PrismaTaskStatus.CANCELLED,
    );
    const completed = nonCancelled.filter(
      (t) => t.status === PrismaTaskStatus.COMPLETED,
    );
    const progressPercentage =
      nonCancelled.length === 0
        ? 0
        : Math.round((completed.length / nonCancelled.length) * 100);

    return {
      ...project,
      progressPercentage,
      kanban: {
        PENDING: project.tasks.filter((t) => t.status === PrismaTaskStatus.PENDING),
        SCHEDULED: project.tasks.filter((t) => t.status === PrismaTaskStatus.SCHEDULED),
        IN_PROGRESS: project.tasks.filter((t) => t.status === PrismaTaskStatus.IN_PROGRESS),
        COMPLETED: project.tasks.filter((t) => t.status === PrismaTaskStatus.COMPLETED),
        DEFERRED: project.tasks.filter((t) => t.status === PrismaTaskStatus.DEFERRED),
      },
    };
  }

  async create(userId: string, dto: CreateProjectDto) {
    if (dto.goalId) {
      const goal = await this.prisma.goal.findFirst({ where: { id: dto.goalId, userId } });
      if (!goal) throw new BadRequestException('Invalid goalId');
    }

    return this.prisma.project.create({
      data: {
        userId,
        goalId: dto.goalId,
        name: dto.name.trim(),
        description: dto.description,
        status: dto.status as never,
        workflowSpace: (dto.workflowSpace ?? 'PERSONAL') as never,
        projectKind: dto.projectKind?.trim() || null,
        ...(dto.metadataJson !== undefined ? { metadataJson: dto.metadataJson as never } : {}),
        startDate: dto.startDate ? new Date(dto.startDate) : null,
        deadline: dto.deadline ? new Date(dto.deadline) : null,
        notes: dto.notes,
      },
    });
  }

  async update(userId: string, id: string, dto: UpdateProjectDto) {
    const project = await this.prisma.project.findFirst({ where: { id, userId } });
    if (!project) throw new NotFoundException('Project not found');

    if (dto.goalId) {
      const goal = await this.prisma.goal.findFirst({ where: { id: dto.goalId, userId } });
      if (!goal) throw new BadRequestException('Invalid goalId');
    }

    return this.prisma.project.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.goalId !== undefined && { goalId: dto.goalId }),
        ...(dto.status !== undefined && { status: dto.status as never }),
        ...(dto.workflowSpace !== undefined && { workflowSpace: dto.workflowSpace as never }),
        ...(dto.projectKind !== undefined && {
          projectKind: dto.projectKind ? dto.projectKind.trim() : null,
        }),
        ...(dto.metadataJson !== undefined && { metadataJson: dto.metadataJson as never }),
        ...(dto.startDate !== undefined && {
          startDate: dto.startDate ? new Date(dto.startDate) : null,
        }),
        ...(dto.deadline !== undefined && {
          deadline: dto.deadline ? new Date(dto.deadline) : null,
        }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
  }

  async remove(userId: string, id: string) {
    const project = await this.prisma.project.findFirst({ where: { id, userId } });
    if (!project) throw new NotFoundException('Project not found');
    await this.prisma.project.delete({ where: { id } });
    return { deleted: true };
  }

  async addMilestone(userId: string, projectId: string, dto: CreateMilestoneDto) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, userId },
    });
    if (!project) throw new NotFoundException('Project not found');

    return this.prisma.milestone.create({
      data: {
        userId,
        projectId,
        title: dto.title.trim(),
        targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
      },
    });
  }
}
