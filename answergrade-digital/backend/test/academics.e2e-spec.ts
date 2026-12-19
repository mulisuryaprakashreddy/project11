// The academic structure through the real HTTP API and the real database:
// a teacher builds University -> College -> Department -> Programme -> Class -> Section by typing names only,
// then creates an exam on the new section. Changing and deleting stay with the admin.
//
//   pnpm test:e2e      (uses the database in .env.test, never the app's; everything it creates is deleted again)
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { ExtractionService } from '../src/modules/extraction/extraction.service.js';

// NestLens reads this when app.module is loaded, so it is set first and AppModule is imported inside beforeAll
process.env.NESTLENS_ENABLED = 'false';
// the tests' own database and settings first (.env.test), then the rest from .env
if (!process.env.DATABASE_URL && existsSync('.env.test')) process.loadEnvFile('.env.test');
if (existsSync('.env')) process.loadEnvFile('.env');
// nothing is uploaded here, but the app must never look into the server's ./uploads
const uploads = mkdtempSync(join(tmpdir(), 'answergrade-e2e-'));
process.env.UPLOAD_DIR = uploads;

const stamp = Date.now();
const teacher = { email: `acad-t-${stamp}@test.local`, password: 'Acad-test-123', name: 'Acad Teacher' };
const admin = { email: `acad-a-${stamp}@test.local`, password: 'Acad-test-123', name: 'Acad Admin' };
const second = { email: `acad-t2-${stamp}@test.local`, password: 'Acad-test-123', name: 'Acad Teacher Two' };
const CODE = /^[A-Z0-9]{2,30}$/;
type Unit = { id: string; kind: string; code: string; name: string; parentId: string | null; academicYearId: string | null; semesterNumber: number | null; active: boolean };

