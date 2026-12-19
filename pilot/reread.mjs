// Reads a sheet again (after a change to the reading or filing rules) and prints where every line went.
//   node reread.mjs <sheet id>
const API = process.env.API ?? 'http://localhost:3020/api/v1';
const sheetId = process.argv[2];
let token = '';
async function call(path, method = 'GET', body) {
  const res = await fetch(API + path, { method, headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data?.message)}`);
  return data;
}
token = (await call('/auth/login', 'POST', { email: process.env.EMAIL ?? 'teacher@school.test', password: process.env.PASSWORD ?? 'ChangeMe123!' })).accessToken;
let detail = await call(`/sheets/${sheetId}`);
const examId = detail.examId;
await fetch(`${API}/sheets/${sheetId}/retry`, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: new FormData() }).then(async (r) => { if (!r.ok) throw new Error('retry ' + r.status + ' ' + (await r.text())); });
const started = Date.now();
let row;
do {
  await new Promise((r) => setTimeout(r, 5000));
  row = (await call(`/exams/${examId}/students`)).find((r) => r.id === sheetId);
} while (row.status === 'reading');
console.log(`sheet ${row.status} after ${Math.round((Date.now() - started) / 1000)} s`);
detail = await call(`/sheets/${sheetId}`);
const exam = await call(`/exams/${examId}`);
for (const q of exam.paper.questions) {
  const a = detail.sheet.answers[q.id];
  console.log(`Q${q.number.padEnd(3)} ${a ? a.blocks.map((b) => b.text ?? `[${b.type}]`).join(' / ') : '— nothing found'}`);
}
for (const u of detail.sheet.unassigned) console.log(`unplaced (page ${u.page}, ${u.hint}): ${u.blocks.map((b) => b.text).join(' / ')}`);
