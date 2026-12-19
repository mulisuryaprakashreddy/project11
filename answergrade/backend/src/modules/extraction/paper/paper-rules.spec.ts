// One small made-up paper per rule. Each case is a layout that real exam papers use and that the rules once
// got wrong; build-paper.spec.ts runs the same pipeline on a whole real paper.
import type { Block as SBlock, Question } from '../../../common/structure/types.js';
import { buildBlocks, isGarbled, labelLine, type Ingested, type IngestedPage, type Item } from './blocks.js';
import { buildPaper } from './build-paper.js';
import { splitValuePoints } from './structure-rules.js';

// ---- a page of lines from strings ----
// The page is 600 wide and 800 high. A line starts at x = 40 and is 5 wide per character (440 at most, which
// is the full text width); lines are 10 high and 16 apart, starting at y = 100. `marks` is printed in the
// marks column at x = 540. `y` places a line by hand (a header at 30, a footer at 770).
type Row = string | { text: string; x?: number; w?: number; y?: number; marks?: string; items?: Item[] };
const m = (text: string, marks: string): Row => ({ text, marks });

function page(rows: Row[], extra: Partial<IngestedPage> = {}): IngestedPage {
  let flow = 100;
  const lines = rows.map((row) => {
    const r = typeof row === 'string' ? { text: row } : row;
    const x = r.x ?? 40;
    const w = r.w ?? Math.min(440, r.text.length * 5);
    const top = r.y ?? flow;
    if (r.y == null) flow += 16;
    const items = r.items ?? [{ x, w, str: r.text }, ...(r.marks ? [{ x: 540, w: 12, str: r.marks }] : [])];
    const right = Math.max(...items.map((i) => i.x + i.w));
    return { bbox: [x, top, right, top + 10], items, text: items.map((i) => i.str).join(' ') };
  });
  return { page: 1, width: 600, height: 800, lines, rules: [], images: [], ...extra };
}
function doc(pages: IngestedPage[], extra: Partial<Ingested> = {}): Ingested {
  pages.forEach((p, i) => { p.page = i + 1; });
  return { kind: 'pdf', method: 'pdf-text', pageCount: pages.length, pages, sim: false, language: 'en', legacyFonts: [], warnings: [], ...extra };
}
const build = (qp: Row[], key: Row[]) => buildPaper({ qp: doc([page(qp)]), key: doc([page(key)]) });

const words = (blocks: SBlock[] = []) => blocks.map((b) => (b.type === 'text' ? b.text : `[${b.type}]`)).join('\n');
const points = (q: { points?: Question['points'] }) => (q.points ?? []).map((p) => words(p.content));
const numbers = (built: ReturnType<typeof buildPaper>) => built.paper.questions.map((q) => q.number);
const bottom = (box: number[]) => box[1] + box[3];

describe('page furniture (#10, #27)', () => {
  it('removes "P.T.O." footers but keeps words that contain the letters p, t, o', () => {
    const built = build(
      [m('1. Name one symptom of flu .', '1'), m('2. Why is a laptop easy to carry up to a hill ?', '1'), { text: '12/345 [ P.T.O.', y: 770 }, { text: 'P.T.O.', y: 785, x: 500 }],
      ['1. fever', '2. it is light'],
    );
    expect(numbers(built)).toEqual(['1', '2']);
    expect(words(built.paper.questions[0].content)).toBe('Name one symptom of flu .');
    expect(words(built.paper.questions[1].content)).toMatch(/laptop easy to carry up to a hill/);
    expect(built.blocks.some((b) => /P\.T\.O/.test(b.text))).toBe(false);
  });

  it('drops a running header at the page edge only, and never an "Or"', () => {
    const header: Row = { text: 'Model Test Paper', y: 30, x: 240, w: 120 };
    const or: Row = { text: 'Or', y: 720, x: 290, w: 14 };
    const qp = doc([
      page([header, m('1. (a) Define A .', '2'), or]),
      page([header, '(b) Define B .', m('2. (a) Define C .', '2'), or]),
      page([header, '(b) Define D .', m('3. (a) Define E .', '2'), or]),
      page([header, '(b) Define F .', m('4. Write the title of this paper .', '1'), 'Model Test Paper']),
    ]);
    const key = doc([page(['1. (a) aa', '(b) bb', '2. (a) cc', '(b) dd', '3. (a) ee', '(b) ff', '4. Model Test Paper'])]);
    const built = buildPaper({ qp, key });
    expect(numbers(built)).toEqual(['1', '2', '3', '4']);
    // "Or" closes three pages, which made it look like a footer: every alternative was lost
    for (const q of built.paper.questions.slice(0, 3)) expect(q.or, q.number).toBeDefined();
    expect(words(built.paper.questions[1].or!.content)).toBe('(b) Define D .');
    // the header is gone from the four page tops, the same words inside question 4 are not
    expect(built.blocks.filter((b) => b.doc === 'q' && b.text === 'Model Test Paper')).toHaveLength(1);
    expect(words(built.paper.questions[3].content)).toMatch(/Model Test Paper$/);
  });
});

describe('a Word paragraph with a line break (#11)', () => {
  it('reads a part whose text runs over a line break instead of failing', () => {
    const qp = doc([page(['1. Define these terms :', '(a) What is\nrefraction ?', '(b) What is reflection ? (2)'])], { kind: 'docx', method: 'docx', sim: true });
    const key = doc([page(['1. (a) bending of light', '(b) bouncing of light'])], { kind: 'docx', method: 'docx', sim: true });
    const built = buildPaper({ qp, key });
    const q1 = built.tree.groups[0].questions[0];
    expect(q1.parts.map((p) => p.text)).toEqual(['What is refraction ?', 'What is reflection ?']);
  });
});

