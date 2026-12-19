import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { CreateTeacherDto } from './management.dto.js';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import type { Actor } from '../../common/guards/auth.guard.js';
import type { EditRecordDto } from './management.dto.js';
import { assertNameFree } from '../academics/academics.service.js';
const fields: Record<string, string[]> = {
  teachers: ['name', 'email'],
  subjects: ['name', 'code'],
  exams: ['title'],
  questions: ['questionNumber', 'questionText', 'maximumMarks', 'section'],
  'answer-sheets': ['studentName', 'rollNumber'],
  'academic-units': ['name'],
  'academic-years': ['name', 'startsOn', 'endsOn'],
};
@Injectable()
export class ManagementService {
  myTeacher(actor: Actor) {
    return this.prisma.teacher.findMany({ where: { userId: actor.id }, select: { id: true, name: true } });
  }
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}
  async teachers(actor: Actor) {
    if (actor.role !== 'ADMIN') throw new ForbiddenException();
    const rows = await this.prisma.teacher.findMany({
      include: { user: { select: { email: true } } },
      orderBy: { name: 'asc' },
    });
    return rows.map((r) => ({ id: r.id, name: r.name, email: r.user.email }));
  }
  async createTeacher(dto: CreateTeacherDto, actor: Actor) {
    if (actor.role !== 'ADMIN') throw new ForbiddenException();
    const result = await this.auth.register({ email: dto.email, password: dto.password, name: dto.name, role: 'TEACHER' });
    return { user: result.user };
  }

  async change(
    entity: string,
    id: string,
    actor: Actor,
    dto?: EditRecordDto,
  ) {
    if (dto) dto = Object.fromEntries(Object.entries(dto).filter(([, value]) => value !== undefined));
    if (!fields[entity]) throw new NotFoundException('Unknown record type.');
    if (
      dto &&
      (!Object.keys(dto).length ||
        Object.keys(dto).some((k) => !fields[entity].includes(k)))
    )
      throw new BadRequestException('Unsupported fields for this record.');
    if (
      actor.role !== 'ADMIN' &&
      !['exams', 'questions', 'answer-sheets'].includes(entity)
    )
      throw new ForbiddenException('Administrator access required.');
    const data = Object.fromEntries(
      Object.entries(dto ?? {}).map(([k, v]) => [
        k,
        typeof v === 'string' ? v.trim() : v,
      ]),
    );
    for (const [key, value] of Object.entries(data)) {
      if (
        typeof value === 'string' &&
        !value &&
        !['code', 'section'].includes(key)
      )
        throw new BadRequestException('Fields cannot be blank.');
    }
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          if (['exams', 'questions', 'answer-sheets'].includes(entity)) {
            const exam =
              entity === 'exams'
                ? await tx.exam.findUnique({ where: { id } })
                : entity === 'questions'
                  ? (
                      await tx.question.findUnique({
                        where: { id },
                        include: { exam: true },
                      })
                    )?.exam
                  : (
                      await tx.answerSheet.findUnique({
                        where: { id },
                        include: { exam: true },
                      })
                    )?.exam;
            if (!exam) throw new NotFoundException('Record not found.');
            if (actor.role !== 'ADMIN' && exam.teacherId !== actor.teacher?.id)
              throw new ForbiddenException(
                'You can change only your own exam records.',
              );
          }
          if (entity === 'teachers') {
            const teacher = await tx.teacher.findUnique({ where: { id } });
            if (!teacher) throw new NotFoundException();
            if (dto) {
              if (data.email !== undefined)
                await tx.user.update({
                  where: { id: teacher.userId },
                  data: { email: String(data.email).toLowerCase() },
                });
              return tx.teacher.update({
                where: { id },
                data: data.name !== undefined ? { name: String(data.name) } : {},
              });
            }
            if (
              (await tx.exam.count({ where: { teacherId: id } })) ||
              (await tx.teacherSubject.count({ where: { teacherId: id } }))
            )
              throw new ConflictException(
                'Teacher has exams or subject assignments. Remove those first.',
              );
            await tx.user.delete({ where: { id: teacher.userId } });
            return { deleted: true };
          }
          if (entity === 'subjects') {
            if (dto)
              return tx.subject.update({
                where: { id },
                data: {
                  ...(data.name !== undefined
                    ? { name: String(data.name) }
                    : {}),
                  ...(data.code !== undefined
                    ? { code: data.code ? String(data.code) : null }
                    : {}),
                },
              });
            if (
              (await tx.exam.count({ where: { subjectId: id } })) ||
              (await tx.academicSubject.count({ where: { subjectId: id } })) ||
              (await tx.teacherSubject.count({ where: { subjectId: id } }))
            )
              throw new ConflictException(
                'Subject is in use. Remove its assignments before deleting.',
              );
            return tx.subject.delete({ where: { id } });
          }
          if (entity === 'academic-units') {
            if (dto) {
              const unit = await tx.academicUnit.findUnique({ where: { id } });
              if (!unit) throw new NotFoundException('Academic unit not found.');
              if (!String(data.name ?? '')) throw new BadRequestException('Enter a name.');
              // the same rule as when a unit is added: no two of a kind with one name in one place
              await assertNameFree(tx, unit.kind, unit.parentId, String(data.name), id);
              return tx.academicUnit.update({
                where: { id },
                data: { name: String(data.name) },
              });
            }
            if (
              (await tx.academicUnit.count({ where: { parentId: id } })) ||
              (await tx.academicSubject.count({
                where: { academicUnitId: id },
              }))
            )
              throw new ConflictException(
                'Remove child units and connected subjects first.',
              );
            return tx.academicUnit.delete({ where: { id } });
          }
          if (entity === 'academic-years') {
            if (dto) {
              const old = await tx.academicYear.findUnique({ where: { id } });
              if (!old) throw new NotFoundException();
              const start = new Date(
                String(data.startsOn ?? old.startsOn.toISOString()),
              );
              const end = new Date(
                String(data.endsOn ?? old.endsOn.toISOString()),
              );
              if (end <= start)
                throw new BadRequestException(
                  'End date must be after start date.',
                );
              return tx.academicYear.update({
                where: { id },
                data: {
                  name: String(data.name ?? old.name),
                  startsOn: start,
                  endsOn: end,
                },
              });
            }
            if (await tx.academicUnit.count({ where: { academicYearId: id } }))
              throw new ConflictException('Academic year is used by classes.');
            return tx.academicYear.delete({ where: { id } });
          }
          if (entity === 'exams') {
            if (dto)
              return tx.exam.update({
                where: { id },
                data: { title: String(data.title) },
              });
            if (
              (await tx.question.count({ where: { examId: id } })) ||
              (await tx.answerSheet.count({ where: { examId: id } })) ||
              (await tx.questionPaper.count({ where: { examId: id } }))
            )
              throw new ConflictException(
                'This exam contains questions, papers, or retained submissions and cannot be deleted.',
              );
            return tx.exam.delete({ where: { id } });
          }
          if (entity === 'questions') {
            if (await tx.studentAnswer.count({ where: { questionId: id } }))
              throw new ConflictException(
                'Question has student answers and cannot be changed or deleted.',
              );
            if (dto)
              return tx.question.update({
                where: { id },
                data: {
                  ...(data.questionNumber !== undefined
                    ? { questionNumber: String(data.questionNumber) }
                    : {}),
                  ...(data.questionText !== undefined
                    ? { questionText: String(data.questionText) }
                    : {}),
                  ...(data.maximumMarks !== undefined
                    ? { maximumMarks: Number(data.maximumMarks) }
                    : {}),
                  ...(data.section !== undefined
                    ? { section: String(data.section) }
                    : {}),
                },
              });
            return tx.question.delete({ where: { id } });
          }
          const sheet = await tx.answerSheet.findUnique({ where: { id } });
          if (!sheet || sheet.status === 'DELETED') throw new NotFoundException();
          if (dto) {
            if (
              (await tx.answerSheet.count({
                where: { studentId: sheet.studentId },
              })) > 1
            )
              throw new ConflictException(
                'This legacy student record is shared by several submissions.',
              );
            return tx.student.update({
              where: { id: sheet.studentId },
              data: {
                ...(data.studentName !== undefined
                  ? { name: String(data.studentName) }
                  : {}),
                ...(data.rollNumber !== undefined
                  ? { rollNumber: String(data.rollNumber) }
                  : {}),
              },
            });
          }
          if (await tx.studentAnswer.count({ where: { answerSheetId: id } }))
            throw new ConflictException(
              'This sheet has evaluations and cannot be deleted.',
            );
          // Retire the file-bearing record instead of orphaning its original document.
          return tx.answerSheet.update({
            where: { id },
            data: { status: 'DELETED' },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2025')
          throw new NotFoundException('Record not found.');
        if (['P2002', 'P2003', 'P2034'].includes(e.code))
          throw new ConflictException(
            'Record is duplicated, referenced, or changed concurrently. Refresh and try again.',
          );
      }
      throw e;
    }
  }
  async disconnect(unitId: string, subjectId: string, actor: Actor) {
    if (actor.role !== 'ADMIN') throw new ForbiddenException();
    return this.prisma.academicSubject.deleteMany({
      where: { academicUnitId: unitId, subjectId },
    });
  }
}
