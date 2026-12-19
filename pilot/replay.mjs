// Files a stored reading again with the current rules and prints where each line went.
//   node replay.mjs <exam id> <reading.json>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const { mapSheet } = await import(pathToFileURL(resolve(import.meta.dirname, '../backend/dist/modules/extraction/sheet/map-sheet.js')).href);
const API = 'http://localhost:3020/api/v1';
const [examId, file] = process.argv.slice(2);
const login = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'teacher@school.test', password: 'ChangeMe123!' }) })).json();
const exam = await (await fetch(API + '/exams/' + examId, { headers: { Authorization: 'Bearer ' + login.accessToken } })).json();
const sheet = mapSheet(exam.paper, JSON.parse(readFileSync(file, 'utf8')));
for (const q of exam.paper.questions) {
  const a = sheet.answers[q.id];
  console.log(`Q${q.number.padEnd(3)} ${a ? a.blocks.map((b) => (b.text ?? `[${b.type}]`).slice(0, 25)).join(' / ') : '— nothing found'}`);
}
for (const u of sheet.unassigned) console.log(`unplaced p${u.page}: ${u.blocks.map((b) => b.text.slice(0, 30)).join(' / ')}`);
