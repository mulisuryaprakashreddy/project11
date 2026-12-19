import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, type AnswerSheet } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { kindOf, pageImage, type FileKind } from '../../common/files.js';
import type { Actor, Upload } from '../../common/guards/auth.guard.js';
import { autoMark } from '../../common/structure/auto-mark.js';
import { aligned, blankTicks, counted, emptyAnswer, markedStatus, score, side, stateOf, totalOf, waitingOf } from '../../common/structure/marks.js';
import type { Answer, Block, Paper, Question, Sheet, SheetStatus } from '../../common/structure/types.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { ExamsService } from '../exams/exams.service.js';
import { ExtractionService, WorkerError } from '../extraction/extraction.service.js';
import { JudgeService } from './judge.service.js';
import { mapSheet, type SheetReading } from '../extraction/sheet/map-sheet.js';
import type { AddStudentDto, AssignDto, MisreadDto, MoveDto, UpdateAnswerDto } from './sheets.dto.js';

const STATUS: Record<string, SheetStatus> = { READING: 'reading', CHECK: 'check', EVALUATED: 'evaluated', APPROVED: 'approved', FAILED: 'failed' };
const MAX_PAGE_FILES = 30;
const MOVED_HINT = 'Moved here by the teacher.';
type Row = AnswerSheet & { student: { name: string; rollNumber: string | null } };
const student = { student: { select: { name: true, rollNumber: true } } };
/** What was read from one block of an answer: the words of a line, or the LaTeX of a formula. */
const written = (b: Block) => (b.type === 'text' ? b.text : b.type === 'formula' ? b.latex : '');

@Injectable()
export class SheetsService implements OnModuleInit {
  private readonly logger = new Logger(SheetsService.name);
  // UPLOAD_DIR is the folder all uploaded files are kept in (default ./uploads)
  private readonly root = resolve(process.env.UPLOAD_DIR || 'uploads', 'sheets');

  constructor(
    private readonly prisma: PrismaService,
    private readonly exams: ExamsService,
    private readonly extraction: ExtractionService,
    private readonly judge: JudgeService,
  ) {}

  /** Sheets whose written answers are being marked by meaning, or wait for it: sheet id -> what is happening. */
  private readonly judging = new Map<string, string>();

  /**
   * A reading job does not survive a restart, but the scan it was reading does: such sheets are put back
   * in the queue. Only a sheet whose scan is gone is marked failed, because nothing can be read from it.
   */
  async onModuleInit() {
    if (!this.prisma.isAvailable()) return;
    const rows = await this.prisma.answerSheet.findMany({ where: { status: 'READING' }, select: { id: true, examId: true, fileUrl: true }, orderBy: { createdAt: 'asc' } });
    for (const row of rows) {
      const kept = await this.scans(row.fileUrl).then((files) => files.length > 0, () => false);
      await this.prisma.answerSheet.updateMany({
        where: { id: row.id, status: 'READING' },
        data: kept
          ? { progress: 0, error: null, stage: 'Waiting to be read again after a restart' }
          : { status: 'FAILED', error: 'The server restarted while this sheet was being read and its scan is no longer stored. Retry with the file.' },
      });
      if (kept) this.extraction.enqueue('sheet:' + row.id, () => this.read(row.id, row.fileUrl, row.examId));
    }
    if (rows.length) this.logger.log(`${rows.length} sheet(s) were being read when the server stopped; those with a stored scan are queued again.`);
  }

  /** The scan files of a sheet, in page order. */
  private async scans(key: string) {
    const dir = resolve(this.root, key);
    return (await readdir(dir)).filter((f) => f.startsWith('scan-')).sort().map((f) => resolve(dir, f));
  }

  private async paperOf(examId: string, actor: Actor) {
    const exam = await this.exams.find(examId, actor);
    const paper = exam.paper as unknown as Paper | null;
    if (exam.status !== 'READY' || !paper) throw new ConflictException('Confirm the question paper and answer key first.');
    return { exam, paper };
  }