describe('lines in an old non-Unicode font (#12)', () => {
  it('does not take ordinary science, code or vowel-less words for garbage', () => {
    for (const ok of ['Rhythm, myths', 'NaCl + KBr', 'if (a>b) print a|b', 'Heat it to 37°C', '(b) kWh', 'x > y', 'Cost : $5 per kg']) expect(isGarbled(ok), ok).toBe(false);
  });

  it('still flags real symbol soup, and uses the weaker signs only in a file that has such a font', () => {
    expect(isGarbled('g‘¶ … 3 KÊQ>o ] [ nyUmªH$ …')).toBe(true);
    expect(isGarbled('IÊS>–~')).toBe(true);
    expect(isGarbled('nyUmH KQTs dvhm', true)).toBe(true);
    expect(isGarbled('nyUmH KQTs dvhm')).toBe(false);
  });

  it('keeps such a line in its question', () => {
    const built = build([m('1. Spell these words :', '1'), 'Rhythm, myths'], ['1. rhythm']);
    expect(words(built.paper.questions[0].content)).toBe('Spell these words : Rhythm, myths');
    expect(built.blocks.some((b) => b.unreadable)).toBe(false);
  });
});

describe('option lines (#13)', () => {
  const built = build(
    [
      m('1. Which of these is a metal ?', '1'), '(B) wood (C) glass', '(D) air',
      m('2. Which of these is a gas ? (A) iron', '1'), '(B) wood (C) glass (D) air',
      m('3. The sun is a : (A) planet (B) star (C) moon (D) comet', '1'),
      m('4. Pick the true statement .', '1'), '(A) Both are true (B) Only the first is true and it explains', '(A) fully', '(C) Neither is true (D) Both are false',
    ],
    ['1. (B)', '2. (D)', '3. (B)', '4. (B)'],
  );
  const options = (n: number) => built.tree.groups[0].questions[n - 1].options!.map((o) => `${o.label}:${o.text}`);

  it('keeps the options of a line that does not open with the expected letter', () => {
    expect(options(1)).toEqual(['B:wood', 'C:glass', 'D:air']);
    expect(built.paper.questions[0].flags?.join(' ')).toMatch(/3 options were found/);
  });

  it('finds the first option at the end of the question line', () => {
    expect(options(2)).toEqual(['A:iron', 'B:wood', 'C:glass', 'D:air']);
    expect(words(built.paper.questions[1].content)).toBe('Which of these is a gas ?');
    expect(built.paper.questions[1].correct).toEqual([3]);
  });

  it('reads four options printed on the question line itself', () => {
    expect(options(3)).toEqual(['A:planet', 'B:star', 'C:moon', 'D:comet']);
    expect(built.paper.questions[2].type).toBe('mcq');
    expect(built.paper.questions[2].correct).toEqual([1]);
  });

  it('keeps a wrapped option line that happens to start with a letter in brackets', () => {
    expect(options(4)).toEqual(['A:Both are true', 'B:Only the first is true and it explains (A) fully', 'C:Neither is true', 'D:Both are false']);
  });
});

describe('options of a question that is not a plain MCQ (#14)', () => {
  const built = build(
    [
      m('1. Fill in the blank : the sun rises in the ____ .', '1'), '(A) east (B) west',
      m('2. Answer the following :', '1×2=2'),
      '(a) Which is the capital of India ?', '(A) Delhi (B) Pune (C) Goa (D) Agra',
      '(b) Which is the largest planet ?', '(A) Mars (B) Venus (C) Jupiter (D) Earth',
    ],
    ['1. east', '2. (a) (A)', '(b) (C)'],
  );

  it('leaves the options in the text when the question stays a written one', () => {
    const q1 = built.paper.questions[0];
    expect(q1.type).toBe('written');
    expect(words(q1.content)).toBe('Fill in the blank : the sun rises in the ____ .\n(A) east\n(B) west');
  });

  it('makes each part with options a choice question, whatever the stem says', () => {
    const parts = built.paper.questions.slice(1);
    expect(parts.map((q) => [q.number, q.type, q.marks, q.options?.length, q.correct])).toEqual([['2(a)', 'mcq', 1, 4, [0]], ['2(b)', 'mcq', 1, 4, [2]]]);
  });
});

describe('numbers that do not start a question (#15)', () => {
  it('reads "2.5 g" at the start of a wrapped line as a decimal', () => {
    expect(labelLine('2.5 g more than water .', false)).toBe('text');
    expect(labelLine('10.30 a.m. is the time .', false)).toBe('text');
    expect(labelLine('2. Define density .', false)).toBe('qstart');
    expect(labelLine('2) Define density .', false)).toBe('qstart');
    const built = build(
      [{ text: '1. Find the mass of a solution that weighs', w: 440 }, m('2.5 g more than water .', '2'), m('2. Define density .', '1')],
      ['1. 7.5 g', '2. mass in unit volume'],
    );
    expect(numbers(built)).toEqual(['1', '2']);
    expect(built.paper.questions[0].marks).toBe(2);
    expect(words(built.paper.questions[0].content)).toMatch(/weighs 2\.5 g more than water/);
    expect(built.warnings.filter((w) => w.level === 'error')).toEqual([]);
  });

  it('keeps a numbered list inside a question, and inside an answer, in its place', () => {
    const built = build(
      [m('1. Consider the statements :', '2'), { text: '1. Water is wet .', x: 70 }, { text: '2. Fire is cold .', x: 70 }, m('2. Define mass .', '1')],
      ['1. Any two of :', { text: '1) it flows', x: 70 }, { text: '2) it has no shape', x: 70 }, '2. Mass is matter .'],
    );
    expect(numbers(built)).toEqual(['1', '2']);
    expect(words(built.paper.questions[0].content)).toBe('Consider the statements : 1. Water is wet . 2. Fire is cold .');
    expect(points(built.paper.questions[0])).toEqual(['Any two of :', 'it flows', 'it has no shape']);
    expect(points(built.paper.questions[1])).toEqual(['Mass is matter .']);
    expect(built.unmatchedKeyRows).toEqual([]);
  });

  it('still starts a question at a lower number printed at the margin', () => {
    const built = build([m('5. Define mass .', '1'), m('3. Define force .', '1')], ['5. matter', '3. a push']);
    expect(numbers(built)).toEqual(['5', '3']);
  });
});

