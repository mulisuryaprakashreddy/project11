import { autoMark, hasFormula, mathPlain, normalise, paperMarkingKey, remarked } from './auto-mark.js';
import { ORPHAN_HINT } from './marks.js';
import type { Answer, Block, Paper, Question, Sheet } from './types.js';

const text = (t: string, top = 0.1): Block => ({ type: 'text', text: t, src: { doc: 'sheet', page: 1, box: [0.1, top, 0.5, 0.03] } });
const base = { section: 'A', content: [], src: [], keySrc: [] };
const paperOf = (questions: Question[], tf?: [string, string]): Paper => ({
  version: 2, title: '', code: '', totalMarks: null, language: 'en', tf,
  documents: { qp: { label: '', pages: 1 }, key: { label: '', pages: 1 } },
  sections: [{ id: 'A', title: '', instruction: '', printedTotal: null }], shared: [], questions,
});
const answer = (lines: string[], over: Partial<Answer> = {}): Answer =>
  ({ alt: 0, page: 1, blocks: lines.map((l, i) => text(l, 0.1 + i * 0.05)), ticks: [], final: null, approved: false, ...over });

const mcq: Question = {
  ...base, id: 'q1', number: '1', type: 'mcq', marks: 1, correct: [0],
  options: [
    { label: 'A', content: [text('Mitochondria')] },
    { label: 'B', content: [text('Nucleus')] },
    { label: 'C', content: [text('A cell wall')] },
    { label: 'I', content: [text('Ribosome')] },
  ],
};
const choose = (...lines: string[]) => {
  const a = answer(lines);
  autoMark(paperOf([mcq]), mcq, a, 'paddleocr-vl');
  return { chosen: a.chosen, auto: a.auto };
};

describe('normalise (exact value points)', () => {
  it('keeps the punctuation that is part of a number', () => {
    expect(normalise('2.5')).not.toBe(normalise('25'));
    expect(normalise('-5')).not.toBe(normalise('5'));
    expect(normalise('1,000')).not.toBe(normalise('1.000'));
    expect(normalise('3-2')).not.toBe(normalise('32'));
    expect(normalise('.5')).not.toBe(normalise('5'));
    expect(normalise('−5')).toBe('-5');
    expect(normalise('- 5')).toBe('-5');
  });

  it('reads a hyphen with a space after it as a minus sign only at the start or after an operator', () => {
    expect(normalise('x = - 5')).toBe('x = -5');
    expect(normalise('Ans - 5')).toBe('ans 5');
    expect(normalise('x - 5')).toBe('x 5');
    expect(normalise('Ans: -5')).toBe('ans -5');
  });

  it('never refuses an exact point because of a dash that may not be a minus sign', () => {
    const tick = (point: string, ...lines: string[]) => {
      const q: Question = { ...base, id: 'q2', number: '2', type: 'written', marks: 1, points: [{ content: [text(point)], marks: 1, by: 'exact' }] };
      const a = answer(lines);
      autoMark(paperOf([q]), q, a, 'paddleocr-vl');
      return a.ticks[0];
    };
    expect(tick('5', 'Ans - 5')).toBe(true);
    expect(tick('5', 'x - 5')).toBe(true);
    expect(tick('5', 'Speed', '- 5 cm')).toBe(true);
    expect(tick('5', '- 5 cm')).toBeNull(); // a bullet or minus five: the teacher decides
    expect(tick('-5', 'Ans - 5')).toBeNull();
    expect(tick('-5', 'x = - 5')).toBe(true);
    expect(tick('-5', '- 5')).toBe(true);
    // a sign written against the number is not in doubt
    expect(tick('5', 'x = -5')).toBe(false);
    expect(tick('-5', '5')).toBe(false);
  });

  it('never refuses an exact point because the key itself is typed with a spaced dash', () => {
    const tick = (point: string, ...lines: string[]) => {
      const q: Question = { ...base, id: 'q2', number: '2', type: 'written', marks: 1, points: [{ content: [text(point)], marks: 1, by: 'exact' }] };
      const a = answer(lines);
      autoMark(paperOf([q]), q, a, 'paddleocr-vl');
      return a.ticks[0];
    };
    // the same range, difference or pair, written without the spaces: the teacher decides, it is never a decided 0
    expect(tick('10 - 20', '10-20')).toBeNull();
    expect(tick('5 - 3', '5-3')).toBeNull();
    expect(tick('a - b', 'a-b')).toBeNull();
    expect(tick('10-20', '10 - 20')).toBeNull();
    expect(tick('well - known', 'It is well-known')).toBeNull();
    // written the same way it is simply right, and a different answer is still wrong
    expect(tick('10 - 20', '10 - 20')).toBe(true);
    expect(tick('10-20', '10-20')).toBe(true);
    expect(tick('a - b', 'c-d')).toBe(false);
    expect(tick('10-20', '10-30')).toBe(false);
  });

  it('still ignores sentence punctuation, case and spacing', () => {
    expect(normalise('Iron.')).toBe('iron');
    expect(normalise('well-known')).toBe('wellknown');
    expect(normalise('  Likeness,  and "difference"! ')).toBe('likeness and difference');
    expect(normalise('It is 2.5.')).toBe('it is 2.5');
    expect(normalise('fig. 3, then')).toBe('fig 3 then');
  });

  it('reads digit grouping commas as one number', () => {
    expect(normalise('1,000')).toBe('1000');
    expect(normalise('1,00,000')).toBe('100000');
    expect(normalise('2,5')).toBe('2,5');
  });

  it('does not tick an exact point for a different number', () => {
    const q: Question = { ...base, id: 'q2', number: '2', type: 'written', marks: 1, points: [{ content: [text('2.5')], marks: 1, by: 'exact' }] };
    const wrong = answer(['25']);
    autoMark(paperOf([q]), q, wrong, 'paddleocr-vl');
    expect(wrong.ticks).toEqual([false]);
    const right = answer(['x = 2.5.']);
    autoMark(paperOf([q]), q, right, 'paddleocr-vl');
    expect(right.ticks).toEqual([true]);
  });
});

