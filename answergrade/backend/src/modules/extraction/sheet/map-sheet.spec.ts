// The placement rules for a student's sheet: which line of writing goes under which question.
// The readings are written by hand in the shape ai/worker.py prints, so no Python is needed.
import type { Block, Paper, Question, Section } from '../../../common/structure/types.js';
import { DOUBT_HINT, mapSheet, texMarks, type ReadLine, type SheetReading } from './map-sheet.js';

const MARGIN = 0.11; // where a student writes question numbers
const INSIDE = 0.16; // where the words of an answer start

function question(number: string, section = 'A', extra: Partial<Question> = {}): Question {
  const id = 'q' + number.replace(/\W/g, '') + (section === 'A' ? '' : '-' + section);
  return { id, number, section, type: 'written', marks: 2, content: [], src: [], keySrc: [], points: [], ...extra };
}
function paperOf(questions: Question[], sections: Partial<Section>[] = [{ id: 'A' }]): Paper {
  return {
    version: 2, title: 'Test', code: 'T', totalMarks: null, language: 'en',
    documents: { qp: { label: 'Question paper', pages: 1 }, key: { label: 'Answer key', pages: 1 } },
    sections: sections.map((s) => ({ id: 'A', title: '', instruction: '', printedTotal: null, ...s })),
    shared: [], questions,
  };
}
/** Questions 1 to n, all written, in one section. */
const plain = (n: number) => paperOf(Array.from({ length: n }, (_, i) => question(String(i + 1))));

type Row = string | { text?: string; ocr?: string; x?: number; w?: number; top?: number; page?: number; figure?: true; low?: boolean };
/** A line that starts where the words of an answer start, not in the margin. */
const inside = (text: string): Row => ({ text, x: INSIDE });

/** Rows from top to bottom, 0.04 apart; `top` places a row (and the rows after it) by hand. A plain string is a line that starts in the margin. */
function reading(rows: Row[], reader = 'paddleocr-vl'): SheetReading {
  const out: SheetReading = { reader, pages: [], lines: [], figures: [] };
  let top = 0.05;
  let page = 1;
  for (const row of rows) {
    const r = typeof row === 'string' ? { text: row } : row;
    if (r.page && r.page !== page) { page = r.page; top = 0.05; }
    if (r.top != null) top = r.top;
    if (r.figure) out.figures.push({ page, box: [0.25, top, 0.35, 0.15] });
    else {
      const line: ReadLine = { page, box: [r.x ?? MARGIN, top, r.w ?? 0.5, 0.03], text: r.text ?? '', ocrText: r.ocr ?? r.text ?? '' };
      if (r.low) line.low = true;
      out.lines.push(line);
    }
    top += r.figure ? 0.17 : 0.04;
  }
  for (let n = 1; n <= page; n++) out.pages.push({ page: n, width: 1200, height: 1700 });
  return out;
}
const texts = (blocks: Block[] = []) => blocks.map((b) => (b.type === 'text' ? b.text : `<${b.type}>`));
/** question id -> the lines filed under it */
function placed(paper: Paper, rows: Row[], reader?: string) {
  const sheet = mapSheet(paper, reading(rows, reader));
  return {
    sheet,
    answers: Object.fromEntries(Object.entries(sheet.answers).map(([id, a]) => [id, texts(a.blocks)])),
    loose: sheet.unassigned.map((u) => ({ hint: u.hint, page: u.page, lines: texts(u.blocks) })),
  };
}

