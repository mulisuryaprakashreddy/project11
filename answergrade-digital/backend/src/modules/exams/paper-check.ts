// Checks a paper sent by the editor before it is stored.
// Every screen and the marking read the stored paper without checking it again, so a wrong shape that gets
// in here would come back later as a crash on some other route. Anything wrong is answered with 400 here.
import { BadRequestException } from '@nestjs/common';
import type { Paper } from '../../common/structure/types.js';

const bad = (why: string) => new BadRequestException('The paper could not be saved: ' + why);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const optional = (v: unknown, is: (v: unknown) => boolean) => v === undefined || v === null || is(v);
const isCount = (v: unknown) => Number.isInteger(v) && (v as number) >= 1;
const isMarks = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
/**
 * Letters, digits, "_" and "-" ("A-2", "q1-A-2"). Answers and sections are looked up in plain objects under
 * these ids, so a name every object already has ("constructor", "__proto__") is not an id: the lookup
 * would return a function instead of an answer.
 */
const isId = (v: unknown, max: number): v is string => isText(v) && v.length <= max && /^[\w-]+$/.test(v) && !(v in {});

/** page + rectangle; the rectangle is empty when the source has no page image */
function isSrc(v: unknown): boolean {
  return isObject(v) && isCount(v.page) && Array.isArray(v.box) && [0, 4].includes(v.box.length) && v.box.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function isBlock(b: unknown): boolean {
  if (!isObject(b) || !optional(b.src, isSrc)) return false;
  if (b.type === 'text') return isText(b.text);
  if (b.type === 'formula') return isText(b.latex);
  if (b.type === 'table') return Array.isArray(b.rows) && b.rows.every((r) => Array.isArray(r) && r.every(isText));
  if (b.type === 'figure') return isText(b.kind) && optional(b.caption, isText);
  return false;
}
const isBlocks = (v: unknown): boolean => Array.isArray(v) && v.every(isBlock);

/** The type fields of one alternative (the main question or its OR). Returns what is wrong, or null. */
function bodyFault(type: string, x: Record<string, unknown>): string | null {
  if (!isBlocks(x.content)) return 'has content that is not a list of blocks';
  if (type === 'mcq' && (!Array.isArray(x.options) || !Array.isArray(x.correct))) return 'needs options';
  if (type === 'truefalse' && !Array.isArray(x.statements)) return 'needs statements';
  if (type === 'match' && !Array.isArray(x.pairs)) return 'needs pairs';
  if (type === 'written' && !Array.isArray(x.points)) return 'needs value points';

  if (x.options != null) {
    if (!Array.isArray(x.options) || !x.options.every((o) => isObject(o) && isText(o.label) && isBlocks(o.content))) return 'has an option that is incomplete';
    const count = x.options.length;
    if (x.correct != null && (!Array.isArray(x.correct) || !x.correct.every((i) => Number.isInteger(i) && i >= 0 && i < count)))
      return 'has a correct answer that is not one of its options';
  } else if (x.correct != null) return 'has a correct answer but no options';
  if (x.statements != null && (!Array.isArray(x.statements) || !x.statements.every((s) => isObject(s) && isText(s.label) && isBlocks(s.content) && typeof s.answer === 'boolean')))
    return 'has a statement that is incomplete';
  if (!optional(x.attempt, isCount)) return 'has a wrong number of statements to attempt';
  if (x.pairs != null && (!Array.isArray(x.pairs) || !x.pairs.every((p) => isObject(p) && isBlocks(p.left) && isBlocks(p.right) && optional(p.printed, isBlocks))))
    return 'has a pair that is incomplete';
  if (x.points != null && (!Array.isArray(x.points) || !x.points.every((p) => isObject(p) && isMarks(p.marks) && ['exact', 'ai', 'teacher'].includes(p.by as string) && isBlocks(p.content))))
    return 'has a value point that is incomplete';
  return null;
}

/** Rejects a paper that the screens could not draw or the marking could not add up. */
export function checkedPaper(input: Record<string, unknown>, stored: Paper): Paper {
  const p = input as unknown as Paper;
  if (!Array.isArray(p.questions) || !Array.isArray(p.sections) || !Array.isArray(p.shared)) throw bad('questions, sections or shared content are missing.');
  if (p.questions.length > 400) throw bad('too many questions.');
  if (!optional(p.title, isText) || !optional(p.code, isText)) throw bad('the title or the code is not text.');
  if (!optional(p.totalMarks, isMarks)) throw bad('the total marks are not a number.');
  if (!optional(p.warnings, (w) => Array.isArray(w) && w.every(isText))) throw bad('the warnings are not a list of texts.');
  if (!optional(p.tf, (t) => Array.isArray(t) && t.length === 2 && t.every((w) => isText(w) && w.trim() !== '')))
    throw bad('the words for true and false must be two texts.');

  const sections = new Set<string>();
  for (const s of p.sections as unknown[]) {
    if (!isObject(s) || !isId(s.id, 20)) throw bad('a section has no valid id.');
    if (sections.has(s.id)) throw bad(`two sections share the id ${s.id}.`);
    sections.add(s.id);
    if (!optional(s.title, isText) || !optional(s.instruction, isText) || !optional(s.choice, isText) || !optional(s.printedTotal, isMarks))
      throw bad(`section ${s.id} is incomplete.`);
  }
  const shared = new Set<string>();
  for (const s of p.shared as unknown[]) {
    if (!isObject(s) || !isText(s.id) || !s.id || shared.has(s.id) || !optional(s.label, isText) || !isBlocks(s.content))
      throw bad('a shared passage is incomplete.');
    shared.add(s.id);
  }

  const seen = new Set<string>();
  for (const q of p.questions as unknown[]) {
    if (!isObject(q)) throw bad('a question is not an object.');
    const where = `question ${isText(q.number) ? q.number : '?'}`;
    if (!isId(q.id, 40)) throw bad(`${where} has no valid id.`);
    if (seen.has(q.id)) throw bad(`two questions share the id ${q.id}.`);
    seen.add(q.id);
    if (!isText(q.number) || !q.number.trim()) throw bad(`a question has no number.`);
    if (!isText(q.type) || !['mcq', 'truefalse', 'match', 'written'].includes(q.type)) throw bad(`${where} has an unknown type.`);
    if (!isMarks(q.marks)) throw bad(`${where} needs marks of zero or more.`);
    if (!isText(q.section) || !sections.has(q.section)) throw bad(`${where} is in a section that does not exist.`);
    if (!Array.isArray(q.src) || !q.src.every(isSrc) || !Array.isArray(q.keySrc) || !q.keySrc.every(isSrc)) throw bad(`${where} is incomplete.`);
    if (!optional(q.shared, isText)) throw bad(`${where} points to shared content in a wrong way.`);
    if (!optional(q.flags, (f) => Array.isArray(f) && f.every(isText))) throw bad(`${where} has notes that are not text.`);
    if (!optional(q.best, isCount)) throw bad(`${where}: "best of" must be a whole number of 1 or more.`);
    if (!optional(q.or, isObject)) throw bad(`the OR of ${where} is not a question.`);
    for (const x of [q, q.or as Record<string, unknown> | null | undefined]) {
      if (!x) continue;
      const fault = bodyFault(q.type, x);
      if (fault) throw bad(`${x === q ? '' : 'the OR of '}${where} ${fault}.`);
    }
  }
  // what describes the uploaded files is not editable
  return { ...p, version: stored.version, documents: stored.documents, language: stored.language };
}