describe('where the questions start in a paper with no section headings (#16)', () => {
  it('keeps every section when the numbers start again at 1', () => {
    const built = build(
      [m('1. First of part one .', '1'), m('2. Second of part one .', '1'), m('3. Third of part one .', '1'), m('1. First of part two .', '1'), m('2. Second of part two .', '1')],
      ['1. a1', '2. a2', '3. a3', '1. b1', '2. b2'],
    );
    expect(built.paper.questions.map((q) => words(q.content))).toEqual([
      'First of part one .', 'Second of part one .', 'Third of part one .', 'First of part two .', 'Second of part two .',
    ]);
    // answers are taken in the order they are printed (#20)
    expect(built.paper.questions.map((q) => points(q)[0])).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    expect(new Set(built.paper.questions.map((q) => q.id)).size).toBe(5);
  });

  it('skips a numbered list of instructions, and says so', () => {
    const built = build(
      ['General Instructions :', '1. Write neatly .', '2. All questions are compulsory .', m('1. Define mass .', '1'), m('2. Define force .', '1'), m('3. Define work .', '1')],
      ['1. matter', '2. a push', '3. force times distance'],
    );
    expect(built.paper.questions.map((q) => words(q.content))).toEqual(['Define mass .', 'Define force .', 'Define work .']);
    expect(built.paper.warnings.join(' ')).toMatch(/2 numbered line\(s\) before question 1 were read as instructions/);
  });

  it('goes by the longest run of numbers when no marks are printed', () => {
    const built = build(['1. Write neatly .', '2. Use a pen .', '1. Define mass .', '2. Define force .', '3. Define work .'], ['1. matter', '2. a push', '3. force times distance']);
    expect(built.paper.questions.map((q) => words(q.content))).toEqual(['Define mass .', 'Define force .', 'Define work .']);
  });
});

describe('joining the key to the parts (#17, #18)', () => {
  it('leaves a part without an answer when the key has none for its letter', () => {
    const built = build(
      [m('1. Name the following :', '1×3=3'), '(a) the red planet', '(b) the largest planet', '(c) our star'],
      ['1. (a) Mars', '(c) Sun'],
    );
    const parts = built.tree.groups[0].questions[0].parts;
    expect(parts.map((p) => p.key?.answerText)).toEqual(['Mars', undefined, 'Sun']);
    expect(built.warnings.map((w) => w.message).join(' ')).toMatch(/Q1\(b\): no answer for this part/);
  });

  it('still matches by position when the key letters its rows differently', () => {
    const built = build(
      [m('1. Name the following :', '1×2=2'), '(a) the red planet', '(b) our star'],
      ['1. (i) Mars', '(ii) Sun'],
    );
    expect(built.tree.groups[0].questions[0].parts.map((p) => p.key?.answerText)).toEqual(['Mars', 'Sun']);
  });

  const choice = build(
    [m('1. (a) Define force .', '2'), m('(b) State its unit .', '3'), 'Or', '(a) Define work .', '(b) State the unit of work .'],
    ['1. (a) Force is a push or a pull', '(b) newton', 'Or', '(a) Work is force times distance', '(b) joule'],
  );

  it('takes every part after "OR" as the alternative', () => {
    const q1 = choice.paper.questions[0];
    expect(choice.paper.questions).toHaveLength(1);
    expect(q1.marks).toBe(5);
    expect(words(q1.content)).toBe('(a) Define force .\n(b) State its unit .');
    expect(words(q1.or!.content)).toBe('(a) Define work .\n(b) State the unit of work .');
  });

  it('gives each side of the "OR" its own answers', () => {
    const q1 = choice.paper.questions[0];
    expect(points(q1)).toEqual(['(a) Force is a push or a pull', '(b) newton']);
    expect(points(q1.or!)).toEqual(['(a) Work is force times distance', '(b) joule']);
    expect(choice.unmatchedKeyRows).toEqual([]);
  });

  it('marks the rectangles of the whole question and of every key row used', () => {
    const q1 = choice.paper.questions[0];
    // five lines, 16 apart from y = 100: the last one ends at 174 of 800
    expect(bottom(q1.src[0].box)).toBeGreaterThanOrEqual(174 / 800);
    expect(bottom(q1.keySrc[0].box)).toBeGreaterThanOrEqual(174 / 800);
  });
});

describe('the rectangle of a true/false question', () => {
  it('covers the statements, not only the line that opens it', () => {
    const built = build([m('1. State True or False :', '1×2=2'), '(a) Water is wet .', '(b) Fire is cold .'], ['1. (a) True', '(b) False']);
    const q1 = built.paper.questions[0];
    expect(q1.type).toBe('truefalse');
    expect(q1.src[0].box[1]).toBeLessThanOrEqual(100 / 800);
    expect(bottom(q1.src[0].box)).toBeGreaterThanOrEqual(142 / 800);
    expect(bottom(q1.keySrc[0].box)).toBeGreaterThanOrEqual(126 / 800);
  });
});

describe('a mark on the wrapped line of a part (#19)', () => {
  it('belongs to that part', () => {
    const built = build(
      ['1. Answer these questions :', { text: '(a) Name the longest river that flows through the', w: 440 }, m('country .', '2'), m('(b) Name the capital .', '3')],
      ['1. (a) Ganga', '(b) Delhi'],
    );
    expect(built.paper.questions.map((q) => [q.number, q.marks])).toEqual([['1(a)', 2], ['1(b)', 3]]);
    expect(built.totalMarks).toBe(5);
  });

  it('is the mark of the whole question when it is printed once, after the last part', () => {
    const built = build(
      ['1. Answer these questions :', '(a) Name the longest river .', { text: '(b) Name the capital of the country it flows', w: 440 }, m('through .', '3')],
      ['1. (a) Ganga', '(b) Delhi'],
    );
    expect(built.paper.questions.map((q) => [q.number, q.marks])).toEqual([['1', 3]]);
  });

  it('keeps "1×5=5" after the last part as the marks of the question', () => {
    const built = build(
      ['1. Fill in the blanks :', '(a) Ice is ____ .', { text: '(b) The longest river of the country is the one called', w: 440 }, m('____ .', '1×2=2')],
      ['1. (a) cold', '(b) Ganga'],
    );
    expect(built.paper.questions.map((q) => [q.number, q.marks])).toEqual([['1(a)', 1], ['1(b)', 1]]);
  });
});

