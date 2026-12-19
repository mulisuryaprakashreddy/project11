// Step 3: labelled blocks -> a question tree, and the marking scheme -> key rows, then the two are joined.
// Every node keeps the ids of the blocks it came from, so nothing exists without a place on the page.
// These are plain rules. A model may replace this step later as long as it returns the same tree.
import type { Block } from './blocks.js';

export type KeyInfo = {
  answerText: string;
  valuePoints: string[];
  correctOption: string | null;
  distribution: string | null;
  total: number | null;
  acceptsOtherPoints: boolean;
  elaborate: boolean;
  alternative: boolean;
  blockIds: string[];
  fromParts?: boolean;
};
export type OptionNode = { label: string; text: string; blockIds: string[] };
export type PartNode = {
  label: string;
  text: string;
  marks: number | null;
  options: OptionNode[] | null;
  alternative: boolean;
  blockIds: string[];
  marksBlockIds?: string[];
  key?: KeyInfo;
};
export type TreeType = 'MCQ' | 'TRUE_FALSE' | 'FILL_BLANK' | 'MATCH' | 'ASSERTION_REASON' | 'PASSAGE' | 'DESCRIPTIVE';
export type QuestionNode = {
  id: string;
  group: string;
  number: string;
  type: TreeType;
  text: string;
  marks: number | null;
  marksExpr?: string;
  unitMarks?: number;
  unitCount?: number;
  /** "1×4=4" printed over more than four parts: the student answers this many of them */
  attemptCount?: number;
  /** the marks were read from the line of the first part ("27. (a) ... 2"), not from a line of the question */
  marksFromPart?: boolean;
  parts: PartNode[];
  options: OptionNode[] | null;
  choiceGroup: string | null;
  blockIds: string[];
  marksBlockIds?: string[];
  page: number;
  columnsHeader?: string;
  attachments?: { blockId: string; type: 'figure' | 'table' }[];
  key?: KeyInfo;
  keyMissing?: boolean;
};
export type Group = {
  code: string;
  title: string;
  choiceOf: string | null;
  instructions: { blockId: string; text: string }[];
  questions: QuestionNode[];
  blockIds: string[];
};
export type Tree = {
  meta: { maximumMarks?: number; questionCount?: number; timeHours?: number; subjectCode?: string; title?: string };
  instructions: { blockId: string; text: string; unreadable?: boolean }[];
  groups: Group[];
  /** In a paper with no section headings: how many numbered lines in front of question 1 were taken as instructions. */
  numberedBefore?: number;
  /** Pictures that belong to no question. */
  unplaced?: { blockId: string; page: number }[];
};
export type KeyRow = {
  group: string;
  number: string;
  partLabel: string | null;
  alternative: boolean;
  valueText: string;
  distribution: string | null;
  total: number | null;
  blockIds: string[];
  page: number;
  /** Rows of one printed answer share this number: "27. (a) ..." and the "(b) ..." under it. */
  answer: number;
  acceptsOtherPoints?: boolean;
  elaborate?: boolean;
  correctOption?: string;
  valuePoints?: string[];
  answerText?: string;
  /**
   * Only on an unlettered alternative row that the key prints as "Or / (i) ... / (ii) ...": the same lines
   * as one row each, for a paper whose alternative really has the parts (i), (ii).
   */
  romanRows?: KeyRow[];
};
export type Scheme = { rows: KeyRow[] };

const Q_RE = /^(?:Q\.?\s*(?:No\.?)?\s*)?(\d{1,3})\s*[.)]?\s*(.*)$/i;
// the same number at the start of a line of the key; "2.5 cm" is a decimal, not answer 2
const KEY_Q_RE = /^(?:Q\.?\s*(?:No\.?)?\s*|Ans(?:wer)?\.?\s*)?(\d{1,3})\s*[.)](?!\d)\s*(.*)$/i;
const PART_RE = /^\(([a-z]|[ivx]{1,4})\)\s*(.*)$/;
const MARKS_EXPR_RE = /^(\d+(?:\.\d+)?)\s*([½¼])?\s*[×xX]\s*(\d+)\s*(?:=\s*(\d+(?:\.\d+)?))?$/;
const HEADING_RE = /^(SECTION|OPTIONAL\s+MODULE|MODULE|PART|UNIT)\s*[–—-]?\s*([A-Z]|[IVX]+)\b\s*(.*)$/i;
const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5 };
const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export type PageSize = { page: number; width: number; height: number };
type MarkNode = { marks: number | null; marksExpr?: string; unitMarks?: number; unitCount?: number; marksBlockIds?: string[] };

/**
 * The section a heading line opens. A heading is centred, or is nothing but the heading
 * ("Section B", "PART II: Short answers"); a sentence that only starts with such a word is not one.
 */
