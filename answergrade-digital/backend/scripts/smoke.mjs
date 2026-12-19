// End-to-end check against a running backend: sign in, create an exam, upload a question paper and key,
// wait for the conversion, confirm the paper, add a student sheet, wait for the reading, confirm it and mark.
//
//   node scripts/smoke.mjs <question paper> <answer key> [student sheet ...]
//
// Environment: API (default http://localhost:3020/api/v1), EMAIL, PASSWORD.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const API = process.env.API ?? 'http://localhost:3020/api/v1';
const [qp, key, ...sheets] = process.argv.slice(2);
if (!qp || !key) throw new Error('Usage: node scripts/smoke.mjs <question paper> <answer key> [student sheet ...]');
let token = '';

async function call(path, method = 'GET', body) {
  const form = body instanceof FormData;
  const res = await fetch(API + path, {
    method,
    headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && !form && { 'Content-Type': 'application/json' }) },
    body: body ? (form ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data.message)}`);
  return data;
}
const file = (path) => new File([readFileSync(path)], basename(path));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (label, value = '') => console.log(`✓ ${label}${value !== '' ? ': ' + value : ''}`);

token = (await call('/auth/login', 'POST', { email: process.env.EMAIL ?? 'teacher@school.test', password: process.env.PASSWORD ?? 'ChangeMe123!' })).accessToken;
step('signed in');

const units = await call('/academics/units');
const sections = units.filter((u) => u.kind === 'SECTION').slice(0, 1);
if (!sections.length) throw new Error('No sections exist. Run: pnpm seed');
let exam = await call('/exams', 'POST', { sectionIds: sections.map((s) => s.id), subjectName: 'Smoke test ' + Date.now(), examName: 'Smoke run', totalMarks: 100 });
step('exam created', exam.path.join(' › '));

const papers = new FormData();
papers.set('questionPaper', file(qp));
papers.set('answerKey', file(key));
const started = Date.now();
exam = await call(`/exams/${exam.id}/papers`, 'POST', papers);
while (exam.status === 'processing') { await sleep(700); exam = await call(`/exams/${exam.id}`); }
if (exam.status !== 'review') throw new Error('Paper conversion failed: ' + exam.job.error);
const paper = exam.paper;
const types = paper.questions.reduce((t, q) => ({ ...t, [q.type]: (t[q.type] ?? 0) + 1 }), {});
step('papers converted', `${((Date.now() - started) / 1000).toFixed(1)} s · ${paper.questions.length} questions ${JSON.stringify(types)} · ${paper.documents.qp.method}/${paper.documents.key.method} · language ${paper.language}`);
if (paper.warnings?.length) console.log('  warnings:', paper.warnings);

const png = await fetch(`${API}/exams/${exam.id}/pages/qp/1`, { headers: { Authorization: 'Bearer ' + token } });
step('page image', `${png.status} ${png.headers.get('content-type')} ${(await png.arrayBuffer()).byteLength} bytes`);

const saved = await call(`/exams/${exam.id}/paper`, 'PUT', { paper, checked: Object.fromEntries(paper.questions.map((q) => [q.id, true])) });
step('paper saved', `${saved.issues.length} issue(s)` + (saved.issues.length ? ' ' + JSON.stringify(saved.issues.slice(0, 3)) : ''));
exam = await call(`/exams/${exam.id}/paper/confirm`, 'POST');
step('paper confirmed', exam.status);

for (const [i, path] of sheets.entries()) {
  const form = new FormData();
  form.set('studentName', 'Student ' + (i + 1));
  form.set('rollNumber', String(i + 1).padStart(2, '0'));
  form.append('files', file(path));
  const t0 = Date.now();
  let row = await call(`/exams/${exam.id}/students`, 'POST', form);
  while (row.status === 'reading') { await sleep(1500); row = (await call(`/exams/${exam.id}/students`)).find((r) => r.id === row.id); }
  if (row.status !== 'check') { console.log(`✗ sheet ${basename(path)} failed: ${row.error}`); continue; }
  let detail = await call(`/sheets/${row.id}`);
  const answered = Object.values(detail.sheet.answers).filter((a) => a.blocks.length).length;
  step(`sheet read (${basename(path)})`, `${((Date.now() - t0) / 1000).toFixed(1)} s · ${row.pages} page(s) · reader ${detail.sheet.reader} · ${answered} answers · ${detail.sheet.unassigned.length} unassigned`);
  while (detail.sheet.unassigned.length) detail = await call(`/sheets/${row.id}/assign`, 'POST', { index: 0, questionId: null });
  detail = await call(`/sheets/${row.id}/confirm`, 'POST');
  const ready = await call(`/sheets/${row.id}/approve-ready`, 'POST');
  row = (await call(`/exams/${exam.id}/students`)).find((r) => r.id === row.id);
  step('sheet evaluated', `${row.score} / ${row.total} · ${row.waiting} marks waiting for the teacher · ${ready.approved} approved automatically, ${ready.left} left`);
}
const results = await call(`/exams/${exam.id}/results`);
step('results', `${results.rows.length} row(s), total ${results.total}, pending ${results.pending}`);
console.log('exam id:', exam.id);
