// What the machine can decide by itself once a sheet's text is confirmed:
// objective answers (a letter, true/false) and value points that must match exactly.
// Everything else is left as "waiting for the teacher" (null). Value points judged by meaning are decided
// afterwards, in the background, by the judge model (modules/sheets/judge.service.ts).
import { aligned, blankTicks, side } from './marks.js';
import type { Answer, Block, Paper, Question, QuestionBody, Sheet, Tick, ValuePoint } from './types.js';

/** Decides one value point from the student's text. Return null to leave it to the teacher. */
export type Judge = (point: ValuePoint, studentText: string, question: Question) => Tick;
export const noJudge: Judge = () => null;

const flat = (blocks: Block[]) =>
  blocks.map((b) => (b.type === 'text' ? b.text : b.type === 'formula' ? b.latex : b.type === 'table' ? b.rows.flat().join(' ') : '')).join('\n');

/**
 * Text made comparable: case, spacing and sentence punctuation are ignored.
 * Punctuation that is part of a number is kept, because "2.5" is not "25" and "-5" is not "5":
 * a decimal point, a comma between digits and a hyphen in front of a digit stay.
 * A hyphen with a space after it is a minus sign only where nothing else can stand: at the very start or
 * after an operator ("x = - 5"). Anywhere else it is a dash or a bullet ("Ans - 5") and is dropped.
 * Commas that only group digits ("1,000", "1,00,000") are dropped, so "1,000" equals "1000".
 */
export const normalise = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/−/g, '-') // the real minus sign
    .replace(/[\s​-‍]+/g, ' ')
    .replace(/[;:!?'"“”‘’()[\]{}_]/g, '')
    .replace(/(?<![\d.,])\d{1,3}(?:,\d{2,3})*,\d{3}(?![\d,])/g, (number) => number.replace(/,/g, ''))
    .replace(/\.(?!\d)|(?<=\p{L})\./gu, '') // a full stop, not a decimal point
    .replace(/,(?!\d)|(?<!\d),/g, '')
    .replace(/(^\s*|[=+*/×÷<>]\s*)-\s+(?=\.?\d)/g, '$1-') // "= - 5" is "= -5"
    .replace(/-(?=\s)|-(?!\.?\d)/g, '') // "Ans - 5" and "well-known", not "-5" or "3-2"
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A formula made comparable, whether it was typed as words ("x = 1/2"), typed as LaTeX or read as LaTeX from
 * handwriting ("x=\frac{1}{2}"): the same formula gives the same string.
 * Spaces, sizing commands and braces go; "\frac{a}{b}" becomes "(a)/(b)" and then "a/b" when both are one
 * figure or letter; "\times" and "\cdot" between figures become "×"; "^{2}" becomes "^2".
 */
export function mathPlain(s: string): string {
  let t = s.normalize('NFKC').replace(/−/g, '-');
  t = t.replace(/\\[()[\]]|(?<!\\)\$/g, ''); // the marks round a formula, at the ends or inside a line of words
  t = t.replace(/\\(left|right|big|Big|bigg|Bigg|displaystyle|limits|,|;|:|!|quad|qquad)(?![A-Za-z])/g, '');
  t = t.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|boldsymbol)\s*\{([^{}]*)\}/g, '$1');
  t = t.replace(/\\[dt]frac/g, '\\frac');
  // fractions, innermost first
  for (let i = 0; i < 8 && /\\frac/.test(t); i++) {
    const next = t.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))').replace(/\\frac\s*(\w)\s*(\w)/g, '(($1)/($2))');
    if (next === t) break;
    t = next;
  }
  t = t.replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)').replace(/\\sqrt\s*(\w)/g, '√($1)');
  const names: Record<string, string> = {
    times: '×', cdot: '×', div: '÷', pm: '±', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈',
    rightarrow: '→', to: '→', Rightarrow: '⇒', infty: '∞', pi: 'π', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ',
    lambda: 'λ', mu: 'μ', sigma: 'σ', omega: 'ω', Delta: 'Δ', delta: 'δ', phi: 'φ', int: '∫', sum: '∑', circ: '°',
    degree: '°', '%': '%', lt: '<', gt: '>', vert: '|', mid: '|', prime: "'",
  };
  t = t.replace(/\\([A-Za-z]+|%)/g, (whole, name: string) => names[name] ?? whole);
  t = t.replace(/[{}\s]/g, '').replace(/[*·]/g, '×').replace(/\^\((\w)\)/g, '^$1');
  // brackets round a single figure or letter say nothing: "((1)/(2))" is "1/2"
  for (let i = 0; i < 6; i++) {
    const next = t.replace(/\((\w)\)/g, '$1').replace(/\((\w\/\w)\)(?![\w^])/g, '$1');
    if (next === t) break;
    t = next;
  }
  return t.toLowerCase();
}

