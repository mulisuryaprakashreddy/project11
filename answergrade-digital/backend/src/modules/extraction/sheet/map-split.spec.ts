// A split sheet's reading -> the Sheet structure. The readings are written by hand in the shape
// ai/extract.py returns, so no Python is needed.
import type { Paper, Question } from '../../../common/structure/types.js';
import { mapSplit, type SplitReading } from './map-split.js';

function question(number: string, extra: Partial<Question> = {}): Question {
  return { id: 'q' + number.replace(/\W/g, ''), number, section: 'A', type: 'written', marks: 2, content: [], src: [], keySrc: [], points: [], ...extra };
}
function paperOf(questions: Question[]): Paper {
  return {
    version: 2, title: 'Test', code: 'T', totalMarks: null, language: 'en',
    documents: { qp: { label: 'Question paper', pages: 1 }, key: { label: 'Answer key', pages: 1 } },
    sections: [{ id: 'A', title: '', instruction: '', printedTotal: null }],
    shared: [], questions,
  };
}
type Line = SplitReading['answers'][string]['lines'][number];
const line = (text: string, top: number, extra: Partial<Line> = {}): Line => ({ page: 1, box: [0.1, top, 0.5, 0.03], text, ...extra });
function reading(answers: SplitReading['answers']): SplitReading {
  return { reader: 'paddleocr-vl', formulaReader: 'texteller', pages: [{ page: 1, width: 1240, height: 1754 }], answers, read: { words: 0, formulas: 0 }, seconds: 0 };
}

describe('mapSplit', () => {
  it('files every line under the question its answer was cut out for', () => {
    const sheet = mapSplit(paperOf([question('1'), question('2')]), reading({
      '1': { question: 1, lines: [line('Socialisation', 0.1)], figures: [] },
      '2': { question: 2, lines: [line('3 kinds of family', 0.2), line('1. joint', 0.24)], figures: [] },
    }));
    expect(sheet.answers.q1.blocks).toMatchObject([{ type: 'text', text: 'Socialisation' }]);
    // a number inside an answer is never a question here: the cut was made before anything was read
    expect(sheet.answers.q2.blocks.map((b) => (b.type === 'text' ? b.text : ''))).toEqual(['3 kinds of family', '1. joint']);
    expect(sheet.unassigned).toEqual([]);
    expect(sheet.reader).toBe('paddleocr-vl + texteller');
  });

  it('keeps a formula as LaTeX, an unreadable one as a cut-out and a drawing as a picture, in the order on the page', () => {
    const sheet = mapSplit(paperOf([question('1')]), reading({
      '1': {
        question: 1,
        lines: [line('', 0.3, { latex: 'x=\\frac{1}{2}', conf: 0.99 }), line('so', 0.1, { low: true }), line('', 0.4, { cut: true })],
        figures: [{ page: 1, box: [0.2, 0.2, 0.3, 0.08] }],
      },
    }));
    expect(sheet.answers.q1.blocks).toMatchObject([
      { type: 'text', text: 'so', conf: 'low' },
      { type: 'figure', kind: 'diagram' },
      { type: 'formula', latex: 'x=\\frac{1}{2}' },
      { type: 'figure', kind: 'crop' },
    ]);
  });

  it('moves to part (b) of the same number when the student writes it', () => {
    const sheet = mapSplit(paperOf([question('20(a)'), question('20(b)')]), reading({
      '20': { question: 20, lines: [line('(a) first', 0.1), line('more', 0.14), line('(b) second', 0.18)], figures: [] },
    }));
    expect(sheet.answers.q20a.blocks.map((b) => (b.type === 'text' ? b.text : ''))).toEqual(['first', 'more']);
    expect(sheet.answers.q20b.blocks.map((b) => (b.type === 'text' ? b.text : ''))).toEqual(['second']);
  });

  it('files an answer that was cut out for a part under that part, whatever its lines start with', () => {
    const sheet = mapSplit(paperOf([question('20(a)'), question('20(b)')]), reading({
      '20a': { question: 20, part: 'a', lines: [line('x = 4', 0.1)], figures: [] },
      '20b': { question: 20, part: 'b', lines: [line('y = 3', 0.2), line('so y is 3', 0.24)], figures: [] },
    }));
    expect(sheet.answers.q20a.blocks).toMatchObject([{ text: 'x = 4' }]);
    expect(sheet.answers.q20b.blocks).toMatchObject([{ text: 'y = 3' }, { text: 'so y is 3' }]);
  });

  it('leaves writing under no question of the paper to the teacher', () => {
    const sheet = mapSplit(paperOf([question('1')]), reading({
      unnumbered: { question: null, lines: [line('Name: Ravi', 0.02)], figures: [] },
      '9': { question: 9, lines: [line('stray', 0.5)], figures: [] },
    }));
    expect(sheet.answers).toEqual({});
    expect(sheet.unassigned.map((u) => u.hint)).toEqual(['Written before the first question number.', 'Written under the number 9, which is not in the paper.']);
  });

  it('marks against the alternative when the answer starts with OR', () => {
    const or = { content: [], src: [], keySrc: [], points: [{ id: 'p1', marks: 2, content: [] }] } as unknown as Question['or'];
    const sheet = mapSplit(paperOf([question('1', { or })]), reading({ '1': { question: 1, lines: [line('OR it is a norm', 0.1)], figures: [] } }));
    expect(sheet.answers.q1.alt).toBe(1);
    expect(sheet.answers.q1.ticks).toEqual([null]);
  });
});
