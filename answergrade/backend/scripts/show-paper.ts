// Prints the paper built from a worker result, one line per question. For checking extraction by eye.
//   pnpm exec tsx scripts/show-paper.ts test/fixtures/nios-331.json [question numbers to print in full]
import { readFileSync } from 'node:fs';
import { paperIssues, totalOf } from '../src/common/structure/marks.js';
import type { Block, QuestionBody } from '../src/common/structure/types.js';
import { buildPaper } from '../src/modules/extraction/paper/build-paper.js';

const [file, ...full] = process.argv.slice(2);
const built = buildPaper(JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')));
const { paper } = built;
const flat = (blocks: Block[] = []) =>
  blocks.map((b) => (b.type === 'text' ? b.text : b.type === 'formula' ? b.latex : b.type === 'table' ? `[table ${b.rows.length}x${b.rows[0]?.length}]` : '[figure]')).join(' ');
const key = (x: QuestionBody) =>
  x.options ? `correct=${JSON.stringify(x.correct)} of ${x.options.length}`
    : x.statements ? x.statements.map((s) => s.answer).join(',')
      : (x.points ?? []).map((p) => `[${p.marks} ${p.by}] ${flat(p.content).slice(0, 60)}`).join(' | ');

console.log(`${paper.title} (${paper.code}) · ${paper.language} · declared ${paper.totalMarks} · counted ${totalOf(paper)} · ${paper.questions.length} questions`);
console.log('documents', JSON.stringify(paper.documents));
for (const s of paper.sections) console.log(`section ${s.id} "${s.title}" printed=${s.printedTotal} choice=${s.choice ?? '-'}`);
for (const q of paper.questions) {
  const big = full.includes(q.number);
  console.log(`${q.section} Q${q.number} [${q.marks}] ${q.type}${q.or ? '+OR' : ''}${q.shared ? ' ^' + q.shared : ''}${q.best ? ' best' + q.best : ''} p${q.src.map((s) => s.page).join(',')}/k${q.keySrc.map((s) => s.page).join(',')} :: ${flat(q.content).slice(0, big ? 2000 : 70)}`);
  console.log(`      key: ${key(q).slice(0, big ? 2000 : 150)}${q.or ? '  || OR: ' + key(q.or).slice(0, 80) : ''}`);
  if (q.flags) console.log('      flags:', q.flags.join(' · '));
  if (big) console.log(JSON.stringify(q, null, 1));
}
console.log('shared:', paper.shared.map((s) => `${s.id} ${flat(s.content).slice(0, 60)}`));
console.log('warnings:', paper.warnings);
console.log('issues:', paperIssues(paper, paper.totalMarks));