describe('sections that start again at 1 (#20)', () => {
  const heading = (text: string): Row => ({ text, x: 260, w: 80 });
  const qp: Row[] = [
    heading('SECTION A'), m('1. Colour of the sky ?', '1'), m('2. Colour of grass ?', '1'),
    heading('SECTION B'), m('1. Colour of coal ?', '1'), m('2. Colour of milk ?', '1'),
  ];
  const answers = (built: ReturnType<typeof buildPaper>) => built.paper.questions.map((q) => `${q.section}${q.number}=${points(q)[0]}`);

  it('keeps the answers of each section apart when the key prints the headings', () => {
    const built = build(qp, ['SECTION A', '1. blue', '2. green', 'SECTION B', '1. black', '2. white']);
    expect(answers(built)).toEqual(['A1=blue', 'A2=green', 'B1=black', 'B2=white']);
    expect(built.unmatchedKeyRows).toEqual([]);
  });

  it('takes the answers in printed order when the key has no headings', () => {
    const built = build(qp, ['1. blue', '2. green', '1. black', '2. white']);
    expect(answers(built)).toEqual(['A1=blue', 'A2=green', 'B1=black', 'B2=white']);
  });

  it('does not give an answer of another section to a question the key leaves out', () => {
    const built = build(qp, ['SECTION A', '1. blue', 'SECTION B', '1. black', '2. white']);
    expect(answers(built)).toEqual(['A1=blue', 'A2=undefined', 'B1=black', 'B2=white']);
    const extra = build(qp, ['SECTION A', '1. blue', 'SECTION B', '1. black', '2. white', '3. red']);
    expect(answers(extra)).toEqual(['A1=blue', 'A2=undefined', 'B1=black', 'B2=white']);
    expect(extra.unmatchedKeyRows.map((r) => r.number)).toEqual(['3']);
  });

  it('still finds the answers when the key misses a heading and the numbers run on', () => {
    const running: Row[] = [heading('SECTION A'), m('1. Colour of the sky ?', '1'), heading('SECTION B'), m('2. Colour of coal ?', '1')];
    const built = build(running, ['SECTION A', '1. blue', '2. black']);
    expect(answers(built)).toEqual(['A1=blue', 'B2=black']);
  });

  it('reads "1. (a) ..." and "1. (b) ..." on two numbered lines as one answer', () => {
    const built = build([m('1. Name the following :', '1×2=2'), '(a) the red planet', '(b) our star'], ['1. (a) Mars', '1. (b) Sun']);
    expect(built.tree.groups[0].questions[0].parts.map((p) => p.key?.answerText)).toEqual(['Mars', 'Sun']);
  });
});

describe('a wrapped line that starts like an instruction or a column header (#21)', () => {
  const built = build(
    [
      { text: '1. Describe the water cycle and say what a student should', w: 440 }, m('Note about the changes of state in it .', '3'),
      m('2. Define mass .', '1'),
      'Answer any one of the following :',
      m('3. Define force .', '1'),
      { text: '4. Draw a table that has two wide and clearly ruled', w: 440 }, m('Column headings and fill it in .', '2'),
    ],
    ['1. evaporation', '2. matter', '3. a push', '4. a table'],
  );

  it('stays in the question, with its marks', () => {
    expect(words(built.paper.questions[0].content)).toBe('Describe the water cycle and say what a student should Note about the changes of state in it .');
    expect(built.paper.questions[0].marks).toBe(3);
    expect(words(built.paper.questions[3].content)).toBe('Draw a table that has two wide and clearly ruled Column headings and fill it in .');
    expect(built.paper.questions[3].marks).toBe(2);
  });

  it('is still an instruction for the next questions when the question above has ended', () => {
    expect(built.paper.sections[0].instruction).toBe('Answer any one of the following :');
    expect(words(built.paper.questions[1].content)).toBe('Define mass .');
  });

  it('labels only whole words that start with a capital', () => {
    expect(labelLine('Note : attempt all questions', false)).toBe('instruction');
    expect(labelLine('ANSWER ANY FIVE QUESTIONS', false)).toBe('instruction');
    expect(labelLine('answer in one sentence', false)).toBe('text');
    expect(labelLine('Notebooks are made of paper', false)).toBe('text');
    expect(labelLine('columns of the periodic table', false)).toBe('text');
  });
});

describe('a number in brackets at the end of a line (#22)', () => {
  const wide = (text: string): Row => ({ text, w: 400 });
  const lines = ['1. Solve the equation shown in figure (2)', '2. What happened in the great revolt (1857)', '3. Define inertia . (3)', '4. Define momentum . [5 marks]', '5. Evaluate f(2)', '6. Which of the statements (1) and (2)', '7. Define force .(2)', '8. A rod of length (5 m)'];

  it('is the marks only when it can be nothing else', () => {
    const blocks = buildBlocks(doc([page(lines.map(wide))]), 'q');
    expect(blocks.map((b) => b.marksText)).toEqual([null, null, '3', '5', null, null, '2', null]);
    expect(blocks.map((b) => b.text)).toEqual([lines[0], lines[1], '3. Define inertia .', '4. Define momentum .', lines[4], lines[5], '7. Define force .', lines[7]]);
  });

  it('follows the same rule in a Word file', () => {
    const blocks = buildBlocks(doc([page(lines)], { kind: 'docx', method: 'docx', sim: true }), 'q');
    expect(blocks.map((b) => b.marksText)).toEqual([null, null, '3', '5', null, null, '2', null]);
  });
});

describe('marks glued to the last word (#23)', () => {
  const first = (ingested: Ingested) => buildBlocks(ingested, 'q')[0];

  it('are not read from the end of an OCR line', () => {
    const b = first(doc([page([{ text: '1. Name the vitamin that is also called riboflavin or B2', w: 460 }])], { method: 'ocr' }));
    expect([b.text, b.marksText]).toEqual(['1. Name the vitamin that is also called riboflavin or B2', null]);
  });

  it('are read in a PDF only after a word that ends its sentence', () => {
    const line = (word: string): Row => ({ text: '', items: [{ x: 40, w: 300, str: '1. A clan is divided into' }, { x: 345, w: 150, str: word }] });
    const glued = first(doc([page([line('sibs.2')])]));
    expect([glued.text, glued.marksText]).toEqual(['1. A clan is divided into sibs.', '2']);
    const name = first(doc([page([line('B2')])]));
    expect([name.text, name.marksText]).toEqual(['1. A clan is divided into B2', null]);
  });
});