function headingOf(b: Block): { code: string; module: boolean } | null {
  const hm = b.label === 'heading' && b.text.length < 60 ? b.text.match(HEADING_RE) : null;
  if (!hm || !(b.centred || /^$|^[:–—(-]/.test(hm[3].trim()))) return null;
  const module = hm[1].toUpperCase().includes('MODULE');
  const letter = hm[2].toUpperCase();
  return { code: module ? `M${ROMAN[letter] ?? letter}` : letter, module };
}

/** `base`, or `base-2`, `base-3`... when it is taken. Two sections or two questions never share an id. */
function unique(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/**
 * Numbered lines that are items of a list inside a question (or inside an answer), not new questions:
 *     5. Consider these statements :
 *          1. ...
 *          2. ...
 * Numbers alone cannot tell such a list from a section that starts again at 1, so the page decides: an item
 * is set in from the question number above it by more than a line height, and its number either does not
 * carry on from that question or carries on the list. A number at the margin is always a question.
 */
function listItems(lines: Block[], numberOf: (b: Block) => number | null, resets: (b: Block) => boolean): Set<string> {
  const items = new Set<string>();
  let anchor: Block | null = null;
  let anchorNumber = 0;
  let next: number | null = null;
  for (const b of lines) {
    if (resets(b)) { anchor = null; next = null; continue; }
    const n = numberOf(b);
    if (n == null || Number.isNaN(n)) continue;
    const height = anchor ? anchor.bbox[3] - anchor.bbox[1] : 0;
    if (anchor && b.page === anchor.page && height > 0 && b.bbox[0] - anchor.bbox[0] > height && (n <= anchorNumber || n === next)) {
      items.add(b.id);
      next = n + 1;
      continue;
    }
    anchor = b; anchorNumber = n; next = null;
  }
  return items;
}

/**
 * In a paper with no section headings: the line numbered 1 where the questions start. A numbered list of
 * instructions on the front page comes before it. Questions carry marks and instructions do not, so it is the
 * first "1" with a mark printed before the next "1". The last "1" is not it: a section that starts again at 1
 * under a heading we did not recognise would throw away every section before it.
 * With no marks printed anywhere, it is the "1" that opens the longest run 1, 2, 3...
 */
function firstQuestionOf(starts: Block[], lines: Block[]): Block | undefined {
  const number = (b: Block) => Number(b.text.match(Q_RE)?.[1]);
  const ones = starts.filter((b) => number(b) === 1);
  if (ones.length < 2) return ones[0] ?? starts[0];
  const at = new Map(lines.map((b, i) => [b.id, i]));
  const isMark = (b: Block) =>
    !!b.marksText && !b.unreadable && b.label !== 'meta' && b.label !== 'instruction' && (MARKS_EXPR_RE.test(b.marksText) || Number(b.marksText) <= 30 || b.marksText === '½');
  const marked = ones.find((b, i) => lines.slice(at.get(b.id)!, i + 1 < ones.length ? at.get(ones[i + 1].id)! : lines.length).some(isMark));
  if (marked) return marked;
  let best = ones[0];
  let bestRun = 0;
  for (const b of ones) {
    let i = starts.indexOf(b);
    let run = 1;
    while (starts[i + 1] && number(starts[i + 1]) === run + 1) { i++; run++; }
    if (run > bestRun) { best = b; bestRun = run; }
  }
  return best;
}

/**
 * Options printed inside a line of text: "... is : (A) iron (B) wood (C) glass (D) air".
 * Returns the text in front and the options before `until`, or null unless every letter before `until`
 * is there in order. "Assertion (A) : ..." and "statements (A) and (B)" name a statement, they are not options.
 */
function inlineOptions(text: string, until: string): { stem: string; options: { label: string; text: string }[] } | null {
  const labels = OPTION_LETTERS.slice(0, OPTION_LETTERS.indexOf(until) < 0 ? OPTION_LETTERS.length : OPTION_LETTERS.indexOf(until));
  if (!labels.length) return null;
  const start = text.lastIndexOf('(A)');
  if (start < 0) return null;
  const stem = text.slice(0, start).trim();
  if (/(assertion|reason|statements?|both|and|or|if|that)\s*$/i.test(stem)) return null;
  const options: { label: string; text: string }[] = [];
  let rest = text.slice(start);
  for (const [i, label] of labels.entries()) {
    if (!rest.startsWith(`(${label})`)) return null;
    const after = rest.slice(3);
    const end = i + 1 < labels.length ? after.indexOf(`(${labels[i + 1]})`) : -1;
    if (i + 1 < labels.length && end < 0) return null;
    const body = (end < 0 ? after : after.slice(0, end)).trim();
    // "(A) : the agents ..." and "(A) is true" speak about A
    if (!body || /^[:,;.]/.test(body)) return null;
    options.push({ label, text: body });
    rest = end < 0 ? '' : after.slice(end);
  }
  return { stem, options };
}

/**
 * @param wraps false when one line is one whole paragraph (a DOCX file): then no line is the wrapped
 *              continuation of the line above it.
 * @param pages the size of each page, to know where its top and bottom margins are (for pictures in them).
 */
export function structureQuestionPaper(blocks: Block[], wraps = true, pages: PageSize[] = []): Tree {
  const tree: Tree = { meta: {}, instructions: [], groups: [] };
  let group: Group | null = null;
  let q: QuestionNode | null = null;
  let part: PartNode | null = null;
  let lastNode: QuestionNode | PartNode | null = null; // receives continuation text
  let expectOption: string | null = null;
  let afterOr = false; // the line just read was "OR"
  let inAlternative = false; // from "OR" to the next question, every part belongs to the alternative
  let tail: Block | null = null; // the last line that went into the text of the current question
  const lines = blocks.filter((b) => b.type === 'line');
  const figures = blocks.filter((b) => b.type === 'figure');
  const tables = blocks.filter((b) => b.type === 'table' && b.real);
  const codes = new Set<string>();
  const nodeIds = new Set<string>();
  const items = listItems(lines, (b) => (b.label === 'qstart' && !b.unreadable ? Number(b.text.match(Q_RE)?.[1]) : null), (b) => !!headingOf(b));
  // With no section headings the questions go into one unnamed section; see firstQuestionOf for where it starts.
  let firstQuestion: string | null = null;
  if (!lines.some((b) => headingOf(b))) {
    const starts = lines.filter((b) => b.label === 'qstart' && !b.unreadable && !items.has(b.id));
    const first = firstQuestionOf(starts, lines);
    firstQuestion = first?.id ?? null;
    if (first) tree.numberedBefore = starts.indexOf(first);
  }
  // How far the text reaches on each page, to tell a line that was wrapped from one that ends early.
  const extent = new Map<number, { left: number; right: number }>();
  for (const b of lines) {
    if (b.marksText) continue; // the marks column is not text
    const e = extent.get(b.page);
    extent.set(b.page, { left: Math.min(e?.left ?? Infinity, b.bbox[0]), right: Math.max(e?.right ?? -Infinity, b.bbox[2]) });
  }
  /** The line runs to the right edge of the text and does not end its sentence: the next line carries it on. */
  const isWrapped = (b: Block) => {
    const e = extent.get(b.page);
    if (!wraps || !e || b.marksText || /[.?!:;।]$/.test(b.text.trim())) return false;
    return b.bbox[2] >= e.right - 0.12 * (e.right - e.left);
  };

  const newGroup = (code: string, title: string, blockId: string | null, choiceOf: string | null) => {
    group = { code: unique(code, codes), title, choiceOf, instructions: [], questions: [], blockIds: blockId ? [blockId] : [] };
    tree.groups.push(group);
    q = null; part = null; lastNode = null; expectOption = null; afterOr = false; inAlternative = false; tail = null;
    return group;
  };
  const attachMarks = (node: MarkNode, marksText: string | null | undefined, blockId: string) => {
    if (!marksText) return;
    const m = marksText.match(MARKS_EXPR_RE);
    if (m) {
      const unit = Number(m[1]) + (m[2] === '½' ? 0.5 : m[2] === '¼' ? 0.25 : 0);
      node.marksExpr = marksText;
      node.marks = m[4] ? Number(m[4]) : unit * Number(m[3]);
      node.unitMarks = unit;
      node.unitCount = Number(m[3]);
    } else if (/^\d+(\.\d+)?$/.test(marksText)) node.marks = Number(marksText);
    else if (marksText === '½') node.marks = 0.5;
    node.marksBlockIds = [...(node.marksBlockIds ?? []), blockId];
  };
  /** All four options on the line that opens the question or the part. */
  const takeInlineOptions = (node: QuestionNode | PartNode, blockId: string) => {
    const found = inlineOptions(node.text, '');
    if (!found) return;
    node.text = found.stem;
    node.options = found.options.map((o) => ({ ...o, blockIds: [blockId] }));
    expectOption = null;
  };
  const addOptions = (node: QuestionNode | PartNode, text: string, blockId: string) => {
    // Options are read in label order so "(A) (A) is true ... (B) ..." splits correctly.
    node.options ??= [];
    node.blockIds.push(blockId);
    let rest = text;
    let label = expectOption ?? 'A';
    const head = rest.match(/^\(([A-D])\)/)?.[1];
    const complete = expectOption == null && node.options.length > 0;
    if (head && (head < label || (complete && head !== 'A'))) {
      // The letter was read already, so this is a wrapped option that happens to start with a letter:
      // "... is not the correct explanation of / (A)." The words stay with the option above.
      const above: { text: string } = node.options.length ? node.options[node.options.length - 1] : node;
      above.text = (above.text + ' ' + text).trim();
      return;
    }
    if (head && head > label) {
      // The line opens with a later letter than expected. The letters before it are often at the end of
      // the question line ("... is : (A) iron" / "(B) wood ..."); otherwise one was lost and the count is flagged later.
      const before = node.options.length ? null : inlineOptions(node.text, head);
      if (before) {
        node.text = before.stem;
        node.options.push(...before.options.map((o) => ({ ...o, blockIds: [node.blockIds[node.blockIds.length - 2] ?? blockId] })));
      }
      label = head;
    }
    while (rest) {
      const start = rest.indexOf(`(${label})`);
      if (start < 0) break;
      const next = String.fromCharCode(label.charCodeAt(0) + 1);
      const after = rest.slice(start + 3);
      const end = after.indexOf(`(${next})`);
      node.options.push({ label, text: (end < 0 ? after : after.slice(0, end)).trim(), blockIds: [blockId] });
      rest = end < 0 ? '' : after.slice(end);
      label = next;
    }
    expectOption = label > 'D' ? null : label;
  };

  for (const [index, b] of lines.entries()) {
    const t = b.text;
    if (b.unreadable) { tree.instructions.push({ blockId: b.id, text: t, unreadable: true }); continue; }
    if (!group) {
      const mm = t.match(/(?:Maximum|Max\.?|Total)\s*Marks\s*:?\s*\]?\s*(\d+)/i); if (mm) tree.meta.maximumMarks = Number(mm[1]);
      const qc = t.match(/consists of (\d+) questions/i); if (qc) tree.meta.questionCount = Number(qc[1]);
      const tm = t.match(/Time\s*:?\s*(\d+(?:\.\d+)?)\s*Hours?/i); if (tm) tree.meta.timeHours = Number(tm[1]);
      const sub = t.match(/^\(?\s*(\d{3})\s*\)?$/); if (sub) tree.meta.subjectCode = sub[1];
      if (!tree.meta.title && b.centred && b.label !== 'heading' && /^[A-Z][A-Z ]{3,}$/.test(t)) tree.meta.title = t;
    }
    const heading = headingOf(b);
    if (heading) {
      newGroup(heading.code, t, b.id, heading.module ? 'MODULE' : null);
      continue;
    }
    // (`group` is assigned inside newGroup, which the compiler's flow analysis cannot see)
    const g = group as Group | null;
    if (b.label === 'subheading' && g && !g.questions.length) { g.title += ' ' + t; g.blockIds.push(b.id); continue; }

    const qm = b.label === 'qstart' && !items.has(b.id) ? t.match(Q_RE) : null;
    // A paper with no section headings still has questions: they go into one unnamed section.
    if (qm && !group && b.id === firstQuestion) newGroup('A', '', null, null);
    if (!group) { tree.instructions.push({ blockId: b.id, text: t + (b.marksText ? ' ' + b.marksText : '') }); continue; }
    const cur: Group = group;

    if (qm) {
      const number = qm[1];
      const node: QuestionNode = {
        id: unique(`${cur.code}-${number}`, nodeIds), group: cur.code, number, type: 'DESCRIPTIVE', text: '', marks: null,
        parts: [], options: null, choiceGroup: null, blockIds: [b.id], page: b.page,
      };
      q = node;
      cur.questions.push(node);
      part = null; lastNode = node; expectOption = null; afterOr = false; inAlternative = false; tail = b;
      const pm = qm[2].match(PART_RE);
      if (pm) { part = newPart(node, pm[1], pm[2], b.id); lastNode = part; }
      else node.text = qm[2];
      attachMarks(part ?? node, b.marksText, b.id);
      // "27. (a) ... 2": the mark on a part-opening line belongs to the question.
      if (part && part.marks != null && node.marks == null) { node.marks = part.marks; part.marks = null; node.marksFromPart = true; }
      takeInlineOptions(part ?? node, b.id);
      continue;
    }
    const cq: QuestionNode | null = q;
    if (b.label === 'or' && cq) { cq.choiceGroup = cq.number; afterOr = true; inAlternative = true; tail = null; cq.blockIds.push(b.id); continue; }
    // (a label and its pattern can disagree; then the line is kept as ordinary text further down)
    const pm = b.label === 'part' && cq ? t.match(PART_RE) : null;
    if (pm && cq) {
      // "OR (a) ... (b) ...": every part after the OR is the alternative, not only the first.
      part = newPart(cq, pm[1], pm[2], b.id, inAlternative);
      afterOr = false; lastNode = part; expectOption = null; tail = b;
      attachMarks(part, b.marksText, b.id);
      takeInlineOptions(part, b.id);
      continue;
    }
    if (b.label === 'option' && cq) {
      addOptions(part ?? cq, t, b.id);
      attachMarks(cq, b.marksText, b.id);
      tail = b;
      continue;
    }
    // "Column A   Column B" heads the two lists of a matching question. In any other question a line that
    // starts with the word is a line of the question.
    if (b.label === 'columns' && cq && /match/i.test(cq.text)) { cq.columnsHeader = t; cq.blockIds.push(b.id); tail = null; continue; }
    // A line inside a real table is kept in the table block, not repeated in the text.
    if (b.tableId && cq) { cq.blockIds.push(b.id); tail = null; continue; }
    // Marks-only line (e.g. "1×4=4" at the right margin on its own line).
    if (!t && b.marksText && cq) { attachMarks(cq, b.marksText, b.id); continue; }
    // Instruction lines inside a group apply to the questions that follow ("Answer any five of the following :").
    // Such a line comes after a question that has ended. When the line above it is still running (it reaches
    // the right edge, ends in no full stop and carries no mark), "Note ..." or "Answer ..." is the next
    // line of that same question. Two things say it is an instruction all the same: the line above is a row
    // of options (short items side by side, not a sentence that wraps), or the line reads as a whole
    // instruction ("Answer any one of the following :").
    const above = lastNode as QuestionNode | PartNode | null;
    const afterOptions = (tail as Block | null)?.label === 'option' || !!above?.options?.length;
    const wholeInstruction = /:\s*$/.test(t) || /\b(any|all|following)\b/i.test(t);
    const carriesOn =
      b.label === 'instruction' && !!cq && tail != null && lines[index - 1] === tail && isWrapped(tail) && !afterOptions && !wholeInstruction;
    if ((b.label === 'instruction' && !carriesOn) || (!cq && b.label === 'text')) { cur.instructions.push({ blockId: b.id, text: t }); tail = null; continue; }
    if (cq && lastNode) {
      // Continuation of the current node's text (wrapped line, passage, "Reason (R) :" line).
      const ln: QuestionNode | PartNode = lastNode;
      // An OR alternative that is not lettered: the text after "OR" is the alternative.
      if (afterOr) { part = newPart(cq, '', t, b.id, true); lastNode = part; afterOr = false; tail = b; attachMarks(cq, b.marksText, b.id); continue; }
      const last: { text: string } = ln.options?.length ? ln.options[ln.options.length - 1] : ln;
      last.text = (last.text + ' ' + t).trim();
      ln.blockIds.push(b.id);
      tail = b;
      // A mark at the end of a part's wrapped line is that part's mark. Two cases stay with the question:
      // the part that opened on the question's own line ("27. (a) ... / ... 2", as on a single line), and
      // "1×5=5" after the last part when the question has no marks yet (it counts all the parts).
      const onQuestionLine = ln.blockIds[0] === cq.blockIds[0];
      const forQuestion = ln === cq || (cq.marks == null && (onQuestionLine || MARKS_EXPR_RE.test(b.marksText ?? '')));
      attachMarks(forQuestion ? cq : ln, b.marksText, b.id);
      if (forQuestion && ln !== cq && onQuestionLine && b.marksText) cq.marksFromPart = true;
      continue;
    }
    cur.instructions.push({ blockId: b.id, text: t });
  }

  for (const g of tree.groups) for (const qq of g.questions) finaliseQuestion(qq);
  linkFiguresAndTables(tree, figures, tables, blocks, pages);
  return tree;
}

function newPart(q: QuestionNode, label: string, text: string, blockId: string, alternative = false): PartNode {
  const p: PartNode = { label, text, marks: null, options: null, alternative, blockIds: [blockId] };
  q.parts.push(p);
  return p;
}

function finaliseQuestion(q: QuestionNode) {
  const text = (q.text + ' ' + q.parts.map((p) => p.text).join(' ')).toLowerCase();
  if ((q.options?.length ?? 0) >= 3 && !q.parts.length) q.type = 'MCQ';
  else if (/true or false|true\/false|true \/ false/.test(text)) q.type = 'TRUE_FALSE';
  else if (/fill in the blank/.test(text)) q.type = 'FILL_BLANK';
  else if (/^match\b|match column|match the following/.test(q.text.toLowerCase())) q.type = 'MATCH';
  else if (/assertion/.test(text)) q.type = 'ASSERTION_REASON';
  else if (/passage/.test(q.text.toLowerCase())) q.type = 'PASSAGE';
  else if ((q.options?.length ?? 0) >= 3) q.type = 'MCQ';
  else q.type = 'DESCRIPTIVE';

  const sum = (parts: PartNode[]) => (parts.length && parts.every((p) => p.marks != null) ? parts.reduce((s, p) => s + (p.marks ?? 0), 0) : null);
  // "5. (a) ... 2 / (b) ... 3": the 2 on the question's own line was taken for the question, but every
  // other part (on that side of an OR) has its own mark, so it is the mark of part (a).
  const side = q.parts.filter((p) => !p.alternative);
  if (q.marksFromPart && q.unitMarks == null && side.length > 1 && side[0] === q.parts[0] && side[0].marks == null && sum(side.slice(1)) != null) {
    side[0].marks = q.marks;
    q.marks = null;
  }
  if (q.unitMarks != null && q.unitCount != null && !q.choiceGroup && q.parts.length > q.unitCount && q.parts.every((p) => p.marks == null)) {
    // "1×4=4" over five parts: any four of them. The parts get no marks of their own (five times the unit
    // would be more than the question is worth); it stays one question with a number to attempt.
    q.attemptCount = q.unitCount;
  } else if (q.unitMarks != null && q.parts.length) {
    // "1×2=2" on a parent: each part is worth the unit.
    for (const p of q.parts) if (p.marks == null) p.marks = q.unitMarks;
  }
  if (q.choiceGroup) {
    // Internal choice: the question is worth what one side is worth, and a side can have several parts.
    const main = q.parts.filter((p) => !p.alternative);
    const alternative = q.parts.filter((p) => p.alternative);
    if (q.marks == null) q.marks = sum(main) ?? sum(alternative);
    // one part on each side: both carry the question's marks
    if (q.parts.length >= 2 && main.length <= 1 && alternative.length <= 1) for (const p of q.parts) if (p.marks == null) p.marks = q.marks;
  } else if (q.marks == null && q.parts.length) {
    const marked = q.parts.filter((p) => p.marks != null);
    const last = q.parts[q.parts.length - 1];
    if (marked.length === q.parts.length) q.marks = sum(marked);
    else if (marked.length === 1 && marked[0] === last) {
      // One mark, printed once after the last part, is the mark of the whole question.
      q.marks = last.marks;
      q.marksBlockIds = [...(q.marksBlockIds ?? []), ...(last.marksBlockIds ?? [])];
      last.marks = null;
    }
    // Any other mix ("(a) ... 2 / (b) ... 2 / (c) ..."): a mark was missed somewhere. Adding up the ones that
    // were read would give a wrong total without a word, so the question is left without marks and the
    // teacher is asked to type them.
  }
  q.blockIds = [...new Set(q.blockIds)];
}

// A figure or table belongs to the question whose text sits just above it on the same page;
// a real table also belongs to the question whose lines are inside it.
function linkFiguresAndTables(tree: Tree, figures: Block[], tables: Block[], blocks: Block[], pages: PageSize[]) {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const all = tree.groups.flatMap((g) => g.questions);
  const lines = blocks.filter((b) => b.type === 'line');
  const sizeOf = new Map(pages.map((p) => [p.page, p]));
  /** The same rectangle on at least three pages: a logo, a watermark or a border, not a picture of a question. */
  const repeats = (obj: Block) => {
    const near = (sizeOf.get(obj.page)?.width ?? 600) * 0.01;
    const same = figures.filter((f) => f.bbox.every((v, i) => Math.abs(v - obj.bbox[i]) <= near));
    return new Set(same.map((f) => f.page)).size >= 3;
  };
  /** Wholly inside the top or bottom margin of its page, where headers and footers run. */
  const inMargin = (obj: Block) => {
    const size = sizeOf.get(obj.page);
    return !!size && (obj.bbox[3] <= size.height * 0.12 || obj.bbox[1] >= size.height * 0.88);
  };
  for (const obj of [...figures, ...tables]) {
    // A rectangle that repeats page after page is page furniture wherever it sits: a footer logo, a
    // watermark in the middle, a border whose top edge is below the first line. It is in no question.
    if (obj.type === 'figure' && repeats(obj)) continue;
    let best: QuestionNode | null = null;
    let bestDist = Infinity;
    const rowIds = new Set((obj.rows ?? []).map((r) => r.blockId));
    for (const q of all) {
      if (rowIds.size && q.blockIds.some((id) => rowIds.has(id))) { best = q; bestDist = 0; break; }
      for (const id of [...q.blockIds, ...q.parts.flatMap((p) => p.blockIds)]) {
        const b = byId.get(id);
        if (!b || b.type !== 'line' || b.page !== obj.page || b.bbox[1] > obj.bbox[1] + 4) continue;
        const d = Math.max(0, obj.bbox[1] - b.bbox[3]);
        if (d < bestDist) { bestDist = d; best = q; }
      }
    }
    // At the top of a page, with no question above it: it carries on from the page before, so it belongs
    // to the last question that started there. The question below it is not taken: a picture is printed
    // under the words that speak of it, and above the first question it is a crest.
    let earlier: QuestionNode | null = null;
    if (!best) for (const q of all) if (q.page < obj.page) earlier = q;
    if (!best && obj.type === 'figure') {
      // Page furniture is decided before the picture is given away. A frame is a rectangle drawn round
      // lines of text: a page border (it holds the next question), a box round an instruction. A diagram
      // whose labels are lines of the question that runs on from the page before is not a frame.
      const owned = new Set(earlier ? [...earlier.blockIds, ...earlier.parts.flatMap((p) => p.blockIds)] : []);
      const inside = lines.filter((l) => l.page === obj.page && centreInside(l.bbox, obj.bbox));
      if (inside.some((l) => !owned.has(l.id))) continue;
      // A picture alone in the header or footer is not part of a question either, but it is told to the
      // teacher so that it does not vanish.
      if (inMargin(obj)) { (tree.unplaced ??= []).push({ blockId: obj.id, page: obj.page }); continue; }
    }
    best ??= earlier;
    if (best) { (best.attachments ??= []).push({ blockId: obj.id, type: obj.type as 'figure' | 'table' }); best.blockIds.push(obj.id); continue; }
    // Left over in front of the first question: told to the teacher.
    if (obj.type === 'figure') (tree.unplaced ??= []).push({ blockId: obj.id, page: obj.page });
  }
}

function centreInside(b: number[], box: number[]) {
  const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2;
  return x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
}

// ---------- Marking scheme ----------
/**
 * @param sections the section codes of the question paper. A heading in the key counts only when the paper
 *                 has that section, so that the answers of sections that start again at 1 stay apart.
 */
export function structureMarkingScheme(blocks: Block[], sections?: Iterable<string>): Scheme {
  const textOf = new Map(blocks.map((b) => [b.id, b.text]));
  const known = sections ? new Set(sections) : null;
  const seen = new Set<string>();
  const rows: KeyRow[] = [];
  let group = 'ALL';
  let row: KeyRow | null = null;
  let afterOr = false; // the line just read was "OR"
  let inAlternative = false; // from "OR" to the next numbered answer, every row answers the alternative
  let answer = 0;
  const lines = blocks.filter((x) => x.type === 'line');
  const headingIn = (b: Block) => {
    const strict = headingOf(b);
    if (strict) return strict.code;
    const hm = b.text.match(/^(?:OPTIONAL\s+)?MODULE\s*[–—-]?\s*([IVX]+)\b/i);
    return hm ? `M${ROMAN[hm[1].toUpperCase()] ?? hm[1].toUpperCase()}` : null;
  };
  // "1) ... 2) ..." set in under an answer are its value points, not the answers 1 and 2
  const items = listItems(lines, (b) => (b.unreadable ? null : Number(b.text.match(KEY_Q_RE)?.[1] ?? NaN)), (b) => headingIn(b) != null);
  for (const b of lines) {
    const t = b.text;
    if (b.unreadable) continue;
    const heading = headingIn(b);
    if (heading) {
      // The paper's own code for this section; a heading printed again on a later page carries the section on.
      const code = unique(heading, seen);
      group = !known || known.has(code) ? code : known.has(heading) ? heading : 'ALL';
      row = null; afterOr = false; inAlternative = false;
      continue;
    }
    if (/^(Or|OR)$/.test(t)) { afterOr = true; inAlternative = true; if (row) attachKeyMarks(row, b); continue; }
    const qm = items.has(b.id) ? null : t.match(KEY_Q_RE);
    if (qm) {
      const pm = qm[2].match(PART_RE);
      // "27. (a) ..." and later "27. (b) ..." are one answer. Anything else opens a new one, also the same
      // number again without a new letter: that is the next section starting at the same number.
      const current: KeyRow | null = row;
      const same = current != null && current.number === qm[1] && current.partLabel != null && pm != null
        && !rows.some((r) => r.answer === current.answer && r.alternative === inAlternative && r.partLabel === pm[1]);
      if (!same) { answer++; inAlternative = false; }
      row = { group, number: qm[1], partLabel: pm ? pm[1] : null, alternative: inAlternative, valueText: pm ? pm[2] : qm[2], distribution: null, total: null, blockIds: [b.id], page: b.page, answer };
      rows.push(row); afterOr = false; attachKeyMarks(row, b); continue;
    }
    if (!row) continue; // text before the first numbered answer: the scheme's heading
    const cur: KeyRow = row;
    const pm = t.match(PART_RE);
    const romanParts = rows.some((x) => x.number === cur.number && x.group === cur.group && x.partLabel === 'i' && /^\d/.test(textOf.get(x.blockIds[0]) ?? ''));
    const romanItem = pm != null && /^[ivx]+$/.test(pm[1]) && !romanParts;
    if (pm && romanItem && afterOr) {
      // "Or" and then "(i) ... (ii) ...", the usual way a scheme lists the points of the alternative's
      // answer: they open the unlettered alternative row and must not be added to the answer above the "Or".
      const item: KeyRow = { group, number: cur.number, partLabel: pm[1], alternative: true, valueText: pm[2], distribution: null, total: null, blockIds: [b.id], page: b.page, answer };
      row = { ...item, partLabel: '', valueText: `(${pm[1]}) ${pm[2]}`, blockIds: [b.id], romanRows: [item] };
      rows.push(row); afterOr = false; attachKeyMarks(row, b); attachKeyMarks(item, b); continue;
    }
    const unletteredAlternative = cur.alternative && cur.partLabel === '';
    if (pm && romanItem && ((cur.partLabel && /^[a-z]$/.test(cur.partLabel)) || unletteredAlternative)) {
      // a roman-numbered point of the answer above it; after "Or" each point starts a line of its own
      cur.valueText = (cur.valueText + (unletteredAlternative ? '\n' : ' ') + '(' + pm[1] + ') ' + pm[2]).trim(); cur.blockIds.push(b.id); attachKeyMarks(cur, b);
      if (cur.romanRows) {
        const item: KeyRow = { group, number: cur.number, partLabel: pm[1], alternative: true, valueText: pm[2], distribution: null, total: null, blockIds: [b.id], page: b.page, answer };
        cur.romanRows.push(item); attachKeyMarks(item, b);
      }
      continue;
    }
    if (pm) {
      row = { group, number: cur.number, partLabel: pm[1], alternative: inAlternative, valueText: pm[2], distribution: null, total: null, blockIds: [b.id], page: b.page, answer };
      rows.push(row); afterOr = false; attachKeyMarks(row, b); continue;
    }
    if (afterOr) {
      // An unlettered alternative answer, also after a lettered row ("1. (a) ... / Or / ..."): the text
      // after "OR" answers the other side and must not be added to the answer above it.
      row = { group, number: cur.number, partLabel: '', alternative: true, valueText: t, distribution: null, total: null, blockIds: [b.id], page: b.page, answer };
      rows.push(row); afterOr = false; attachKeyMarks(row, b); continue;
    }
    cur.valueText = (cur.valueText + '\n' + t).trim(); cur.blockIds.push(b.id); attachKeyMarks(cur, b);
    const item = cur.romanRows?.[cur.romanRows.length - 1];
    if (item) { item.valueText = (item.valueText + '\n' + t).trim(); item.blockIds.push(b.id); attachKeyMarks(item, b); }
  }
  for (const r of rows) { finaliseKeyRow(r); r.romanRows?.forEach(finaliseKeyRow); }
  attachKeyFigures(rows, blocks);
  return { rows };
}

// A drawing in the key (a labelled diagram, a graph) is part of the answer printed above it. Its rectangle
// goes into that row, so the teacher sees it where the key is shown. A frame round several answers is not one.
function attachKeyFigures(rows: KeyRow[], blocks: Block[]) {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const owner = new Map<string, KeyRow>();
  for (const r of rows) for (const id of r.blockIds) owner.set(id, r);
  const lines = blocks.filter((b) => b.type === 'line');
  for (const fig of blocks.filter((b) => b.type === 'figure')) {
    const inside = lines.filter((l) => l.page === fig.page && centreInside(l.bbox, fig.bbox));
    const owners = new Set(inside.map((l) => owner.get(l.id)));
    if (owners.size > 1 || owners.has(undefined)) continue;
    let best: KeyRow | null = owners.size ? ([...owners][0] ?? null) : null;
    let bestDist = Infinity;
    if (!best) for (const r of rows) for (const id of r.blockIds) {
      const b = byId.get(id);
      if (!b || b.type !== 'line' || b.page !== fig.page || b.bbox[1] > fig.bbox[1] + 4) continue;
      const d = Math.max(0, fig.bbox[1] - b.bbox[3]);
      if (d < bestDist) { bestDist = d; best = r; }
    }
    if (!best) for (const r of rows) if (r.page < fig.page) best = r;
    if (best) best.blockIds.push(fig.id);
  }
}

function attachKeyMarks(row: KeyRow, b: Block) {
  if (!b.marksText) return;
  for (const token of b.marksText.replace(/\s*\+\s*/g, '+').split(/\s+(?=\d)/)) {
    if (/[×xX+]/.test(token)) row.distribution = token.replace(/\s+/g, '');
    else if (/^\d+(\.\d+)?$/.test(token)) row.total = Number(token);
  }
  row.blockIds.push(b.id);
}

function finaliseKeyRow(r: KeyRow) {
  let v = r.valueText.trim();
  r.acceptsOtherPoints = /\(any other (relevant )?points?\)/i.test(v);
  r.elaborate = /\(elaborate\)/i.test(v);
  v = v.replace(/\(any other (relevant )?points?\)/gi, '').replace(/\(elaborate\)/gi, '').replace(/[ \t]+/g, ' ').trim();
  const flat = v.replace(/\s+/g, ' ');
  const opt = flat.match(/^\(?([A-Da-d])\)[.:]?\s*(.*)$/) ?? flat.match(/^(?:Option\s+)?([A-Da-d])[.:]?$/);
  if (opt) { r.correctOption = opt[1].toUpperCase(); v = (opt[2] ?? '').trim(); }
  else if (/^(true|false)\.?$/i.test(flat)) r.correctOption = flat[0].toUpperCase() + flat.slice(1).toLowerCase().replace('.', '');
  r.valuePoints = splitValuePoints(v);
  r.answerText = v.replace(/\s+/g, ' ');
}

const ROMAN_MARKERS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];
const BULLET_RE = /^(\(?(?:i|ii|iii|iv|v|vi|\d{1,2})\)|\d{1,2}\.|[-•*–])\s+/;
// a full stop after one of these does not end a sentence: "Dr. B. R. Ambedkar", "Fig. 2", "No. 5"
const ABBREVIATION_RE = /(?:^|[^A-Za-z])(?:[A-Z]|Dr|Mr|Mrs|Ms|Sri|Smt|St|No|Fig|Eq|vs|viz|e\.g|i\.e)\.$/;