describe('question numbers a student writes', () => {
  it('accepts the usual ways of writing a number and leaves the number out of the answer', () => {
    const { answers, loose } = placed(plain(9), [
      '1. ampere', '2) carbon dioxide', 'Q3 nucleus', 'Q.4 one hundred', 'Ans 5: Ohm', '6 - evaporation',
      'Question 7 roots', 'Q.No. 8 False', 'Answer 9. a circuit',
    ]);
    expect(answers).toEqual({
      q1: ['ampere'], q2: ['carbon dioxide'], q3: ['nucleus'], q4: ['one hundred'], q5: ['Ohm'], q6: ['evaporation'],
      q7: ['roots'], q8: ['False'], q9: ['a circuit'],
    });
    expect(loose).toEqual([]);
  });

  it('keeps the lines without a number under the answer they follow, one block per line', () => {
    const { sheet, answers } = placed(plain(2), [
      '1. The current through a conductor is directly', inside('proportional to the voltage across it.'),
      { text: 'The temperature must stay constant.', x: INSIDE, low: true }, '2. Evaporation',
    ]);
    expect(answers.q1).toEqual(['The current through a conductor is directly', 'proportional to the voltage across it.', 'The temperature must stay constant.']);
    expect(answers.q2).toEqual(['Evaporation']);
    expect(sheet.answers.q1.blocks[1].src).toEqual({ doc: 'sheet', page: 1, box: [INSIDE, 0.09, 0.5, 0.03] });
    expect(sheet.answers.q1.blocks.map((b) => b.conf)).toEqual([undefined, undefined, 'low']);
  });

  it('takes a number written alone as the start of an answer only when it is a small mark in the margin', () => {
    const { answers } = placed(plain(8), [
      { text: '4.', w: 0.04 }, inside('How many are left?'), { text: '7', x: 0.3, w: 0.03 }, { text: '5', w: 0.03 }, inside('Ohm'),
    ]);
    // "7" in the middle of the line is the answer to question 4, not the start of question 7
    expect(answers).toEqual({ q4: ['How many are left?', '7'], q5: ['Ohm'] });
  });

  it('does not take "2.5 cm" for question 2', () => {
    const { answers, loose } = placed(plain(8), ['7. The length of the wire is', '2.5 cm long', '3.25 A flows through it']);
    expect(answers).toEqual({ q7: ['The length of the wire is', '2.5 cm long', '3.25 A flows through it'] });
    expect(loose).toEqual([]);
  });

  it('ignores a number the paper has no question for', () => {
    expect(placed(plain(3), ['2. There are', '45. students in the class']).answers).toEqual({ q2: ['There are', '45. students in the class'] });
  });

  it('fills in the page, the ticks and the OR note of each answer', () => {
    const point = { content: [], marks: 1, by: 'ai' as const };
    const paper = paperOf([question('1', 'A', { points: [point, point] }), question('2', 'A', { or: { content: [] } })]);
    const sheet = mapSheet(paper, reading(['1. first', { text: '2. second', page: 2 }, { text: 'more', page: 2, x: INSIDE }]));
    expect(sheet).toMatchObject({ version: 2, pages: 2, reader: 'paddleocr-vl', unassigned: [] });
    expect(sheet.answers.q1).toEqual({
      alt: 0, page: 1, ticks: [null, null], auto: null, final: null, approved: false,
      blocks: [{ type: 'text', text: 'first', src: { doc: 'sheet', page: 1, box: [MARGIN, 0.05, 0.5, 0.03] } }],
    });
    expect(sheet.answers.q2.page).toBe(2);
    expect(sheet.answers.q2.note).toMatch(/OR/);
  });
});

describe('sub-parts and optional sections', () => {
  const parts = paperOf([question('19'), question('20(a)'), question('20(b)'), question('21')]);

  it('files "20" then "(a)" and "(b)" under the parts of question 20', () => {
    const { answers, loose } = placed(parts, ['19. salt', '20. (a) iron', inside('is a metal'), inside('(b) copper'), '21) water']);
    expect(answers).toEqual({ q19: ['salt'], q20a: ['iron', 'is a metal'], q20b: ['copper'], q21: ['water'] });
    expect(loose).toEqual([]);
  });

  it('accepts the part written straight after the number, and the number repeated for the next part', () => {
    expect(placed(parts, ['20(a) iron', '20(b) copper']).answers).toEqual({ q20a: ['iron'], q20b: ['copper'] });
  });

  const modules = paperOf(
    [question('40'), question('41', 'M1'), question('42', 'M1'), question('41', 'M2'), question('42', 'M2')],
    [{ id: 'A' }, { id: 'M1', choice: 'MODULE' }, { id: 'M2', choice: 'MODULE' }],
  );

  it('uses the heading the student wrote to choose between sections that share numbers', () => {
    const { answers, loose } = placed(modules, ['40. caste', 'OPTIONAL MODULE - II', '41. tribe', '42. clan']);
    expect(answers).toEqual({ q40: ['caste'], 'q41-M2': ['tribe'], 'q42-M2': ['clan'] });
    expect(loose).toEqual([]); // the heading itself is not an answer
  });

  const choice = paperOf(
    [...['1', '2', '3'].flatMap((n) => [question(n, 'B'), question(n, 'C')]), question('4', 'D')],
    [{ id: 'B', choice: 'ANY' }, { id: 'C', choice: 'ANY' }, { id: 'D' }],
  );

  it('keeps a numbered list under its answer, not under the same numbers of the optional section not chosen', () => {
    const { answers, loose } = placed(choice, ['1. a', '2. b', '3. Three things:', '1. one', '2. two', '3. three', '4. last']);
    expect(answers).toEqual({ 'q1-B': ['a'], 'q2-B': ['b'], 'q3-B': ['Three things:', '1. one', '2. two', '3. three'], 'q4-D': ['last'] });
    expect(loose).toEqual([]);
  });

  it('moves to the other optional section only when the student writes its heading', () => {
    const { answers } = placed(choice, ['1. a', '2. b', 'SECTION C', '1. c', '3. d']);
    expect(answers).toEqual({ 'q1-B': ['a'], 'q2-B': ['b'], 'q1-C': ['c'], 'q3-C': ['d'] });
  });

  it('keeps the optional section that was chosen when the heading of another kind of section follows', () => {
    const { answers, loose } = placed(choice, ['SECTION B', '1. a', '2. b', '3. c', 'SECTION D', '4. Three things:', '1. one', '2. two', '3. three']);
    // the list is not question 1, 2 and 3 of section C: the student chose B, and "SECTION D" does not undo that
    expect(answers).toEqual({ 'q1-B': ['a'], 'q2-B': ['b'], 'q3-B': ['c'], 'q4-D': ['Three things:', '1. one', '2. two', '3. three'] });
    expect(loose).toEqual([]);
  });

  it('still moves to the other optional section after a heading of another kind of section', () => {
    const { answers } = placed(choice, ['SECTION B', '1. a', 'SECTION D', '4. last', 'SECTION C', '2. b']);
    expect(answers).toEqual({ 'q1-B': ['a'], 'q4-D': ['last'], 'q2-C': ['b'] });
  });

  it('stays in the first optional section when the student wrote no heading', () => {
    expect(placed(modules, ['40. caste', '41. tribe', '42. clan']).answers).toEqual({ q40: ['caste'], 'q41-M1': ['tribe'], 'q42-M1': ['clan'] });
  });
});