describe('ids (#24)', () => {
  it('gives three questions with one number three ids', () => {
    const built = build([m('1. First .', '1'), m('1. Second .', '1'), m('1. Third .', '1')], ['1. red', '1. green', '1. blue']);
    expect(built.paper.questions).toHaveLength(3);
    expect(new Set(built.paper.questions.map((q) => q.id)).size).toBe(3);
    expect(new Set(built.tree.groups[0].questions.map((q) => q.id)).size).toBe(3);
    expect(built.paper.questions.map((q) => points(q)[0])).toEqual(['red', 'green', 'blue']);
  });

  it('gives two sections with one letter two ids', () => {
    const heading: Row = { text: 'SECTION A', x: 260, w: 80 };
    const built = build([heading, m('1. First .', '1'), heading, m('2. Second .', '1')], ['1. a', '2. b']);
    expect(built.paper.sections.map((s) => s.id)).toEqual(['A', 'A-2']);
    expect(built.paper.questions.map((q) => q.section)).toEqual(['A', 'A-2']);
  });
});

describe('value points (#25)', () => {
  it('does not split at initials and abbreviations', () => {
    expect(splitValuePoints('Dr. B. R. Ambedkar drafted it. He chaired the committee.')).toEqual(['Dr. B. R. Ambedkar drafted it.', 'He chaired the committee.']);
    expect(splitValuePoints('See Fig. A for the shape; No. Two is wrong.')).toEqual(['See Fig. A for the shape;', 'No. Two is wrong.']);
  });

  it('splits at roman markers only when they count up from (i)', () => {
    expect(splitValuePoints('(i) Likeness (ii) Difference (iii) Interdependence')).toEqual(['Likeness', 'Difference', 'Interdependence']);
    // a point that wraps onto the next line is one point, not two (pilot answer key, 11 November 2026)
    expect(splitValuePoints('(i) Division of society into higher and lower layers\non the basis of wealth, power and prestige [2] (ii) It is universal [1] (iii) It is social [1]'))
      .toEqual(['Division of society into higher and lower layers on the basis of wealth, power and prestige [2]', 'It is universal [1]', 'It is social [1]']);
    expect(splitValuePoints('Any two:\n(i) family\n(ii) school')).toEqual(['Any two:', 'family', 'school']);
    expect(splitValuePoints('They are : (i) Likeness (ii) Difference')).toEqual(['They are :', 'Likeness', 'Difference']);
    expect(splitValuePoints('The current (i) is measured in ampere and the voltage (v) in volt')).toEqual(['The current (i) is measured in ampere and the voltage (v) in volt']);
  });

  it('keeps a name with initials as one value point of the question', () => {
    const built = build([m('1. Who drafted the Constitution ?', '4')], ['1. Dr. B. R. Ambedkar drafted it.']);
    expect(points(built.paper.questions[0])).toEqual(['Dr. B. R. Ambedkar drafted it.']);
  });
});

describe('"any N of M" (#26)', () => {
  const built = build(
    [
      m('1. State True or False ( any four ) :', '1×4=4'),
      '(a) Water is wet .', '(b) Fire is cold .', '(c) Ice is solid .', '(d) Steam is a gas .', '(e) Sand is a liquid .',
      m('2. Answer any two in one word :', '1×2=2'),
      '(a) capital of India', '(b) capital of Nepal', '(c) capital of Bhutan',
    ],
    ['1. (a) True', '(b) False', '(c) True', '(d) True', '(e) False', '2. (a) Delhi', '(b) Kathmandu', '(c) Thimphu'],
  );

  it('asks for four of five true/false statements', () => {
    const q1 = built.paper.questions[0];
    expect([q1.type, q1.marks, q1.attempt, q1.statements?.length]).toEqual(['truefalse', 4, 4, 5]);
  });

  it('keeps three parts worth "1×2=2" as one question where the best two count', () => {
    const q2 = built.paper.questions[1];
    expect(built.paper.questions).toHaveLength(2);
    expect([q2.number, q2.marks, q2.best]).toEqual(['2', 2, 2]);
    expect(q2.points!.map((p) => p.marks)).toEqual([1, 1, 1]);
    expect(q2.flags?.join(' ')).toMatch(/Any 2 of the 3 parts/);
    expect(built.totalMarks).toBe(6);
  });
});

describe('pictures (#28)', () => {
  it('gives a picture at the top of a page to the question that runs on from the page before', () => {
    const qp = doc([
      page([m('1. Label the parts of the flower shown on the next page .', '2')]),
      page([{ text: '2. Define petal .', y: 200, marks: '1' }], { images: [{ bbox: [100, 60, 300, 160], name: 'image' }] }),
    ]);
    const built = buildPaper({ qp, key: doc([page(['1. sepal and petal', '2. a coloured leaf'])]) });
    const [q1, q2] = built.paper.questions;
    expect(q1.content.filter((b) => b.type === 'figure').map((b) => b.src?.page)).toEqual([2]);
    expect(q1.src.map((s) => s.page)).toEqual([1, 2]);
    expect(q2.content.some((b) => b.type === 'figure')).toBe(false);
  });

  it('says so when a picture stands before the first question, but not for a frame round text', () => {
    const crest = buildPaper({ qp: doc([page([m('1. Define sepal .', '1')], { images: [{ bbox: [400, 20, 500, 80], name: 'image' }] })]), key: doc([page(['1. a green leaf'])]) });
    expect(crest.paper.warnings.join(' ')).toMatch(/A picture on page 1 of the question paper/);
    const frame = buildPaper({
      qp: doc([page(['Write in ink .', m('1. Define sepal .', '1')], { images: [{ bbox: [30, 95, 560, 113], name: 'drawing' }] })]),
      key: doc([page(['1. a green leaf'])]),
    });
    expect(frame.paper.warnings).toEqual([]);
  });

  it('shows a drawing in the key with the answer it belongs to', () => {
    const key = doc([page(['1. A labelled diagram :', { text: '2. A petal is a coloured leaf .', y: 260 }], { images: [{ bbox: [100, 130, 300, 230], name: 'image' }] })]);
    const built = buildPaper({ qp: doc([page([m('1. Draw a flower .', '2'), m('2. Define petal .', '1')])]), key });
    const [q1, q2] = built.paper.questions;
    expect(bottom(q1.keySrc[0].box)).toBeGreaterThanOrEqual(230 / 800);
    expect(q2.keySrc[0].box[1]).toBeGreaterThan(230 / 800);
  });
});