describe('multiple choice', () => {
  it('takes a letter that is marked as a letter', () => {
    expect(choose('(B)')).toEqual({ chosen: 1, auto: 0 });
    expect(choose('a) Mitochondria')).toEqual({ chosen: 0, auto: 1 });
    expect(choose('B.')).toEqual({ chosen: 1, auto: 0 });
    expect(choose('A')).toEqual({ chosen: 0, auto: 1 });
    expect(choose('Ans: (b) Nucleus')).toEqual({ chosen: 1, auto: 0 });
  });

  it('does not take the first word of a sentence for an option letter', () => {
    expect(choose('A nucleus controls the cell')).toEqual({ chosen: null, auto: null });
    expect(choose('I think it is the nucleus')).toEqual({ chosen: null, auto: null });
  });

  it('recognises an option that was written out in words', () => {
    expect(choose('A cell wall')).toEqual({ chosen: 2, auto: 0 });
    expect(choose('mitochondria.')).toEqual({ chosen: 0, auto: 1 });
  });

  it('leaves a letter that disagrees with the words beside it to the teacher', () => {
    expect(choose('(A) Nucleus')).toEqual({ chosen: null, auto: null });
  });
});

describe('true/false with one statement', () => {
  const q: Question = { ...base, id: 'q3', number: '3', type: 'truefalse', marks: 1, statements: [{ label: '', content: [text('Iron rusts.')], answer: true }] };
  const say = (...lines: string[]) => {
    const a = answer(lines);
    autoMark(paperOf([q]), q, a, 'paddleocr-vl');
    return a.auto;
  };

  it('is decided by the first word of the answer', () => {
    expect(say('True')).toBe(1);
    expect(say('False.')).toBe(0);
    expect(say('(a) True')).toBe(1);
    expect(say('T')).toBe(1);
    expect(say('True, because iron reacts with oxygen')).toBe(1);
  });

  it('skips the word "Ans" or "Answer" in front, as for a multiple-choice answer', () => {
    expect(say('Ans: True')).toBe(1);
    expect(say('Ans. False')).toBe(0);
    expect(say('Answer - False')).toBe(0);
    expect(say('Ans: (a) True')).toBe(1);
    expect(say('(a) Ans - True')).toBe(1);
    expect(say('Answers vary')).toBeNull();
  });

  it('is not decided by a true/false-like word later in the answer', () => {
    expect(say('Iron has no reaction with water')).toBeNull();
    expect(say('It is the right answer')).toBeNull();
    expect(say('The f block')).toBeNull();
  });

  it('leaves an answer that contradicts itself to the teacher', () => {
    expect(say('True', 'No, false')).toBeNull();
    expect(say('Not true')).toBeNull();
    expect(say('True is not the answer')).toBeNull();
  });

  it('uses the words the paper prints', () => {
    const a = answer(['सत्य']);
    autoMark(paperOf([q], ['सत्य', 'असत्य']), q, a, 'paddleocr-vl');
    expect(a.auto).toBe(1);
  });
});