describe('drawings and writing with no number', () => {
  it('files a drawing under the question number above it', () => {
    const { sheet, answers } = placed(plain(10), ['8. True', { text: '9.', w: 0.04 }, { figure: true }, '10. Water evaporates']);
    expect(answers).toEqual({ q8: ['True'], q9: ['<figure>'], q10: ['Water evaporates'] });
    expect(sheet.answers.q9.blocks[0]).toEqual({ type: 'figure', kind: 'diagram', image: null, src: { doc: 'sheet', page: 1, box: [0.25, 0.13, 0.35, 0.15] } });
  });

  it('keeps a drawing and writing that come before the first number for the teacher', () => {
    const { answers, loose } = placed(plain(3), [{ figure: true }, 'Asha Verma', 'Roll number 14', '1. ampere']);
    expect(answers).toEqual({ q1: ['ampere'] });
    expect(loose).toEqual([
      { hint: 'A drawing with no question number above it.', page: 1, lines: ['<figure>'] },
      { hint: 'Written before the first question number.', page: 1, lines: ['Asha Verma', 'Roll number 14'] },
    ]);
  });
});

describe('a sheet that was not read (reader "none")', () => {
  it('finds the numbers in the rough reading and stores every line as an empty cut-out', () => {
    const { sheet, answers, loose } = placed(plain(10), [
      { ocr: '1. (B) T24' }, { ocr: 'Q2. (C) an1ooT' }, { ocr: 'AT RR E', x: INSIDE }, { ocr: '3)(C) T' },
      { ocr: '9.', w: 0.04 }, { figure: true }, { ocr: 'Q10.' }, { ocr: 'aTT 39 30', x: INSIDE, page: 2 },
    ], 'none');
    expect(answers).toEqual({ q1: [''], q2: ['', ''], q3: [''], q9: ['', '<figure>'], q10: ['', ''] });
    expect(loose).toEqual([]);
    expect(sheet.reader).toBe('none');
    expect(sheet.answers.q10.blocks.map((b) => b.src!.page)).toEqual([1, 2]);
  });

  it('uses the rough reading for the number when the handwriting reader missed it', () => {
    expect(placed(plain(3), ['1. ampere', { text: 'Z. oxygen', ocr: '2. oxygen' }]).answers).toEqual({ q1: ['ampere'], q2: ['Z. oxygen'] });
  });
});

