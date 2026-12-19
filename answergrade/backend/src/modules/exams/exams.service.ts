import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, type Exam, type Subject } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { kindOf, pageImage } from '../../common/files.js';
import type { Actor, Upload } from '../../common/guards/auth.guard.js';
import { paperMarkingKey, remarked } from '../../common/structure/auto-mark.js';
import { aligned, counted, got, answerOf, markedStatus, paperIssues, score, totalOf, fmt, withoutPoints } from '../../common/structure/marks.js';
import type { ExamStatus, Paper, Question, Sheet } from '../../common/structure/types.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { ExtractionService, WorkerError } from '../extraction/extraction.service.js';
import type { Ingested } from '../extraction/paper/blocks.js';
import { buildPaper } from '../extraction/paper/build-paper.js';
import type { CreateExamDto, SavePaperDto } from './dto/exam.dto.js';
import { checkedPaper } from './paper-check.js';

const STATUS: Record<string, ExamStatus> = { DRAFT: 'none', PROCESSING: 'processing', PAPERS_REVIEW: 'review', READY: 'confirmed' };
const LIVE_SHEETS = { status: { not: 'DELETED' } };
/** What an exam can go back to when a paper job does not finish. */
const before = (status: string | null | undefined) => (status === 'PAPERS_REVIEW' || status === 'READY' ? status : 'DRAFT');
type ExamRow = Exam & { subject: Subject };

@Injectable()
export class ExamsService implements OnModuleInit {
  private readonly logger = new Logger(ExamsService.name);
  // UPLOAD_DIR is the folder all uploaded files are kept in (default ./uploads)
  private readonly root = resolve(process.env.UPLOAD_DIR || 'uploads', 'exams');

  constructor(
    private readonly prisma: PrismaService,
    private readonly extraction: ExtractionService,
  ) {}

  /**
   * A paper job cannot survive a restart. The exam goes back to what it was before the upload (a confirmed
   * paper with student sheets must not turn into an empty exam), and the half-used upload folder is removed.
   */
  async onModuleInit() {
    if (!this.prisma.isAvailable()) return;
    const stuck = await this.prisma.exam.findMany({ where: { status: 'PROCESSING' }, select: { id: true, prevStatus: true, pendingFilesKey: true, paper: true } });
    for (const exam of stuck) {
      if (exam.pendingFilesKey && /^[0-9a-f-]{36}$/i.test(exam.pendingFilesKey))
        await rm(resolve(this.root, exam.pendingFilesKey), { recursive: true, force: true }).catch(() => {});
      const status = exam.paper ? before(exam.prevStatus) : 'DRAFT';
      await this.prisma.exam.updateMany({
        where: { id: exam.id, status: 'PROCESSING' },
        data: {
          status,
          prevStatus: null,
          pendingFilesKey: null,
          jobStage: 'Failed',
          jobError:
            status === 'DRAFT'
              ? 'The server restarted while the papers were being read. Upload them again.'
              : 'The server restarted while the new papers were being read. The earlier paper is kept; upload the new files again.',
        },
      });
    }
  }

  private scope(actor: Actor): Prisma.ExamWhereInput {
    if (actor.role === 'ADMIN') return {};
    if (!actor.teacher) throw new ForbiddenException('A teacher profile is required.');
    return { teacherId: actor.teacher.id };
  }

  /** The exam, if this user may see it. */
  async find(id: string, actor: Actor): Promise<ExamRow> {
    const exam = await this.prisma.exam.findFirst({ where: { id, ...this.scope(actor) }, include: { subject: true } });
    if (!exam) throw new NotFoundException('Exam not found.');
    return exam;
  }

  private card(exam: ExamRow, sheets: { status: string }[]) {
    const count = (...status: string[]) => sheets.filter((s) => status.includes(s.status)).length;
    return {
      id: exam.id,
      name: exam.subject.name,
      code: exam.subject.code ?? '',
      exam: exam.examName ?? exam.title,
      total: exam.totalMarks ?? 0,
      status: STATUS[exam.status] ?? 'none',
      path: (exam.path as string[] | null) ?? [],
      stats: { students: sheets.length, evaluated: count('EVALUATED', 'APPROVED'), check: count('CHECK'), approved: count('APPROVED') },
    };
  }

  private detail(exam: ExamRow, sheets: { status: string }[]) {
    return {
      ...this.card(exam, sheets),
      paper: (exam.paper as Paper | null) ?? null,
      checked: (exam.checked as Record<string, boolean> | null) ?? {},
      published: exam.published,
      job: { progress: exam.jobProgress, stage: exam.jobStage ?? '', error: exam.jobError },
    };
  }

