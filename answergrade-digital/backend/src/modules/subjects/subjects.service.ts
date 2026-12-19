import { Injectable } from '@nestjs/common';
import type { Actor } from '../../common/guards/auth.guard.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
@Injectable()
export class SubjectsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The subject catalogue. An admin sees all of it. A teacher sees the subjects of their own exams, the ones
   * assigned to them and the ones an admin connected to a class; a subject that exists only because another
   * teacher created an exam for it is that teacher's business.
   */
  list(actor: Actor) {
    const teacherId = actor.teacher?.id ?? '';
    return this.prisma.subject.findMany({
      where: actor.role === 'ADMIN' ? {} : { OR: [{ exams: { some: { teacherId } } }, { teachers: { some: { teacherId } } }, { academicUnits: { some: {} } }] },
      orderBy: { name: 'asc' },
    });
  }

  create(data: { name: string; code?: string }) {
    return this.prisma.subject.create({ data });
  }
}
