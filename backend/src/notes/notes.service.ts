import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { NoteType } from '../shared';
import { PrismaService } from '../prisma/prisma.service';
import { CreateNoteDto, UpdateNoteDto } from './notes.dto';

@Injectable()
export class NotesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    userId: string,
    filters: { noteType?: NoteType; search?: string; tag?: string },
  ) {
    return this.prisma.note.findMany({
      where: {
        userId,
        ...(filters.noteType && { noteType: filters.noteType as never }),
        ...(filters.tag && { tags: { has: filters.tag } }),
        ...(filters.search && {
          OR: [
            { title: { contains: filters.search, mode: 'insensitive' } },
            { content: { contains: filters.search, mode: 'insensitive' } },
          ],
        }),
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        task: { select: { id: true, title: true } },
        project: { select: { id: true, name: true } },
      },
    });
  }

  async create(userId: string, dto: CreateNoteDto) {
    if (dto.taskId) {
      const task = await this.prisma.task.findFirst({
        where: { id: dto.taskId, userId, deletedAt: null },
      });
      if (!task) throw new BadRequestException('Invalid taskId');
    }
    if (dto.projectId) {
      const project = await this.prisma.project.findFirst({
        where: { id: dto.projectId, userId },
      });
      if (!project) throw new BadRequestException('Invalid projectId');
    }

    return this.prisma.note.create({
      data: {
        userId,
        title: dto.title.trim(),
        content: dto.content,
        noteType: (dto.noteType ?? NoteType.QUICK) as never,
        tags: dto.tags ?? [],
        journalDate: dto.journalDate ? new Date(dto.journalDate) : null,
        taskId: dto.taskId,
        projectId: dto.projectId,
      },
    });
  }

  async update(userId: string, id: string, dto: UpdateNoteDto) {
    const note = await this.prisma.note.findFirst({ where: { id, userId } });
    if (!note) throw new NotFoundException('Note not found');

    return this.prisma.note.update({
      where: { id },
      data: {
        ...(dto.title !== undefined && { title: dto.title.trim() }),
        ...(dto.content !== undefined && { content: dto.content }),
        ...(dto.noteType !== undefined && { noteType: dto.noteType as never }),
        ...(dto.tags !== undefined && { tags: dto.tags }),
      },
    });
  }

  async remove(userId: string, id: string) {
    const note = await this.prisma.note.findFirst({ where: { id, userId } });
    if (!note) throw new NotFoundException('Note not found');
    await this.prisma.note.delete({ where: { id } });
    return { deleted: true };
  }
}