// ---- second review round: what the first set of fixes still got wrong ----

describe('marks in brackets after a sentence that ends in a common word (#22)', () => {
  // "no." at the end of "yes or no." is the word, not the abbreviation of "number"
  const sentences = ['1. Complete the following table. (3)', '2. Label the figure. (2)', '3. Answer in one word only. (1)', '4. Balance the reaction. (2)', '5. Give one example of each case. (2)', '6. Explain it step by step. (3)', '7. Answer yes or no. (1)', '8. Write Yes or No. (1)', '9. Is it a metal? Say yes/no. (1)'];
  const marks = ['3', '2', '1', '2', '2', '3', '1', '1', '1'];
  const references = ['7. Solve the equation shown in Fig. (2)', '8. Use the result of eqn. (3)', '9. Look at the table (2)', '10. See Q. No. (4)', '11. Use the data of table no. (2)'];

  it('reads them as marks in a PDF and in a Word file', () => {
    const pdf = buildBlocks(doc([page(sentences.map((text) => ({ text, w: 400 })))]), 'q');
    expect(pdf.map((b) => b.marksText)).toEqual(marks);
    expect(pdf.map((b) => b.text)).toEqual(sentences.map((s) => s.replace(/ \(\d\)$/, '')));
    const docx = buildBlocks(doc([page(sentences)], { kind: 'docx', method: 'docx', sim: true }), 'q');
    expect(docx.map((b) => b.marksText)).toEqual(marks);
  });

  it('still leaves a number that the sentence refers to, also after an abbreviation with a full stop', () => {
    const pdf = buildBlocks(doc([page(references.map((text) => ({ text, w: 400 })))]), 'q');
    expect(pdf.map((b) => [b.text, b.marksText])).toEqual(references.map((r) => [r, null]));
    const docx = buildBlocks(doc([page(references)], { kind: 'docx', method: 'docx', sim: true }), 'q');
    expect(docx.map((b) => b.marksText)).toEqual(references.map(() => null));
  });

  it('takes both marks columns of a Word key row, the split and the total (pilot key, 11 November 2026)', () => {
    const rows = ['(ii) Example: family / friends / play group\t1×2\t2', '(iii) The role of women changes\t2+1+1\t4', 'Total\t40', 'Chapter 3\tpage 12'];
    const blocks = buildBlocks(doc([page(rows)], { kind: 'docx', method: 'docx', sim: true }), 'k');
    expect(blocks.map((b) => [b.text, b.marksText])).toEqual([
      ['(ii) Example: family / friends / play group', '1×2 2'],
      ['(iii) The role of women changes', '2+1+1 4'],
      ['Total', '40'],
      ['Chapter 3\tpage 12', null],
    ]);
  });

  it('gives the question its marks', () => {
    const built = build([{ text: '1. Complete the following table. (3)', w: 400 }, { text: '2. Is iron a metal? Answer yes or no. (1)', w: 400 }], ['1. the table', '2. yes']);
    const [q1, q2] = built.paper.questions;
    expect([words(q1.content), q1.marks]).toEqual(['Complete the following table.', 3]);
    expect([words(q2.content), q2.marks]).toEqual(['Is iron a metal? Answer yes or no.', 1]);
  });
});

describe('a line with no items (#23)', () => {
  it('is skipped instead of failing', () => {
    const empty: IngestedPage = { page: 1, width: 600, height: 800, lines: [{ bbox: [40, 100, 200, 110], items: [], text: '1. Define mass .' }], rules: [], images: [] };
    expect(buildBlocks(doc([empty]), 'q')).toEqual([]);
  });
});

