// What the readers read from a split sheet -> the fixed Sheet structure.
// The sheet was cut by question before anything was read (ai/splitter.py), so every line already has its
// question: nothing here looks for question numbers. Writing under a number the paper does not have, or
// before any number, is kept as "unassigned" for the teacher to place.
import { STRUCTURE_VERSION, type Answer, type Block, type Paper, type Question, type Sheet, type Src } from '../../../common/structure/types.js';
import { OR_START_RE, texMarks, type ReadLine } from './map-sheet.js';

type Line = Omit<ReadLine, 'ocrText'>;
/** What the worker's "extract" command returns (ai/extract.py). */
export type SplitReading = {
  /** the reader of words */
  reader: string;
  /** the reader of formulas: 'texteller', or the reader of words when TexTeller is not installed */
  formulaReader: string;
  pages: { page: number; width: number; height: number }[];
  /** by the key of the answer picture */
  answers: Record<string, { question: number | null; part?: string | null; lines: Line[]; figures: { page: number; box: number[] }[] }>;
  read: { words: number; formulas: number };
  seconds: number;
};

const PART_RE = /^\s*\(?\s*([a-z]|[ivx]{1,4})\s*\)\s*(.*)$/i;
const partOf = (q: Question) => q.number.match(/\(([^)]+)\)\s*$/)?.[1]?.toLowerCase() ?? null;
const baseOf = (q: Question) => q.number.match(/\d+/)?.[0] ?? null;

export function mapSplit(paper: Paper, reading: SplitReading): Sheet {
  const answers: Record<string, Answer> = {};
  const unassigned: Sheet['unassigned'] = [];
  const add = (q: Question, block: Block) => {
    const a = (answers[q.id] ??= { alt: 0, page: block.src!.page, blocks: [], ticks: [], auto: null, final: null, approved: false });
    a.blocks.push(block);
  };

  for (const answer of Object.values(reading.answers)) {
    const items = [
      ...answer.lines.map((line) => ({ page: line.page, top: line.box[1], line, figure: undefined })),
      ...answer.figures.map((figure) => ({ page: figure.page, top: figure.box[1], line: undefined, figure })),
    ].sort((a, b) => a.page - b.page || a.top - b.top);
    if (!items.length) continue;
    // "20(a)" and "20(b)" are written under one "20": the answer starts in the question without a part
    // (or the first part) and moves when the student writes "(b)"
    const same = answer.question == null ? [] : paper.questions.filter((q) => baseOf(q) === String(answer.question));
    // an answer that was cut out for one part ("20b": the splitter saw the student's "(b)") is that part's
    const cut = answer.part ? same.find((q) => partOf(q) === answer.part!.toLowerCase()) : undefined;
    let current: Question | undefined = cut ?? same.find((q) => !partOf(q) && !answers[q.id]) ?? same.find((q) => !answers[q.id]) ?? same[0];
    const loose: Block[] = [];
    for (const item of items) {
      let block: Block;
      if (item.figure) {
        block = { type: 'figure', kind: 'diagram', image: null, src: { doc: 'sheet', page: item.page, box: item.figure.box } };
      } else {
        const line = item.line!;
        const src: Src = { doc: 'sheet', page: line.page, box: line.box };
        let text = line.text ?? '';
        const pm = text.match(PART_RE);
        const part = pm && same.find((q) => partOf(q) === pm[1].toLowerCase());
        if (part) {
          current = part;
          text = pm![2];
        }
        block = line.cut
          ? { type: 'figure', kind: 'crop', image: null, src }
          : line.latex
            ? { type: 'formula', latex: line.latex, src, ...(line.low && { conf: 'low' as const }) }
            : { type: 'text', text: texMarks(text.trim()), src, ...(line.low && { conf: 'low' as const }) };
        if (block.type === 'text' && !block.text) continue;
      }
      if (current) add(current, block);
      else loose.push(block);
    }
    if (loose.length)
      unassigned.push({
        page: loose[0].src!.page,
        hint: answer.question == null ? 'Written before the first question number.' : `Written under the number ${answer.question}, which is not in the paper.`,
        blocks: loose,
      });
  }

  // in the order of the sheet (the answers arrive keyed by number, the unnumbered writing last)
  const place = (u: Sheet['unassigned'][number]) => u.page + (u.blocks[0]?.src?.box?.[1] ?? 0);
  unassigned.sort((a, b) => place(a) - place(b));

  for (const q of paper.questions) {
    const a = answers[q.id];
    if (!a) continue;
    a.page = a.blocks[0]?.src?.page ?? 1;
    const first = a.blocks.find((b) => b.type === 'text' && b.text.trim());
    if (q.or && first?.type === 'text' && OR_START_RE.test(first.text)) a.alt = 1;
    a.ticks = ((a.alt && q.or ? q.or : q).points ?? []).map(() => null);
    if (q.or) a.note = a.alt
      ? 'The student wrote "OR", so this is marked against the alternative. Change it if that is wrong.'
      : 'This question has an OR. Check which alternative the student answered.';
  }
  const reader = reading.formulaReader && reading.formulaReader !== reading.reader ? `${reading.reader} + ${reading.formulaReader}` : reading.reader;
  return { version: STRUCTURE_VERSION, pages: reading.pages.length, reader, answers, unassigned };
}
