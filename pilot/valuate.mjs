// Confirms a read sheet (the objective answers are marked by the machine), approves what needs nothing from the
// teacher, and prints the question-wise valuation next to the marks the pilot script was written to score.
//   node valuate.mjs <sheet id> <english|hindi|telugu>
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const API = process.env.API ?? 'http://localhost:3020/api/v1';
const [sheetId, lang] = process.argv.slice(2);
let token = '';
async function call(path, method = 'GET', body) {
  const res = await fetch(API + path, { method, headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data?.message)}`);
  return data;
}
// the marks each answer of the pilot script should get, from make_papers.py
const python = resolve(import.meta.dirname, '..', 'backend', '.venv', 'Scripts', 'python.exe');
const expected = JSON.parse(execFileSync(python, ['-c', `import json,sys; sys.path.insert(0, r'${import.meta.dirname}'); import make_papers as m; p={'english':m.EN,'hindi':m.HI,'telugu':m.TE}['${lang}']; print(json.dumps({str(q[0]): q[7] for q in p['questions']}))`], { env: { ...process.env, PYTHONUTF8: '1' } }).toString());

token = (await call('/auth/login', 'POST', { email: process.env.EMAIL ?? 'teacher@school.test', password: process.env.PASSWORD ?? 'ChangeMe123!' })).accessToken;
let detail = await call(`/sheets/${sheetId}`);
if (detail.status === 'check') detail = await call(`/sheets/${sheetId}/confirm`, 'POST');
// the written answers are marked by meaning in the background: wait for it
const t0 = Date.now();
while ((detail = await call(`/sheets/${sheetId}`)).judging) {
  process.stdout.write(`${detail.judging}            `);
  await new Promise((r) => setTimeout(r, 5000));
}
console.log(`
marked by meaning in ${Math.round((Date.now() - t0) / 1000)} s`);
await call(`/sheets/${sheetId}/approve-ready`, 'POST');
detail = await call(`/sheets/${sheetId}`);
const exam = await call(`/exams/${detail.examId}`);
let machine = 0, expectedTotal = 0;
const waiting = [];
console.log('Q    max  machine  expected  how');
for (const q of exam.paper.questions) {
  const a = detail.sheet.answers[q.id];
  const exp = expected[q.number];
  expectedTotal += exp;
  let got = null, how;
  if (!a?.blocks.length) { got = 0; how = 'not attempted'; }
  else if (a.final != null) { got = a.final; how = 'typed by teacher'; }
  else if (q.type !== 'written') { got = a.auto; how = a.auto == null ? 'teacher decides' : `machine (${q.type})`; }
  else {
    const points = (a.alt && q.or ? q.or : q).points;
    const decided = points.every((_, i) => a.ticks[i] != null);
    const earned = (t, m) => (t === true ? m : typeof t === 'number' ? Math.min(m, t) : 0);
    got = decided ? Math.min(q.marks, points.reduce((t, p, i) => t + earned(a.ticks[i], p.marks), 0)) : null;
    how = decided ? (points.some((p) => p.by === 'ai') ? `machine (by meaning${a.alt ? ', OR' : ''})` : 'machine (exact answer)') : 'waits for teacher tick';
    if (a.evidence?.some(Boolean)) how += '  evidence: ' + a.evidence.map((e) => e ?? '—').join(' | ').slice(0, 110);
  }
  if (got == null) waiting.push(q.number); else machine += got;
  const flag = got == null ? '' : got === exp ? '' : '  <-- differs';
  console.log(`${q.number.padEnd(4)} ${String(q.marks).padEnd(4)} ${String(got ?? '-').padEnd(8)} ${String(exp).padEnd(9)} ${how}${flag}`);
}
console.log(`\nmachine-marked so far: ${machine}; waiting for the teacher: Q${waiting.join(', Q')}; expected total ${expectedTotal}/40`);
