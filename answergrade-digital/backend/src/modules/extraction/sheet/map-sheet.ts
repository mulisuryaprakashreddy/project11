// What the worker found on a student's sheet -> the fixed Sheet structure.
// Rules only, nothing is guessed: writing that has no recognisable question number in front of it is kept
// as "unassigned" for the teacher to place. Text is stored exactly as the reader gave it.
import {
  STRUCTURE_VERSION,
  type Answer,
  type Block,
  type Paper,
  type Question,
  type Sheet,
  type Src,
} from '../../../common/structure/types.js';

export type ReadLine = {
  page: number;
  /** left, top, width, height as fractions of the page */
  box: number[];
  /** what the handwriting reader read; empty when the reader is 'none' */
  text: string;
  /** rough reading by the general OCR model, used only to find the question number */
  ocrText: string;
  conf?: number;
  low?: boolean;
  /** the line is a formula: what the reader's formula task read, as LaTeX. `text` then holds only the plain reading, used to find the question number */
  latex?: string;
  /** a formula of several pieces that could not be read: kept as a cut-out of the page */
  cut?: boolean;
};
export type SheetReading = {
  reader: string;
  pages: { page: number; width: number; height: number }[];
  lines: ReadLine[];
  figures: { page: number; box: number[] }[];
};

// "3.", "3)", "Q3", "Q.3", "Ans 3", "A3", "A. 3", "3 -", "3(a)" at the start of a line, then the rest
// ("2.5 cm" is not question 2: a dot followed by a digit is a decimal point). A lone "A" counts as "Answer"
// only with a dot or glued to the number: "a 2. thing" is a sentence that starts with the word "a".
const NUMBER_RE = /^\s*(Q(?:ues(?:tion)?)?\.?\s*(?:No\.?)?\s*|(?:Ans(?:wer)?\.?|A\.)\s*|A(?=\d))?(\d{1,3})\s*(\.(?!\d)|[):\-–]|(?=\(\s*(?:[a-z]|[ivx]{1,4})\s*\))|\s*$)\s*(.*)$/i;
const BARE_Q_RE = /^\s*Q(?:ues(?:tion)?)?\.?\s*(?:No\.?)?\s*(\d{1,3})\b\s*(.*)$/i;
// "10 Socialisation": a number and a word with nothing between them. Taken only for the question that comes next.
const SPACED_RE = /^\s*(\d{1,3})\s+(?=\p{L})(.*)$/u;
const PART_RE = /^\s*\(?\s*([a-z]|[ivx]{1,4})\s*\)\s*(.*)$/i;

// A question number sits in the left margin. A number that starts this far to the right of the question
// numbers already found on the page (a fraction of the page width) is a numbered point inside an answer.
const INDENT = 0.025;
// how far right of the margin a number a few questions ahead may start and still open its question
const AHEAD_INDENT = 0.04;
// A scan is not straightened, so the margin leans. This is the most it is followed: the change of the left
// edge (fraction of the width) per page height, about four degrees. A steeper "margin" is an indent.
const MAX_SLANT = 0.1;
// The lean is measured only between lines at least this far apart (a fraction of the page height). Closer
// together, the millimetre or two by which a student starts one line left or right of the other looks
// like a steep lean.
const MIN_BASELINE = 0.15;
// How unevenly lines are started that are meant to start under one another (a fraction of the page width).
const RAGGED = 0.012;
// From this many slopes on, their middle value is trusted as the lean of the page.
const MANY_SLOPES = 4;
// What follows "12 -" or "3 :" when the line is a sum or a longer ratio: "5 = 7", "5 + 3", "4 : 5".
// The "=" counts only right after the number: "25 N (F = ma)" is an answer with its formula, not a sum.
const SUM_RE = /^\d+(?:[.,]\d+)?\s*(?:=|[+×*/÷]|x\s*\d|[-–:]\s*\d)/i;
export const DOUBT_HINT = 'Starts with a number that may be a question number.';

type Label = {
  number: string;
  separator: string;
  rest: string;
  /** written as "Q3" or "Ans 3": that is never a point in a list */
  explicit: boolean;
};
type Item = { page: number; top: number; line?: ReadLine; figure?: { page: number; box: number[] } };