describe('numbers inside an answer (finding 29)', () => {
  it('keeps a numbered list under its answer when those questions are already answered', () => {
    const { answers, loose } = placed(plain(6), [
      '1. ampere', '2. oxygen', '3. nucleus', '5. Roots do three things:', '1. hold the plant', '2. absorb water', '3. absorb minerals', '6. Evaporation',
    ]);
    expect(answers.q5).toEqual(['Roots do three things:', '1. hold the plant', '2. absorb water', '3. absorb minerals']);
    expect(answers).toMatchObject({ q1: ['ampere'], q2: ['oxygen'], q3: ['nucleus'], q6: ['Evaporation'] });
    expect(loose).toEqual([]);
  });

  it('keeps an indented numbered list under its answer when those questions have no answer yet', () => {
    const { answers, loose } = placed(plain(6), [
      '4. one hundred', '5. Roots do three things:', inside('1. hold the plant'), inside('2. absorb water'), inside('and keep it'),
      inside('3. absorb minerals'), '6. Evaporation', '1. ampere',
    ]);
    expect(answers).toEqual({
      q4: ['one hundred'], q5: ['Roots do three things:', '1. hold the plant', '2. absorb water', 'and keep it', '3. absorb minerals'],
      q6: ['Evaporation'], q1: ['ampere'],
    });
    expect(loose).toEqual([]);
  });

  it('takes a number in the margin as the next question even when it could continue a list', () => {
    const { answers } = placed(plain(5), ['3. Three uses:', inside('1. heating'), inside('2. lighting'), inside('3. cooking'), '4. one hundred']);
    expect(answers).toEqual({ q3: ['Three uses:', '1. heating', '2. lighting', '3. cooking'], q4: ['one hundred'] });
  });

  it('keeps a list inside answer 1, whose first point repeats the number 1', () => {
    const { answers } = placed(plain(3), ['1. Two uses:', inside('1. heating'), inside('2. lighting'), '2. oxygen']);
    expect(answers).toEqual({ q1: ['Two uses:', '1. heating', '2. lighting'], q2: ['oxygen'] });
  });

  it('keeps an indented point under its answer when the start of the list was not read', () => {
    const { answers, loose } = placed(plain(5), ['1. ampere', '2. oxygen', '4. Two uses:', inside('l. heating'), inside('2. lighting'), '5. Ohm']);
    expect(answers.q4).toEqual(['Two uses:', 'l. heating', '2. lighting']);
    expect(answers.q2).toEqual(['oxygen']);
    expect(loose).toEqual([]);
  });

  it('keeps sums and ratios under their answer and does not cut the number off', () => {
    const { answers, loose } = placed(plain(12), [
      '4. Total = 12', '12 - 5 = 7', inside('3 : 4 is the ratio'), '4 - 1 = 3', '7 – 2 = 5', '3 : 4 : 5 are the sides', '9 - 2 x 3', '4 - 12 cm', '5. Ohm',
    ]);
    expect(answers).toEqual({
      q4: ['Total = 12', '12 - 5 = 7', '3 : 4 is the ratio', '4 - 1 = 3', '7 – 2 = 5', '3 : 4 : 5 are the sides', '9 - 2 x 3', '4 - 12 cm'],
      q5: ['Ohm'],
    });
    expect(loose).toEqual([]);
  });

  it('keeps "2 - 25" under its answer when question 2 is already answered', () => {
    const { answers, loose } = placed(plain(5), ['1. ampere', '2. oxygen', '3. The difference is', '2 - 25', '3: 1947', '4. Ohm']);
    expect(answers).toEqual({ q1: ['ampere'], q2: ['oxygen'], q3: ['The difference is', '2 - 25', '3: 1947'], q4: ['Ohm'] });
    expect(loose).toEqual([]);
  });

  it('never files a numeric answer written as "2 - 25" under the question before it', () => {
    const { answers, loose } = placed(plain(8), ['1. ampere', '2 - 25', '3: 1947', '4 – 12 cm', '5. Ohm']);
    // "2 - 25" in the margin is as well question 2 answered with 25 as a sum inside answer 1: the teacher places it
    expect(answers).toEqual({ q1: ['ampere'], q5: ['Ohm'] });
    expect(loose).toEqual([{ hint: DOUBT_HINT, page: 1, lines: ['2 - 25', '3: 1947', '4 – 12 cm'] }]);
  });

  it('never files a numeric answer that reads like a sum under the question before it', () => {
    // scientific notation, a range of years, a date, an answer with its formula: ordinary answers in figures
    for (const rows of [
      ['2 - 3 x 10^8 m/s', '3: 1947-48', '4 - 15/08/1947', '5 - 25 N (F = ma)'],
      ['2 - 3/4', '3: 10:30 am', '4 - 6.02 × 10^23'],
      ['2 - 25 N (F = ma)'],
    ]) {
      const { answers, loose } = placed(plain(8), ['1. ampere', ...rows, '6. Ohm']);
      expect(answers).toEqual({ q1: ['ampere'], q6: ['Ohm'] });
      expect(loose).toEqual([{ hint: DOUBT_HINT, page: 1, lines: rows }]);
    }
    // the first line of the sheet: there is no answer it could belong to
    const first = placed(plain(8), ['1 - 3 x 10^8 m/s', '2. Ohm']);
    expect(first.answers).toEqual({ q2: ['Ohm'] });
    expect(first.loose).toEqual([{ hint: DOUBT_HINT, page: 1, lines: ['1 - 3 x 10^8 m/s'] }]);
  });

  it('opens the question for a number with a dash when words follow, or when it is written "Q2 - 25"', () => {
    const { answers, loose } = placed(plain(8), ['1 - ampere', 'Q2 - 25', 'Ans 3: 1947', '4: Ohm']);
    expect(answers).toEqual({ q1: ['ampere'], q2: ['25'], q3: ['1947'], q4: ['Ohm'] });
    expect(loose).toEqual([]);
  });

  it('does not read the word "a" in front of a number as "Answer"', () => {
    const { answers, loose } = placed(plain(8), ['3. nucleus', '5. The mixture has', 'a 3 : 1 ratio of', 'a 2. thing and', 'a 4) bar', 'a. 6. first part', 'a7. label', '8. True']);
    expect(answers).toEqual({ q3: ['nucleus'], q5: ['The mixture has', 'a 3 : 1 ratio of', 'a 2. thing and', 'a 4) bar', 'a. 6. first part', 'a7. label'], q8: ['True'] });
    expect(loose).toEqual([]);
  });

  it('still reads "A3." and "A. 4" as answer numbers', () => {
    expect(placed(plain(8), ['A3. nucleus', 'A. 4) one hundred', 'A.5: Ohm']).answers).toEqual({ q3: ['nucleus'], q4: ['one hundred'], q5: ['Ohm'] });
  });

  it('follows a margin that leans across the page', () => {
    // a sheet photographed at a slant: every question number starts a little further right than the one above
    const rows: Row[] = [0.11, 0.12, 0.13, 0.14, 0.15, 0.16].map((x, i) => ({ text: `${i + 1}. answer ${i + 1}`, x }));
    const { answers, loose } = placed(plain(6), rows);
    expect(answers).toEqual({ q1: ['answer 1'], q2: ['answer 2'], q3: ['answer 3'], q4: ['answer 4'], q5: ['answer 5'], q6: ['answer 6'] });
    expect(loose).toEqual([]);
  });

  it('still sees an indented list on a page whose margin leans', () => {
    const { answers, loose } = placed(plain(9), [
      { text: '4. one hundred', x: 0.11 }, { text: '5. Ohm', x: 0.115 }, { text: '6. Evaporation', x: 0.12 }, { text: '7. Roots do two things:', x: 0.125 },
      { text: '1. hold the plant', x: 0.18 }, { text: '2. absorb water', x: 0.185 }, { text: '8. True', x: 0.14 },
    ]);
    expect(answers).toEqual({ q4: ['one hundred'], q5: ['Ohm'], q6: ['Evaporation'], q7: ['Roots do two things:', '1. hold the plant', '2. absorb water'], q8: ['True'] });
    expect(loose).toEqual([]);
  });

  it('does not take the uneven start of numbers close together for a lean', () => {
    // four one-line answers a few millimetres left and right of each other, then a long answer
    for (const xs of [[0.12, 0.11, 0.10, 0.11], [0.115, 0.11, 0.105, 0.11]]) {
      for (const between of [true, false]) {
        const long: Row[] = between ? Array.from({ length: 11 }, (_, i) => ({ text: 'and so on', x: INSIDE, top: 0.23 + i * 0.04 })) : [];
        const { answers, loose } = placed(plain(8), [
          { text: '1. a', x: xs[0], top: 0.10 }, { text: '2. b', x: xs[1], top: 0.13 }, { text: '3. c', x: xs[2], top: 0.16 }, { text: '4. d', x: xs[3], top: 0.19 },
          ...long, { text: '5. e', x: 0.11, top: 0.70 }, { text: 'tail', x: INSIDE }, { text: '6. f', x: 0.11 },
        ]);
        expect(answers).toMatchObject({ q1: ['a'], q2: ['b'], q3: ['c'], q5: ['e', 'tail'], q6: ['f'] });
        expect(loose).toEqual([]);
      }
    }
  });

  it('keeps an indented list far down a straight page under its answer', () => {
    for (const between of [true, false]) {
      const long: Row[] = between ? Array.from({ length: 11 }, (_, i) => ({ text: 'and so on', x: 0.11, top: 0.23 + i * 0.04 })) : [];
      const { answers, loose } = placed(plain(9), [
        { text: '4. d', x: 0.10, top: 0.10 }, { text: '5. e', x: 0.105, top: 0.13 }, { text: '6. f', x: 0.11, top: 0.16 }, { text: '7. Roots do two things:', x: 0.11, top: 0.19 },
        ...long, { text: '1. hold', x: 0.15, top: 0.70 }, { text: '2. absorb', x: 0.15 },
      ]);
      expect(answers.q7.slice(-2)).toEqual(['1. hold', '2. absorb']);
      expect(Object.keys(answers)).toEqual(['q4', 'q5', 'q6', 'q7']);
      expect(loose).toEqual([]);
    }
  });

  it('follows the lean of the writing on a page with only a few question numbers', () => {
    // two degrees: every line starts 0.053 of the width further right per page height
    const lean = (x: number, top: number) => x + 0.053 * (top - 0.08);
    const rows: Row[] = [];
    for (let top = 0.08; top < 0.93; top += 0.04) {
      const n = top < 0.64 ? 1 : top < 0.89 ? 2 : 3;
      const opens = rows.every((r) => typeof r === 'string' || !r.text?.startsWith(n + '.'));
      rows.push({ text: opens ? n + '. answer' : 'more of answer ' + n, x: lean(opens ? 0.10 : 0.15, top), top });
    }
    const { answers, loose } = placed(plain(3), rows);
    expect(Object.keys(answers)).toEqual(['q1', 'q2', 'q3']);
    expect([answers.q1[0], answers.q2[0], answers.q3[0]]).toEqual(['answer', 'answer', 'answer']);
    expect(answers.q1.length + answers.q2.length + answers.q3.length).toBe(rows.length);
    expect(loose).toEqual([]);
  });

  it('does not let one number written far to the right move the margin', () => {
    const { answers, loose } = placed(plain(9), ['4. one hundred', '5. Ohm', { text: 'Q8. is the boiling point', x: 0.3 }, '6. Evaporation', inside('2. as a point')]);
    expect(answers).toEqual({ q4: ['one hundred'], q5: ['Ohm'], q8: ['is the boiling point'], q6: ['Evaporation'] });
    expect(loose).toEqual([{ hint: DOUBT_HINT, page: 1, lines: ['2. as a point'] }]);
  });

  it('goes back to an answered question when the student writes "Q3" again', () => {
    const { answers, loose } = placed(plain(8), ['3. nucleus', '7. roots', 'Q3. and the electrons around it', inside('in shells'), 'Ans 7) hold the plant', '8. True']);
    expect(answers).toEqual({ q3: ['nucleus', 'and the electrons around it', 'in shells'], q7: ['roots', 'hold the plant'], q8: ['True'] });
    expect(loose).toEqual([]);
  });

  it('leaves a bare number of an answered question to the teacher, with the lines that follow it', () => {
    const { answers, loose } = placed(plain(9), ['3. nucleus', '7. roots', '3. and the electrons around it', inside('in shells'), { figure: true }, '8. True']);
    expect(answers).toEqual({ q3: ['nucleus'], q7: ['roots'], q8: ['True'] });
    expect(loose).toEqual([{ hint: DOUBT_HINT, page: 1, lines: ['3. and the electrons around it', 'in shells', '<figure>'] }]);
  });

  it('leaves an indented number of an unanswered question to the teacher instead of opening that question', () => {
    const { answers, loose } = placed(plain(9), ['5. Ohm', '6. Evaporation', inside('8. is the boiling point'), inside('of water'), '6. continued here', '7. roots']);
    expect(answers).toEqual({ q5: ['Ohm'], q6: ['Evaporation', 'continued here'], q7: ['roots'] });
    expect(loose).toEqual([{ hint: DOUBT_HINT, page: 1, lines: ['8. is the boiling point', 'of water'] }]);
  });

  it('keeps a list that runs on to the next page under its answer', () => {
    const top = ['4. d', '5. Three things:', inside('1. one'), inside('2. two')];
    // the page goes on with a question number in the margin: the page itself shows that the point is set in
    const withNumber = placed(plain(9), [...top, { text: '3. three', x: INSIDE, page: 2 }, { text: '6. f', page: 2 }]);
    expect(withNumber.answers).toEqual({ q4: ['d'], q5: ['Three things:', '1. one', '2. two', '3. three'], q6: ['f'] });
    expect(withNumber.loose).toEqual([]);
    // nothing else on the page: the margin of the page before is enough for the next point of a running list
    const alone = placed(plain(9), [...top, { text: '3. three', x: INSIDE, page: 2 }, { text: 'and more', x: INSIDE, page: 2 }]);
    expect(alone.answers).toEqual({ q4: ['d'], q5: ['Three things:', '1. one', '2. two', '3. three', 'and more'] });
    expect(alone.loose).toEqual([]);
  });

  it('leaves a list that opens a page to the teacher when nothing on the page shows where the margin is', () => {
    const { answers, loose } = placed(plain(9), ['4. d', '5. Two things:', { text: '1. one', x: INSIDE, page: 2 }, { text: '2. two', x: INSIDE, page: 2 }]);
    // set in from the margin of the page before, but the page may as well lie shifted: never questions 1 and 2 by guessing
    expect(answers).toEqual({ q4: ['d'], q5: ['Two things:'] });
    expect(loose).toEqual([{ hint: DOUBT_HINT, page: 2, lines: ['1. one', '2. two'] }]);
  });

  it('judges the margin page by page', () => {
    // the second page was scanned further to the right; its first number is still a question number
    const { answers, loose } = placed(plain(4), ['1. ampere', '2. oxygen', { text: '3. nucleus', x: 0.2, page: 2 }, { text: '4. one hundred', x: 0.2, page: 2 }]);
    expect(answers).toEqual({ q1: ['ampere'], q2: ['oxygen'], q3: ['nucleus'], q4: ['one hundred'] });
    expect(loose).toEqual([]);
  });
});

