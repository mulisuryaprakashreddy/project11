import { aligned, answerOf, earned, emptyAnswer, got, suggested, markedStatus, ORPHAN_HINT, stateOf, waiting, withoutPoints } from './marks.js';
import type { Answer, Block, Paper, Question, Sheet } from './types.js';

const text = (t: string): Block => ({ type: 'text', text: t, src: { doc: 'sheet', page: 1, box: [0.1, 0.1, 0.5, 0.03] } });
const written = (id: string, marks: number, points: number[]): Question => ({
  id, number: id.slice(1), section: 'A', type: 'written', marks, content: [], src: [], keySrc: [],
  points: points.map((m) => ({ content: [text('point')], marks: m, by: 'ai' as const })),
});
const paperOf = (...questions: Question[]): Paper => ({
  version: 2, title: '', code: '', totalMarks: null, language: 'en',
  documents: { qp: { label: '', pages: 1 }, key: { label: '', pages: 1 } },
  sections: [{ id: 'A', title: '', instruction: '', printedTotal: null }], shared: [], questions,
});
const answer = (over: Partial<Answer>): Answer => ({ alt: 0, page: 1, blocks: [], ticks: [], final: null, approved: false, ...over });
const sheetOf = (answers: Record<string, Answer>): Sheet => ({ version: 2, pages: 1, reader: 'paddleocr-vl', answers, unassigned: [] });

describe('blank answers', () => {
  it('have one waiting tick per value point', () => {
    const q = written('q1', 3, [1, 1, 1]);
    expect(emptyAnswer(q).ticks).toEqual([null, null, null]);
    expect(answerOf(sheetOf({}), q).ticks).toEqual([null, null, null]);
    expect(emptyAnswer({ ...q, type: 'mcq' }).ticks).toEqual([]);
  });
});

describe('aligned', () => {
  const q = written('q1', 3, [1, 1, 1]);

  it('keeps the approval of a blank answer that was stored without ticks', () => {
    const sheet = aligned(sheetOf({ q1: answer({ ticks: [], approved: true }) }), paperOf(q));
    expect(sheet.answers.q1).toMatchObject({ ticks: [null, null, null], approved: true });
  });

  it('un-approves an attempted answer that was marked against other value points', () => {
    const sheet = aligned(sheetOf({ q1: answer({ blocks: [text('x')], ticks: [true, true], approved: true }) }), paperOf(q));
    expect(sheet.answers.q1).toMatchObject({ ticks: [null, null, null], approved: false });
  });

  it('leaves an answer alone when the ticks fit, and does not touch the stored sheet', () => {
    const stored = sheetOf({ q1: answer({ blocks: [text('x')], ticks: [true, false, null], approved: true }) });
    const copy = structuredClone(stored);
    expect(aligned(stored, paperOf(q))).toEqual(copy);
    expect(stored).toEqual(copy);
  });

  it('moves the writing of a question that is no longer in the paper to the unmatched writing', () => {
    const stored = sheetOf({ q1: answer({ blocks: [text('kept')], ticks: [null, null, null] }), q9: answer({ blocks: [text('orphan')] }), q8: answer({}) });
    const sheet = aligned(stored, paperOf(q));
    expect(Object.keys(sheet.answers)).toEqual(['q1']);
    expect(sheet.unassigned).toEqual([{ page: 1, hint: ORPHAN_HINT, blocks: [text('orphan')] }]);
  });

  it('goes back to the main question when the OR was removed', () => {
    const sheet = aligned(sheetOf({ q1: answer({ alt: 1, blocks: [text('x')], ticks: [null, null, null] }) }), paperOf(q));
    expect(sheet.answers.q1.alt).toBe(0);
  });
});

describe('markedStatus', () => {
  const paper = paperOf(written('q1', 1, [1]), written('q2', 1, [1]));
  const done = answer({ ticks: [null], approved: true });

  it('is approved only when every counted answer is', () => {
    expect(markedStatus(paper, sheetOf({ q1: done, q2: done }))).toBe('APPROVED');
    expect(markedStatus(paper, sheetOf({ q1: done }))).toBe('EVALUATED');
  });

  it('sends a sheet with unmatched writing back to the text check', () => {
    const sheet = { ...sheetOf({ q1: done, q2: done }), unassigned: [{ page: 1, hint: ORPHAN_HINT, blocks: [text('x')] }] };
    expect(markedStatus(paper, sheet)).toBe('CHECK');
  });
});

describe('an attempted written answer with nothing to tick', () => {
  const q = written('q1', 5, []);
  const attempted = answer({ blocks: [text('a long answer')] });

  it('waits for the teacher instead of counting as judged with 0', () => {
    expect(waiting(q, attempted)).toBe(5);
    expect(stateOf(q, attempted)).toBe('waiting');
    expect(waiting(written('q1', 5, [0, 0]), answer({ blocks: [text('x')], ticks: [null, null] }))).toBe(5);
  });

  it('is settled by typed final marks, and a blank one never waits', () => {
    expect(waiting(q, { ...attempted, final: 3 })).toBe(0);
    expect(stateOf(q, { ...attempted, final: 3 })).toBe('ready');
    expect(waiting(q, answer({}))).toBe(0);
  });
});

describe('got', () => {
  it('is never more than the question is worth after its marks were lowered', () => {
    const q = written('q1', 3, [3]);
    expect(got(q, answer({ blocks: [text('x')], ticks: [true], final: 5 }))).toBe(3);
    expect(got(q, answer({ blocks: [text('x')], ticks: [true], final: 2 }))).toBe(2);
    expect(got({ ...q, type: 'mcq' }, answer({ blocks: [text('x')], auto: 4 }))).toBe(3);
  });
});

describe('withoutPoints (what stops a paper from being confirmed)', () => {
  it('names written questions worth marks that have no value point worth marks, on either side of an OR', () => {
    const q3 = { ...written('q3', 2, [2]), or: { content: [], points: [] } };
    const q4 = { ...written('q4', 2, []), or: { content: [], points: [{ content: [text('point')], marks: 2, by: 'ai' as const }] } };
    const paper = paperOf(written('q1', 2, [1, 1]), written('q2', 5, []), q3, q4, written('q5', 3, [0, 0]));
    expect(withoutPoints(paper)).toEqual(['2', '3 (OR)', '4', '5']);
  });

  it('leaves out objective questions and questions worth nothing', () => {
    const paper = paperOf(written('q1', 0, []), { ...written('q2', 1, []), type: 'mcq', options: [], correct: [] });
    expect(withoutPoints(paper)).toEqual([]);
  });
});

describe('marks the judge gave for part of a value point', () => {
  it('counts a number as the marks of that point, never more than the point', () => {
    expect([earned(true, 3), earned(false, 3), earned(null, 3), earned(2, 3), earned(5, 3), earned(-1, 3)]).toEqual([3, 0, 0, 2, 3, 0]);
    const q = { id: 'q', number: '1', section: 'A', type: 'written', marks: 3, content: [], src: [], keySrc: [],
      points: [{ content: [], marks: 3, by: 'ai' }] } as unknown as Question;
    const a = { ...emptyAnswer(q), blocks: [{ type: 'text', text: 'x' }], ticks: [2] } as Answer;
    expect(suggested(q, a)).toBe(2);
    expect(waiting(q, a)).toBe(0);
  });
});