export function mapSheet(paper: Paper, reading: SheetReading): Sheet {
  // "20(a)" answers are written as "20" then "(a)", so index by the bare number and then by the part
  const byNumber = new Map<string, Question[]>();
  for (const q of paper.questions) {
    const base = q.number.match(/^\d+/)?.[0] ?? q.number;
    if (!byNumber.has(base)) byNumber.set(base, []);
    byNumber.get(base)!.push(q);
  }
  const partOf = (q: Question) => q.number.match(/\(([^)]+)\)\s*$/)?.[1]?.toLowerCase() ?? null;

  const answers: Record<string, Answer> = {};
  const unassigned: Sheet['unassigned'] = [];
  const add = (q: Question, block: Block) => {
    const a = (answers[q.id] ??= { alt: 0, page: block.src!.page, blocks: [], ticks: [], auto: null, final: null, approved: false });
    a.blocks.push(block);
  };
  const loose = (page: number, hint: string, block: Block) => {
    const last = unassigned[unassigned.length - 1];
    if (last && last.page === page && last.hint === hint) last.blocks.push(block);
    else unassigned.push({ page, hint, blocks: [block] });
  };

  const items: Item[] = [
    ...reading.lines.map((line) => ({ page: line.page, top: line.box[1], line })),
    ...reading.figures.map((figure) => ({ page: figure.page, top: figure.box[1], figure })),
  ].sort((a, b) => a.page - b.page || a.top - b.top);

  let base = null as string | null; // the question number the student is answering
  let current = null as Question | null;
  let chosenSection: string | null = null; // the section whose heading the student wrote last
  // Which of the optional sections that are alternatives the student answers: choice tag -> section id.
  // Kept apart from the heading: "SECTION D" written later does not undo the choice between B and C.
  const chosen = new Map<string, string>();
  let list: number | null = null; // the next number of a numbered list running inside the current answer
  // true from a number that could not be told apart (question number or not) until the next clear one:
  // that writing goes to the teacher rather than to a question picked by guessing
  let doubt = false;
  // the last line filed under an answer: a question number written alone beside it can take it back
  let last = null as { q: Question; block: Block; line: ReadLine } | null;
  // page -> where the question numbers accepted on it start (left edge and height on the page)
  const margins = new Map<number, { left: number; top: number }[]>();
  const sectionOf = (q: Question) => paper.sections.find((s) => s.id === q.section);

  // page -> how its left margin leans (null: too little writing to measure it), and the lines on it that
  // start with a number of the paper; both are worked out once from all the writing on the page
  const leans = new Map<number, number | null>();
  const numbered = new Map<number, ReadLine[]>();
  for (const page of new Set(reading.lines.map((l) => l.page))) {
    const lines = reading.lines.filter((l) => l.page === page);
    leans.set(page, leanOf(lines));
    numbered.set(page, lines.filter((l) => { const m = label(l.text) ?? label(l.ocrText); return m !== null && byNumber.has(m.number); }));
  }
  /** The left edge of a line, or of the question numbers accepted on a page, as it would be at the top of the page. */
  const levelled = (page: number, left: number, top: number) => left - (leans.get(page) ?? 0) * top;
  /** How far a left edge may have moved over `down` of the page height by a lean that could not be measured. */
  const unsure = (page: number, down: number) => (leans.get(page) == null ? MAX_SLANT * Math.abs(down) : 0);
  const marginOf = (page: number) => {
    const labels = margins.get(page) ?? [];
    return labels.length ? middle(labels.map((l) => levelled(page, l.left, l.top))) : null;
  };

  /**
   * True when the line starts clearly to the right of the question numbers already found on its page.
   * The margin of a phone scan leans, so it is taken as a line through those numbers that leans as the
   * writing of the page does, not as one fixed distance from the paper's edge: at two degrees the lean
   * alone is wider than an indent.
   */
  const indented = (line: ReadLine, carriesList = false) => {
    const left = levelled(line.page, line.box[0], line.box[1]);
    // the middle one of the numbers accepted on the page, so that one written far to the right does not move the margin
    const margin = marginOf(line.page);
    if (margin !== null) return left > margin + INDENT;
    // No number was accepted on this page yet: a numbered list often runs on from the page before, or opens
    // the page. Two things can still say that the line is set in: another numbered line of this page
    // starts further left, and the margin of the page before was further left. Both must agree (one stray
    // number near the paper's edge is not a margin, and the next page may lie shifted on the scanner),
    // except for the next point of a list that is running: there the page before is enough, when the
    // line is set in by more than a lean nobody could measure would explain.
    const { here, there, surelyThere } = withoutMargin(line);
    return there === null ? here : (here && there) || (carriesList && surelyThere);
  };
  /** On a page with no accepted number yet: is the line set in from this page's leftmost numbered line, and from the margin of the page before (null: unknown)? */
  const withoutMargin = (line: ReadLine) => {
    const [x, top] = line.box;
    const left = levelled(line.page, x, top);
    const here = (numbered.get(line.page) ?? []).some((l) => left > levelled(line.page, l.box[0], l.box[1]) + INDENT);
    const before = marginOf(line.page - 1);
    return { here, there: before === null ? null : left > before + INDENT, surelyThere: before !== null && left > before + INDENT + unsure(line.page, top) };
  };
  /**
   * True when nothing on the page says whether the line is in the margin: no number was accepted on it yet,
   * no numbered line starts further left, and yet the line is set in from the margin of the page before.
   * Either the page lies shifted, or a list opens the page.
   */
  const unclear = (line: ReadLine) => {
    if (marginOf(line.page) !== null) return false;
    const { here, there } = withoutMargin(line);
    return !here && there === true;
  };
  /** True when the answer so far begins with "1" and a full stop or bracket: a list was started. */
  const listStarted = (q: Question) => {
    const first = answers[q.id]?.blocks.find((b) => b.type === 'text');
    return first?.type === 'text' && /^\s*1\s*[.)]/.test(first.text);
  };
  const start = (line: ReadLine, number: string, q: Question) => {
    base = number;
    current = q;
    list = null;
    doubt = false;
    const tag = sectionOf(q)?.choice;
    if (tag !== undefined) chosen.set(tag, q.section);
    margins.set(line.page, [...(margins.get(line.page) ?? []), { left: line.box[0], top: line.box[1] }]);
  };
  /** True for a question in an optional section that is an alternative to the one the student is answering. */
  const notChosen = (q: Question) => {
    const tag = sectionOf(q)?.choice;
    const mine = tag !== undefined ? chosen.get(tag) : undefined;
    return mine !== undefined && q.section !== mine;
  };

  /** Among questions that share a number, the one in the section the student is in, then one that is not a part. */
  const pick = (candidates: Question[]) =>
    candidates.find((q) => q.section === chosenSection) ?? candidates.find((q) => !partOf(q)) ?? candidates[0];

  for (const item of items) {
    if (item.figure) {
      const block: Block = { type: 'figure', kind: 'diagram', image: null, src: { doc: 'sheet', page: item.page, box: item.figure.box } };
      if (doubt) loose(item.page, DOUBT_HINT, block);
      else if (current) add(current, block);
      else loose(item.page, 'A drawing with no question number above it.', block);
      continue;
    }
    const line = item.line!;
    const src: Src = { doc: 'sheet', page: line.page, box: line.box };
    const source = line.text || line.ocrText;
    const heading = source.match(/^\s*(?:OPTIONAL\s+)?(SECTION|PART|MODULE)\s*[-–—:]?\s*([A-Z]|[IVX]+|\d)\b/i);
    if (heading && source.trim().length < 40) {
      const section = paper.sections.find((s) => s.id.toUpperCase() === sectionCode(heading[1], heading[2]));
      if (section) {
        chosenSection = section.id;
        // only the heading of an optional section says which of the alternatives is answered
        if (section.choice !== undefined) chosen.set(section.choice, section.id);
        base = null; current = null; list = null; doubt = false;
        continue;
      }
    }

    let rest = line.text;
    // the reader's own text first; the rough OCR reading is the fallback for the number only
    let m = label(line.text) ?? label(line.ocrText);
    // a number alone on a line counts only as a small mark in the left margin, not as a numeric answer
    if (m && !m.separator && !m.rest && !(line.box[0] < 0.2 && line.box[2] < 0.12)) m = null;
    const number = m && byNumber.has(m.number) ? m.number : null;
    const candidates = (number && byNumber.get(number)) || [];
    // Unanswered questions this number can open. The same number in the optional section the student did not
    // choose is not one of them: only a written heading moves the student to another optional section.
    const fresh = candidates.filter((q) => !answers[q.id] && !notChosen(q));
    // The question that comes next in order (the first one before any). Students write it wherever their hand
    // is, with or without a dot, so it opens even a little to the right; but not when a list running in the
    // answer expects the same number.
    const isNext = !!m && !!number && fresh.length > 0 && Number(number) !== list &&
      (base === null ? number === '1' : Number(number) === Number(base) + 1);
    if (m && m.separator === ' ' && !isNext) m = null;
    // a number with nothing after it ("22", "11."): its words may sit beside it
    const alone = !!m && !m.rest.trim();
    // A few questions further on, written with a full stop or a bracket near the margin: the student skipped a
    // question, or the number before was not read. A phone photo's margin wanders, so "near" is generous here.
    const margin = marginOf(line.page);
    const ahead = !!m && !!number && fresh.length > 0 && base !== null && !!m.separator && m.separator !== ' ' &&
      Number(number) > Number(base) + 1 && Number(number) <= Number(base) + 3 && Number(number) !== list &&
      (margin === null || levelled(line.page, line.box[0], line.box[1]) <= margin + AHEAD_INDENT);
    // "12 - 5 = 7" and "3 : 4" are a sum and a ratio, but "2 - 25" is also how question 2 is answered with 25.
    if (m && !m.explicit && /[:\-–]/.test(m.separator) && /^\d/.test(m.rest)) {
      // The question a student writes next is the one after the current one (or any, before the first):
      // "2 - 3 x 10^8 m/s" after answer 1 is question 2 answered in figures, however much it reads as a sum.
      const next = fresh.length > 0 && (base === null || Number(number) === Number(base) + 1);
      // It is a line of the answer when the number cannot open a question here, or when it reads as a sum
      // and is not the number that comes next.
      const inAnswer = number === base || !fresh.length || indented(line) || (SUM_RE.test(m.rest) && !next);
      // Otherwise it sits in the margin with the number of an unanswered question: the teacher decides.
      if (!inAnswer) { doubt = true; list = null; }
      m = null;
    }
    if (m && number && number === base) {
      doubt = false;
      // "1." written again inside answer 1 is the first point of a list, and "3." inside answer 3 can be the
      // third point of one; the words stay as written
      const first = number === '1' && current !== null && Boolean(answers[current.id]?.blocks.length);
      if (!m.explicit && (first || Number(number) === list)) list = Number(number) + 1;
      else rest = stripLabel(line.text, number);
    } else if (m && number) {
      // A number is a new question only when it can be one: "1. 2. 3." inside a long answer is a list.
      const far = indented(line, Number(number) === list);
      const point = !m.explicit && !doubt && current !== null && (far || !fresh.length);
      if (point && (Number(number) === list || number === '1')) {
        list = Number(number) + 1; // a point of a list that started at 1 inside this answer
      } else if (isNext || ahead || (fresh.length && (m.explicit || !far) && (m.explicit || ((base === null || Number(number) === Number(base) + 1) && Number(number) !== list) || !unclear(line)))) {
        // In the margin, and the question has no answer yet. Where the page cannot say what the margin is,
        // only the question that comes next is taken, and not when the number would as well carry on a
        // list that is running; any other number goes to the teacher.
        start(line, number, pick(fresh));
        rest = stripLabel(line.text, number);
        // A number written alone, a little lower than the line beside it: that line was filed under the
        // answer before, but it is the first line of this one.
        const prev = last;
        if (alone && prev && prev.q !== current && prev.line.page === line.page && beside(prev.line.box, line.box)) {
          const blocks = answers[prev.q.id].blocks;
          blocks.splice(blocks.indexOf(prev.block), 1);
          if (!blocks.length) delete answers[prev.q.id];
          add(current!, prev.block);
          if (/^\s*1\s*[.)]/.test(prev.block.type === 'text' ? prev.block.text : '')) list = 2;   // a list starts the answer
        }
      } else if (!fresh.length && m.explicit) {
        start(line, number, pick(candidates)); // "Q3" again: the student went back to an earlier answer
        rest = stripLabel(line.text, number);
      } else if (!fresh.length && !m.explicit && current !== null && base !== null && !doubt && Number(number) < Number(base) && Number(number) <= 10 && listStarted(current)) {
        // a small number whose question is answered already, inside a later answer that began a list with "1":
        // "2." of the list in answer 22
        list = Number(number) + 1;
      } else if (fresh.length || !far || !point) {
        // Either the number of an unanswered question, but indented like a point; or the number of an answered
        // question in the margin, which is as often a list whose "1." was not read as a return to that answer.
        doubt = true;
        list = null;
      }
      // what is left is an indented number of an answered question: a point whose list start was missed
    }
    // "(a) ..." moves to that part of the current number
    if (base && !doubt) {
      const pm = (rest || (m ? m.rest : source)).match(PART_RE);
      const part = pm && byNumber.get(base)?.find((q) => partOf(q) === pm[1].toLowerCase() && !notChosen(q));
      if (part) {
        if (part !== current) list = null;
        current = part;
        if (line.text) rest = line.text.replace(/^\s*(?:Q\.?\s*)?\d{0,3}\s*[.):\-–]?\s*\(?\s*([a-z]|[ivx]{1,4})\s*\)\s*/i, '');
      }
    }
    // A formula is stored as LaTeX, and one that could not be read as the cut-out of the page: its plain
    // reading (pieces of a fraction read as words) served only to find the question number above.
    const block: Block = line.cut
      ? { type: 'figure', kind: 'crop', image: null, src }
      : line.latex
        ? { type: 'formula', latex: line.latex, src, ...(line.low && { conf: 'low' as const }) }
        : { type: 'text', text: texMarks(rest.trim()), src, ...(line.low && { conf: 'low' as const }) };
    if (doubt) { loose(line.page, DOUBT_HINT, block); continue; }
    // a line that is only the question number carries no answer text, but it still shows where the answer starts
    if (block.type === 'text' && !block.text && line.text && current) continue;
    if (current) { add(current, block); last = { q: current, block, line }; }
    else loose(line.page, 'Written before the first question number.', block);
  }

  for (const q of paper.questions) {
    const a = answers[q.id];
    if (!a) continue;
    a.page = a.blocks[0]?.src?.page ?? 1;
    // "OR: ...", "(OR) ...", "(b) ...": the student says they answer the alternative
    const first = a.blocks.find((b) => b.type === 'text' && b.text.trim());
    if (q.or && first?.type === 'text' && OR_START_RE.test(first.text)) a.alt = 1;
    a.ticks = ((a.alt && q.or ? q.or : q).points ?? []).map(() => null);
    if (q.or) a.note = a.alt
      ? 'The student wrote "OR", so this is marked against the alternative. Change it if that is wrong.'
      : 'This question has an OR. Check which alternative the student answered.';
  }
  return { version: STRUCTURE_VERSION, pages: reading.pages.length, reader: reading.reader, answers, unassigned };
}

