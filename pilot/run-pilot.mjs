// Puts one pilot paper and one handwritten sheet through the running app, as a teacher would on screen:
// create the subject, upload the question paper and key, confirm, add the student with the scanned sheet.
//
//   node run-pilot.mjs <english|hindi|telugu> <handwritten sheet .pdf> [student name] [roll]
//
// The result is then in the web app under that teacher's subjects. Environment: API, EMAIL, PASSWORD.
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const API = process.env.API ?? 'http://localhost:3020/api/v1';
const [lang, sheetPath, studentName = 'Pilot student', roll = '01'] = process.argv.slice(2);
if (!lang || !sheetPath) throw new Error('Usage: node run-pilot.mjs <english|hindi|telugu> <sheet.pdf> [name] [roll]');
// PAPERS=pdf uploads the PDF question paper and key instead of the Word files
const FORMAT = process.env.PAPERS === 'pdf' ? 'pdf' : 'docx';
const NAMES = { english: 'Sociology (pilot, English)', hindi: 'Sociology (pilot, Hindi)', telugu: 'Sociology (pilot, Telugu)' };
let token = '';

async function call(path, method = 'GET', body) {
  const form = body instanceof FormData;
  const res = await fetch(API + path, {
    method,
    headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && !form && { 'Content-Type': 'application/json' }) },
    body: body ? (form ? body : JSON.stringify(body)) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data?.message)}`);
  return data;
}
const file = (path) => new File([readFileSync(path)], basename(path));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

token = (await call('/auth/login', 'POST', { email: process.env.EMAIL ?? 'teacher@school.test', password: process.env.PASSWORD ?? 'ChangeMe123!' })).accessToken;
const section = (await call('/academics/units')).find((u) => u.kind === 'SECTION' && u.code === 'C12A');
let exam = await call('/exams', 'POST', { sectionIds: [section.id], subjectName: NAMES[lang], subjectCode: `SOC-PILOT-${lang.slice(0, 2).toUpperCase()}`, examName: 'Pilot demo', totalMarks: 40 });
console.log('subject created:', exam.name, '·', exam.path.join(' › '));

const papers = new FormData();
papers.set('questionPaper', file(resolve(import.meta.dirname, lang, '1-question-paper.' + FORMAT)));
papers.set('answerKey', file(resolve(import.meta.dirname, lang, '2-answer-key.' + FORMAT)));
exam = await call(`/exams/${exam.id}/papers`, 'POST', papers);
while (exam.status === 'processing') { await sleep(1000); exam = await call(`/exams/${exam.id}`); }
if (exam.status !== 'review') throw new Error('paper conversion failed: ' + exam.job?.error);
console.log(`papers read: ${exam.paper.questions.length} questions, ${exam.paper.questions.reduce((t, q) => t + q.marks, 0)} marks`);
exam = await call(`/exams/${exam.id}/paper/confirm`, 'POST');

const form = new FormData();
form.set('studentName', studentName);
form.set('rollNumber', roll);
form.append('files', file(sheetPath));
let row = await call(`/exams/${exam.id}/students`, 'POST', form);
const started = Date.now();
while (row.status === 'reading') {
  await sleep(5000);
  row = (await call(`/exams/${exam.id}/students`)).find((r) => r.id === row.id);
  process.stdout.write(`\r${row.stage}            `);
}
console.log(`\nsheet ${row.status} after ${Math.round((Date.now() - started) / 1000)} s`);
if (row.status === 'failed') throw new Error(row.error);
const detail = await call(`/sheets/${row.id}`);
for (const q of exam.paper.questions) {
  const a = detail.sheet.answers[q.id];
  console.log(`Q${q.number.padEnd(3)} ${a ? a.blocks.map((b) => b.text ?? `[${b.type}]`).join(' / ') : '— nothing found'}`);
}
for (const u of detail.sheet.unassigned) console.log(`unplaced (page ${u.page}, ${u.hint}): ${u.blocks.map((b) => b.text).join(' / ')}`);
console.log(`\nexam ${exam.id} · sheet ${row.id}`);
