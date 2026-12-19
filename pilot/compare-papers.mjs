// Uploads a pilot paper twice, as the Word files and as the scanned copies, and compares what the app found:
// questions, their types and marks, the correct options and the value points.
//   node compare-papers.mjs <english|hindi|telugu>
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const API = process.env.API ?? 'http://localhost:3020/api/v1';
const lang = process.argv[2];
let token = '';
async function call(path, method = 'GET', body) {
  const form = body instanceof FormData;
  const res = await fetch(API + path, { method, headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && !form && { 'Content-Type': 'application/json' }) }, body: body ? (form ? body : JSON.stringify(body)) : undefined });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data?.message)}`);
  return data;
}
const file = (path) => new File([readFileSync(path)], basename(path));
token = (await call('/auth/login', 'POST', { email: 'teacher@school.test', password: 'ChangeMe123!' })).accessToken;
const section = (await call('/academics/units')).find((u) => u.kind === 'SECTION' && u.code === 'C12A');

async function read(kind) {
  const suffix = kind === 'scan' ? '-scanned.pdf' : '.docx';
  let exam = await call('/exams', 'POST', { sectionIds: [section.id], subjectName: `Paper check ${lang} ${kind}`, subjectCode: `CHK-${lang.slice(0, 2)}-${kind}-${Date.now() % 100000}`, totalMarks: 40 });
  const form = new FormData();
  form.set('questionPaper', file(resolve(import.meta.dirname, lang, '1-question-paper' + suffix)));
  form.set('answerKey', file(resolve(import.meta.dirname, lang, '2-answer-key' + suffix)));
  const started = Date.now();
  exam = await call(`/exams/${exam.id}/papers`, 'POST', form);
  while (exam.status === 'processing') { await new Promise((r) => setTimeout(r, 3000)); exam = await call(`/exams/${exam.id}`); }
  const seconds = Math.round((Date.now() - started) / 1000);
  await call(`/exams/${exam.id}`, 'DELETE');
  if (exam.status !== 'review') throw new Error(kind + ' failed: ' + exam.job?.error);
  const text = (blocks) => (blocks ?? []).map((b) => b.text ?? b.latex ?? '').join(' ').replace(/\s+/g, ' ').trim();
  const rows = exam.paper.questions.map((q) => {
    const x = q;
    return {
      n: q.number, type: q.type, marks: q.marks,
      correct: q.type === 'mcq' ? (q.correct ?? []).map((i) => q.options[i]?.label).join('') : q.type === 'truefalse' ? String(q.statements?.[0]?.answer) : '',
      points: (x.points ?? []).map((p) => `${p.marks}:${text(p.content)}`),
      or: q.or ? (q.or.points ?? []).map((p) => `${p.marks}:${text(p.content)}`) : null,
    };
  });
  return { seconds, rows, warnings: exam.paper.warnings ?? [] };
}

import { writeFileSync } from 'node:fs';
const word = await read('word');
const scan = await read('scan');
writeFileSync(resolve(import.meta.dirname, `compare-${lang}.json`), JSON.stringify({ word, scan }, null, 1));
console.log(`${lang}: Word file ${word.rows.length} questions in ${word.seconds} s · scanned copy ${scan.rows.length} questions in ${scan.seconds} s`);
const norm = (s) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
let same = 0;
for (const w of word.rows) {
  const s = scan.rows.find((r) => r.n === w.n);
  const diffs = [];
  if (!s) diffs.push('missing in the scan');
  else {
    for (const k of ['type', 'marks', 'correct']) if (String(w[k]) !== String(s[k])) diffs.push(`${k}: ${w[k]} vs ${s[k]}`);
    if (w.points.length !== s.points.length) diffs.push(`value points: ${w.points.length} vs ${s.points.length}`);
    else w.points.forEach((p, i) => {
      const [wm, ...wt] = p.split(':'); const [sm, ...st] = s.points[i].split(':');
      if (wm !== sm) diffs.push(`point ${i + 1} marks ${wm} vs ${sm}`);
      if (norm(wt.join(':')) !== norm(st.join(':'))) diffs.push(`point ${i + 1} words:
      word: ${wt.join(':')}
      scan: ${st.join(':')}`);
    });
    if (JSON.stringify(w.or?.map((p) => p.split(':')[0])) !== JSON.stringify(s.or?.map((p) => p.split(':')[0]))) diffs.push('OR points differ');
  }
  if (diffs.length) console.log(`  Q${w.n}: ${diffs.join('; ')}`);
  else same++;
}
console.log(`  ${same} of ${word.rows.length} questions match the Word file exactly`);
if (scan.warnings.length) console.log('  warnings on the scan:', scan.warnings.join(' | ').slice(0, 300));