// OR in the languages of the papers, or the letter of the second alternative in brackets
export const OR_START_RE =/^\s*(?:[([]\s*)?(?:or|अथवा|లేదా|அல்லது|ಅಥವಾ|অথবা|ਜਾਂ|અથવા|അല്ലെങ്കിൽ)(?:\s*[)\]])?(?=[\s.:\-–)]|$)|^\s*\(\s*b\s*\)/iu;

/**
 * A formula inside a line of words, as the structure stores it: between $ signs. The reader marks it with
 * "\(" and "\)"; a dollar sign the student wrote becomes "\$". Nothing else of the reading is touched.
 */
export function texMarks(text: string) {
  if (!/\\[()]/.test(text)) return text;
  return text.replace(/(?<!\\)\$/g, '\\$').replace(/\\[()]/g, '$');
}

/** True when two boxes (left, top, width, height) share some height on the page and the second starts left of the first. */
function beside(a: number[], b: number[]) {
  return a[1] < b[1] + b[3] && b[1] < a[1] + a[3] && b[0] < a[0];
}

function sectionCode(kind: string, label: string) {
  const roman: Record<string, string> = { I: '1', II: '2', III: '3', IV: '4', V: '5' };
  return /MODULE/i.test(kind) ? 'M' + (roman[label.toUpperCase()] ?? label) : label.toUpperCase();
}

