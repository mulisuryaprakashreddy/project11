import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AcademicKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import {
  CreateAcademicUnitDto,
  CreateAcademicYearDto,
  UpdateAcademicUnitDto,
} from './academics.dto.js';
import {
  CODE_MAX,
  PARENTS,
  codeFrom,
  dayOf,
  freeCode,
  kindLabel,
  nameKey,
  pickYear,
  schoolYear,
} from './academics.rules.js';
// any fixed number: the key of the database lock that makes adding units happen one at a time
const CREATE_LOCK = 73110;

/**
 * Refuses a name that another unit of the same kind already has in the same place (capitals and the amount
 * of space do not count). `except` is the unit being renamed.
 */
export async function assertNameFree(
  db: Pick<Prisma.TransactionClient, 'academicUnit'>,
  kind: AcademicKind,
  parentId: string | null,
  name: string,
  except?: string,
) {
  const twins = await db.academicUnit.findMany({
    where: { kind, parentId, ...(except ? { id: { not: except } } : {}) },
    select: { name: true },
  });
  if (twins.some((u) => nameKey(u.name) === nameKey(name)))
    throw new ConflictException(
      `${kindLabel(kind)} "${name}" already exists here.`,
    );
}
@Injectable()
export class AcademicsService {
  constructor(private readonly prisma: PrismaService) {}
  list() {
    return this.prisma.academicUnit.findMany({
      include: {
        academicYear: true,
        subjects: { include: { subject: true } },
        _count: { select: { children: true } },
      },
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    });
  }
  years() {
    return this.prisma.academicYear.findMany({ orderBy: { startsOn: 'desc' } });
  }
  private async unique<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException(
          'This academic code or year already exists.',
        );
      throw e;
    }
  }
  async createYear(dto: CreateAcademicYearDto) {
    const startsOn = new Date(dto.startsOn),
      endsOn = new Date(dto.endsOn);
    if (endsOn <= startsOn)
      throw new BadRequestException('End date must be after start date.');
    const name = dto.name.trim();
    if (name.length < 4)
      throw new BadRequestException('Enter a valid academic year name.');
    return this.unique(() =>
      this.prisma.academicYear.create({ data: { name, startsOn, endsOn } }),
    );
  }
  async create(dto: CreateAcademicUnitDto) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Enter a name.');
    const kind = dto.kind;
    const parentId = dto.parentId || null;
    if (kind !== 'CLASS' && (dto.academicYearId || dto.semesterNumber))
      throw new BadRequestException(
        'Only classes have an academic year and semester.',
      );
    return this.unique(() =>
      this.prisma.$transaction(async (tx) => {
        // One unit is added at a time. Without this, two requests sent together could both pass the
        // name check or both pick the same free code. The lock is released when the transaction ends.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CREATE_LOCK}::bigint)`;
        await this.checkParent(tx, kind, parentId);
        await assertNameFree(tx, kind, parentId, name);
        const year =
          kind === 'CLASS' ? await this.yearFor(tx, dto.academicYearId) : null;
        return tx.academicUnit.create({
          data: {
            kind,
            name,
            parentId,
            code: dto.code
              ? dto.code.toUpperCase()
              : await this.newCode(tx, name, kind),
            academicYearId: year?.id ?? null,
            semesterNumber: year ? (dto.semesterNumber ?? 1) : null,
          },
        });
      }),
    );
  }
  private async checkParent(
    tx: Prisma.TransactionClient,
    kind: AcademicKind,
    parentId: string | null,
  ) {
    const allowed = PARENTS[kind];
    if (!parentId) {
      if (allowed.includes(null)) return;
      throw new BadRequestException('Select a parent academic unit.');
    }
    const kinds = allowed.filter((k) => k !== null);
    if (!kinds.length)
      throw new BadRequestException('A university has no parent.');
    const parent = await tx.academicUnit.findUnique({
      where: { id: parentId },
    });
    if (!parent || !parent.active || !kinds.includes(parent.kind))
      throw new BadRequestException(
        'Invalid or inactive parent for this academic level.',
      );
  }
  /** The year of a new class: the one asked for, otherwise the current one, made here when there is none yet. */
  private async yearFor(tx: Prisma.TransactionClient, id?: string) {
    if (id) {
      const year = await tx.academicYear.findUnique({ where: { id } });
      if (!year?.active)
        throw new BadRequestException('Select an active academic year.');
      return year;
    }
    const now = new Date();
    const active = await tx.academicYear.findMany({ where: { active: true } });
    const found = pickYear(active, dayOf(now));
    if (found) return found;
    const fresh = schoolYear(now);
    // the name is unique, so a year of this name that was switched off cannot be made a second time
    if (await tx.academicYear.findUnique({ where: { name: fresh.name } }))
      throw new ConflictException(
        `Academic year ${fresh.name} is not active. Ask an administrator to activate it.`,
      );
    return tx.academicYear.create({ data: fresh });
  }
  private async newCode(
    tx: Prisma.TransactionClient,
    name: string,
    kind: AcademicKind,
  ) {
    const base = codeFrom(name, kind);
    // every code freeCode can return starts with these characters (a number suffix replaces only the tail)
    const taken = await tx.academicUnit.findMany({
      where: { code: { startsWith: base.slice(0, CODE_MAX - 10) } },
      select: { code: true },
    });
    return freeCode(base, new Set(taken.map((u) => u.code)));
  }
  async update(id: string, dto: UpdateAcademicUnitDto) {
    const unit = await this.prisma.academicUnit.findUnique({ where: { id } });
    if (!unit) throw new NotFoundException('Academic unit not found.');
    const name = dto.name?.trim();
    if (name !== undefined && !name)
      throw new BadRequestException('Enter a name.');
    if (name !== undefined)
      await assertNameFree(this.prisma, unit.kind, unit.parentId, name, id);
    if (
      dto.active === false &&
      (await this.prisma.academicUnit.count({
        where: { parentId: id, active: true },
      }))
    )
      throw new ConflictException('Deactivate child units first.');
    if (dto.active === true && unit.parentId) {
      const parent = await this.prisma.academicUnit.findUnique({
        where: { id: unit.parentId },
      });
      if (!parent?.active)
        throw new ConflictException('Activate the parent first.');
    }
    return this.prisma.academicUnit.update({
      where: { id },
      // a field that was not sent is undefined and left as it is
      data: { name, active: dto.active },
    });
  }
  async assign(id: string, subjectId: string) {
    const unit = await this.prisma.academicUnit.findUnique({ where: { id } });
    if (!unit?.active || unit.kind !== 'CLASS')
      throw new BadRequestException(
        'Subjects can only be assigned to active classes.',
      );
    if (!(await this.prisma.subject.findUnique({ where: { id: subjectId } })))
      throw new NotFoundException('Subject not found.');
    return this.prisma.academicSubject.upsert({
      where: { academicUnitId_subjectId: { academicUnitId: id, subjectId } },
      create: { academicUnitId: id, subjectId },
      update: {},
    });
  }
}