const RELATION_RE = /[=<>≤≥≠≈→⇒]/;
/**
 * True when a formula of the key is in what the student wrote: a line of the answer is that formula, or the
 * key gives only a value ("5", "1/2") and a line ends with "= that value".
 */
export function hasFormula(lines: string[], want: string): boolean {
  const key = mathPlain(want);
  if (!key) return false;
  // a formula inside a line of words ("so $x = 5$ is the answer") is looked at on its own as well
  const inside = lines.flatMap((line) => [...line.matchAll(/(?<!\\)\$([^$]+)\$|\\\(([\s\S]+?)\\\)/g)].map((m) => m[1] ?? m[2]));
  return [...lines, ...inside].some((line) => {
    const have = mathPlain(line);
    if (have === key) return true;
    if (RELATION_RE.test(key)) return false;
    const at = have.lastIndexOf('=');
    return at >= 0 && have.slice(at + 1) === key;
  });
}

/** The blocks that count as the answer: not crossed out, not rough work. */
const counted = (a: Answer) => a.blocks.filter((b) => !b.status);

// A letter is the chosen option only when it cannot be the start of a sentence:
// in brackets, followed by ) . : ] or alone on the line. "A dog barks" is words, not option A.
const LETTER_RE = /^\s*(?:(?:ans(?:wer)?|option)\b\s*[.:\-–]?\s*)?(?:\(\s*([A-Za-z])\s*\)|([A-Za-z])\s*[).:\]]|([A-Za-z])\s*$)\s*(.*)$/i;
// "(a) True" for a question with one statement: the label is not the answer
const STATEMENT_LABEL_RE = /^\s*\(?\s*(?:[a-z]|[ivx]{1,4})\s*\)\s*/i;
// "Ans: True", "Answer - False": the word in front is not the answer either
const ANSWER_WORD_RE = /^\s*ans(?:wer)?\b\s*[.:\-–]?\s*/i;
// A dash with a space before a number ("Ans - 5", "- 5 cm") may be a minus sign or only a dash.
const LOOSE_DASH_RE = /(?:^|\s)[-−]\s+\.?\d/;
// A dash between two words or numbers, written with or without spaces round it: "10 - 20" and "10-20",
// "a - b" and "a-b". Closed up, the two ways of writing read the same.
const closeDashes = (s: string) => s.replace(/(?<=[\p{L}\d])\s*[-−–]\s*(?=\.?[\p{L}\d])/gu, '-');