describe('remarked (the paper was corrected under marked sheets)', () => {
  const written = (id: string, marks: number, points: [string, number, 'exact' | 'ai'][]): Question => ({
    ...base, id, number: id.slice(1), type: 'written', marks, points: points.map(([t, m, by]) => ({ content: [text(t)], marks: m, by })),
  });
  const before = paperOf([mcq, written('q2', 2, [['iron', 1, 'exact'], ['explains rusting', 1, 'ai']]), written('q3', 1, [['anything', 1, 'ai']])]);
  const stored: Sheet = {
    version: 2, pages: 1, reader: 'paddleocr-vl', unassigned: [],
    answers: {
      q1: answer(['(B)'], { chosen: 1, auto: 0, approved: true }),
      q2: answer(['iron', 'it rusts in air'], { ticks: [true, true], final: 2, approved: true }),
      q3: answer(['something'], { ticks: [true], approved: true }),
    },
  };
  const change = (edit: (p: Paper) => void) => { const after = structuredClone(before); edit(after); return after; };

  it('marks an objective answer again when the correct option changes, and only that answer', () => {
    const after = change((p) => { p.questions[0].correct = [1]; });
    const sheet = remarked(before, after, stored);
    expect(sheet.answers.q1).toMatchObject({ chosen: 1, auto: 1, approved: false, final: null });
    expect(sheet.answers.q2).toEqual(stored.answers.q2);
    expect(sheet.answers.q3).toEqual(stored.answers.q3);
  });

  it('clears typed marks and approval when a value point is added, keeping the ticks of unchanged points', () => {
    const after = change((p) => { p.questions[1].points!.push({ content: [text('gives the formula')], marks: 1, by: 'ai' }); p.questions[1].marks = 3; });
    const sheet = remarked(before, after, stored);
    expect(sheet.answers.q2).toMatchObject({ ticks: [true, true, null], final: null, approved: false });
  });

  it('judges a corrected exact point again', () => {
    const after = change((p) => { p.questions[1].points![0].content = [text('copper')]; });
    expect(remarked(before, after, stored).answers.q2).toMatchObject({ ticks: [false, true], final: null, approved: false });
  });

  it('clears typed marks when only the marks of the question change', () => {
    const after = change((p) => { p.questions[1].marks = 1; });
    expect(remarked(before, after, stored).answers.q2).toMatchObject({ ticks: [true, true], final: null, approved: false });
  });

  it('leaves every answer alone when only wording or page rectangles change', () => {
    const after = change((p) => {
      p.questions[0].content = [text('Reworded question')];
      p.questions[1].points![0].content[0].src = { doc: 'key', page: 2, box: [0, 0, 1, 1] };
      p.questions[2].src = [{ doc: 'qp', page: 1, box: [0, 0, 1, 1] }];
    });
    expect(paperMarkingKey(after)).toBe(paperMarkingKey(before));
    expect(remarked(before, after, stored)).toEqual(stored);
  });

  it('keeps the approval of a blank answer but not marks typed for it', () => {
    const blank: Sheet = { ...stored, answers: { q2: answer([], { ticks: [null, null], approved: true }), q3: answer([], { ticks: [null], final: 1, approved: true }) } };
    const after = change((p) => { p.questions[1].points!.pop(); p.questions[2].marks = 2; });
    const sheet = remarked(before, after, blank);
    expect(sheet.answers.q2).toMatchObject({ ticks: [null], approved: true });
    expect(sheet.answers.q3).toMatchObject({ final: null, approved: false });
  });

  it('keeps the writing of a removed question as unmatched writing', () => {
    const after = change((p) => { p.questions.splice(2, 1); });
    const sheet = remarked(before, after, stored);
    expect(sheet.answers.q3).toBeUndefined();
    expect(sheet.unassigned).toEqual([{ page: 1, hint: ORPHAN_HINT, blocks: stored.answers.q3.blocks }]);
  });

  it('marks true/false answers again when the printed words change', () => {
    const tf: Question = { ...base, id: 'q4', number: '4', type: 'truefalse', marks: 1, statements: [{ label: '', content: [], answer: true }] };
    const old = paperOf([tf]);
    const sheetTf: Sheet = { ...stored, answers: { q4: answer(['Sahi'], { auto: null, approved: true }) } };
    const sheet = remarked(old, paperOf([tf], ['Sahi', 'Galat']), sheetTf);
    expect(sheet.answers.q4).toMatchObject({ auto: 1, approved: false });
  });
});