  private async load(id: string, actor: Actor) {
    const row = await this.prisma.answerSheet.findFirst({ where: { id, status: { not: 'DELETED' } }, include: student });
    if (!row) throw new NotFoundException('Answer sheet not found.');
    const { exam, paper } = await this.paperOf(row.examId, actor).catch((error) => {
      // someone else's exam looks the same as a missing sheet
      if (error instanceof NotFoundException) throw new NotFoundException('Answer sheet not found.');
      throw error;
    });
    return { row, exam, paper };
  }

  /**
   * The stored sheet, brought in line with the paper as it is now. Saving the paper already does this for
   * every sheet; this covers sheets stored before that, and a sheet read while the paper was being saved.
   */
  private sheetOf(row: AnswerSheet, paper: Paper): Sheet {
    return aligned(row.sheet as unknown as Sheet, paper);
  }

  private rowOf(row: Row, paper: Paper) {
    const done = ['EVALUATED', 'APPROVED'].includes(row.status) && row.sheet;
    const sheet = done ? this.sheetOf(row, paper) : null;
    const qs = sheet ? counted(paper, sheet) : [];
    return {
      id: row.id,
      name: row.student.name,
      roll: row.student.rollNumber ?? '',
      status: STATUS[row.status] ?? 'failed',
      progress: row.progress,
      stage: this.judging.get(row.id) ?? row.stage ?? '',
      judging: this.judging.has(row.id),
      error: row.error,
      pages: row.pages,
      score: sheet ? score(sheet, qs) : null,
      waiting: sheet ? waitingOf(sheet, qs) : null,
      total: sheet ? totalOf(paper) : null,
    };
  }

  private detailOf(row: Row, paper: Paper) {
    return {
      id: row.id,
      examId: row.examId,
      name: row.student.name,
      roll: row.student.rollNumber ?? '',
      status: STATUS[row.status] ?? 'failed',
      judging: this.judging.get(row.id) ?? null,
      sheet: row.sheet ? this.sheetOf(row, paper) : null,
    };
  }

  async list(examId: string, actor: Actor) {
    const { paper } = await this.paperOf(examId, actor);
    const rows = await this.prisma.answerSheet.findMany({ where: { examId, status: { not: 'DELETED' } }, include: student });
    return rows
      .map((r) => this.rowOf(r, paper))
      .sort((a, b) => a.roll.localeCompare(b.roll, undefined, { numeric: true }));
  }

  // ---------- upload and reading ----------

  /** One PDF, or page images in the order they were chosen. Returns the real type of each file; nothing is written. */
  private scanKinds(files: Upload[] | undefined): FileKind[] {
    if (!files?.length) throw new BadRequestException('Choose the handwritten answer sheet: one PDF, or the page images in order.');
    if (files.length > MAX_PAGE_FILES) throw new BadRequestException(`A sheet can have at most ${MAX_PAGE_FILES} page images.`);
    const kinds = files.map((f, i) => kindOf(f, `Page ${i + 1}`, ['pdf', 'png', 'jpg']));
    if (kinds.includes('pdf') && files.length > 1) throw new BadRequestException('Upload one PDF, or page images only. Do not mix them.');
    return kinds;
  }

  private async store(files: Upload[], kinds: FileKind[], dir: string) {
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await Promise.all(files.map((f, i) => writeFile(resolve(dir, `scan-${String(i + 1).padStart(2, '0')}.${kinds[i]}`), f.buffer)));
  }