describe('a real handwritten pilot sheet (English, 11 November 2026)', () => {
  it('takes the next question without a dot after its number, and nothing else written that way', () => {
    const { answers, loose } = placed(plain(12), ['9. family', '10 socialisation', '11 people came']);
    expect(answers).toEqual({ q9: ['family'], q10: ['socialisation'], q11: ['people came'] });
    expect(loose).toEqual([]);
  });

  it('does not take a number with a space when it is not the next question', () => {
    const { answers } = placed(plain(30), ['3. Max Weber', '20 years ago people moved']);
    expect(answers).toEqual({ q3: ['Max Weber', '20 years ago people moved'] });
  });

  it('opens the next question even when its number sits a little to the right', () => {
    const { answers, loose } = placed(plain(15), ['13. False', '14. True', { text: '15. True', x: MARGIN + 0.03 }]);
    expect(answers).toEqual({ q13: ['False'], q14: ['True'], q15: ['True'] });
    expect(loose).toEqual([]);
  });

  it('keeps answers written out of order under their own numbers', () => {
    const { answers } = placed(plain(13), ['10. socialisation', '12. True', '11. polygamy', '13. False']);
    expect(answers).toEqual({ q10: ['socialisation'], q12: ['True'], q11: ['polygamy'], q13: ['False'] });
  });

  it('gives a number written alone the list line beside it, and carries on the list', () => {
    // "22" is written in the margin a little lower than "1. The family ...", so the reader meets the "1." line first
    const { answers, loose } = placed(plain(23), [
      '21. Culture is learned.', inside('Shared by people.'),
      { text: '1. The family gives birth to children', x: INSIDE, top: 0.5 },
      { text: '22', x: MARGIN, w: 0.04, top: 0.51 },
      { text: '2. The family teaches children values', x: INSIDE, top: 0.56 },
      inside('& manners.'),
      '23. Technology changes the way people work.',
    ]);
    expect(answers).toEqual({
      q21: ['Culture is learned.', 'Shared by people.'],
      q22: ['1. The family gives birth to children', '2. The family teaches children values', '& manners.'],
      q23: ['Technology changes the way people work.'],
    });
    expect(loose).toEqual([]);
  });
});