// One value point per printed line, per roman-numbered item or per sentence.
export function splitValuePoints(v: string) {
  if (!v) return [];
  const byLine = v.split('\n').map((s) => s.trim()).filter(Boolean);
  const bullets = byLine.filter((l) => BULLET_RE.test(l)).length;
  // A list with or without a line in front of it ("Any two:"): every line after the first is an item.
  // When the first line is an item and a later one is not, the items wrap onto more lines: read it as a whole.
  const listed = BULLET_RE.test(byLine[0]) ? bullets === byLine.length : bullets === byLine.length - 1;
  if (byLine.length > 1 && listed) return byLine.map((l) => l.replace(BULLET_RE, '')).filter(Boolean);
  const flat = v.replace(/\s+/g, ' ').trim();
  // "(i) ... (ii) ... (iii) ...": the markers count only in that order. A stray "(i)" or "(v)" further on
  // names something ("current (i)", "see (i) above") and stays in the text.
  const pieces: string[] = [];
  let from = 0;
  let want = 0;
  for (const m of flat.matchAll(/\((i|ii|iii|iv|v|vi|vii|viii)\)/g)) {
    // "(i)" opens a list when it is the first thing in the text or a "(ii)" follows it (also a second list)
    const opens = m[1] === 'i' && (m.index === 0 || flat.includes('(ii)', m.index));
    if (m[1] === 'i' ? !opens : m[1] !== ROMAN_MARKERS[want]) continue;
    pieces.push(flat.slice(from, m.index));
    from = m.index + m[0].length;
    want = m[1] === 'i' ? 1 : want + 1;
  }
  pieces.push(flat.slice(from));
  return pieces.flatMap(sentences).map((s) => s.trim()).filter(Boolean);
}