  async add(examId: string, actor: Actor, dto: AddStudentDto, files: Upload[] | undefined) {
    const { exam, paper } = await this.paperOf(examId, actor);
    const clash = await this.prisma.answerSheet.findFirst({
      where: { examId, status: { not: 'DELETED' }, student: { rollNumber: dto.rollNumber } },
    });
    if (clash) throw new ConflictException(`Roll number ${dto.rollNumber} already exists in this exam.`);
    const kinds = this.scanKinds(files);
    const key = randomUUID();
    await this.store(files!, kinds, resolve(this.root, key));
    const waiting = this.extraction.waiting;
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.student.create({ data: { studentId: 'sheet-' + key, name: dto.studentName, rollNumber: dto.rollNumber } });
      return tx.answerSheet.create({
        data: { examId, studentId: created.id, fileUrl: key, status: 'READING', stage: waiting ? `Waiting for ${waiting} other sheet(s)` : 'Starting' },
        include: student,
      });
    });
    if (exam.published) await this.prisma.exam.update({ where: { id: examId }, data: { published: false } });
    this.extraction.enqueue('sheet:' + row.id, () => this.read(row.id, key, examId));
    return this.rowOf(row, paper);
  }

  async retry(id: string, actor: Actor, files: Upload[] | undefined) {
    const { row, paper } = await this.load(id, actor);
    // A marked sheet goes back to the text check when a question is taken out of the paper. It still carries
    // the teacher's ticks, typed marks and approvals, and reading it again would throw them away.
    const work = Object.values((row.sheet as unknown as Sheet | null)?.answers ?? {});
    const marked = row.status === 'CHECK' && work.some((a) => a.approved || a.final != null || (a.ticks ?? []).some((t) => t != null));
    if (marked || ['EVALUATED', 'APPROVED'].includes(row.status))
      throw new ConflictException('This sheet is already marked. Delete it and add it again to start over.');
    // a file that cannot be used is refused before anything is changed
    const kinds = files?.length ? this.scanKinds(files) : null;
    // Take the sheet in one statement: of two retries at the same moment only one gets it,
    // so there is never a second reading job that would overwrite the teacher's work later.
    const claimed = await this.prisma.answerSheet.updateMany({
      where: { id, status: { in: ['FAILED', 'CHECK'] } },
      data: { status: 'READING', progress: 0, error: null, stage: 'Starting', sheet: Prisma.DbNull },
    });
    if (!claimed.count) throw new ConflictException('This sheet is being read now.');
    if (kinds) {
      try {
        await this.store(files!, kinds, resolve(this.root, row.fileUrl));
      } catch (error) {
        await this.prisma.answerSheet.updateMany({ where: { id, status: 'READING' }, data: { status: 'FAILED', error: 'The new scan could not be saved. Retry with the file.' } });
        throw error;
      }
    }
    this.extraction.enqueue('sheet:' + id, () => this.read(id, row.fileUrl, row.examId));
    const updated = await this.prisma.answerSheet.findUnique({ where: { id }, include: student });
    if (!updated) throw new NotFoundException('Answer sheet not found.');
    return this.rowOf(updated, paper);
  }

  /** The paper as it is at this moment. A sheet waits in the queue and is read for minutes; the teacher may correct the paper meanwhile. */
  private async paperNow(examId: string): Promise<Paper> {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId }, select: { paper: true, status: true } });
    const paper = exam?.paper as unknown as Paper | null;
    if (!paper || exam!.status !== 'READY') throw new WorkerError('The question paper changed while this sheet was waiting. Press retry.');
    return paper;
  }

  private async read(id: string, key: string, examId: string) {
    const dir = resolve(this.root, key);
    let last = -10;
    const report = (percent: number, stage: string) => {
      if (percent - last < 4) return;
      last = percent;
      void this.prisma.answerSheet.update({ where: { id }, data: { progress: Math.round(percent), stage } }).catch(() => {});
    };
    try {
      const scans = await this.scans(key);
      const reader = await this.extraction.readerFor((await this.paperNow(examId)).language);
      const reading = await this.extraction.run<SheetReading>(['sheet', '--out', dir, '--reader', reader, ...scans], report);
      await writeFile(resolve(dir, 'reading.json'), JSON.stringify(reading));
      // placed under the questions of the paper as it is now, not as it was when the sheet was uploaded
      const sheet = mapSheet(await this.paperNow(examId), reading);
      // only a sheet that is still waiting for this reading takes it
      await this.prisma.answerSheet.updateMany({
        where: { id, status: 'READING' },
        data: { status: 'CHECK', sheet: sheet as unknown as Prisma.InputJsonValue, pages: sheet.pages, progress: 100, stage: 'Done', error: null },
      });
    } catch (error) {
      const message = error instanceof WorkerError ? error.message : 'This sheet could not be read. Ask the administrator to check the backend log.';
      if (!(error instanceof WorkerError)) this.logger.error(`Sheet ${id} failed: ${error instanceof Error ? error.stack : String(error)}`);
      await this.prisma.answerSheet.updateMany({ where: { id, status: 'READING' }, data: { status: 'FAILED', error: message } }).catch(() => {});
    }
  }

  async remove(id: string, actor: Actor) {
    const { row } = await this.load(id, actor);
    if (row.status === 'READING') throw new ConflictException('This sheet is being read now. Wait for it to finish.');
    await this.prisma.$transaction([
      this.prisma.answerSheet.delete({ where: { id } }),
      this.prisma.student.delete({ where: { id: row.studentId } }),
    ]);
    await rm(resolve(this.root, row.fileUrl), { recursive: true, force: true });
    return { deleted: true };
  }

  async get(id: string, actor: Actor) {
    const { row, paper } = await this.load(id, actor);
    return this.detailOf(row, paper);
  }

  async page(id: string, actor: Actor, page: string) {
    const { row } = await this.load(id, actor);
    if (!/^\d{1,3}$/.test(page)) throw new NotFoundException();
    return pageImage(this.root, row.fileUrl, `page-${Number(page)}.png`);
  }

  // ---------- the teacher's work on a sheet ----------
  // The text read from the sheet is never changed here: a reading can only be rejected,
  // and a line can be moved to the question it belongs to.

  private async change(
    id: string,
    actor: Actor,
    allowed: string[],
    edit: (sheet: Sheet, paper: Paper, row: Row) => string | void,
  ) {
    // The sheet is read, changed here and written back. Saving a corrected paper (ExamsService.savePaper) marks
    // the sheets again in between, and writing back what was read before that would undo it. So the write
    // happens only when neither the exam nor the sheet changed since they were read; otherwise the action is
    // done once more on what is stored now.
    for (let attempt = 1; ; attempt++) {
      const { row, exam, paper } = await this.load(id, actor);
      if (!allowed.includes(row.status) || !row.sheet)
        throw new ConflictException(
          row.status === 'CHECK' ? 'Confirm what was read from this sheet first.' : 'This sheet cannot be changed in its current state.',
        );
      const sheet = this.sheetOf(row, paper);
      let status = edit(sheet, paper, row) ?? row.status;
      // once marking has started, the sheet is approved exactly when every counted answer is
      if (['EVALUATED', 'APPROVED'].includes(status)) status = markedStatus(paper, sheet);
      const written = await this.prisma.$transaction(async (tx) => {
        // Waits for a paper save that is running, and makes one that starts now wait for this write:
        // the save then marks this sheet again with the change already in it.
        await tx.$queryRaw`SELECT 1 FROM "Exam" WHERE "id" = ${row.examId} FOR SHARE`;
        const now = await tx.exam.findUnique({ where: { id: row.examId }, select: { updatedAt: true } });
        if (now?.updatedAt.getTime() !== exam.updatedAt.getTime()) return 0;
        const saved = await tx.answerSheet.updateMany({
          where: { id, status: row.status, updatedAt: row.updatedAt },
          data: { sheet: sheet as unknown as Prisma.InputJsonValue, status },
        });
        return saved.count;
      });
      if (!written) {
        if (attempt < 2) continue;
        throw new ConflictException('The paper or this sheet was changed at the same moment. Load the sheet again.');
      }
      if (status !== 'APPROVED') await this.prisma.exam.updateMany({ where: { id: row.examId, published: true }, data: { published: false } });
      const updated = await this.prisma.answerSheet.findUnique({ where: { id }, include: student });
      if (!updated) throw new NotFoundException('Answer sheet not found.');
      return this.detailOf(updated, paper);
    }
  }

  private question(paper: Paper, id: string): Question {
    const q = paper.questions.find((x) => x.id === id);
    if (!q) throw new BadRequestException('That question is not in this paper.');
    return q;
  }
  /** The answer to a question, created blank when the student wrote nothing: one waiting tick per value point. */
  private answer(sheet: Sheet, q: Question): Answer {
    return (sheet.answers[q.id] ??= { ...emptyAnswer(q), auto: null });
  }
  /** The writing of an answer changed, so nothing decided about it before still stands. */
  private unmark(q: Question, a: Answer) {
    a.ticks = blankTicks(q, a);
    a.final = null;
    a.approved = false;
    if (q.type !== 'written') a.auto = null;
    delete a.chosen;
    delete a.picks;
  }

  assign(id: string, actor: Actor, dto: AssignDto) {
    return this.change(id, actor, ['CHECK'], (sheet, paper) => {
      const loose = sheet.unassigned[dto.index];
      if (!loose) throw new BadRequestException('That piece of writing was already placed.');
      if (dto.questionId !== null) {
        const q = this.question(paper, dto.questionId);
        const a = this.answer(sheet, q);
        if (!a.blocks.length) a.page = loose.page;
        a.blocks.push(...loose.blocks);
        this.unmark(q, a);
      }
      sheet.unassigned.splice(dto.index, 1);
    });
  }

  /**
   * Moves one block to the answer it belongs to, or back to the unmatched writing.
   * The reader files a line under the wrong question now and then (a numbered point inside an answer looks
   * like a question number); this is how the teacher puts it right. The block itself is not touched.
   */
  move(id: string, actor: Actor, dto: MoveDto) {
    return this.change(id, actor, ['CHECK'], (sheet, paper) => {
      if (dto.questionId === dto.toQuestionId) throw new BadRequestException('That writing is already there.');
      const target = dto.toQuestionId === null ? null : this.question(paper, dto.toQuestionId);
      let block: Block | undefined;
      if (dto.questionId !== null) {
        const q = this.question(paper, dto.questionId);
        const a = sheet.answers[q.id];
        block = a?.blocks[dto.blockIndex ?? -1];
        if (!a || !block) throw new BadRequestException('That line is not in this answer.');
        a.blocks.splice(dto.blockIndex!, 1);
        if (a.blocks.length) {
          a.page = a.blocks[0].src?.page ?? a.page;
          this.unmark(q, a);
        } else delete sheet.answers[q.id]; // nothing left: the question was not attempted
      } else {
        const loose = sheet.unassigned[dto.index ?? -1];
        block = loose?.blocks[0];
        if (!loose || !block) throw new BadRequestException('That piece of writing was already placed.');
        loose.blocks.shift();
        if (!loose.blocks.length) sheet.unassigned.splice(dto.index!, 1);
      }
      const page = block.src?.page ?? 1;
      if (!target) {
        const last = sheet.unassigned[sheet.unassigned.length - 1];
        if (last && last.page === page && last.hint === MOVED_HINT) last.blocks.push(block);
        else sheet.unassigned.push({ page, hint: MOVED_HINT, blocks: [block] });
        return;
      }
      const a = this.answer(sheet, target);
      // kept in the order of the page, so the answer still reads from top to bottom
      const top = block.src?.box[1] ?? Infinity;
      const after = a.blocks.findIndex((b) => (b.src?.page ?? 1) > page || ((b.src?.page ?? 1) === page && (b.src?.box[1] ?? Infinity) > top));
      a.blocks.splice(after < 0 ? a.blocks.length : after, 0, block);
      a.page = a.blocks[0].src?.page ?? page;
      this.unmark(target, a);
    });
  }

  misread(id: string, actor: Actor, dto: MisreadDto) {
    return this.change(id, actor, ['CHECK', 'EVALUATED', 'APPROVED'], (sheet, paper, row) => {
      const q = this.question(paper, dto.questionId);
      const a = sheet.answers[q.id];
      const block = a?.blocks[dto.blockIndex];
      if (!a || !block) throw new BadRequestException('That line is not in this answer.');
      block.misread = true;
      a.final = null;
      a.approved = false;
      // nothing is suggested from a reading the teacher rejected
      if (q.type === 'written') a.ticks = blankTicks(q, a);
      else a.auto = null;
      if (row.status !== 'CHECK') a.note = 'You rejected a reading in this answer, so nothing is suggested. Mark it from the handwriting.';
    });
  }

  async confirm(id: string, actor: Actor) {
    const detail = await this.confirmed(id, actor);
    if (this.judgeLater(id, actor)) detail.judging = this.judging.get(id) ?? null;
    return detail;
  }

  private confirmed(id: string, actor: Actor) {
    return this.change(id, actor, ['CHECK'], (sheet, paper) => {
      if (sheet.unassigned.length) throw new ConflictException('Assign or ignore the unmatched writing first.');
      for (const q of paper.questions) {
        const a = sheet.answers[q.id];
        // A sheet can come back to the text check after it was marked (a question was taken out of the paper).
        // What the teacher already decided then stays: approved answers, typed marks and given ticks.
        if (!a?.blocks.length || a.approved || a.final != null) continue;
        const given = a.ticks;
        autoMark(paper, q, a, sheet.reader);
        a.ticks = a.ticks.map((tick, i) => given[i] ?? tick);
      }
      return 'EVALUATED';
    });
  }

  async updateAnswer(id: string, actor: Actor, questionId: string, dto: UpdateAnswerDto) {
    const detail = await this.answerChanged(id, actor, questionId, dto);
    // the other alternative has its own value points: they are judged again
    if (dto.alt !== undefined && this.judgeLater(id, actor)) detail.judging = this.judging.get(id) ?? null;
    return detail;
  }

  /** Marks by meaning what waits for a tick: after the paper was corrected, or when the judge was not running. */
  async judgeAgain(id: string, actor: Actor) {
    const { row, paper } = await this.load(id, actor);
    if (!['EVALUATED', 'APPROVED'].includes(row.status) || !row.sheet) throw new ConflictException('Confirm what was read from this sheet first.');
    if (!this.judge.enabled) throw new ConflictException('The marking model is not installed or is switched off.');
    if (this.judgeable(paper, this.sheetOf(row, paper)).length) this.judgeLater(id, actor);
    return this.detailOf(row, paper);
  }

  private answerChanged(id: string, actor: Actor, questionId: string, dto: UpdateAnswerDto) {
    return this.change(id, actor, ['EVALUATED', 'APPROVED'], (sheet, paper) => {
      const q = this.question(paper, questionId);
      const a = this.answer(sheet, q);
      if (dto.alt !== undefined && dto.alt !== a.alt) {
        if (!q.or) throw new BadRequestException('This question has no OR.');
        a.alt = dto.alt;
        a.final = null;
        a.approved = false;
        delete a.note;
        // the other alternative has its own value points: mark against those, or wait with one tick for each
        if (a.blocks.length) autoMark(paper, q, a, sheet.reader);
        else a.ticks = blankTicks(q, a);
      }
      if (dto.tick) {
        if (q.type !== 'written' || dto.tick.index >= (side(q, a).points ?? []).length) throw new BadRequestException('That value point does not exist.');
        if (!a.blocks.length) throw new BadRequestException('This question was not attempted.');
        a.ticks[dto.tick.index] = dto.tick.value;
        a.final = null;
        a.approved = false;
      }
      if (dto.final !== undefined) {
        a.final = dto.final === null ? null : Math.min(q.marks, Math.max(0, Math.round(dto.final * 100) / 100));
        if (dto.approved === undefined) a.approved = false;
      }
      if (dto.approved !== undefined) {
        if (dto.approved && stateOf(q, a) === 'waiting') throw new ConflictException('Tick the waiting points or type the final marks first.');
        a.approved = dto.approved;
        if (dto.approved) sheet.answers[q.id] = a;
      }
    });
  }

  // ---------- marking by meaning ----------

  /** The written answers still waiting for a judge, as (question, value point) pairs. */
  private judgeable(paper: Paper, sheet: Sheet) {
    const work: { q: Question; points: number[] }[] = [];
    if (sheet.reader === 'none') return work;
    for (const q of counted(paper, sheet)) {
      const a = sheet.answers[q.id];
      if (q.type !== 'written' || !a?.blocks.length || a.approved || a.final != null) continue;
      if (a.blocks.some((b) => b.misread) || !a.blocks.some((b) => (b.type === 'text' || b.type === 'formula') && !b.status)) continue;
      const points = (side(q, a).points ?? []).flatMap((p, i) => (p.by === 'ai' && a.ticks[i] == null ? [i] : []));
      if (points.length) work.push({ q, points });
    }
    return work;
  }

  /** Queues marking by meaning for a sheet. False when there is no judge or nothing to judge. */
  private judgeLater(id: string, actor: Actor) {
    if (!this.judge.enabled || this.judging.has(id)) return false;
    this.judging.set(id, 'Waiting to mark the written answers');
    this.extraction.enqueue('judge:' + id, () => this.judgeSheet(id, actor).catch((error) => this.logger.error(`Marking sheet ${id} by meaning failed: ${String(error)}`)).finally(() => this.judging.delete(id)));
    return true;
  }

  /** Asks the judge about every waiting value point, one question at a time, and keeps what it decides. */
  private async judgeSheet(id: string, actor: Actor) {
    const { row, paper } = await this.load(id, actor);
    if (!['EVALUATED', 'APPROVED'].includes(row.status) || !row.sheet) return;
    const work = this.judgeable(paper, this.sheetOf(row, paper));
    let done = 0;
    for (const { q } of work) {
      this.judging.set(id, `Marking the written answers: Q${q.number} (${++done} of ${work.length})`);
      // read again each time: the teacher may have marked this answer meanwhile
      const { row: now, paper: current } = await this.load(id, actor);
      const sheet = this.sheetOf(now, current);
      const cq = current.questions.find((x) => x.id === q.id);
      const a = sheet.answers[q.id];
      if (!cq || !a || !this.judgeable(current, sheet).some((w) => w.q.id === q.id)) continue;
      const x = side(cq, a);
      // formulas go to the judge as the LaTeX that was read
      const answer = a.blocks.filter((b) => (b.type === 'text' || b.type === 'formula') && !b.status).map(written).join('\n');
      const question = (x.content ?? []).map((b) => (b.type === 'text' ? b.text : '')).join(' ').trim() || `Question ${cq.number}`;
      const marks = await this.judge.mark(question, x.points ?? [], answer);
      if (!marks) continue;
      const before = JSON.stringify([a.alt, a.blocks.map((b) => [written(b), b.status, b.misread])]);
      await this.change(id, actor, ['EVALUATED', 'APPROVED'], (s, p) => {
        const pq = p.questions.find((y) => y.id === q.id);
        const b = s.answers[q.id];
        if (!pq || !b || b.approved || b.final != null) return;
        // the answer must still be the one that was judged
        if (JSON.stringify([b.alt, b.blocks.map((k) => [written(k), k.status, k.misread])]) !== before) return;
        const points = side(pq, b).points ?? [];
        if (points.length !== marks.length) return;
        b.evidence = points.map((_, i) => b.evidence?.[i] ?? null);
        points.forEach((pt, i) => {
          if (pt.by !== 'ai' || b.ticks[i] != null) return;
          b.ticks[i] = marks[i].marks;
          b.evidence![i] = marks[i].evidence;
        });
      }).catch((error) => this.logger.warn(`Could not keep the marks for Q${q.number} of sheet ${id}: ${String(error)}`));
    }
  }

  async approveReady(id: string, actor: Actor) {
    let approved = 0;
    let left = 0;
    const detail = await this.change(id, actor, ['EVALUATED', 'APPROVED'], (sheet, paper) => {
      // counted from zero each time: the change is done again when the sheet was written meanwhile
      approved = 0;
      left = 0;
      for (const q of counted(paper, sheet)) {
        const a = this.answer(sheet, q);
        if (['ready', 'blank'].includes(stateOf(q, a))) { a.approved = true; approved++; }
        if (!a.approved) left++;
      }
    });
    return { approved, left, detail };
  }
}
