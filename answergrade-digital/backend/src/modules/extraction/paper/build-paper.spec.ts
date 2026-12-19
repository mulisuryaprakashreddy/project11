// The rule pipeline on a real paper: NIOS Sociology (331), question paper + marking scheme.
// test/fixtures/nios-331.json is what `python ai/worker.py paper` printed for the two PDFs,
// so these tests need neither Python nor the PDFs.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { paperIssues, totalOf } from '../../../common/structure/marks.js';
import { isGarbled } from './blocks.js';
import { buildPaper } from './build-paper.js';
import { splitMarks } from './to-paper.js';

const docs = JSON.parse(readFileSync(resolve('test/fixtures/nios-331.json'), 'utf8'));
const real = buildPaper(docs);
const group = (code: string) => real.tree.groups.find((g) => g.code === code)!;
const q = (code: string, n: number) => group(code).questions.find((x) => x.number === String(n))!;
const pq = (number: string, section?: string) =>
  real.paper.questions.find((x) => x.number === number && (!section || x.section === section))!;

describe('question tree from the real paper', () => {
  it('reads the header, the sections and the question count', () => {
    expect(real.tree.meta.maximumMarks).toBe(100);
    expect(real.tree.meta.questionCount).toBe(49);
    expect(real.tree.groups.map((g) => g.code)).toEqual(['A', 'B', 'M1', 'M2']);
    expect(real.tree.groups.map((g) => g.questions.length)).toEqual([25, 15, 9, 9]);
    expect(group('M1').choiceOf).toBe('MODULE');
  });

  it('adds the marks up to the printed total, section by section', () => {
    expect(real.sectionTotals.map((t) => t.marks)).toEqual([43, 43, 14, 14]);
    expect(real.totalMarks).toBe(100);
    expect(real.warnings.some((w) => w.ref === 'totals')).toBe(false);
  });

  it('splits two-per-line MCQ options and finds the keyed letter', () => {
    const q1 = q('A', 1);
    expect(q1.type).toBe('MCQ');
    expect(q1.options!.map((o) => o.label + ':' + o.text)).toEqual([
      'A:not a specific group', 'B:rules by behaviour', 'C:group known by a name', 'D:symbols',
    ]);
    expect(q1.key!.correctOption).toBe('B');
    for (const n of [1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13]) expect(q('A', n).key?.correctOption, `Q${n}`).toBeTruthy();
    expect(q('A', 9).marks).toBe(1);
  });

  it('gives "1×5=5" to five sub-parts and keys each part', () => {
    const q20 = q('A', 20);
    expect(q20.type).toBe('FILL_BLANK');
    expect(q20.marks).toBe(5);
    expect(q20.parts.map((p) => p.label)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(q20.parts.map((p) => p.key!.answerText)).toEqual(['Prajapatya', 'Ascribed status', 'Daiva', 'Merchant', 'Matriarchal family']);
    expect(q20.parts.every((p) => p.marks === 1)).toBe(true);
    expect(q('A', 23).marks).toBe(4);
    expect(q('A', 23).parts).toHaveLength(4);
  });

  it('keeps four options on every assertion and reason part', () => {
    const q24 = q('A', 24);
    for (const p of q24.parts) expect(p.options, `24(${p.label})`).toHaveLength(4);
    expect(q24.parts.map((p) => p.key!.correctOption)).toEqual(['C', 'A', 'B', 'C']);
  });

  it('treats "(a) ... Or (b)" as one question with an alternative', () => {
    const q27 = q('B', 27);
    expect(q27.choiceGroup).toBe('27');
    expect(q27.marks).toBe(2);
    expect(q27.parts.map((p) => [p.label, p.alternative, p.marks])).toEqual([['a', false, 2], ['b', true, 2]]);
    expect(q27.parts[1].key!.answerText).toMatch(/phratry/i);
    expect(q('B', 38).parts[1].key!.answerText).toMatch(/Karl Marx/);
  });

  it('matches every key row and keeps the two modules apart', () => {
    expect(real.unmatchedKeyRows).toEqual([]);
    expect(q('B', 26).key!.answerText).toMatch(/Likeness and differentiation/);
    expect(q('B', 39).key!.acceptsOtherPoints).toBe(true);
    expect(q('M1', 41).key!.correctOption).toBe('A');
    expect(q('M2', 41).key!.correctOption).toBe('C');
    expect(q('M2', 43).key!.answerText).toBe('Veena playing');
  });

  it('flags lines in an old Hindi font instead of keeping garbage', () => {
    expect(docs.qp.legacyFonts.length).toBeGreaterThan(0);
    expect(real.blocks.filter((b) => b.unreadable).length).toBeGreaterThanOrEqual(2);
    expect(real.warnings.some((w) => w.ref === 'unreadable')).toBe(true);
    const all = real.tree.groups.flatMap((g) => g.questions);
    expect(all.some((x) => isGarbled(x.text))).toBe(false);
  });

  it('removes page furniture and reports no errors', () => {
    expect(real.blocks.some((b) => /P\.T\.O\.|Page \d+ of \d+/.test(b.text))).toBe(false);
    expect(real.warnings.filter((w) => w.level === 'error')).toEqual([]);
  });

  it('surfaces the one real inconsistency in the paper', () => {
    expect(pq('18(a)').flags?.join(' ')).toMatch(/paper says 2 marks, the key says 1/);
  });
});

describe('the fixed structure built from the tree', () => {
  it('counts one optional module and reaches the printed total', () => {
    expect(real.paper.sections.map((s) => [s.id, s.choice ?? null])).toEqual([['A', null], ['B', null], ['M1', 'MODULE'], ['M2', 'MODULE']]);
    expect(totalOf(real.paper)).toBe(100);
    expect(real.paper.totalMarks).toBe(100);
  });

  it('turns a keyed MCQ into options with the correct position', () => {
    const q1 = pq('1');
    expect(q1.type).toBe('mcq');
    expect(q1.options!.map((o) => o.label)).toEqual(['A', 'B', 'C', 'D']);
    expect(q1.correct).toEqual([1]);
    expect(q1.marks).toBe(1);
  });

  it('splits sub-parts that have their own marks into questions sharing a stem', () => {
    const parts = real.paper.questions.filter((x) => x.number.startsWith('20('));
    expect(parts.map((x) => x.number)).toEqual(['20(a)', '20(b)', '20(c)', '20(d)', '20(e)']);
    expect(parts.every((x) => x.marks === 1 && x.type === 'written' && x.shared)).toBe(true);
    expect(parts[0].points).toEqual([expect.objectContaining({ marks: 1, by: 'exact' })]);
    expect((parts[0].points![0].content[0] as { text: string }).text).toBe('Prajapatya');
    const assertion = real.paper.questions.filter((x) => x.number.startsWith('24('));
    expect(assertion.map((x) => [x.type, x.correct])).toEqual([['mcq', [2]], ['mcq', [0]], ['mcq', [1]], ['mcq', [2]]]);
  });

  it('keeps an internal choice as one question with an OR', () => {
    const q27 = pq('27');
    expect(q27.marks).toBe(2);
    expect(q27.or).toBeDefined();
    expect(q27.type).toBe('written');
    expect(q27.or!.points!.map((p) => (p.content[0] as { text: string }).text).join(' ')).toMatch(/phratry/i);
  });

  it('gives duplicate numbers in the two modules different ids', () => {
    const both = real.paper.questions.filter((x) => x.number === '41');
    expect(both.map((x) => x.section)).toEqual(['M1', 'M2']);
    expect(new Set(real.paper.questions.map((x) => x.id)).size).toBe(real.paper.questions.length);
  });

  it('gives every question and every block a place on a page', () => {
    for (const x of real.paper.questions) {
      expect(x.src.length, x.number).toBeGreaterThan(0);
      expect(x.src[0].box, x.number).toHaveLength(4);
      for (const b of x.content) expect(b.src, x.number).toBeDefined();
      for (const p of x.points ?? []) expect(p.content[0].src?.doc, x.number).toBe('key');
    }
  });

  it('makes value points add up to the marks of every written question', () => {
    const wrong = paperIssues(real.paper, 100).filter((i) => /value points/.test(i));
    // questions with no usable key are flagged for the teacher instead
    const unkeyed = real.paper.questions.filter((x) => x.type === 'written' && !x.points!.length).map((x) => x.number);
    expect(wrong.filter((i) => !unkeyed.some((n) => i.startsWith(`Q${n}:`) || i.startsWith(`Q${n} `)))).toEqual([]);
  });
});

describe('splitMarks', () => {
  it('shares marks in halves and never loses any', () => {
    expect(splitMarks(3, 2)).toEqual([1.5, 1.5]);
    expect(splitMarks(2, 3)).toEqual([1, 0.5, 0.5]);
    expect(splitMarks(5, 5)).toEqual([1, 1, 1, 1, 1]);
    for (const [m, n] of [[4, 3], [5, 2], [1, 1], [6, 4]]) expect(splitMarks(m, n).reduce((a, b) => a + b, 0)).toBe(m);
  });
});