/**
 * A roman-numbered row whose line goes on with the next numbers: "(i) first point (ii) second point" printed
 * on one line (a table row of the key). Returns the text cut at the markers that follow the row's own.
 */
function romanRun(label: string, text: string): string[] {
  let want = ROMAN_MARKERS.indexOf(label) + 1;
  if (want <= 0) return [text];
  const pieces: string[] = [];
  let from = 0;
  for (const m of text.matchAll(/\((i|ii|iii|iv|v|vi|vii|viii)\)/g)) {
    if (m[1] !== ROMAN_MARKERS[want]) continue;
    pieces.push(text.slice(from, m.index));
    from = m.index + m[0].length;
    want++;
  }
  pieces.push(text.slice(from));
  return pieces.map((x) => x.trim()).filter(Boolean);
}

/** Splits after "." or ";" before a capital, except where the full stop belongs to an initial or an abbreviation. */
function sentences(text: string): string[] {
  const out: string[] = [];
  for (const chunk of text.split(/(?<=[.;])\s+(?=[A-Z])/)) {
    const before = out[out.length - 1];
    if (before != null && ABBREVIATION_RE.test(before)) out[out.length - 1] = before + ' ' + chunk;
    else out.push(chunk);
  }
  return out;
}

// ---------- Join the key to the questions ----------
export function mergeKeyIntoTree(tree: Tree, scheme: Scheme): KeyRow[] {
  const used = new Set<KeyRow>();
  const taken = new Set<number>(); // printed answers already given to a question
  const cache = new Map<KeyRow, KeyInfo>();
  const keyOf = (r: KeyRow): KeyInfo => {
    if (!cache.has(r))
      cache.set(r, {
        answerText: r.answerText ?? '', valuePoints: r.valuePoints ?? [], correctOption: r.correctOption ?? null, distribution: r.distribution,
        total: r.total, acceptsOtherPoints: !!r.acceptsOtherPoints, elaborate: !!r.elaborate, alternative: r.alternative, blockIds: r.blockIds,
      });
    return cache.get(r)!;
  };
  /**
   * Gives the question the next printed answer with its number that nobody has taken. Answers are taken in
   * the order they are printed, so when the numbers start again in each section, each section gets its own.
   * `anySection` also accepts an answer printed under another section's heading.
   */
  const attach = (q: QuestionNode, anySection: boolean): boolean => {
    const first = scheme.rows.find((r) => r.number === q.number && !taken.has(r.answer) && (anySection || r.group === 'ALL' || r.group === q.group));
    if (!first) return false;
    taken.add(first.answer);
    let candidates = scheme.rows.filter((r) => r.answer === first.answer);
    const alternativeLabels = q.parts.filter((p) => p.alternative).map((p) => p.label);
    if (!alternativeLabels.length) {
      // The key prints "Or" inside an answer and the paper has no OR there: it is a second accepted answer
      // to the same question or part, so it stays with the answer printed just before it.
      const kept: KeyRow[] = [];
      for (const r of candidates) {
        const before = kept[kept.length - 1];
        if (!(r.alternative && r.partLabel === '' && before)) { kept.push(r); continue; }
        before.valueText = (before.valueText + '\nOr\n' + r.valueText).trim();
        before.total ??= r.total; before.distribution ??= r.distribution; before.blockIds.push(...r.blockIds);
        finaliseKeyRow(before); cache.delete(before); used.add(r);
      }
      candidates = kept;
    } else {
      // "Or / (i) ... / (ii) ..." where the paper's alternative has exactly the parts (i), (ii): one row each.
      candidates = candidates.flatMap((r) => {
        const items = r.romanRows ?? [];
        if (items.length < 2 || !items.every((x) => alternativeLabels.includes(x.partLabel ?? ''))) return [r];
        used.add(r);
        return items;
      });
    }
    const main = candidates.find((r) => r.partLabel == null) ?? null;
    const labelled = candidates.filter((r) => r.partLabel != null);
    const mainParts = q.parts.filter((p) => !p.alternative);
    const alternativeParts = q.parts.filter((p) => p.alternative);
    /** Several rows that are the value points of one answer: "5. (i) first point / (ii) second point". */
    const together = (rows: KeyRow[], alternative: boolean): KeyInfo => {
      for (const r of rows) used.add(r);
      return {
        answerText: rows.map((r) => (r.partLabel ? `(${r.partLabel}) ` : '') + (r.answerText ?? '')).join(' '),
        valuePoints: rows.flatMap((r) => (r.partLabel ? romanRun(r.partLabel, r.answerText ?? '') : (r.valuePoints ?? []))).filter(Boolean),
        correctOption: null,
        distribution: rows.map((r) => r.distribution).find(Boolean) ?? null,
        total: rows.map((r) => r.total).find((v) => v != null) ?? null,
        acceptsOtherPoints: rows.some((r) => r.acceptsOtherPoints),
        elaborate: rows.some((r) => r.elaborate),
        alternative,
        blockIds: rows.flatMap((r) => r.blockIds),
      };
    };
    // The question has no parts on its own side of the OR (or no OR at all), so the lettered rows on that
    // side are its value points, not answers to parts.
    const own = mainParts.length ? [] : labelled.filter((r) => !alternativeParts.length || !r.alternative);
    if (main && own.length) {
      for (const r of own) {
        main.valueText = (main.valueText + '\n' + (r.partLabel ? '(' + r.partLabel + ') ' : '') + r.valueText).trim();
        main.total ??= r.total; main.distribution ??= r.distribution; main.blockIds.push(...r.blockIds); used.add(r);
      }
      finaliseKeyRow(main); cache.delete(main);
    }
    if (main) { q.key = keyOf(main); used.add(main); }
    else if (own.length) q.key = together(own, false);
    // The same on the other side: one alternative without parts, and the key lists its points after "Or".
    const others = labelled.filter((r) => r.alternative && !own.includes(r));
    if (alternativeParts.length === 1 && !alternativeParts[0].label && others.length > 1) alternativeParts[0].key = together(others, true);
    const lettered = labelled.filter((r) => !own.includes(r) && !(alternativeParts[0]?.key && others.includes(r)));
    // A part takes the row with its own letter. Rows are matched by their place in the list only when the
    // key letters its rows differently from the paper ("(i), (ii)" for "(a), (b)") or the part has no
    // letter; otherwise a part the key leaves out would be given the answer of another part.
    const letters = new Set(q.parts.map((p) => p.label).filter(Boolean));
    const byPlace = !lettered.some((r) => letters.has(r.partLabel!));
    const partRows: KeyRow[] = [];
    q.parts.forEach((p, i) => {
      if (p.key) return;
      const free = lettered.filter((r) => !partRows.includes(r));
      const sameLetter = p.label ? free.filter((r) => r.partLabel === p.label) : [];
      // "(a) (b) OR (a) (b)": the same letter on both sides; the row from the same side of the OR wins
      let r: KeyRow | null = sameLetter.find((x) => x.alternative === p.alternative) ?? sameLetter[0] ?? null;
      if (!r && (!p.label || byPlace)) r = free.find((x) => x.alternative === p.alternative) ?? free[0] ?? null;
      // the key gives the alternative without its letter: "Or" and then the answer
      if (!r && p.alternative) r = free.find((x) => x.alternative && x.partLabel === '') ?? null;
      // the first part's answer often sits on the question's own row: "27. (a) ..."
      r ??= i === 0 && main && !q.text ? main : null;
      if (r) { p.key = keyOf(r); used.add(r); partRows.push(r); }
    });
    // Compound answers: the total printed once on the last part applies to the question.
    const total = [main, ...partRows].map((r) => r?.total).find((v) => v != null);
    if (q.key) q.key.total ??= total ?? null;
    else if (total != null)
      q.key = { total, distribution: partRows.map((r) => r.distribution).find(Boolean) ?? null, answerText: '', valuePoints: [], correctOption: null, acceptsOtherPoints: false, elaborate: false, alternative: false, blockIds: [], fromParts: true };
    return true;
  };
  const all = tree.groups.flatMap((g) => g.questions);
  // First every question takes an answer from its own section. Only then may a question that found none
  // take one printed under another heading (the key missed a heading, or printed one the paper lacks).
  // That is safe only for a number the paper uses once: where the numbers start again in each section,
  // the answer left over belongs to another question with that number.
  const without = all.filter((q) => !attach(q, false));
  for (const q of without) if (all.filter((x) => x.number === q.number).length === 1) attach(q, true);
  for (const q of all) if (!q.key && !q.parts.some((p) => p.key)) q.keyMissing = true;
  return scheme.rows.filter((r) => !used.has(r));
}