describe('formulas in exact value points', () => {
  const formula = (latex: string): Block => ({ type: 'formula', latex, src: { doc: 'sheet', page: 1, box: [0.1, 0.1, 0.5, 0.06] } });
  const written = (point: Block[]): Question => ({ ...base, id: 'q7', number: '7', type: 'written', marks: 1, points: [{ content: point, marks: 1, by: 'exact' }] });
  const tick = (point: Block[], blocks: Block[]) => {
    const q = written(point);
    const a: Answer = { alt: 0, page: 1, blocks, ticks: [], final: null, approved: false };
    autoMark(paperOf([q]), q, a, 'paddleocr-vl');
    return a.ticks[0];
  };

  it('reads the same formula the same way however it is written', () => {
    expect(mathPlain('x=\\frac{1}{2}')).toBe(mathPlain('x = 1/2'));
    expect(mathPlain('\\[ x^{2}+3x=10 \\]')).toBe(mathPlain('x^2 + 3x = 10'));
    expect(mathPlain('2\\times3=6')).toBe(mathPlain('2 × 3 = 6'));
    expect(mathPlain('\\dfrac{a+b}{2}')).toBe(mathPlain('\\frac{a + b}{2}'));
    expect(mathPlain('\\left(x+1\\right)^{2}')).toBe(mathPlain('(x+1)^2'));
    expect(mathPlain('\\sqrt{2}')).toBe(mathPlain('√2'));
    expect(mathPlain('x=\\frac{1}{2}')).not.toBe(mathPlain('x = 2/1'));
    expect(mathPlain('x^2')).not.toBe(mathPlain('x2'));
    expect(mathPlain('-5')).not.toBe(mathPlain('5'));
  });

  it('gives the point when the formula of the key is a line of the answer', () => {
    expect(tick([text('x = 1/2')], [text('Solving,'), formula('x=\\frac{1}{2}')])).toBe(true);
    expect(tick([formula('v=\\frac{d}{t}')], [formula('v = \\dfrac{d}{t}')])).toBe(true);
  });

  it('gives the point for the value alone when a line ends with "= that value"', () => {
    expect(tick([text('1/2')], [formula('x=\\frac{3}{6}=\\frac{1}{2}')])).toBe(true);
    expect(hasFormula(['x = 15'], '5')).toBe(false);
    expect(hasFormula(['2x = 5'], 'x = 5')).toBe(false);
  });

  it('never refuses a formula by comparing characters: the teacher looks', () => {
    expect(tick([text('x = 1/2')], [formula('x=\\frac{1}{3}')])).toBeNull();
    expect(tick([formula('E=mc^{2}')], [text('E equals m c squared')])).toBeNull();
  });

  it('finds a formula written inside a line of words', () => {
    expect(tick([text('x = 5')], [text('so $x=5$ is the answer')])).toBe(true);
    expect(tick([text('x = 5')], [text('so $x=6$ is the answer')])).toBeNull();
    expect(mathPlain('$x=5$')).toBe(mathPlain('\\(x = 5\\)'));
  });

  it('still refuses a wrong word when no formula is involved', () => {
    expect(tick([text('ampere')], [text('volt')])).toBe(false);
  });
});