describe('page furniture among the pictures (#28)', () => {
  const figures = (built: ReturnType<typeof buildPaper>) => built.paper.questions.map((q) => q.content.filter((b) => b.type === 'figure').length);
  const pages = (built: ReturnType<typeof buildPaper>) => built.paper.questions.map((q) => q.src.map((s) => s.page));
  const three = (images: IngestedPage['images']) =>
    buildPaper({
      qp: doc([1, 2, 3].map((n) => page([m(`${n}. Define thing number ${n} .`, '1')], { images: images.map((i) => ({ ...i })) }))),
      key: doc([page(['1. one', '2. two', '3. three'])]),
    });

  it('does not give a border frame on every page to the last question of the page before', () => {
    const built = three([{ bbox: [20, 20, 580, 780], name: 'drawing' }]);
    expect(figures(built)).toEqual([0, 0, 0]);
    expect(pages(built)).toEqual([[1], [2], [3]]);
    expect(built.paper.warnings).toEqual([]);
  });

  it('does not give a logo in the header of every page to a question, and does not report it', () => {
    const built = three([{ bbox: [260, 10, 340, 60], name: 'image' }]);
    expect(figures(built)).toEqual([0, 0, 0]);
    expect(pages(built)).toEqual([[1], [2], [3]]);
    expect(built.paper.warnings).toEqual([]);
  });

  it('reports a single picture in the margin of a later page instead of attaching it', () => {
    const qp = doc([
      page([m('1. Define sepal .', '1')]),
      page([{ text: '2. Define petal .', y: 200, marks: '1' }], { images: [{ bbox: [260, 10, 340, 60], name: 'image' }] }),
    ]);
    const built = buildPaper({ qp, key: doc([page(['1. a green leaf', '2. a coloured leaf'])]) });
    expect(figures(built)).toEqual([0, 0]);
    expect(pages(built)).toEqual([[1], [2]]);
    expect(built.paper.warnings.join(' ')).toMatch(/A picture on page 2 of the question paper is in no question/);
  });

  it('does not give a footer logo, a watermark or a low border to the question above it on every page', () => {
    // each of these has a question line above it on its page, so the question would be the nearest one
    for (const bbox of [[260, 740, 340, 790], [200, 300, 400, 500], [20, 104, 580, 780]]) {
      const built = three([{ bbox, name: 'image' }]);
      expect([bbox, figures(built)]).toEqual([bbox, [0, 0, 0]]);
      expect(pages(built)).toEqual([[1], [2], [3]]);
      expect(built.paper.warnings).toEqual([]);
    }
    const both = three([{ bbox: [260, 740, 340, 790], name: 'image' }, { bbox: [200, 300, 400, 500], name: 'image' }]);
    expect(figures(both)).toEqual([0, 0, 0]);
    expect(both.paper.warnings).toEqual([]);
  });

  it('still gives a picture that is on one page only to the question above it', () => {
    const qp = doc([1, 2, 3].map((n) => page([m(`${n}. Define thing number ${n} .`, '1')], n === 2 ? { images: [{ bbox: [200, 300, 400, 500], name: 'image' }] } : {})));
    const built = buildPaper({ qp, key: doc([page(['1. one', '2. two', '3. three'])]) });
    expect(figures(built)).toEqual([0, 1, 0]);
  });

  it('gives a labelled diagram at the top of a page to the question that runs on, and does not take it for a frame', () => {
    const qp = doc([
      page([m('1. Name the parts marked in the diagram on the next page .', '2')]),
      page([{ text: 'sepal', x: 120, y: 100 }, { text: 'petal', x: 120, y: 130 }, { text: '2. Define petal .', y: 200, marks: '1' }], { images: [{ bbox: [100, 60, 300, 160], name: 'drawing' }] }),
    ]);
    const built = buildPaper({ qp, key: doc([page(['1. sepal and petal', '2. a coloured leaf'])]) });
    const [q1, q2] = built.paper.questions;
    expect(q1.content.filter((b) => b.type === 'figure').map((b) => b.src?.page)).toEqual([2]);
    expect(q1.src.map((s) => s.page)).toEqual([1, 2]);
    expect(words(q1.content)).toMatch(/sepal/);
    expect(q2.content.some((b) => b.type === 'figure')).toBe(false);
    expect(built.paper.warnings).toEqual([]);
  });

  it('still drops a box drawn round the next question at the top of a page', () => {
    const qp = doc([
      page([m('1. Define sepal .', '1')]),
      page([{ text: '2. Define petal .', y: 100, marks: '1' }], { images: [{ bbox: [30, 90, 570, 120], name: 'drawing' }] }),
    ]);
    const built = buildPaper({ qp, key: doc([page(['1. a green leaf', '2. a coloured leaf'])]) });
    expect(figures(built)).toEqual([0, 0]);
    expect(pages(built)).toEqual([[1], [2]]);
    expect(built.paper.warnings).toEqual([]);
  });
});

describe('an alternative without a letter, in the key (#18)', () => {
  it('gives the text after "Or" to the alternative, also after a lettered answer', () => {
    const built = build(
      [m('1. (a) Define force .', '2'), 'Or', 'Define work .'],
      ['1. (a) Force is a push', 'Or', 'Work is force times distance'],
    );
    const q1 = built.paper.questions[0];
    expect(points(q1)).toEqual(['Force is a push']);
    expect(points(q1.or!)).toEqual(['Work is force times distance']);
    expect(built.unmatchedKeyRows).toEqual([]);
    expect(built.warnings.map((w) => w.message).join(' ')).not.toMatch(/no answer for this part/);
  });

  it('gives it to a lettered alternative when the key leaves the letter out', () => {
    const built = build(
      [m('1. (a) Define force .', '2'), 'Or', '(b) Define work .'],
      ['1. (a) Force is a push', 'Or', 'Work is force times distance'],
    );
    const q1 = built.paper.questions[0];
    expect(points(q1)).toEqual(['Force is a push']);
    expect(points(q1.or!)).toEqual(['Work is force times distance']);
    expect(built.unmatchedKeyRows).toEqual([]);
  });

  const quiet = (built: ReturnType<typeof buildPaper>) => {
    expect(built.unmatchedKeyRows).toEqual([]);
    expect(built.warnings.map((w) => w.message).join(' ')).not.toMatch(/no answer for this part|did not match/);
  };

  it('gives roman-numbered points after "Or" to the alternative, not to the answer above', () => {
    for (const first of ['1. (a) Force is a push', '1. Force is a push']) {
      const built = build(
        [m(first.startsWith('1. (a)') ? '1. (a) Define force .' : '1. Define force .', '2'), 'Or', 'Define work .'],
        [first, 'Or', '(i) Work is force', '(ii) times distance'],
      );
      const q1 = built.paper.questions[0];
      expect(points(q1)).toEqual(['Force is a push']);
      expect(points(q1.or!)).toEqual(['Work is force', 'times distance']);
      quiet(built);
    }
  });

  it('keeps roman-numbered points under a lettered answer when no "Or" stands before them', () => {
    const built = build(
      [m('1. (a) Define force .', '2'), 'Or', '(b) Define work .'],
      ['1. (a) Force is a push', '(i) or a pull', '(ii) on a body', 'Or', '(b) Work is force times distance'],
    );
    const q1 = built.paper.questions[0];
    expect(points(q1).join(' ')).toMatch(/Force is a push.*or a pull.*on a body/);
    expect(points(q1.or!)).toEqual(['Work is force times distance']);
    quiet(built);
  });

  it('gives each roman row to its part when the alternative in the paper has those parts', () => {
    const built = build(
      [m('1. Define force .', '2'), 'Or', '(i) Define work .', '(ii) Define power .'],
      ['1. Force is a push', 'Or', '(i) Work is force times distance', '(ii) Power is the rate of work'],
    );
    const q1 = built.paper.questions[0];
    expect(points(q1)).toEqual(['Force is a push']);
    expect(points(q1.or!).join(' ')).toMatch(/Work is force times distance.*Power is the rate of work/);
    quiet(built);
  });

  it('gives each side its own list of roman points when the question has no parts', () => {
    // the usual marking scheme: every answer is a list "(i) ... (ii) ...", also on both sides of an "OR"
    const built = build(
      [m('1. Explain the water cycle in two steps .', '2'), 'OR', 'Explain how a cloud forms in two steps .'],
      ['1. (i) Water evaporates', '(ii) It falls as rain', 'OR', '(i) Vapour rises', '(ii) It cools into drops'],
    );
    const q1 = built.paper.questions[0];
    expect(points(q1)).toEqual(['Water evaporates', 'It falls as rain']);
    expect(points(q1.or!)).toEqual(['Vapour rises', 'It cools into drops']);
    expect((q1.flags ?? []).join(' ')).not.toMatch(/No answer was found/);
    quiet(built);
  });

  it('splits roman points that the key prints on one line', () => {
    const built = build(
      [m('1. What is evaporation ?', '2'), m('2. Define force .', '1')],
      ['1. (i) A liquid turns into vapour. (ii) It happens below the boiling point.', '2. A push or a pull'],
    );
    expect(points(built.paper.questions[0])).toEqual(['A liquid turns into vapour.', 'It happens below the boiling point.']);
    expect(built.paper.questions[0].points!.map((p) => p.marks)).toEqual([1, 1]);
    quiet(built);
  });

  it('keeps a second accepted answer that the key prints after "Or" where the paper has no OR', () => {
    const lettered = build(
      ['1. Answer these :', m('(a) Define force .', '2'), m('(b) Define work .', '2')],
      ['1. (a) Force is a push', 'Or', 'Force is a pull', '(b) Work is force times distance'],
    );
    const a = lettered.paper.questions.find((q) => q.number === '1(a)')!;
    const b = lettered.paper.questions.find((q) => q.number === '1(b)')!;
    expect(points(a)).toEqual(['Force is a push Or Force is a pull']);
    expect(points(b)).toEqual(['Work is force times distance']);
    quiet(lettered);

    const plain = build([m('1. Define force .', '2')], ['1. Force is a push', 'Or', 'Force is a pull']);
    expect(points(plain.paper.questions[0])).toEqual(['Force is a push Or Force is a pull']);
    expect(plain.paper.questions[0].or).toBeUndefined();
    quiet(plain);
  });
});

