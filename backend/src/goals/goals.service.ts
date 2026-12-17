import { Injectable, NotFoundException } from '@nestjs/common';
import { MilestoneStatus as PrismaMilestoneStatus, TaskStatus as PrismaTaskStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateGoalDto,
  CreateMilestoneDto,
  UpdateGoalDto,
  UpdateMilestoneDto,
} from './goals.dto';

@Injectable()
export class GoalsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    const goals = await this.prisma.goal.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        milestones: { orderBy: { targetDate: 'asc' } },
        projects: { select: { id: true, name: true, status: true } },
        tasks: {
          where: { deletedAt: null, status: { not: PrismaTaskStatus.CANCELLED } },
          select: { id: true, status: true },
        },
      },
    });

    return goals.map((goal) => {
      let progressPercentage = 0;
      if (goal.milestones.length > 0) {
        const done = goal.milestones.filter(
          (m) => m.status === PrismaMilestoneStatus.COMPLETED,
        ).length;
        progressPercentage = Math.round((done / goal.milestones.length) * 100);
      } else if (goal.tasks.length > 0) {
        const done = goal.tasks.filter(
          (t) => t.status === PrismaTaskStatus.COMPLETED,
        ).length;
        progressPercentage = Math.round((done / goal.tasks.length) * 100);
      }

      return {
        ...goal,
        progressPercentage,
      };
    });
  }

  async create(userId: string, dto: CreateGoalDto) {
    return this.prisma.goal.create({
      data: {
        userId,
        title: dto.title.trim(),
        description: dto.description,
        goalType: dto.goalType as never,
        workflowSpace: (dto.workflowSpace ?? 'PERSONAL') as never,
        startDate: dto.startDate ? new Date(dto.startDate) : null,
        targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
      },
      include: { milestones: true },
    });
  }

  async update(userId: string, id: string, dto: UpdateGoalDto) {
    const goal = await this.prisma.goal.findFirst({ where: { id, userId } });
    if (!goal) throw new NotFoundException('Goal not found');

    return this.prisma.goal.update({
      where: { id },
      data: {
        ...(dto.title !== undefined && { title: dto.title.trim() }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.goalType !== undefined && { goalType: dto.goalType as never }),
        ...(dto.status !== undefined && { status: dto.status as never }),
        ...(dto.workflowSpace !== undefined && {
          workflowSpace: dto.workflowSpace as never,
        }),
        ...(dto.targetDate !== undefined && {
          targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
        }),
      },
      include: { milestones: true },
    });
  }

  async remove(userId: string, id: string) {
    const goal = await this.prisma.goal.findFirst({ where: { id, userId } });
    if (!goal) throw new NotFoundException('Goal not found');

    await this.prisma.goal.delete({ where: { id } });
    return { deleted: true };
  }

  async addMilestone(userId: string, goalId: string, dto: CreateMilestoneDto) {
    const goal = await this.prisma.goal.findFirst({ where: { id: goalId, userId } });
    if (!goal) throw new NotFoundException('Goal not found');

    return this.prisma.milestone.create({
      data: {
        userId,
        goalId,
        title: dto.title.trim(),
        targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
      },
    });
  }

  async updateMilestone(userId: string, milestoneId: string, dto: UpdateMilestoneDto) {
    const milestone = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, userId },
    });
    if (!milestone) throw new NotFoundException('Milestone not found');

    return this.prisma.milestone.update({
      where: { id: milestoneId },
      data: {
        ...(dto.title !== undefined && { title: dto.title.trim() }),
        ...(dto.status !== undefined && {
          status: dto.status as never,
          completedAt:
            dto.status === PrismaMilestoneStatus.COMPLETED ? new Date() : null,
        }),
        ...(dto.targetDate !== undefined && {
          targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
        }),
      },
    });
  }
}