describe('the alternative of an OR question', () => {
  const pt = (t: string) => ({ content: [{ type: 'text' as const, text: t }], marks: 2, by: 'ai' as const });
  const withOr = () => paperOf([question('1'), question('2', 'A', { points: [pt('a1'), pt('a2')], or: { content: [], points: [pt('b1'), pt('b2'), pt('b3')] } })]);

  it('marks against the alternative when the student starts with OR', () => {
    for (const start of ['(OR). urbanisation is the growth', 'OR: urbanisation is', '(b) urbanisation is', 'अथवा : नगरीकरण', 'లేదా : పట్టణీకరణ']) {
      const { sheet } = placed(withOr(), ['1. society', `2. ${start}`]);
      expect(sheet.answers.q2.alt, start).toBe(1);
      expect(sheet.answers.q2.ticks).toEqual([null, null, null]);
    }
  });

  it('keeps the first alternative otherwise, also for a word that only starts with "or"', () => {
    for (const start of ['Stratification is the division', 'Organised groups are']) {
      const { sheet } = placed(withOr(), ['1. society', `2. ${start}`]);
      expect(sheet.answers.q2.alt, start).toBe(0);
      expect(sheet.answers.q2.ticks).toEqual([null, null]);
    }
  });
});

describe('real Hindi and Telugu pilot sheets (11 November 2026), numbers read on their own', () => {
  it('gives a number with a dot, written alone, the words beside it', () => {
    // "11." sits in the margin a little lower than "बहुविवाह", which the reader meets first
    const { answers, loose } = placed(plain(12), [
      '9. परिवार', '10. समाजीकरण',
      { text: 'बहुविवाह', x: INSIDE, top: 0.5 },
      { text: '11.', x: MARGIN, w: 0.07, top: 0.51 },
      { text: '12. सत्य', top: 0.58 },
    ]);
    expect(answers).toEqual({ q9: ['परिवार'], q10: ['समाजीकरण'], q11: ['बहुविवाह'], q12: ['सत्य'] });
    expect(loose).toEqual([]);
  });

  it('opens a question a little further on when the one before was not read, also a little right of the margin', () => {
    const { answers, loose } = placed(plain(15), ['11. a', '12. b', 'unread line', { text: '14. c', x: MARGIN + 0.04 }, '15. d']);
    expect(answers).toEqual({ q11: ['a'], q12: ['b', 'unread line'], q14: ['c'], q15: ['d'] });
    expect(loose).toEqual([]);
  });

  it('does not open a question from a number in the middle of a line', () => {
    const { answers } = placed(plain(30), ['11. a', '12. b', { text: '14. d', x: 0.4 }]);
    expect(answers.q14).toBeUndefined();
  });

  it('keeps "2." of a list inside a later answer when question 2 is answered already', () => {
    const { answers, loose } = placed(plain(23), ['1. a', '2. b', '21. c', '22. 1.42402 first point', '2. second point', inside('more'), '23. d']);
    expect(answers.q22).toEqual(['1.42402 first point', '2. second point', 'more']);
    expect(answers.q23).toEqual(['d']);
    expect(loose).toEqual([]);
  });
});