  async list(actor: Actor) {
    const exams = await this.prisma.exam.findMany({
      where: this.scope(actor),
      include: { subject: true, answerSheets: { where: LIVE_SHEETS, select: { status: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return exams.map((e) => this.card(e, e.answerSheets));
  }

  async get(id: string, actor: Actor) {
    const exam = await this.find(id, actor);
    const sheets = await this.prisma.answerSheet.findMany({ where: { examId: id, ...LIVE_SHEETS }, select: { status: true } });
    return this.detail(exam, sheets);
  }

  async create(dto: CreateExamDto, actor: Actor) {
    const teacherId = actor.role === 'ADMIN' ? dto.teacherId : actor.teacher?.id;
    if (!teacherId) throw new BadRequestException(actor.role === 'ADMIN' ? 'Choose the teacher this exam belongs to.' : 'A teacher profile is required.');
    if (!(await this.prisma.teacher.findUnique({ where: { id: teacherId } }))) throw new BadRequestException('Teacher not found.');

    const ids = [...new Set(dto.sectionIds)];
    const units = await this.prisma.academicUnit.findMany({ where: { id: { in: ids }, active: true } });
    if (units.length !== ids.length) throw new BadRequestException('Choose sections that exist and are active.');
    const sections = units.every((u) => u.kind === 'SECTION');
    if (!sections && !(units.length === 1 && units[0].kind === 'CLASS'))
      throw new BadRequestException('Choose one or more sections of a class, or a class that has no sections.');
    if (sections && new Set(units.map((u) => u.parentId)).size !== 1)
      throw new BadRequestException('All sections must belong to the same class.');

    // names from the top of the academic structure down to the class, then the sections
    const path: string[] = [];
    let parentId = sections ? units[0].parentId : units[0].id;
    while (parentId) {
      const unit: { name: string; parentId: string | null } | null = await this.prisma.academicUnit.findUnique({ where: { id: parentId }, select: { name: true, parentId: true } });
      if (!unit) break;
      path.unshift(unit.name);
      parentId = unit.parentId;
    }
    if (sections) path.push(units.map((u) => u.name).sort().join(', '));

    // The card shows the subject's name and code, so the teacher must get the ones that were typed.
    // A code belongs to one subject: the same code with the same name is that subject again (two teachers
    // teach it); the same code under another name is refused instead of quietly showing the other name.
    const name = dto.subjectName.trim();
    const code = dto.subjectCode?.trim() || null;
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    let subject = code
      ? await this.prisma.subject.findUnique({ where: { code } })
      : await this.prisma.subject.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, code: null } });
    // a code left behind by a deleted subject (nothing uses it any more) is free: it takes the new name
    if (subject && !same(subject.name, name) && (await this.unused(subject.id)))
      subject = await this.prisma.subject.update({ where: { id: subject.id }, data: { name } });
    if (subject && !same(subject.name, name))
      throw new ConflictException(`The subject code ${code} is already used for "${subject.name}". Use that name, or give this subject another code.`);
    subject ??= await this.prisma.subject.create({ data: { name, code } });

    const exam = await this.prisma.exam.create({
      data: {
        title: [subject.name, dto.examName].filter(Boolean).join(' · '),
        examName: dto.examName || null,
        totalMarks: dto.totalMarks,
        teacherId,
        subjectId: subject.id,
        path,
        sectionIds: ids,
      },
      include: { subject: true },
    });
    return this.detail(exam, []);
  }

  /** True when no subject card, class or teacher uses this name and code. */
  private async unused(subjectId: string) {
    const n = await this.prisma.subject.count({ where: { id: subjectId, exams: { none: {} }, academicUnits: { none: {} }, teachers: { none: {} } } });
    return n > 0;
  }

  async remove(id: string, actor: Actor) {
    const exam = await this.find(id, actor);
    if (exam.status === 'PROCESSING') throw new ConflictException('The papers are being read. Delete the subject when that is done.');
    if (await this.prisma.answerSheet.count({ where: { examId: id, status: 'READING' } }))
      throw new ConflictException('A student sheet is being read. Delete the subject when that is done.');
    // the subject goes with everything in it: its papers and every student's sheet, marks and scans
    const sheets = await this.prisma.answerSheet.findMany({ where: { examId: id }, select: { fileUrl: true, studentId: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.exam.delete({ where: { id } });
      // the student records made for these sheets, when no other sheet uses them
      await tx.student.deleteMany({ where: { id: { in: sheets.map((x) => x.studentId) }, studentId: { startsWith: 'sheet-' }, answerSheets: { none: {} } } });
      // the name and code made for this subject, when no other subject, class or teacher uses them
      await tx.subject.deleteMany({ where: { id: exam.subjectId, exams: { none: {} }, academicUnits: { none: {} }, teachers: { none: {} } } });
    });
    for (const key of [exam.filesKey, exam.pendingFilesKey])
      if (key) await rm(resolve(this.root, key), { recursive: true, force: true });
    const sheetRoot = resolve(process.env.UPLOAD_DIR || 'uploads', 'sheets');
    for (const { fileUrl } of sheets)
      if (fileUrl && !/[\/]|\.\./.test(fileUrl)) await rm(resolve(sheetRoot, fileUrl), { recursive: true, force: true });
    return { deleted: true, sheets: sheets.length };
  }

  // ---------- papers ----------

  async upload(id: string, actor: Actor, question: Upload | undefined, key: Upload | undefined) {
    const exam = await this.find(id, actor);
    if (exam.status === 'PROCESSING') throw new ConflictException('The papers are already being read.');
    if (await this.prisma.answerSheet.count({ where: { examId: id, ...LIVE_SHEETS } }))
      throw new ConflictException('Papers cannot be replaced after student sheets were added.');
    const types = ['pdf', 'docx', 'png', 'jpg'] as const;
    const qKind = kindOf(question, 'Question paper', [...types]);
    const kKind = kindOf(key, 'Answer key', [...types]);

    const filesKey = randomUUID();
    const dir = resolve(this.root, filesKey);
    const qPath = resolve(dir, 'qp.' + qKind);
    const kPath = resolve(dir, 'key.' + kKind);

    // Take the exam in one statement, before any file is written: it succeeds only if the status is still the
    // one read above, so of two uploads at the same moment exactly one starts a job.
    const waiting = this.extraction.waiting;
    const claimed = await this.prisma.exam.updateMany({
      where: { id, status: exam.status },
      data: {
        status: 'PROCESSING',
        prevStatus: exam.status,
        pendingFilesKey: filesKey,
        jobProgress: 0,
        jobError: null,
        jobStage: waiting ? `Waiting for ${waiting} other job(s) to finish` : 'Starting',
      },
    });
    if (!claimed.count) throw new ConflictException('The papers are already being read.');
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(qPath, question!.buffer);
      await writeFile(kPath, key!.buffer);
    } catch (error) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
      await this.prisma.exam.updateMany({ where: { id, pendingFilesKey: filesKey }, data: { status: exam.status, prevStatus: null, pendingFilesKey: null, jobStage: null } });
      throw error;
    }
    this.extraction.enqueue('paper:' + id, () => this.readPapers(id, filesKey, dir, qPath, kPath));
    return this.get(id, actor);
  }

  private async readPapers(id: string, filesKey: string, dir: string, qPath: string, kPath: string) {
    // this job owns the exam only while the exam still waits for exactly this upload
    const mine = { id, status: 'PROCESSING', pendingFilesKey: filesKey };
    let last = 0;
    const report = (percent: number, stage: string) => {
      // one small write per visible step, not one per worker line
      if (percent - last < 3 && percent < 95) return;
      last = percent;
      void this.prisma.exam.update({ where: { id }, data: { jobProgress: Math.round(percent), jobStage: stage } }).catch(() => {});
    };
    try {
      const exam = await this.prisma.exam.findFirst({ where: mine, include: { subject: true } });
      if (!exam) throw new WorkerError('The exam was changed or deleted before its papers were read.');
      const docs = await this.extraction.run<{ qp: Ingested; key: Ingested }>(['paper', '--out', dir, qPath, kPath], (p, s) => report(p * 0.9, s));
      report(92, 'Sorting questions, options, marks and answers into the structure');
      await writeFile(resolve(dir, 'ingest.json'), JSON.stringify(docs));
      const built = buildPaper(docs);
      if (!built.paper.questions.length)
        throw new WorkerError('No numbered questions were found in the question paper. Check that the right files were uploaded, in the right boxes.');
      if (!built.paper.title) built.paper.title = exam.subject.name;
      if (!built.paper.code) built.paper.code = exam.subject.code ?? '';
      // the folder to replace is the one the exam points to now, not the one it had when the upload started
      const replaced = (await this.prisma.exam.findUnique({ where: { id }, select: { filesKey: true } }))?.filesKey;
      const stored = await this.prisma.exam.updateMany({
        where: mine,
        data: {
          status: 'PAPERS_REVIEW',
          paper: built.paper as unknown as Prisma.InputJsonValue,
          checked: {},
          filesKey,
          prevStatus: null,
          pendingFilesKey: null,
          jobProgress: 100,
          jobStage: 'Done',
          jobError: null,
          published: false,
        },
      });
      if (!stored.count) throw new WorkerError('The exam was changed or deleted while its papers were being read.');
      // From here on the exam points to the new folder. Failing to remove the old one (on Windows a page
      // image may still be open) must not reach the catch below, which deletes the new folder.
      if (replaced && replaced !== filesKey)
        await rm(resolve(this.root, replaced), { recursive: true, force: true, maxRetries: 3 }).catch((error) =>
          this.logger.warn(`The replaced paper folder ${replaced} of exam ${id} could not be removed: ${error instanceof Error ? error.message : String(error)}`),
        );
    } catch (error) {
      const message = error instanceof WorkerError ? error.message : 'The papers could not be converted. Ask the administrator to check the backend log.';
      if (!(error instanceof WorkerError)) this.logger.error(`Paper job for exam ${id} failed: ${error instanceof Error ? error.stack : String(error)}`);
      await rm(dir, { recursive: true, force: true }).catch(() => {});
      // the exam goes back to what it was before this upload
      try {
        const row = await this.prisma.exam.findFirst({ where: mine, select: { prevStatus: true } });
        if (row)
          await this.prisma.exam.updateMany({
            where: mine,
            data: { status: before(row.prevStatus), prevStatus: null, pendingFilesKey: null, jobError: message, jobStage: 'Failed' },
          });
      } catch { /* the database is gone too: the restart recovery puts the exam back */ }
    }
  }

  async page(id: string, actor: Actor, doc: string, page: string) {
    const exam = await this.find(id, actor);
    if (!exam.filesKey || !['qp', 'key'].includes(doc) || !/^\d{1,3}$/.test(page)) throw new NotFoundException();
    return pageImage(this.root, exam.filesKey, doc, `page-${Number(page)}.png`);
  }

  async savePaper(id: string, actor: Actor, dto: SavePaperDto) {
    const exam = await this.find(id, actor);
    if (!['PAPERS_REVIEW', 'READY'].includes(exam.status) || !exam.paper)
      throw new ConflictException('There is no extracted paper to save. Upload the papers first.');
    const old = exam.paper as unknown as Paper;
    const paper = checkedPaper(dto.paper, old);
    const ids = new Set(paper.questions.map((q) => q.id));
    const checked = Object.fromEntries(Object.entries(dto.checked).filter(([k, v]) => ids.has(k) && v === true));
    const data = { paper: paper as unknown as Prisma.InputJsonValue, checked };
    // Before the paper is confirmed there are no sheets, and a change of wording or of a page rectangle
    // changes nobody's marks: only the paper is stored.
    if (exam.status !== 'READY' || paperMarkingKey(old) === paperMarkingKey(paper)) {
      await this.prisma.exam.update({ where: { id }, data });
      return { saved: true, issues: paperIssues(paper, exam.totalMarks) };
    }
    // The key was corrected under sheets that are already marked. In one transaction with the paper:
    // answers to the changed questions are marked again and lose their approval, each sheet's state is
    // worked out again, and published results are withdrawn if a student is no longer approved.
    await this.prisma.$transaction(
      async (tx) => {
        await tx.exam.update({ where: { id }, data });
        const sheets = await tx.answerSheet.findMany({
          where: { examId: id, status: { in: ['CHECK', 'EVALUATED', 'APPROVED'] } },
          select: { id: true, status: true, sheet: true },
        });
        for (const row of sheets) {
          if (!row.sheet) continue;
          const stored = row.sheet as unknown as Sheet;
          // a sheet whose text is still being checked has no marks yet: it only follows the paper's questions
          const marked = row.status !== 'CHECK';
          const sheet = marked ? remarked(old, paper, stored) : aligned(stored, paper);
          const status = marked ? markedStatus(paper, sheet) : row.status;
          if (status === row.status && JSON.stringify(sheet) === JSON.stringify(stored)) continue;
          await tx.answerSheet.update({ where: { id: row.id }, data: { sheet: sheet as unknown as Prisma.InputJsonValue, status } });
        }
        if (await tx.answerSheet.count({ where: { examId: id, status: { notIn: ['APPROVED', 'DELETED'] } } }))
          await tx.exam.updateMany({ where: { id, published: true }, data: { published: false } });
      },
      { timeout: 60_000 },
    );
    return { saved: true, issues: paperIssues(paper, exam.totalMarks) };
  }

  async confirm(id: string, actor: Actor) {
    const exam = await this.find(id, actor);
    const paper = exam.paper as unknown as Paper | null;
    if (exam.status === 'READY') return this.get(id, actor);
    if (exam.status !== 'PAPERS_REVIEW' || !paper?.questions.length) throw new ConflictException('There is no extracted paper to confirm.');
    // Student sheets are marked against this paper from now on. A written answer with nothing to tick could
    // only wait for typed marks, so the key has to be completed first.
    const empty = withoutPoints(paper);
    if (empty.length)
      throw new ConflictException(
        `Add value points worth marks to ${empty.length === 1 ? 'question' : 'questions'} ${empty.join(', ')} before confirming: there is nothing to tick for ${empty.length === 1 ? 'it' : 'them'}.`,
      );
    await this.prisma.exam.update({ where: { id }, data: { status: 'READY' } });
    return this.get(id, actor);
  }

  async reset(id: string, actor: Actor) {
    const exam = await this.find(id, actor);
    if (exam.status === 'PROCESSING') throw new ConflictException('Wait for the papers to finish.');
    if (await this.prisma.answerSheet.count({ where: { examId: id, ...LIVE_SHEETS } }))
      throw new ConflictException('Papers cannot be replaced after student sheets were added.');
    await this.prisma.exam.update({ where: { id }, data: { status: 'DRAFT', paper: Prisma.DbNull, checked: Prisma.DbNull, published: false, jobError: null } });
    return this.get(id, actor);
  }

  // ---------- results ----------

  async results(id: string, actor: Actor) {
    const exam = await this.find(id, actor);
    const paper = exam.paper as unknown as Paper | null;
    if (exam.status !== 'READY' || !paper) throw new ConflictException('Confirm the question paper first.');
    const sheets = await this.prisma.answerSheet.findMany({
      where: { examId: id, ...LIVE_SHEETS },
      include: { student: { select: { name: true, rollNumber: true } } },
    });
    const done = sheets.filter((s) => ['EVALUATED', 'APPROVED'].includes(s.status) && s.sheet);
    const total = totalOf(paper);
    const rows = done
      .map((s) => {
        // the same view of the sheet as the students list and the marking screen
        const sheet = aligned(s.sheet as unknown as Sheet, paper);
        const counts = counted(paper, sheet);
        const inCount = new Set(counts.map((q) => q.id));
        const of = (qs: Question[]) => score(sheet, qs.filter((q) => inCount.has(q.id)));
        const sum = score(sheet, counts);
        return {
          sheetId: s.id,
          roll: s.student.rollNumber ?? '',
          name: s.student.name,
          status: s.status === 'APPROVED' ? 'approved' : 'evaluated',
          sections: paper.sections.map((sec) => of(paper.questions.filter((q) => q.section === sec.id))),
          marks: paper.questions.map((q) => (inCount.has(q.id) ? got(q, answerOf(sheet, q)) : 0)),
          total: sum,
          percent: total ? Math.round((sum / total) * 100) : 0,
        };
      })
      .sort((a, b) => a.roll.localeCompare(b.roll, undefined, { numeric: true }));
    const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
    return {
      total,
      published: exam.published,
      pending: sheets.filter((s) => s.status !== 'APPROVED').length,
      students: sheets.length,
      sections: paper.sections.map((s) => ({
        id: s.id,
        printedTotal: s.printedTotal ?? fmt(paper.questions.filter((q) => q.section === s.id).reduce((t, q) => t + q.marks, 0)),
      })),
      questions: paper.questions.map((q) => ({ id: q.id, number: q.number })),
      rows,
      averages: { sections: paper.sections.map((_, i) => avg(rows.map((r) => r.sections[i]))), total: avg(rows.map((r) => r.total)) },
    };
  }

  async publish(id: string, actor: Actor) {
    const exam = await this.find(id, actor);
    const sheets = await this.prisma.answerSheet.findMany({ where: { examId: id, ...LIVE_SHEETS }, select: { status: true } });
    if (exam.status !== 'READY' || !sheets.length) throw new ConflictException('There are no results to publish yet.');
    if (sheets.some((s) => s.status !== 'APPROVED')) throw new ConflictException('Approve every student before publishing.');
    await this.prisma.exam.update({ where: { id }, data: { published: true } });
    return this.get(id, actor);
  }
}