/**
 * How the left margin of one page leans: the change of the left edge per page height, 0 for a straight page.
 *
 * It is measured on lines that start under one another: a run of lines whose left edges follow each other
 * closely (the lines of one answer, a column of question numbers). The lean is the middle one of the slopes
 * between lines of the same run that are far enough apart. A jump to the right is an indent and starts
 * another run, so an indented list far down a straight page is not taken for a lean.
 *
 * Lines are never started exactly under one another, so a few slopes prove nothing: with many of them the
 * page leans only when most point the same way, and with a few only when every one shows a shift larger
 * than an uneven start can be. Null when the page has too little writing under one another to tell: it is
 * then treated as straight.
 */
function leanOf(lines: ReadLine[]): number | null {
  const runs: ReadLine[][] = [];
  for (const line of [...lines].sort((a, b) => a.box[1] - b.box[1])) {
    // the nearest run above that this line carries on: not further down than MIN_BASELINE, and not further
    // to the side than an uneven start plus the steepest lean allows
    const run = runs.findLast((r) => {
      const last = r[r.length - 1];
      const down = line.box[1] - last.box[1];
      return down <= MIN_BASELINE && Math.abs(line.box[0] - last.box[0]) <= RAGGED + MAX_SLANT * down;
    });
    if (run) run.push(line);
    else runs.push([line]);
  }
  const slopes: number[] = [];
  let smallest = Infinity; // the smallest shift of the left edge among the pairs measured
  for (const run of runs) {
    for (let i = 0; i < run.length; i++) {
      for (let j = i + 1; j < run.length; j++) {
        const down = run[j].box[1] - run[i].box[1];
        if (down < MIN_BASELINE) continue;
        const shift = run[j].box[0] - run[i].box[0];
        slopes.push(shift / down);
        smallest = Math.min(smallest, Math.abs(shift));
      }
    }
  }
  slopes.sort((a, b) => a - b);
  const n = slopes.length;
  const lean = Math.max(-MAX_SLANT, Math.min(MAX_SLANT, middle(slopes)));
  // many slopes: a lean when three quarters of them point the same way, otherwise a straight page
  if (n >= MANY_SLOPES) return slopes[Math.floor((n - 1) / 4)] > 0 || slopes[Math.ceil(((n - 1) * 3) / 4)] < 0 ? lean : 0;
  // a few: only when all point the same way and none could be an uneven start
  if (n >= 3 && (slopes[0] > 0 || slopes[n - 1] < 0) && smallest >= 1.5 * RAGGED) return lean;
  return null;
}

/** The middle value of a list (the lower of the two middle ones), 0 for an empty list. */
function middle(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0;
}

/** The question number a text starts with, if any. */
function label(text: string): Label | null {
  const m = text.match(NUMBER_RE);
  // "A3" and "A. 3" mean "Answer 3" only with a capital; "a. 3" is part (a) and "a3" is anything
  if (m && /^a\.?\s*$/.test(m[1] ?? '')) return null;
  if (m) return { number: m[2], separator: m[3], rest: m[4], explicit: Boolean(m[1]) };
  const q = text.match(BARE_Q_RE);
  if (q) return { number: q[1], separator: 'Q', rest: q[2], explicit: true };
  const s = text.match(SPACED_RE);
  return s ? { number: s[1], separator: ' ', rest: s[2], explicit: false } : null;
}

/** The reader's text without the question number at its start. */
function stripLabel(text: string, number: string) {
  const m = label(text);
  return m && m.number === number ? m.rest : text;
}
