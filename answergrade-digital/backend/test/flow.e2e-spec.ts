// The whole teacher flow through the real HTTP API and the real database:
// sign in -> create exam -> upload papers -> correct and confirm -> add a student sheet -> check -> mark -> results.
//
// Only the Python worker is replaced: papers come from the NIOS fixture and the sheet from a short reading
// written below, so the test needs PostgreSQL but neither Python nor any model.
//
//   pnpm test:e2e      (uses the database in .env.test, never the app's; everything it creates is deleted again)
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Paper } from '../src/common/structure/types.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { ExamsService } from '../src/modules/exams/exams.service.js';
import { ExtractionService } from '../src/modules/extraction/extraction.service.js';
import type { SheetReading } from '../src/modules/extraction/sheet/map-sheet.js';
import { SheetsService } from '../src/modules/sheets/sheets.service.js';

// Folders that cannot be removed, as on Windows while a file inside is still open. Everything else is the real rm.
const locked = vi.hoisted(() => new Set<string>());
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  const rm: typeof real.rm = (path, options) =>
    locked.has(String(path)) ? Promise.reject(Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })) : real.rm(path, options);
  return { ...real, rm, default: { ...real, rm } };
});

// NestLens reads this when app.module is loaded, so it is set first and AppModule is imported inside beforeAll
process.env.NESTLENS_ENABLED = 'false';
// the tests' own database and settings first (.env.test), then the rest from .env
if (!process.env.DATABASE_URL && existsSync('.env.test')) process.loadEnvFile('.env.test');
if (existsSync('.env')) process.loadEnvFile('.env');
// uploads of this test go to a folder of their own, never into the server's ./uploads
const uploads = mkdtempSync(join(tmpdir(), 'answergrade-e2e-'));
process.env.UPLOAD_DIR = uploads;

const fixture = JSON.parse(readFileSync(resolve('test/fixtures/nios-331.json'), 'utf8'));
const line = (page: number, top: number, text: string) => ({ page, box: [0.1, top, 0.6, 0.03], text, ocrText: text, conf: 0.95, low: false });
// A student who answers Q1 right, Q2 wrong, two true/false statements, a written answer and a drawing.
const reading: SheetReading = {
  reader: 'paddleocr-vl',
  pages: [{ page: 1, width: 1200, height: 1700 }],
  lines: [
    line(1, 0.05, 'Name: Asha'),
    line(1, 0.1, '1) (B) rules by behaviour'),
    line(1, 0.15, '2. (D)'),
    line(1, 0.2, '21. (a) True'),
    line(1, 0.24, '(b) False'),
    line(1, 0.3, 'Q26. Likeness and differentiation'),
    line(1, 0.34, 'interdependence and cooperation'),
    line(1, 0.6, '20. (a) Prajapatya'),
  ],
  figures: [{ page: 1, box: [0.2, 0.4, 0.5, 0.15] }],
};
const pdf = Buffer.from('%PDF-1.4\n% stand-in: the worker is replaced in this test\n');
const stamp = Date.now();
const teacherA = { email: `flow-a-${stamp}@test.local`, password: 'Flow-test-123', name: 'Flow Teacher A' };
const teacherB = { email: `flow-b-${stamp}@test.local`, password: 'Flow-test-123', name: 'Flow Teacher B' };