describe('formulas on a sheet', () => {
  /** A reading with formula lines: the worker gives the plain reading in `text` and the LaTeX in `latex`. */
  const withFormulas = (lines: (Partial<ReadLine> & { text: string })[]): SheetReading => ({
    reader: 'paddleocr-vl',
    pages: [{ page: 1, width: 1200, height: 1700 }],
    figures: [],
    lines: lines.map((l, i) => ({ page: 1, box: [MARGIN, 0.05 + i * 0.06, 0.5, 0.04], ocrText: l.text, ...l })),
  });

  it('stores a formula line as a formula block, under the question whose number stands in front of it', () => {
    const sheet = mapSheet(plain(3), withFormulas([
      { text: '1. x^2 + 3x = 10', latex: 'x^{2}+3x=10' },
      { text: '2. Speed is distance by time' },
      { text: 'v = d / t', latex: 'v=\\frac{d}{t}', box: [INSIDE, 0.17, 0.3, 0.07] },
    ]));
    expect(sheet.answers.q1.blocks).toMatchObject([{ type: 'formula', latex: 'x^{2}+3x=10' }]);
    expect(sheet.answers.q2.blocks).toMatchObject([{ type: 'text', text: 'Speed is distance by time' }, { type: 'formula', latex: 'v=\\frac{d}{t}' }]);
    expect(sheet.answers.q2.blocks[1].src).toEqual({ doc: 'sheet', page: 1, box: [INSIDE, 0.17, 0.3, 0.07] });
    expect(sheet.unassigned).toEqual([]);
  });

  it('files a fraction put together from pieces by the number read beside it', () => {
    // the pieces are not read as words: the plain reading is only the number
    const sheet = mapSheet(plain(2), withFormulas([{ text: '1.', latex: '\\frac{c}{a}=\\frac{1}{2}' }, { text: '2. done' }]));
    expect(sheet.answers.q1.blocks).toMatchObject([{ type: 'formula', latex: '\\frac{c}{a}=\\frac{1}{2}' }]);
    expect(texts(sheet.answers.q2.blocks)).toEqual(['done']);
  });

  it('keeps a formula with no number in front of it with the answer above', () => {
    const sheet = mapSheet(plain(2), withFormulas([{ text: '1. Area' }, { text: '', latex: 'A=\\frac{1}{2}bh', box: [INSIDE, 0.11, 0.3, 0.08] }]));
    expect(sheet.answers.q1.blocks.map((b) => b.type)).toEqual(['text', 'formula']);
  });

  it('stores a formula inside a line of words between dollar signs', () => {
    const { answers } = placed(plain(2), ['1. so \\(x = 5\\) is the answer', '2. it costs $5']);
    expect(answers).toEqual({ q1: ['so $x = 5$ is the answer'], q2: ['it costs $5'] });
    expect(texMarks('pay $5 for \\(x^2\\)')).toBe('pay \\$5 for $x^2$');
  });

  it('marks an unsure formula and keeps an unreadable one as a cut-out of the page', () => {
    const sheet = mapSheet(plain(1), withFormulas([
      { text: '1. start' },
      { text: '', latex: '\\int_{0}^{1}x dx', low: true, box: [INSIDE, 0.11, 0.3, 0.08] },
      { text: '', cut: true, box: [INSIDE, 0.2, 0.3, 0.08] },
    ]));
    expect(sheet.answers.q1.blocks).toMatchObject([
      { type: 'text' },
      { type: 'formula', conf: 'low' },
      { type: 'figure', kind: 'crop', src: { doc: 'sheet', page: 1, box: [INSIDE, 0.2, 0.3, 0.08] } },
    ]);
  });
});
