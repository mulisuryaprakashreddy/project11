import { BadRequestException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Paper } from '../../common/structure/types.js';
import { buildPaper } from '../extraction/paper/build-paper.js';
import { checkedPaper } from './paper-check.js';

// a real paper, exactly as extraction produces it
const real = buildPaper(JSON.parse(readFileSync(resolve('test/fixtures/nios-331.json'), 'utf8'))).paper;
const send = (edit: (p: any) => void) => {
  // through JSON, as the editor sends it
  const paper = JSON.parse(JSON.stringify(real));
  edit(paper);
  return () => checkedPaper(paper, real);
};
const first = (p: Paper, type: string) => p.questions.find((q) => q.type === type)!;

describe('checkedPaper', () => {
  it('accepts a paper as extraction produced it and keeps what describes the files', () => {
    const saved = send((p) => { p.version = 99; p.language = 'xx'; p.documents = {}; })();
    expect(saved.questions).toHaveLength(real.questions.length);
    expect(saved).toMatchObject({ version: real.version, language: real.language, documents: real.documents });
  });

  it('accepts optional fields sent as null', () => {
    expect(send((p) => { p.tf = null; p.questions[0].or = null; p.questions[0].best = null; p.questions[0].shared = null; })).not.toThrow();
  });

  // extraction adds a suffix when a section letter or a question number repeats
  it('accepts section ids like "A-2" and question ids like "q1-A-2"', () => {
    const saved = send((p) => {
      const old = p.sections[1].id;
      p.sections[1].id = 'A-2';
      for (const q of p.questions) if (q.section === old) q.section = 'A-2';
      p.questions[0].id = 'q1-A-2';
    })();
    expect(saved.sections[1].id).toBe('A-2');
    expect(saved.questions[0].id).toBe('q1-A-2');
  });

  // Answers are kept in a plain object under the question id, where these names already mean something else.
  const inherited = ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty'];
  it.each(inherited)('answers 400 to a question whose id is "%s"', (name) => {
    expect(send((p) => { p.questions[0].id = name; })).toThrow(/has no valid id/);
  });
  it.each(inherited)('answers 400 to a section whose id is "%s"', (name) => {
    const rename = (p: any) => {
      const old = p.sections[0].id;
      p.sections[0].id = name;
      for (const q of p.questions) if (q.section === old) q.section = name;
    };
    expect(send(rename)).toThrow(/section has no valid id/);
  });

  const broken: [string, (p: any) => void][] = [
    ['a section that is not an object', (p) => { p.sections[0] = null; }],
    ['a section without a text id', (p) => { p.sections[0].id = 7; }],
    ['two sections with one id', (p) => { p.sections[1].id = p.sections[0].id; }],
    ['a question whose section is not text', (p) => { p.questions[0].section = { id: 'A' }; }],
    ['tf that is not two words', (p) => { p.tf = ['True']; }],
    ['tf with an empty word', (p) => { p.tf = ['True', ' ']; }],
    ['a question that is null', (p) => { p.questions[3] = null; }],
    ['content that is not blocks', (p) => { p.questions[0].content = ['plain text']; }],
    ['a text block without text', (p) => { p.questions[0].content = [{ type: 'text' }]; }],
    ['a block of an unknown type', (p) => { p.questions[0].content = [{ type: 'video', url: 'x' }]; }],
    ['a table whose rows are not lists', (p) => { p.questions[0].content = [{ type: 'table', header: false, rows: ['a|b'] }]; }],
    ['a source rectangle that is not a rectangle', (p) => { p.questions[0].src = [{ page: 1, box: 'all' }]; }],
    ['an option that is a string', (p) => { first(p, 'mcq').options[0] = 'A'; }],
    ['an option without content', (p) => { delete first(p, 'mcq').options[0].content; }],
    ['a correct answer outside the options', (p) => { first(p, 'mcq').correct = [99]; }],
    ['a correct answer that is a letter', (p) => { first(p, 'mcq').correct = ['B']; }],
    ['a statement without a true/false answer', (p) => { first(p, 'truefalse').statements[0].answer = 'yes'; }],
    ['a statement that is null', (p) => { first(p, 'truefalse').statements[0] = null; }],
    ['attempt that is not a count', (p) => { first(p, 'truefalse').attempt = 0; }],
    ['a value point that is null', (p) => { first(p, 'written').points = [null]; }],
    ['a value point with text for marks', (p) => { first(p, 'written').points[0].marks = '1'; }],
    ['pairs of the wrong shape', (p) => { const q = first(p, 'written'); q.type = 'match'; q.pairs = [{ left: 'a', right: 'b' }]; }],
    ['an OR that is not a question', (p) => { p.questions[0].or = 'see above'; }],
    ['an OR without the fields of its type', (p) => { first(p, 'mcq').or = { content: [] }; }],
    ['best of zero', (p) => { first(p, 'written').best = 0; }],
    ['shared content without blocks', (p) => { p.shared.push({ id: 'S9', label: 'x', content: null }); }],
  ];
  it.each(broken)('answers 400 to %s', (_name, edit) => {
    expect(send(edit)).toThrow(BadRequestException);
  });
});
