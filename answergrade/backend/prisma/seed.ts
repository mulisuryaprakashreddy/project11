// First-time setup data: one admin, one teacher and a small academic structure to create exams in.
// Safe to run again: existing rows are kept.   pnpm seed
// Change the passwords after the first sign-in, or set SEED_PASSWORD before running.
import { PrismaClient, type AcademicKind } from '@prisma/client';
import { randomBytes, scrypt as nodeScrypt } from 'node:crypto';
import { promisify } from 'node:util';

if (!process.env.DATABASE_URL) process.loadEnvFile('.env');
const prisma = new PrismaClient();
const scrypt = promisify(nodeScrypt);
const password = process.env.SEED_PASSWORD ?? 'ChangeMe123!';

async function hash(plain: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${((await scrypt(plain, salt, 64)) as Buffer).toString('hex')}`;
}

async function user(email: string, name: string, role: 'ADMIN' | 'TEACHER') {
  const found = await prisma.user.findUnique({ where: { email } });
  if (found) return found;
  return prisma.user.create({
    data: { email, role, passwordHash: await hash(password), ...(role === 'ADMIN' ? { admin: { create: { name } } } : { teacher: { create: { name } } }) },
  });
}

async function unit(kind: AcademicKind, code: string, name: string, parentId?: string, extra: object = {}) {
  return prisma.academicUnit.upsert({ where: { code }, update: {}, create: { kind, code, name, parentId, ...extra } });
}

async function main() {
  await user('admin@school.test', 'School Admin', 'ADMIN');
  await user('teacher@school.test', 'S. Sharma', 'TEACHER');

  const year = await prisma.academicYear.upsert({
    where: { name: '2026-27' },
    update: {},
    create: { name: '2026-27', startsOn: new Date('2026-06-01'), endsOn: new Date('2027-05-31') },
  });
  const university = await unit('UNIVERSITY', 'DEMOUNI', 'Demo University');
  const college = await unit('COLLEGE', 'DEMO', 'Demo College', university.id);
  // A database seeded before universities existed has the college at the top: put it under the university.
  // A college that someone already placed elsewhere is left where it is.
  if (!college.parentId) await prisma.academicUnit.update({ where: { id: college.id }, data: { parentId: university.id } });
  const science = await unit('DEPARTMENT', 'SCI', 'Science', college.id);
  const programme = await unit('PROGRAMME', 'SS', 'Senior Secondary', science.id);
  for (const grade of ['10', '12']) {
    const cls = await unit('CLASS', 'C' + grade, 'Class ' + grade, programme.id, { academicYearId: year.id, semesterNumber: 1 });
    for (const s of ['A', 'B']) await unit('SECTION', `C${grade}${s}`, 'Section ' + s, cls.id);
  }
  console.log(`Seeded. Sign in as admin@school.test or teacher@school.test with the password "${password}".`);
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