describe('teacher flow (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let http: ReturnType<typeof request>;
  let tokenA = '';
  let tokenB = '';
  let examId = '';
  let sheetId = '';
  let balaId = '';
  let paper: Paper;
  // the stand-in worker: `hold` keeps it busy until released, `jobs` counts the background jobs that ended
  let hold: Promise<void> | null = null;
  let jobs = 0;
  const busy = () => {
    let release!: () => void;
    hold = new Promise<void>((done) => { release = done; });
    return () => { hold = null; release(); };
  };
  const id = (number: string) => paper.questions.find((q) => q.number === number)!.id;
  const created = { exams: [] as string[], units: [] as string[], subjects: [] as string[] };
  const as = (token: string) => ({ Authorization: 'Bearer ' + token });
  const settle = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('the background job did not finish');
  };

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ExtractionService)
      .useValue({
        waiting: 0,
        enqueue: (_label: string, task: () => Promise<void>) => void task().finally(() => { jobs++; }),
        run: async (args: string[]) => {
          await hold;
          return args[0] === 'paper' ? structuredClone(fixture) : structuredClone(reading);
        },
        models: async () => [{ id: 'paddleocr-vl', installed: true, purpose: 'test' }],
        readerFor: async () => 'paddleocr-vl',
      })
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
    prisma = app.get(PrismaService);
    http = request(app.getHttpServer());
    const auth = app.get(AuthService);
    tokenA = (await auth.register({ ...teacherA, role: 'TEACHER' })).accessToken;
    tokenB = (await auth.register({ ...teacherB, role: 'TEACHER' })).accessToken;
    const code = 'FLOW' + stamp;
    const year = await prisma.academicYear.findFirst({ where: { active: true } });
    const college = await prisma.academicUnit.create({ data: { kind: 'COLLEGE', code, name: 'Flow College' } });
    const dept = await prisma.academicUnit.create({ data: { kind: 'DEPARTMENT', code: code + 'D', name: 'Flow Dept', parentId: college.id } });
    const prog = await prisma.academicUnit.create({ data: { kind: 'PROGRAMME', code: code + 'P', name: 'Flow Programme', parentId: dept.id } });
    const cls = await prisma.academicUnit.create({ data: { kind: 'CLASS', code: code + 'C', name: 'Class 12', parentId: prog.id, academicYearId: year?.id, semesterNumber: 1 } });
    const sec = await prisma.academicUnit.create({ data: { kind: 'SECTION', code: code + 'S', name: 'Section A', parentId: cls.id } });
    created.units.push(sec.id, cls.id, prog.id, dept.id, college.id);
  });

  afterAll(async () => {
    const emails = [teacherA.email, teacherB.email];
    const sheets = await prisma.answerSheet.findMany({ where: { examId: { in: created.exams } }, select: { studentId: true } });
    await prisma.exam.deleteMany({ where: { id: { in: created.exams } } });
    await prisma.student.deleteMany({ where: { id: { in: sheets.map((s) => s.studentId) } } });
    await prisma.subject.deleteMany({ where: { name: { startsWith: 'Flow Sociology ' + stamp } } });
    for (const id of created.units) await prisma.academicUnit.delete({ where: { id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
    rmSync(uploads, { recursive: true, force: true });
  });

  it('refuses requests without a valid token', async () => {
    await http.get('/api/v1/exams').expect(401);
    await http.get('/api/v1/exams').set({ Authorization: 'Bearer nonsense' }).expect(401);
    await http.get('/api/v1/subjects').expect(401);
  });

  it('lets only an admin create accounts once one exists', async () => {
    await http.post('/api/v1/auth/register').send({ email: `x-${stamp}@test.local`, name: 'X', password: 'Flow-test-123', role: 'ADMIN' }).expect(403);
    await http.post('/api/v1/auth/register').set(as(tokenA)).send({ email: `x-${stamp}@test.local`, name: 'X', password: 'Flow-test-123' }).expect(403);
  });

  it('signs in and reports the account', async () => {
    const res = await http.post('/api/v1/auth/login').send({ email: teacherA.email, password: teacherA.password }).expect(200);
    expect(res.body.accessToken).toBeTruthy();
    await http.post('/api/v1/auth/login').send({ email: teacherA.email, password: 'wrong-password' }).expect(401);
    // a wrong password that is also too short to be valid gets the same answer: no password rule is revealed
    const short = await http.post('/api/v1/auth/login').send({ email: teacherA.email, password: 'wrong' }).expect(401);
    expect(short.body.message).toBe('Invalid email or password');
    const me = await http.get('/api/v1/auth/me').set(as(tokenA)).expect(200);
    expect(me.body).toMatchObject({ email: teacherA.email, role: 'TEACHER', name: teacherA.name });
  });

  it('creates an exam under a section', async () => {
    await http.post('/api/v1/exams').set(as(tokenA)).send({ sectionIds: ['missing'], subjectName: 'X', totalMarks: 10 }).expect(400);
    const res = await http.post('/api/v1/exams').set(as(tokenA))
      .send({ sectionIds: [created.units[0]], subjectName: 'Flow Sociology ' + stamp, examName: 'Annual', totalMarks: 100 }).expect(201);
    examId = res.body.id;
    created.exams.push(examId);
    expect(res.body).toMatchObject({ status: 'none', total: 100, paper: null, path: ['Flow College', 'Flow Dept', 'Flow Programme', 'Class 12', 'Section A'] });
    const list = await http.get('/api/v1/exams').set(as(tokenA)).expect(200);
    expect(list.body.map((e: { id: string }) => e.id)).toContain(examId);
  });

  it('hides one teacher\'s exam from another', async () => {
    await http.get(`/api/v1/exams/${examId}`).set(as(tokenB)).expect(404);
    await http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenB)).send({ paper: {}, checked: {} }).expect(404);
    await http.get(`/api/v1/exams/${examId}/students`).set(as(tokenB)).expect(404);
    const list = await http.get('/api/v1/exams').set(as(tokenB)).expect(200);
    expect(list.body).toEqual([]);
  });

  it('rejects files that are not papers', async () => {
    await http.post(`/api/v1/exams/${examId}/papers`).set(as(tokenA)).attach('questionPaper', pdf, 'qp.pdf').expect(400);
    await http.post(`/api/v1/exams/${examId}/papers`).set(as(tokenA))
      .attach('questionPaper', Buffer.from('MZ not a document'), 'qp.pdf').attach('answerKey', pdf, 'key.pdf').expect(400);
    await http.get(`/api/v1/exams/${examId}/students`).set(as(tokenA)).expect(409); // no confirmed paper yet
  });

  it('converts the uploaded papers into the fixed structure', async () => {
    // two uploads at the same moment: exactly one starts a job
    const release = busy();
    const upload = () => http.post(`/api/v1/exams/${examId}/papers`).set(as(tokenA)).attach('questionPaper', pdf, 'qp.pdf').attach('answerKey', pdf, 'key.pdf');
    const both = await Promise.all([upload(), upload()]);
    expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([202, 409]);
    const waitingRow = await prisma.exam.findUniqueOrThrow({ where: { id: examId } });
    expect(waitingRow).toMatchObject({ status: 'PROCESSING', prevStatus: 'DRAFT', filesKey: null });
    expect(existsSync(resolve(uploads, 'exams', waitingRow.pendingFilesKey!, 'qp.pdf'))).toBe(true);
    release();
    let body: { status: string; paper: Paper; job: { error: string | null } } = { status: 'processing', paper: null as never, job: { error: null } };
    await settle(async () => { body = (await http.get(`/api/v1/exams/${examId}`).set(as(tokenA))).body; return body.status !== 'processing'; });
    expect(body.job.error).toBeNull();
    expect(body.status).toBe('review');
    paper = body.paper;
    expect(paper.questions.length).toBe(70);
    expect(paper.sections.map((s) => s.id)).toEqual(['A', 'B', 'M1', 'M2']);
    const row = await prisma.exam.findUniqueOrThrow({ where: { id: examId } });
    expect(row).toMatchObject({ prevStatus: null, pendingFilesKey: null, filesKey: waitingRow.pendingFilesKey });
  });

  it('keeps the new papers when the folder of the replaced ones cannot be removed', async () => {
    const old = (await prisma.exam.findUniqueOrThrow({ where: { id: examId } })).filesKey!;
    locked.add(resolve(uploads, 'exams', old));
    const ended = jobs;
    await http.post(`/api/v1/exams/${examId}/papers`).set(as(tokenA)).attach('questionPaper', pdf, 'qp.pdf').attach('answerKey', pdf, 'key.pdf').expect(202);
    await settle(async () => jobs === ended + 1);
    locked.clear();
    const exam = (await http.get(`/api/v1/exams/${examId}`).set(as(tokenA)).expect(200)).body;
    expect(exam).toMatchObject({ status: 'review', job: { error: null } });
    const row = await prisma.exam.findUniqueOrThrow({ where: { id: examId } });
    expect(row.filesKey).not.toBe(old);
    // the exam points to the new folder, so that folder must still be there
    expect(existsSync(resolve(uploads, 'exams', row.filesKey!, 'ingest.json'))).toBe(true);
    paper = exam.paper;
  });

  it('saves the teacher\'s corrections and rejects a broken paper', async () => {
    const q1 = paper.questions[0];
    q1.content[0] = { ...q1.content[0], type: 'text', text: 'Edited by the teacher' };
    const saved = await http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper, checked: { [q1.id]: true, ghost: true } }).expect(200);
    expect(saved.body.issues).toEqual([]);
    const again = (await http.get(`/api/v1/exams/${examId}`).set(as(tokenA))).body;
    expect(again.paper.questions[0].content[0].text).toBe('Edited by the teacher');
    expect(again.checked).toEqual({ [q1.id]: true });
    const broken = structuredClone(paper);
    broken.questions[1].id = broken.questions[0].id;
    await http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper: broken, checked: {} }).expect(400);
    const worse = structuredClone(paper);
    worse.questions[2].marks = -1;
    await http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper: worse, checked: {} }).expect(400);
    // wrong shapes below the top level are refused too, instead of crashing a later route
    const save = (edit: (p: any) => void) => {
      const bad = structuredClone(paper);
      edit(bad);
      return http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper: bad, checked: {} });
    };
    await save((p) => { p.questions[0].options[0] = 'A'; }).expect(400);
    await save((p) => { p.sections[0] = { title: 'no id' }; }).expect(400);
    await save((p) => { p.tf = ['True']; }).expect(400);
    await save((p) => { p.questions.find((q: any) => q.type === 'written').points = [null]; }).expect(400);
    await save((p) => { p.questions[0].content = [{ type: 'text' }]; }).expect(400);
    expect((await http.get(`/api/v1/exams/${examId}`).set(as(tokenA))).body.paper.questions[0].content[0].text).toBe('Edited by the teacher');
  });

  it('does not confirm a paper with a written question that has no value points to tick', async () => {
    const confirm = () => http.post(`/api/v1/exams/${examId}/paper/confirm`).set(as(tokenA));
    const save = (p: Paper) => http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper: p, checked: {} }).expect(200);
    const empty = structuredClone(paper);
    empty.questions.find((q) => q.number === '26')!.points = [];
    empty.questions.find((q) => q.number === '27')!.or!.points = [{ content: [{ type: 'text', text: 'worth nothing' }], marks: 0, by: 'ai' }];
    await save(empty); // saving is allowed: the teacher may still be typing the key
    const refused = await confirm().expect(409);
    expect(refused.body.message).toMatch(/\b26, 27 \(OR\)/);
    expect((await http.get(`/api/v1/exams/${examId}`).set(as(tokenA))).body.status).toBe('review');
    await save(paper);
  });

  it('confirms the paper', async () => {
    const res = await http.post(`/api/v1/exams/${examId}/paper/confirm`).set(as(tokenA)).expect(200);
    expect(res.body.status).toBe('confirmed');
  });

  it('puts an exam back as it was when the server restarts in the middle of a paper job', async () => {
    const key = randomUUID();
    const dir = resolve(uploads, 'exams', key);
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, 'qp.pdf'), pdf);
    await prisma.exam.update({ where: { id: examId }, data: { status: 'PROCESSING', prevStatus: 'READY', pendingFilesKey: key } });
    await app.get(ExamsService).onModuleInit(); // what a restart runs
    const exam = (await http.get(`/api/v1/exams/${examId}`).set(as(tokenA)).expect(200)).body;
    expect(exam.status).toBe('confirmed'); // not thrown back to "no papers"
    expect(exam.paper.questions).toHaveLength(70);
    expect(exam.job.error).toMatch(/restarted/);
    expect(existsSync(dir)).toBe(false);
    expect(await prisma.exam.findUniqueOrThrow({ where: { id: examId } })).toMatchObject({ prevStatus: null, pendingFilesKey: null });
  });

  it('adds a student, reads the sheet and places the answers', async () => {
    await http.post(`/api/v1/exams/${examId}/students`).set(as(tokenA)).field('studentName', 'Asha').field('rollNumber', '007').expect(400); // no file
    const res = await http.post(`/api/v1/exams/${examId}/students`).set(as(tokenA))
      .field('studentName', 'Asha').field('rollNumber', '007').attach('files', pdf, 'sheet.pdf').expect(202);
    sheetId = res.body.id;
    await settle(async () => (await http.get(`/api/v1/exams/${examId}/students`).set(as(tokenA))).body[0].status !== 'reading');
    const rows = (await http.get(`/api/v1/exams/${examId}/students`).set(as(tokenA))).body;
    expect(rows[0]).toMatchObject({ id: sheetId, name: 'Asha', roll: '007', status: 'check', score: null });
    await http.post(`/api/v1/exams/${examId}/students`).set(as(tokenA))
      .field('studentName', 'Other').field('rollNumber', '007').attach('files', pdf, 'sheet.pdf').expect(409); // same roll number

    const detail = (await http.get(`/api/v1/sheets/${sheetId}`).set(as(tokenA)).expect(200)).body;
    const texts = (number: string) => detail.sheet.answers[id(number)]?.blocks.map((b: { text?: string; type: string }) => b.text ?? b.type);
    expect(texts('1')).toEqual(['(B) rules by behaviour']);
    expect(texts('2')).toEqual(['(D)']);
    expect(texts('21')).toEqual(['(a) True', '(b) False']);
    expect(texts('26')).toEqual(['Likeness and differentiation', 'interdependence and cooperation', 'figure']);
    expect(texts('20(a)')).toEqual(['Prajapatya']);
    expect(detail.sheet.unassigned).toHaveLength(1);
    expect(detail.sheet.unassigned[0].blocks[0].text).toBe('Name: Asha');
    await http.get(`/api/v1/sheets/${sheetId}`).set(as(tokenB)).expect(404);
  });

  it('reads a sheet again after a restart when its scan is stored, and fails it only when the scan is gone', async () => {
    const res = await http.post(`/api/v1/exams/${examId}/students`).set(as(tokenA))
      .field('studentName', 'Bala').field('rollNumber', '008').attach('files', pdf, 'sheet.pdf').expect(202);
    balaId = res.body.id;
    const rows = async () => (await http.get(`/api/v1/exams/${examId}/students`).set(as(tokenA))).body as { id: string; status: string; error: string | null }[];
    const reading = async () => (await rows()).some((r) => r.status === 'reading');
    await settle(async () => !(await reading()));
    // both sheets were in the middle of being read when the server stopped; Bala's scan was lost
    const bala = await prisma.answerSheet.findUniqueOrThrow({ where: { id: balaId } });
    rmSync(resolve(uploads, 'sheets', bala.fileUrl), { recursive: true, force: true });
    await prisma.answerSheet.updateMany({ where: { id: { in: [sheetId, balaId] } }, data: { status: 'READING', sheet: Prisma.DbNull } });
    await app.get(SheetsService).onModuleInit(); // what a restart runs
    await settle(async () => !(await reading()));
    const after = await rows();
    expect(after.find((r) => r.id === sheetId)).toMatchObject({ status: 'check', error: null });
    expect(after.find((r) => r.id === balaId)!.status).toBe('failed');
    expect(after.find((r) => r.id === balaId)!.error).toMatch(/scan is no longer stored/);
    const detail = (await http.get(`/api/v1/sheets/${sheetId}`).set(as(tokenA)).expect(200)).body;
    expect(detail.sheet.answers.q1.blocks[0].text).toBe('(B) rules by behaviour');
  });

  it('starts one job for two retries at once and reads against the paper as it is when the job runs', async () => {
    const retry = () => http.post(`/api/v1/sheets/${balaId}/retry`).set(as(tokenA));
    let release = busy();
    let ended = jobs;
    const both = await Promise.all([retry().attach('files', pdf, 'sheet.pdf'), retry().attach('files', pdf, 'sheet.pdf')]);
    expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([202, 409]);
    // while the sheet waits, the teacher corrects the paper: question 2 becomes 99
    const renumbered = structuredClone(paper);
    renumbered.questions.find((q) => q.number === '2')!.number = '99';
    await http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper: renumbered, checked: {} }).expect(200);
    release();
    await settle(async () => jobs === ended + 1);
    let detail = (await http.get(`/api/v1/sheets/${balaId}`).set(as(tokenA)).expect(200)).body;
    expect(detail.status).toBe('check');
    expect(detail.sheet.answers.q2).toBeUndefined(); // "2." is no question number any more
    expect(detail.sheet.answers.q1.blocks).toHaveLength(2);
    await http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper, checked: {} }).expect(200);

    // a job that ends after the sheet has moved on does not overwrite it
    release = busy();
    ended = jobs;
    await retry().expect(202);
    await prisma.answerSheet.update({ where: { id: balaId }, data: { status: 'FAILED', error: 'stopped meanwhile' } });
    release();
    await settle(async () => jobs === ended + 1);
    expect(await prisma.answerSheet.findUniqueOrThrow({ where: { id: balaId } })).toMatchObject({ status: 'FAILED', error: 'stopped meanwhile', sheet: null });

    await retry().expect(202);
    await settle(async () => (await prisma.answerSheet.findUniqueOrThrow({ where: { id: balaId } })).status !== 'READING');
    detail = (await http.get(`/api/v1/sheets/${balaId}`).set(as(tokenA)).expect(200)).body;
    expect(detail.status).toBe('check');
    expect(detail.sheet.answers[id('2')].blocks[0].text).toBe('(D)');
  });

  it('moves a misfiled line to another question or back to the unmatched writing, unchanged', async () => {
    const url = `/api/v1/sheets/${balaId}/move`;
    const move = (body: object, token = tokenA) => http.post(url).set(as(token)).send(body);
    const [q1, q2, q26] = [id('1'), id('2'), id('26')];
    await move({ questionId: q26, toQuestionId: q2 }).expect(400); // which block?
    await move({ questionId: null, toQuestionId: q2 }).expect(400); // which piece of unmatched writing?
    await move({ questionId: q26, blockIndex: 1 }).expect(400); // where to?
    await move({ questionId: q26, blockIndex: 1, toQuestionId: q26 }).expect(400); // it is already there
    await move({ questionId: q26, blockIndex: 9, toQuestionId: q2 }).expect(400);
    await move({ questionId: q26, blockIndex: 1, toQuestionId: 'ghost' }).expect(400);
    await move({ questionId: null, index: 9, toQuestionId: q2 }).expect(400);
    await move({ questionId: q26, blockIndex: 1, toQuestionId: q2, text: 'changed' }).expect(400); // the text cannot be sent
    await move({ questionId: q26, blockIndex: 1, toQuestionId: q2 }, tokenB).expect(404);

    const start = (await http.get(`/api/v1/sheets/${balaId}`).set(as(tokenA))).body.sheet;
    const line = start.answers[q26].blocks[1];
    expect(line.text).toBe('interdependence and cooperation');

    let sheet = (await move({ questionId: q26, blockIndex: 1, toQuestionId: q2 }).expect(200)).body.sheet;
    expect(sheet.answers[q2].blocks).toEqual([start.answers[q2].blocks[0], line]); // same text, same place on the page
    expect(sheet.answers[q26].blocks).toEqual([start.answers[q26].blocks[0], start.answers[q26].blocks[2]]);

    sheet = (await move({ questionId: q2, blockIndex: 1, toQuestionId: null }).expect(200)).body.sheet;
    expect(sheet.answers[q2].blocks).toEqual(start.answers[q2].blocks);
    expect(sheet.unassigned).toEqual([...start.unassigned, { page: 1, hint: 'Moved here by the teacher.', blocks: [line] }]);

    sheet = (await move({ questionId: null, index: sheet.unassigned.length - 1, toQuestionId: q26 }).expect(200)).body.sheet;
    expect(sheet.answers[q26].blocks).toEqual(start.answers[q26].blocks); // back in page order
    expect(sheet.unassigned).toEqual(start.unassigned);

    // moving the only line of an answer leaves that question unattempted
    sheet = (await move({ questionId: q2, blockIndex: 0, toQuestionId: q1 }).expect(200)).body.sheet;
    expect(sheet.answers[q2]).toBeUndefined();
    expect(sheet.answers[q1].blocks).toEqual([start.answers[q1].blocks[0], start.answers[q2].blocks[0]]);
    await http.delete(`/api/v1/sheets/${balaId}`).set(as(tokenA)).expect(200);
  });

  it('needs unmatched writing to be dealt with before confirming', async () => {
    await http.post(`/api/v1/sheets/${sheetId}/confirm`).set(as(tokenA)).expect(409);
    await http.put(`/api/v1/sheets/${sheetId}/answers/q1`).set(as(tokenA)).send({ approved: true }).expect(409); // not evaluated yet
    const ignored = await http.post(`/api/v1/sheets/${sheetId}/assign`).set(as(tokenA)).send({ index: 0, questionId: null }).expect(200);
    expect(ignored.body.sheet.unassigned).toEqual([]);
  });

  it('marks objective answers by itself and leaves the rest to the teacher', async () => {
    const detail = (await http.post(`/api/v1/sheets/${sheetId}/confirm`).set(as(tokenA)).expect(200)).body;
    expect(detail.status).toBe('evaluated');
    // lines can be moved only while the text is being checked
    await http.post(`/api/v1/sheets/${sheetId}/move`).set(as(tokenA)).send({ questionId: 'q1', blockIndex: 0, toQuestionId: null }).expect(409);
    expect(detail.sheet.answers[id('1')]).toMatchObject({ chosen: 1, auto: 1 });
    expect(detail.sheet.answers[id('2')]).toMatchObject({ chosen: 3, auto: 0 });
    expect(detail.sheet.answers[id('21')]).toMatchObject({ picks: [0, 1], auto: 1 }); // (a) right, (b) wrong: 1 of 2
    expect(detail.sheet.answers[id('20(a)')].ticks).toEqual([true]); // exact one-word answer
    expect(detail.sheet.answers[id('26')].ticks.every((t: unknown) => t === null)).toBe(true); // waits for the teacher
    const row = (await http.get(`/api/v1/exams/${examId}/students`).set(as(tokenA))).body[0];
    expect(row).toMatchObject({ status: 'evaluated', score: 3, total: 100 });
    expect(row.waiting).toBe(2);
  });

  it('applies ticks, final marks and approval, and never accepts changed text', async () => {
    const q26 = paper.questions.find((q) => q.number === '26')!;
    const url = `/api/v1/sheets/${sheetId}/answers/${q26.id}`;
    await http.put(url).set(as(tokenA)).send({ approved: true }).expect(409); // points still waiting
    await http.put(url).set(as(tokenA)).send({ blocks: [] }).expect(400); // the read text cannot be sent at all
    await http.put(url).set(as(tokenA)).send({ tick: { index: 9, value: true } }).expect(400);
    let detail = (await http.put(url).set(as(tokenA)).send({ tick: { index: 0, value: true } }).expect(200)).body;
    expect(detail.sheet.answers[q26.id].ticks[0]).toBe(true);
    detail = (await http.put(url).set(as(tokenA)).send({ final: 99 }).expect(200)).body;
    expect(detail.sheet.answers[q26.id].final).toBe(q26.marks); // never more than the question is worth
    detail = (await http.put(url).set(as(tokenA)).send({ final: 1.5 }).expect(200)).body;
    detail = (await http.put(url).set(as(tokenA)).send({ approved: true }).expect(200)).body;
    expect(detail.sheet.answers[q26.id]).toMatchObject({ final: 1.5, approved: true });
    const misread = (await http.post(`/api/v1/sheets/${sheetId}/misread`).set(as(tokenA)).send({ questionId: 'q1', blockIndex: 0 }).expect(200)).body;
    expect(misread.sheet.answers.q1).toMatchObject({ auto: null, approved: false });
    expect(misread.sheet.answers.q1.blocks[0]).toMatchObject({ text: '(B) rules by behaviour', misread: true });
  });

  it('approves the rest, reports results and publishes', async () => {
    await http.post(`/api/v1/exams/${examId}/publish`).set(as(tokenA)).expect(409); // not everything approved
    // an unattempted question with an OR: each alternative has its own number of value points (1 and 2)
    const q27 = `/api/v1/sheets/${sheetId}/answers/${id('27')}`;
    const other = (await http.put(q27).set(as(tokenA)).send({ alt: 1 }).expect(200)).body;
    expect(other.sheet.answers[id('27')]).toMatchObject({ alt: 1, ticks: [null, null], blocks: [] });
    const main = (await http.put(q27).set(as(tokenA)).send({ alt: 0 }).expect(200)).body;
    expect(main.sheet.answers[id('27')]).toMatchObject({ alt: 0, ticks: [null] });
    const ready = (await http.post(`/api/v1/sheets/${sheetId}/approve-ready`).set(as(tokenA)).expect(200)).body;
    expect(ready.left).toBe(1); // q1 waits: its reading was rejected
    await http.put(`/api/v1/sheets/${sheetId}/answers/q1`).set(as(tokenA)).send({ final: 1 }).expect(200);
    const done = (await http.put(`/api/v1/sheets/${sheetId}/answers/q1`).set(as(tokenA)).send({ approved: true }).expect(200)).body;
    expect(done.status).toBe('approved');
    // loading the sheet again does not un-approve the questions the student left blank
    const loaded = (await http.get(`/api/v1/sheets/${sheetId}`).set(as(tokenA)).expect(200)).body;
    expect(loaded.status).toBe('approved');
    expect(loaded.sheet.answers[id('28')]).toMatchObject({ blocks: [], ticks: [null], approved: true });
    expect(Object.values(loaded.sheet.answers as Record<string, { approved: boolean }>).every((a) => a.approved)).toBe(true);
    const results = (await http.get(`/api/v1/exams/${examId}/results`).set(as(tokenA)).expect(200)).body;
    expect(results).toMatchObject({ total: 100, pending: 0, students: 1 });
    expect(results.rows[0]).toMatchObject({ roll: '007', name: 'Asha', status: 'approved', total: 4.5 });
    expect(results.rows[0].sections.reduce((a: number, b: number) => a + b, 0)).toBe(4.5);
    await http.get(`/api/v1/exams/${examId}/results`).set(as(tokenB)).expect(404);
    const published = (await http.post(`/api/v1/exams/${examId}/publish`).set(as(tokenA)).expect(200)).body;
    expect(published.published).toBe(true);
  });

  it('marks the changed questions again when the key is corrected, and withdraws published results', async () => {
    const corrected = structuredClone(paper);
    const q26 = corrected.questions.find((q) => q.number === '26')!;
    q26.points!.push({ content: [{ type: 'text', text: 'One more value point' }], marks: 1, by: 'ai' });
    q26.marks = 3;
    corrected.questions.find((q) => q.number === '2')!.correct = [1, 3]; // (D) is accepted too
    corrected.questions[5].content = [{ type: 'text', text: 'Only reworded' }];
    await http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper: corrected, checked: {} }).expect(200);

    let detail = (await http.get(`/api/v1/sheets/${sheetId}`).set(as(tokenA)).expect(200)).body;
    expect(detail.status).toBe('evaluated');
    expect(detail.sheet.answers[q26.id]).toMatchObject({ ticks: [true, null], final: null, approved: false }); // the given tick stays
    expect(detail.sheet.answers.q2).toMatchObject({ chosen: 3, auto: 1, approved: false });
    expect(detail.sheet.answers.q1).toMatchObject({ final: 1, approved: true }); // untouched questions keep the teacher's work
    expect(detail.sheet.answers[corrected.questions[5].id].approved).toBe(true);
    expect((await http.get(`/api/v1/exams/${examId}`).set(as(tokenA))).body.published).toBe(false);
    await http.post(`/api/v1/exams/${examId}/publish`).set(as(tokenA)).expect(409);

    const row = async () => (await http.get(`/api/v1/exams/${examId}/students`).set(as(tokenA))).body[0];
    const result = async () => (await http.get(`/api/v1/exams/${examId}/results`).set(as(tokenA)).expect(200)).body;
    expect(await row()).toMatchObject({ status: 'evaluated', score: 6, waiting: 1 });
    expect(await result()).toMatchObject({ total: 101, pending: 1, rows: [{ status: 'evaluated', total: 6 }] });

    // a sheet stored out of step with the paper (as before this was repaired on saving): every screen still agrees
    const stale = await prisma.answerSheet.findUniqueOrThrow({ where: { id: sheetId } });
    const old = structuredClone(stale.sheet) as any;
    old.answers[q26.id].ticks = [true, true, true];
    await prisma.answerSheet.update({ where: { id: sheetId }, data: { sheet: old } });
    expect((await result()).rows[0].total).toBe((await row()).score);
    await prisma.answerSheet.update({ where: { id: sheetId }, data: { sheet: stale.sheet as Prisma.InputJsonValue } });

    // a question is taken out: the writing filed under it is kept and the sheet goes back to the text check
    const fewer = structuredClone(corrected);
    fewer.questions = fewer.questions.filter((q) => q.number !== '20(a)');
    await http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper: fewer, checked: {} }).expect(200);
    detail = (await http.get(`/api/v1/sheets/${sheetId}`).set(as(tokenA)).expect(200)).body;
    expect(detail.status).toBe('check');
    expect(detail.sheet.answers[id('20(a)')]).toBeUndefined();
    expect(detail.sheet.unassigned).toHaveLength(1);
    expect(detail.sheet.unassigned[0].hint).toMatch(/filed under was changed/);
    expect(detail.sheet.unassigned[0].blocks[0].text).toBe('Prajapatya');
    // reading it again would throw away the ticks, typed marks and approvals it still carries
    const again = await http.post(`/api/v1/sheets/${sheetId}/retry`).set(as(tokenA)).expect(409);
    expect(again.body.message).toMatch(/already marked/);
    expect((await http.get(`/api/v1/sheets/${sheetId}`).set(as(tokenA))).body.sheet.answers.q1).toMatchObject({ final: 1, approved: true });
    await http.post(`/api/v1/sheets/${sheetId}/assign`).set(as(tokenA)).send({ index: 0, questionId: null }).expect(200);
    detail = (await http.post(`/api/v1/sheets/${sheetId}/confirm`).set(as(tokenA)).expect(200)).body;
    expect(detail.status).toBe('evaluated');
    expect(detail.sheet.answers[q26.id].ticks).toEqual([true, null]); // confirming again keeps what the teacher decided
    expect(detail.sheet.answers.q1).toMatchObject({ final: 1, approved: true });
    expect(await row()).toMatchObject({ status: 'evaluated', score: 5 });
    expect((await result()).rows[0].total).toBe(5);
  });

  it('does not let a teacher\'s action that overlaps a paper correction undo the re-marking', async () => {
    const current: Paper = (await http.get(`/api/v1/exams/${examId}`).set(as(tokenA))).body.paper;
    const answers = `/api/v1/sheets/${sheetId}/answers`;
    let detail = (await http.put(`${answers}/q2`).set(as(tokenA)).send({ approved: true }).expect(200)).body;
    expect(detail.sheet.answers.q2).toMatchObject({ chosen: 3, auto: 1, approved: true });
    // the correction is saved after the action has read the sheet and before it writes it back
    const sheets = app.get(SheetsService) as any;
    const load = sheets.load.bind(sheets);
    const spy = vi.spyOn(sheets, 'load').mockImplementationOnce(async (...args: unknown[]) => {
      const read = await load(...args);
      const corrected = structuredClone(current);
      corrected.questions.find((q) => q.id === 'q2')!.correct = [1]; // (D) is wrong after all
      await http.put(`/api/v1/exams/${examId}/paper`).set(as(tokenA)).send({ paper: corrected, checked: {} }).expect(200);
      return read;
    });
    detail = (await http.put(`${answers}/q1`).set(as(tokenA)).send({ final: 0.5 }).expect(200)).body;
    spy.mockRestore();
    const stored = (await http.get(`/api/v1/sheets/${sheetId}`).set(as(tokenA)).expect(200)).body;
    for (const seen of [detail, stored]) {
      expect(seen.sheet.answers.q1.final).toBe(0.5); // the teacher's action is not lost
      expect(seen.sheet.answers.q2).toMatchObject({ chosen: 3, auto: 0, approved: false }); // and the re-marking stands
    }
  });

  it('protects a paper that has student sheets, and deletes a subject with its sheets', async () => {
    await http.post(`/api/v1/exams/${examId}/paper/reset`).set(as(tokenA)).expect(409);
    await http.delete(`/api/v1/sheets/${sheetId}`).set(as(tokenB)).expect(404);
    await http.delete(`/api/v1/exams/${examId}`).set(as(tokenB)).expect(404);
    await http.delete(`/api/v1/exams/${examId}`).set(as(tokenA)).expect(200);
    await http.get(`/api/v1/exams/${examId}`).set(as(tokenA)).expect(404);
    await http.get(`/api/v1/sheets/${sheetId}`).set(as(tokenA)).expect(404);
  });
});
