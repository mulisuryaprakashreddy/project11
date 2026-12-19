// The whole paper pipeline after the worker has read the files:
// lines -> blocks -> question tree + key rows -> joined -> checked -> the fixed structure.
import type { Paper } from '../../../common/structure/types.js';
import { buildBlocks, type Block, type Ingested } from './blocks.js';
import {
  mergeKeyIntoTree,
  structureMarkingScheme,
  structureQuestionPaper,
  type KeyRow,
  type Tree,
} from './structure-rules.js';
import { toPaper } from './to-paper.js';

export type Warning = { level: 'error' | 'warning'; ref: string; message: string };
export type Built = {
  paper: Paper;
  tree: Tree;
  blocks: Block[];
  unmatchedKeyRows: KeyRow[];
  warnings: Warning[];
  sectionTotals: { code: string; marks: number; questions: number }[];
  totalMarks: number;
};

export function buildPaper(docs: { qp: Ingested; key: Ingested }): Built {
  const qBlocks = buildBlocks(docs.qp, 'q');
  const mBlocks = buildBlocks(docs.key, 'm');
  // a DOCX line is a whole paragraph, so there no line carries on the one above it
  const tree = structureQuestionPaper(qBlocks, docs.qp.kind !== 'docx', docs.qp.pages);
  const scheme = structureMarkingScheme(mBlocks, tree.groups.map((g) => g.code));
  const unmatched = mergeKeyIntoTree(tree, scheme);
  const blocks = [...qBlocks, ...mBlocks];
  const checked = check(tree, unmatched, blocks);
  const warnings = [
    ...[...docs.qp.warnings, ...docs.key.warnings].map((message) => ({ level: 'warning' as const, ref: 'file', message })),
    ...checked.warnings,
  ];
  const paper = toPaper(tree, blocks, docs, warnings);
  return { paper, tree, blocks, unmatchedKeyRows: unmatched, warnings, sectionTotals: checked.sectionTotals, totalMarks: checked.total };
}

/** Checks that turn silent structuring mistakes into warnings the teacher sees. */
function check(tree: Tree, unmatched: KeyRow[], blocks: Block[]) {
  const warnings: Warning[] = [];
  const warn = (level: Warning['level'], ref: string, message: string) => warnings.push({ level, ref, message });

  if (!tree.groups.some((g) => g.questions.length))
    warn('error', 'paper', 'No numbered questions were found in the question paper. Check that the right file was uploaded.');
  // What was left out of the paper on purpose is said, so that a wrong guess does not lose content silently.
  // (A picture that repeats on three or more pages, or frames lines of text, is page furniture and is not said.)
  if (tree.numberedBefore)
    warn('warning', 'front', `${tree.numberedBefore} numbered line(s) before question 1 were read as instructions, not as questions. Check the first page.`);
  for (const page of new Set((tree.unplaced ?? []).map((u) => u.page)))
    warn('warning', 'picture', `A picture on page ${page} of the question paper is in no question: it comes before the first question or sits in the page margin. Add it by hand if a question needs it.`);
  for (const g of tree.groups) {
    const nums = g.questions.map((q) => Number(q.number));
    for (let i = 1; i < nums.length; i++) {
      if (nums[i] === nums[i - 1]) warn('error', g.questions[i].id, `Question ${nums[i]} appears twice.`);
      else if (nums[i] !== nums[i - 1] + 1)
        warn('warning', g.questions[i].id, `Numbering jumps from ${nums[i - 1]} to ${nums[i]}; a question may be merged or missing.`);
    }
  }
  const modules = tree.groups.filter((g) => g.choiceOf === 'MODULE');
  if (modules.length >= 2 && new Set(modules.map((g) => g.questions.map((q) => q.number).join(','))).size > 1)
    warn('warning', 'modules', 'The optional modules do not contain the same question numbers.');
  for (const g of tree.groups) for (const q of g.questions) {
    if (!q.text.trim() && !q.parts.length) warn('error', q.id, `Q${q.number}: the question text is empty.`);
    if (q.choiceGroup && !q.parts.some((p) => p.alternative)) warn('warning', q.id, `Q${q.number}: "OR" was seen but no alternative was built.`);
    for (const p of q.parts) if (p.key == null && !q.key?.answerText) warn('warning', q.id, `Q${q.number}(${p.label}): no answer for this part in the key.`);
  }
  const sectionTotals = tree.groups.map((g) => ({ code: g.code, marks: g.questions.reduce((s, q) => s + (q.marks ?? 0), 0), questions: g.questions.length }));
  const isModule = (code: string) => modules.some((m) => m.code === code);
  const total =
    sectionTotals.filter((t) => !isModule(t.code)).reduce((s, t) => s + t.marks, 0) +
    (modules.length ? sectionTotals.find((t) => t.code === modules[0].code)!.marks : 0);
  if (tree.meta.maximumMarks != null && total !== tree.meta.maximumMarks)
    warn('error', 'totals', `The questions add up to ${total} marks, but the paper says ${tree.meta.maximumMarks}.`);
  const count = tree.groups.filter((g) => g.choiceOf !== 'MODULE').reduce((s, g) => s + g.questions.length, 0) + (modules[0]?.questions.length ?? 0);
  if (tree.meta.questionCount != null && count !== tree.meta.questionCount)
    warn('warning', 'totals', `Found ${count} questions, the paper says ${tree.meta.questionCount}.`);
  for (const r of unmatched) {
    const name = `${r.number}${r.partLabel ? '(' + r.partLabel + ')' : ''}`;
    warn('warning', 'key:' + name, `Answer ${name} in the key did not match any question.`);
  }
  const unreadable = blocks.filter((b) => b.unreadable);
  if (unreadable.length) {
    const where = [...new Set(unreadable.map((b) => `${b.doc === 'q' ? 'question paper' : 'answer key'} page ${b.page}`))].join(', ');
    warn('warning', 'unreadable', `${unreadable.length} line(s) use an old non-Unicode font and could not be read (${where}). They were left out.`);
  }
  return { warnings, sectionTotals, total };
}