describe('academic structure (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let http: ReturnType<typeof request>;
  let teacherToken = '';
  let adminToken = '';
  let secondToken = ''; // a second teacher
  let yearsBefore: string[] = [];
  const made: Unit[] = []; // every unit created here, in order, so they can be deleted children first
  const exams: string[] = [];
  const as = (token: string) => ({ Authorization: 'Bearer ' + token });
  const post = (token: string, body: object) => http.post('/api/v1/academics/units').set(as(token)).send(body);
  const add = async (token: string, body: object) => {
    const res = await post(token, body).expect(201);
    made.push(res.body);
    return res.body as Unit;
  };
  const unit = (kind: string, name: string) => made.find((u) => u.kind === kind && u.name === name)!;

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ExtractionService)
      .useValue({ waiting: 0, enqueue: () => {}, run: async () => ({}), models: async () => [], readerFor: async () => 'none' })
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
    prisma = app.get(PrismaService);
    http = request(app.getHttpServer());
    const auth = app.get(AuthService);
    teacherToken = (await auth.register({ ...teacher, role: 'TEACHER' })).accessToken;
    adminToken = (await auth.register({ ...admin, role: 'ADMIN' })).accessToken;
    secondToken = (await auth.register({ ...second, role: 'TEACHER' })).accessToken;
    yearsBefore = (await prisma.academicYear.findMany({ select: { id: true } })).map((y) => y.id);
  });

  afterAll(async () => {
    await prisma.exam.deleteMany({ where: { id: { in: exams } } });
    await prisma.subject.deleteMany({ where: { name: { startsWith: 'Acad ', endsWith: String(stamp) } } });
    for (const u of [...made].reverse()) await prisma.academicUnit.delete({ where: { id: u.id } }).catch(() => {});
    // A year the server made for a class of this test (only when the database had no active year). Only a
    // year one of this test's own classes was given: a year somebody else adds meanwhile is not ours to delete.
    const mine = made.map((u) => u.academicYearId).filter((id): id is string => !!id && !yearsBefore.includes(id));
    await prisma.academicYear.deleteMany({ where: { id: { in: mine }, units: { none: {} } } });
    await prisma.user.deleteMany({ where: { email: { in: [teacher.email, admin.email, second.email] } } });
    await app.close();
    rmSync(uploads, { recursive: true, force: true });
  });

  it('needs a sign-in', async () => {
    await http.get('/api/v1/academics/units').expect(401);
    await http.post('/api/v1/academics/units').send({ kind: 'UNIVERSITY', name: 'No Token University' }).expect(401);
  });

  it('lets a teacher build the whole chain with names only', async () => {
    const university = await add(teacherToken, { kind: 'UNIVERSITY', name: `Acad University ${stamp}` });
    expect(university).toMatchObject({ kind: 'UNIVERSITY', parentId: null, active: true, code: `ACADUNIVERSITY${stamp}` });
    const college = await add(teacherToken, { kind: 'COLLEGE', name: 'Acad College', parentId: university.id });
    const dept = await add(teacherToken, { kind: 'DEPARTMENT', name: 'Science', parentId: college.id });
    const prog = await add(teacherToken, { kind: 'PROGRAMME', name: 'Senior Secondary', parentId: dept.id });
    const cls = await add(teacherToken, { kind: 'CLASS', name: 'Class 12', parentId: prog.id });
    const sec = await add(teacherToken, { kind: 'SECTION', name: '  Section A  ', parentId: cls.id });
    expect(sec.name).toBe('Section A');
    expect([college.parentId, dept.parentId, prog.parentId, cls.parentId, sec.parentId]).toEqual([university.id, college.id, dept.id, prog.id, cls.id]);
    // a campus goes under a university too, and a college may still stand on its own
    await add(teacherToken, { kind: 'CAMPUS', name: 'North Campus', parentId: university.id });
    await add(teacherToken, { kind: 'COLLEGE', name: `Acad Lone College ${stamp}` });

    const list = await http.get('/api/v1/academics/units').set(as(teacherToken)).expect(200);
    const ids = list.body.map((u: Unit) => u.id);
    for (const u of made) expect(ids).toContain(u.id);
  });

  it('builds a unique code from the name', async () => {
    for (const u of made) expect(u.code).toMatch(CODE);
    // the same names again under another class: allowed, and each gets a code of its own
    const prog = unit('PROGRAMME', 'Senior Secondary');
    const other = await add(teacherToken, { kind: 'CLASS', name: 'Class 11', parentId: prog.id });
    const first = unit('SECTION', 'Section A');
    const second = await add(teacherToken, { kind: 'SECTION', name: 'Section A', parentId: other.id });
    const third = await add(teacherToken, { kind: 'SECTION', name: 'Section A!', parentId: other.id });
    expect(new Set([first.code, second.code, third.code]).size).toBe(3);
    for (const u of [second, third]) expect(u.code).toMatch(/^SECTIONA\d*$/);

    // two requests at the same moment still get two codes
    const [x, y] = await Promise.all([
      post(teacherToken, { kind: 'SECTION', name: 'Section-B', parentId: other.id }),
      post(teacherToken, { kind: 'SECTION', name: 'Section B', parentId: other.id }),
    ]);
    expect([x.status, y.status]).toEqual([201, 201]);
    made.push(x.body, y.body);
    expect(x.body.code).not.toBe(y.body.code);

    // a long name is cut to 30 characters, a name with no Latin letters or digits falls back to the kind
    const long = await add(teacherToken, { kind: 'SECTION', name: `Section ${stamp} ` + 'x'.repeat(120), parentId: other.id });
    expect(long.code).toMatch(CODE);
    expect(long.code.length).toBeLessThanOrEqual(30);
    const hindi = await add(teacherToken, { kind: 'SECTION', name: 'अनुभाग क', parentId: other.id });
    expect(hindi.code).toMatch(/^SECTION\d*$/);
    expect(new Set(made.map((u) => u.code)).size).toBe(made.length);
  });

  it('still takes a code that is typed in', async () => {
    const cls = unit('CLASS', 'Class 11');
    const typed = await add(adminToken, { kind: 'SECTION', name: 'Section C', code: `acad-${stamp}`, parentId: cls.id });
    expect(typed.code).toBe(`ACAD-${stamp}`);
    await post(adminToken, { kind: 'SECTION', name: 'Section D', code: `ACAD-${stamp}`, parentId: cls.id }).expect(409);
    await post(adminToken, { kind: 'SECTION', name: 'Section D', code: 'not a code!', parentId: cls.id }).expect(400);
  });

  it('gives a class an active academic year and semester 1', async () => {
    const cls = unit('CLASS', 'Class 12');
    expect(cls.semesterNumber).toBe(1);
    const year = await prisma.academicYear.findUnique({ where: { id: cls.academicYearId ?? '' } });
    expect(year?.active).toBe(true);
    expect(unit('SECTION', 'Section A')).toMatchObject({ academicYearId: null, semesterNumber: null });

    // a year and a semester that are sent are used as they are
    const prog = unit('PROGRAMME', 'Senior Secondary');
    const chosen = await add(teacherToken, { kind: 'CLASS', name: 'Class 10', parentId: prog.id, academicYearId: year!.id, semesterNumber: 2 });
    expect(chosen).toMatchObject({ academicYearId: year!.id, semesterNumber: 2 });
    await post(teacherToken, { kind: 'CLASS', name: 'Class 9', parentId: prog.id, academicYearId: 'missing' }).expect(400);
    await post(teacherToken, { kind: 'SECTION', name: 'Section Z', parentId: cls.id, semesterNumber: 1 }).expect(400);
  });

  it('refuses a second unit with the same name in the same place', async () => {
    const cls = unit('CLASS', 'Class 12');
    const res = await post(teacherToken, { kind: 'SECTION', name: 'section a', parentId: cls.id }).expect(409);
    expect(res.body.message).toBe('Section "section a" already exists here.');
    const prog = unit('PROGRAMME', 'Senior Secondary');
    const again = await post(teacherToken, { kind: 'CLASS', name: ' CLASS 12 ', parentId: prog.id }).expect(409);
    expect(again.body.message).toBe('Class "CLASS 12" already exists here.');
    const root = await post(teacherToken, { kind: 'UNIVERSITY', name: `acad university ${stamp}` }).expect(409);
    expect(root.body.message).toBe(`University "acad university ${stamp}" already exists here.`);

    // the same name sent twice at the same moment: one is created, the other refused
    const both = await Promise.all([1, 2].map(() => post(teacherToken, { kind: 'SECTION', name: 'Section E', parentId: cls.id })));
    for (const r of both) if (r.status === 201) made.push(r.body);
    expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  });

  it('refuses a parent of the wrong kind', async () => {
    const university = unit('UNIVERSITY', `Acad University ${stamp}`);
    const college = unit('COLLEGE', 'Acad College');
    const dept = unit('DEPARTMENT', 'Science');
    const prog = unit('PROGRAMME', 'Senior Secondary');
    const wrong = [
      { kind: 'UNIVERSITY', name: 'Inner University', parentId: university.id },
      { kind: 'COLLEGE', name: 'Inner College', parentId: college.id },
      { kind: 'CAMPUS', name: 'Inner Campus', parentId: dept.id },
      { kind: 'DEPARTMENT', name: 'Loose Department' },
      { kind: 'DEPARTMENT', name: 'High Department', parentId: university.id },
      { kind: 'PROGRAMME', name: 'High Programme', parentId: college.id },
      { kind: 'CLASS', name: 'High Class', parentId: dept.id },
      { kind: 'SECTION', name: 'High Section', parentId: prog.id },
      { kind: 'SECTION', name: 'Lost Section', parentId: 'missing' },
    ];
    for (const body of wrong) {
      const res = await post(teacherToken, body);
      if (res.status === 201) made.push(res.body);
      expect([body.name, res.status]).toEqual([body.name, 400]);
    }
  });

  it('keeps the checks on what is sent', async () => {
    const cls = unit('CLASS', 'Class 12');
    for (const body of [
      { kind: 'SECTION', name: '', parentId: cls.id },
      { kind: 'SECTION', name: '     ', parentId: cls.id },
      { kind: 'SECTION', name: 'x'.repeat(161), parentId: cls.id },
      { kind: 'SECTION', parentId: cls.id },
      { kind: 'SCHOOL', name: 'Section F', parentId: cls.id },
      { kind: 'SECTION', name: 'Section F', parentId: cls.id, active: false },
    ]) {
      const res = await post(teacherToken, body);
      if (res.status === 201) made.push(res.body);
      expect([body, res.status]).toEqual([body, 400]);
    }
  });

  it('takes a name of one character, as sections and classes often have', async () => {
    const prog = unit('PROGRAMME', 'Senior Secondary');
    const nine = await add(teacherToken, { kind: 'CLASS', name: '9', parentId: prog.id });
    expect(nine).toMatchObject({ name: '9', semesterNumber: 1 });
    expect(nine.code).toMatch(/^CLASS9\d*$/);
    const a = await add(teacherToken, { kind: 'SECTION', name: '  A ', parentId: nine.id });
    const b = await add(teacherToken, { kind: 'SECTION', name: 'B', parentId: nine.id });
    expect([a.name, b.name]).toEqual(['A', 'B']);
    expect(a.code).toMatch(/^SECTIONA\d*$/);
    expect(b.code).toMatch(/^SECTIONB\d*$/);
    const again = await post(teacherToken, { kind: 'SECTION', name: 'a', parentId: nine.id }).expect(409);
    expect(again.body.message).toBe('Section "a" already exists here.');
  });

  it('refuses a rename to a name that is taken in the same place', async () => {
    const nine = unit('CLASS', '9');
    const b = unit('SECTION', 'B');
    for (const path of ['academics/units', 'management/academic-units']) {
      const res = await http.patch(`/api/v1/${path}/${b.id}`).set(as(adminToken)).send({ name: ' a ' }).expect(409);
      expect(res.body.message).toBe('Section "a" already exists here.');
    }
    // its own name in other capitals is not a clash, and a one-character name is allowed here too
    await http.patch(`/api/v1/academics/units/${b.id}`).set(as(adminToken)).send({ name: 'b' }).expect(200);
    await http.patch(`/api/v1/management/academic-units/${b.id}`).set(as(adminToken)).send({ name: 'B' }).expect(200);
    await http.patch(`/api/v1/academics/units/${b.id}`).set(as(adminToken)).send({ name: '   ' }).expect(400);
    expect((await prisma.academicUnit.findUnique({ where: { id: b.id } }))?.name).toBe('B');
    expect(nine.name).toBe('9');
  });

  it('leaves changing and deleting to the admin', async () => {
    const cls = unit('CLASS', 'Class 12');
    const sec = unit('SECTION', 'Section E');
    await http.patch(`/api/v1/academics/units/${sec.id}`).set(as(teacherToken)).send({ name: 'Section X' }).expect(403);
    await http.delete(`/api/v1/management/academic-units/${sec.id}`).set(as(teacherToken)).expect(403);
    await http.patch(`/api/v1/management/academic-units/${sec.id}`).set(as(teacherToken)).send({ name: 'Section X' }).expect(403);
    await http.post('/api/v1/academics/years').set(as(teacherToken)).send({ name: `Acad ${stamp}`, startsOn: '2030-06-01', endsOn: '2031-05-31' }).expect(403);
    await http.post(`/api/v1/academics/units/${cls.id}/subjects`).set(as(teacherToken)).send({ subjectId: 'missing' }).expect(403);
    expect((await prisma.academicUnit.findUnique({ where: { id: sec.id } }))?.name).toBe('Section E');

    const renamed = await http.patch(`/api/v1/academics/units/${sec.id}`).set(as(adminToken)).send({ name: 'Section F' }).expect(200);
    expect(renamed.body).toMatchObject({ id: sec.id, name: 'Section F' });
    await http.delete(`/api/v1/management/academic-units/${sec.id}`).set(as(adminToken)).expect(200);
    expect(await prisma.academicUnit.findUnique({ where: { id: sec.id } })).toBeNull();
  });

  it('creates an exam on the new section', async () => {
    const sec = unit('SECTION', 'Section A');
    const res = await http.post('/api/v1/exams').set(as(teacherToken))
      .send({ sectionIds: [sec.id], subjectName: 'Acad Physics ' + stamp, examName: 'Unit test 1', totalMarks: 50 }).expect(201);
    exams.push(res.body.id);
    expect(res.body).toMatchObject({
      status: 'none', total: 50,
      path: [`Acad University ${stamp}`, 'Acad College', 'Science', 'Senior Secondary', 'Class 12', 'Section A'],
    });
  });

  it('shows the teacher the subject name and code that were typed', async () => {
    const sec = unit('SECTION', 'Section A');
    const create = (token: string, subjectName: string, subjectCode?: string) =>
      http.post('/api/v1/exams').set(as(token)).send({ sectionIds: [sec.id], subjectName, subjectCode, totalMarks: 20 });
    const first = await create(teacherToken, 'Acad Chemistry ' + stamp, 'AC-' + stamp).expect(201);
    exams.push(first.body.id);
    expect(first.body).toMatchObject({ name: 'Acad Chemistry ' + stamp, code: 'AC-' + stamp });
    // the same subject again, also for another teacher: one catalogue entry
    const again = await create(secondToken, 'acad chemistry ' + stamp, 'AC-' + stamp).expect(201);
    exams.push(again.body.id);
    expect(again.body).toMatchObject({ name: 'Acad Chemistry ' + stamp, code: 'AC-' + stamp });
    // the code under another name is refused, not shown under the first name
    const clash = await create(secondToken, 'Acad Biology ' + stamp, 'AC-' + stamp).expect(409);
    expect(clash.body.message).toBe(`The subject code AC-${stamp} is already used for "Acad Chemistry ${stamp}". Use that name, or give this subject another code.`);
    // the same name under another code is another entry with that code
    const other = await create(secondToken, 'Acad Chemistry ' + stamp, 'AC2-' + stamp).expect(201);
    exams.push(other.body.id);
    expect(other.body).toMatchObject({ name: 'Acad Chemistry ' + stamp, code: 'AC2-' + stamp });
    const plain = await create(secondToken, 'Acad Chemistry ' + stamp).expect(201);
    exams.push(plain.body.id);
    expect(plain.body).toMatchObject({ name: 'Acad Chemistry ' + stamp, code: '' });
  });

  it('frees the code of a deleted subject for a new one', async () => {
    const sec = unit('SECTION', 'Section A');
    const create = (subjectName: string) =>
      http.post('/api/v1/exams').set(as(teacherToken)).send({ sectionIds: [sec.id], subjectName, subjectCode: 'DEL-' + stamp, totalMarks: 20 });
    const gone = await create('Acad English ' + stamp).expect(201);
    await http.delete(`/api/v1/exams/${gone.body.id}`).set(as(teacherToken)).expect(200);
    const next = await create('Acad Sociology ' + stamp).expect(201);
    exams.push(next.body.id);
    expect(next.body).toMatchObject({ name: 'Acad Sociology ' + stamp, code: 'DEL-' + stamp });
  });

  it('keeps the subjects of another teacher out of a teacher\'s catalogue', async () => {
    const mine = await http.get('/api/v1/subjects').set(as(secondToken)).expect(200);
    const names = mine.body.map((s: { name: string }) => s.name);
    expect(names).toContain('Acad Chemistry ' + stamp);
    // "Acad Physics" has only an exam of the first teacher
    expect(names).not.toContain('Acad Physics ' + stamp);
    const all = await http.get('/api/v1/subjects').set(as(adminToken)).expect(200);
    expect(all.body.map((s: { name: string }) => s.name)).toEqual(expect.arrayContaining(['Acad Physics ' + stamp, 'Acad Chemistry ' + stamp]));
    // once an admin connects it to a class it belongs to the curriculum and everybody sees it
    const physics = all.body.find((s: { name: string }) => s.name === 'Acad Physics ' + stamp);
    const cls = unit('CLASS', 'Class 12');
    await http.post(`/api/v1/academics/units/${cls.id}/subjects`).set(as(adminToken)).send({ subjectId: physics.id }).expect(201);
    const now = await http.get('/api/v1/subjects').set(as(secondToken)).expect(200);
    expect(now.body.map((s: { name: string }) => s.name)).toContain('Acad Physics ' + stamp);
    await prisma.academicSubject.deleteMany({ where: { subjectId: physics.id } });
  });
});