describe('an instruction right after a full-width line (#21)', () => {
  it('is not glued onto the last option of the question above', () => {
    const built = build(
      [
        m('1. Which is a metal ?', '1'),
        { text: '(A) iron (B) wood (C) glass which is clear (D) the air around us', w: 440 },
        'Answer any one of the following :',
        m('2. Define mass .', '1'),
      ],
      ['1. (A)', '2. matter'],
    );
    expect(built.tree.groups[0].questions[0].options!.map((o) => o.text)).toEqual(['iron', 'wood', 'glass which is clear', 'the air around us']);
    expect(built.paper.sections[0].instruction).toBe('Answer any one of the following :');
  });

  it('is not glued onto a question whose last line runs to the edge', () => {
    const built = build(
      [{ text: '1. Describe the water cycle and the changes of state in it', w: 440 }, 'Answer any one of the following :', m('2. Define mass .', '1')],
      ['1. evaporation', '2. matter'],
    );
    expect(words(built.paper.questions[0].content)).toBe('Describe the water cycle and the changes of state in it');
    expect(built.paper.sections[0].instruction).toBe('Answer any one of the following :');
  });
});

describe('marks printed on only some of the parts (#19)', () => {
  it('are not added up into a mark for the question', () => {
    const built = build(
      ['1. Answer these questions :', m('(a) Name a river .', '2'), m('(b) Name a city .', '2'), '(c) Name a hill .'],
      ['1. (a) Ganga', '(b) Delhi', '(c) Nandi'],
    );
    const q1 = built.paper.questions[0];
    expect(built.paper.questions).toHaveLength(1);
    expect(q1.marks).toBe(0);
    expect(q1.flags?.join(' ')).toMatch(/No marks were found for this question/);
  });

  it('are not the mark of the question when only a part that is not the last has one', () => {
    const built = build(
      ['1. Answer these questions :', m('(a) Name a river .', '2'), '(b) Name a city .', '(c) Name a hill .'],
      ['1. (a) Ganga', '(b) Delhi', '(c) Nandi'],
    );
    expect(built.paper.questions[0].marks).toBe(0);
    expect(built.paper.questions[0].flags?.join(' ')).toMatch(/No marks were found for this question/);
  });
});

describe('options printed under a question whose parts follow (#14)', () => {
  const list = '(A) east\n(B) west\n(C) north\n(D) south';

  it('stay with the stem when the parts become questions of their own', () => {
    const built = build(
      ['1. Choose from the list and answer :', '(A) east (B) west (C) north (D) south', m('(a) Where does the sun rise ?', '1'), m('(b) Where does the sun set ?', '1')],
      ['1. (a) east', '(b) west'],
    );
    expect(built.paper.questions.map((q) => [q.number, q.shared])).toEqual([['1(a)', 'S1'], ['1(b)', 'S1']]);
    expect(words(built.paper.shared[0].content)).toBe('Choose from the list and answer :\n' + list);
  });

  it('stay with the stem when only the options are printed on the question line', () => {
    const built = build(
      ['1. (A) east (B) west (C) north (D) south', m('(a) Where does the sun rise ?', '1'), m('(b) Where does the sun set ?', '1')],
      ['1. (a) east', '(b) west'],
    );
    expect(words(built.paper.shared[0]?.content)).toBe(list);
    expect(built.paper.questions.map((q) => q.shared)).toEqual(['S1', 'S1']);
  });

  it('stay in the text of a true/false question with several statements', () => {
    const built = build(
      [m('1. State True or False about these directions :', '1×2=2'), '(A) east (B) west (C) north (D) south', '(a) The sun rises in (A) .', '(b) The sun sets in (C) .'],
      ['1. (a) True', '(b) False'],
    );
    const q1 = built.paper.questions[0];
    expect(q1.type).toBe('truefalse');
    expect(words(q1.content)).toBe('State True or False about these directions :\n' + list);
  });
});