export function autoMark(paper: Paper, q: Question, a: Answer, reader: string, judge: Judge = noJudge): void {
  const blocks = counted(a);
  const x = side(q, a);
  const points = x.points ?? [];
  const readable = reader !== 'none' && blocks.length > 0 && !blocks.some((b) => b.misread) && blocks.some((b) => b.type !== 'figure');
  const text = flat(blocks.filter((b) => b.type !== 'figure'));
  delete a.chosen;
  delete a.picks;
  delete a.evidence;

  if (q.type === 'written') {
    a.auto = undefined;
    // A dash that may or may not be a minus sign is never decided against the student: the teacher looks.
    // That holds on both sides: the student may write "10 - 20" for the key's "10-20", and the key may be
    // typed "10 - 20" where the student writes "10-20".
    const doubtful = blocks.some((b) => b.conf === 'low') || LOOSE_DASH_RE.test(text);
    const within = (have: string, want: string) => have === want || (` ${have} `).includes(` ${want} `);
    a.ticks = points.map((p) => {
      if (!readable || p.by === 'teacher') return null;
      if (p.by === 'ai') return judge(p, text, q);
      const raw = flat(p.content);
      const want = normalise(raw);
      if (!want) return null;
      if (within(normalise(text), want)) return true;
      // A formula is written in many ways ("x = 1/2", "x=\frac{1}{2}") and its reading from handwriting is
      // the least sure of all readings. Found in the answer, the point is given; not found, the teacher
      // looks: a formula is never decided against the student by comparing characters.
      if (blocks.some((b) => b.type === 'formula') || p.content.some((b) => b.type === 'formula') || /\\[A-Za-z]+|[\^_]\{?/.test(raw) || /(?<!\\)\$[^$]+\$|\\\(/.test(text))
        return hasFormula(blocks.filter((b) => b.type === 'text' || b.type === 'formula').map((b) => flat([b])), raw) ? true : null;
      if (doubtful || LOOSE_DASH_RE.test(raw)) return null;
      // the two differ only in the spaces round a dash
      return within(normalise(closeDashes(text)), normalise(closeDashes(raw))) ? null : false;
    });
    return;
  }

  a.ticks = [];
  if (!readable) { a.auto = null; return; }

  if (q.type === 'mcq') {
    const options = x.options ?? [];
    const byText = (s: string) => {
      const wanted = normalise(s);
      return wanted ? options.findIndex((o) => normalise(flat(o.content)) === wanted) : -1;
    };
    const firstLine = text.split('\n').find((l) => l.trim()) ?? '';
    const m = firstLine.match(LETTER_RE);
    const letter = (m?.[1] ?? m?.[2] ?? m?.[3])?.toLowerCase();
    const lettered = letter ? options.findIndex((o) => o.label.toLowerCase() === letter) : -1;
    // the words after the letter, or the whole line when the option itself was written out
    let worded = m ? byText(m[4]) : -1;
    if (worded < 0) worded = byText(firstLine);
    // a letter that says one option beside words that say another is for the teacher
    const chosen = lettered >= 0 && worded >= 0 && lettered !== worded ? -1 : lettered >= 0 ? lettered : worded;
    if (chosen < 0) { a.auto = null; a.chosen = null; return; }
    a.chosen = chosen;
    a.auto = (x.correct ?? []).includes(chosen) ? q.marks : 0;
    return;
  }

  if (q.type === 'truefalse') {
    const statements = x.statements ?? [];
    const [yes, no] = paper.tf ?? ['True', 'False'];
    const word = (s: string, letters = true): boolean | null => {
      const n = normalise(s);
      if (!n) return null;
      if (n === normalise(yes) || /^(true|correct|right|yes)$/.test(n) || (letters && n === 't')) return true;
      if (n === normalise(no) || /^(false|incorrect|wrong|no)$/.test(n) || (letters && n === 'f')) return false;
      return null;
    };
    const picks: number[] = [];
    let right = 0;
    if (statements.length === 1) {
      // Only the first word of the answer decides: a true/false-like word further on ("no", "right") is
      // ordinary language. An answer that also says the opposite, or "not", is for the teacher.
      const [first = '', ...rest] = text.replace(STATEMENT_LABEL_RE, '').replace(ANSWER_WORD_RE, '').replace(STATEMENT_LABEL_RE, '').trim().split(/\s+/);
      const answered = word(first);
      const contradicted = rest.some((w) => normalise(w) === 'not' || word(w, false) === !answered);
      if (answered === null || contradicted) { a.auto = null; return; }
      a.picks = [0];
      a.auto = answered === statements[0].answer ? q.marks : 0;
      return;
    }
    for (const line of text.split(/\n|(?=\(\s*[a-z]{1,4}\s*\))/i)) {
      const m = line.match(/^\s*\(?\s*([a-z]|[ivx]{1,4})\s*[).:\-–]\s*(.+)$/i);
      if (!m) continue;
      const i = statements.findIndex((s) => s.label.toLowerCase() === m[1].toLowerCase());
      const said = word(m[2].trim().split(/\s+/)[0] ?? '');
      if (i < 0 || said === null || picks.includes(i)) continue;
      picks.push(i);
      if (said === statements[i].answer) right++;
    }
    if (!picks.length) { a.auto = null; return; }
    const attempt = Math.max(1, Math.min(x.attempt ?? statements.length, statements.length));
    a.picks = picks.sort((p, r) => p - r);
    a.auto = Math.round(Math.min(right, attempt) * (q.marks / attempt) * 100) / 100;
    return;
  }

  // matching: the pairs are judged by the teacher from the handwriting
  a.auto = null;
}

// ---------- marking again after the paper was corrected ----------

/** What a block shows. The page rectangle matters only when the rectangle is what is shown (a picture or a cut-out). */
const shown = (blocks: Block[] | undefined) =>
  (blocks ?? []).map((b) => {
    const { src, crop, conf: _conf, ...rest } = b;
    return b.type === 'figure' || crop ? { ...rest, crop, src } : rest;
  });
const pointKey = (p: ValuePoint) => JSON.stringify([shown(p.content), p.marks, p.by]);
const bodyKey = (x: QuestionBody | undefined) =>
  x && [
    x.options?.map((o) => [o.label, shown(o.content)]),
    x.correct,
    x.statements?.map((s) => [s.label, s.answer]),
    x.attempt,
    x.pairs?.map((p) => [shown(p.left), shown(p.right)]),
    x.points?.map(pointKey),
  ];
/** Everything the marks of an answer depend on. The wording of the question and where it sits on the page are not part of it. */
export const markingKey = (q: Question) => JSON.stringify([q.type, q.marks, q.best ?? null, bodyKey(q), bodyKey(q.or) ?? null]);
const tfKey = (paper: Paper) => JSON.stringify(paper.tf ?? null);
/** The same for a whole paper, with what decides which questions count. Equal keys: no sheet needs marking again. */
export const paperMarkingKey = (paper: Paper) =>
  JSON.stringify([tfKey(paper), paper.sections.map((s) => [s.id, s.choice ?? null]), paper.questions.map((q) => [q.id, q.section, markingKey(q)])]);

/**
 * A marked sheet after the paper changed from `before` to `after`.
 * Answers to questions whose marking data changed are marked again by the machine, lose their typed final
 * marks and their approval, and keep a tick only on a value point that is still the same.
 * Answers to untouched questions are left exactly as they were.
 */
export function remarked(before: Paper, after: Paper, stored: Sheet, judge: Judge = noJudge): Sheet {
  const sheet = aligned(stored, after);
  const old = new Map(before.questions.map((q) => [q.id, q]));
  // the words the paper prints for true and false decide every true/false answer
  const wordsChanged = tfKey(before) !== tfKey(after);
  for (const q of after.questions) {
    const a = sheet.answers[q.id];
    const was = old.get(q.id);
    if (!a || (was && markingKey(was) === markingKey(q) && !(wordsChanged && q.type === 'truefalse'))) continue;
    if (!a.blocks.length) {
      // nothing was written, so there is nothing to judge again; marks typed under the old key do not stand
      a.ticks = blankTicks(q, a);
      if (a.final != null) { a.final = null; a.approved = false; }
      continue;
    }
    const previous = stored.answers[q.id];
    const sameSide = was && previous.alt === a.alt && was.type === 'written' && q.type === 'written';
    const oldPoints = sameSide ? (side(was, previous).points ?? []).map(pointKey) : [];
    const newPoints = (side(q, a).points ?? []).map(pointKey);
    autoMark(after, q, a, sheet.reader, judge);
    // the same point against the same writing: what was decided before still holds
    a.ticks = a.ticks.map((tick, i) => (oldPoints[i] === newPoints[i] ? (previous.ticks[i] ?? tick) : tick));
    a.final = null;
    a.approved = false;
  }
  return sheet;
}
