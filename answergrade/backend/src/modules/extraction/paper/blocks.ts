// Step 2: positioned lines -> labelled blocks. Plain rules, no model.
// Removes page furniture, splits the marks column from the text, flags lines in old non-Unicode fonts,
// turns drawn rules into table blocks and pictures into figure blocks, and gives every line a first label.

export type Item = { x: number; w: number; str: string };
export type IngestedLine = {
  bbox: number[];
  items: Item[];
  text: string;
  confidence?: number;
  broken?: boolean;
};
export type IngestedPage = {
  page: number;
  width: number;
  height: number;
  lines: IngestedLine[];
  rules: { bbox: number[]; orientation: 'h' | 'v' }[];
  images: { bbox: number[]; name: string; imagePage?: number }[];
};
export type Ingested = {
  kind: 'pdf' | 'docx';
  method: 'pdf-text' | 'ocr' | 'docx';
  pageCount: number;
  pages: IngestedPage[];
  sim: boolean;
  language: string;
  legacyFonts: string[];
  warnings: string[];
};

export type Label =
  | 'heading' | 'subheading' | 'or' | 'qstart' | 'part' | 'option'
  | 'columns' | 'instruction' | 'meta' | 'text' | 'unreadable' | 'figure' | 'table';
export type Block = {
  id: string;
  doc: string;
  page: number;
  type: 'line' | 'figure' | 'table';
  bbox: number[];
  text: string;
  label: Label;
  marksText?: string | null;
  centred?: boolean;
  unreadable?: boolean;
  confidence?: number | null;
  tableId?: string;
  cells?: string[];
  // table blocks
  columns?: number[];
  rows?: { blockId: string; cells: string[] }[];
  /** a table that really is a table of content, not a page laid out in a grid */
  real?: boolean;
  // figure blocks from a DOCX: the picture is stored as this "page"
  imagePage?: number;
};

const FURNITURE = [
  /^Page \d+ of \d+$/i,
  /^[\s([–—-]*P\.?\s*T\.?\s*O\.?[\s)\]–—-]*$/, // "P.T.O." and nothing else on the line
  /^\d{2,4}\/\d{3,5}[A-Z]\d*(\s+\d+)?(\s+\d+[A-Z])?$/, // 331/9003C1 3
  /^\d{1,3}\/[A-Z]{1,4}\/\d{2,4}\/[A-Z]\d*$/, // 71/SS/331/C1
];
// A footer that ends in "P.T.O." ("331/9003C1 3 [ P.T.O."). Only capitals with dots count, and only at the
// foot of the page: the letters "pto" also sit inside ordinary words ("laptop", "symptom", "up to").
const PTO_FOOTER = /(^|[\s([])P\.\s?T\.\s?O\.?[\s)\]]*$/;
/** Labels that open or split a question. Such a line is never page furniture, however often it repeats. */
const STRUCTURAL: Label[] = ['or', 'qstart', 'part', 'option'];

export function buildBlocks(ingested: Ingested, docKey: string): Block[] {
  const blocks: Block[] = [];
  const repeated = repeatedLines(ingested.pages);
  const legacy = (ingested.legacyFonts ?? []).length > 0;
  let n = 0;
  const id = () => `${docKey}${++n}`;
  for (const pg of ingested.pages) {
    const tables = detectTables(pg.rules);
    for (const img of pg.images)
      blocks.push({ id: id(), doc: docKey, page: pg.page, type: 'figure', bbox: round(img.bbox), text: '', label: 'figure', imagePage: img.imagePage });
    const tableBlocks: Block[] = tables.map((t) => ({
      id: id(), doc: docKey, page: pg.page, type: 'table', bbox: round(t.bbox), text: '', label: 'table', columns: t.columns, rows: [],
    }));
    blocks.push(...tableBlocks);
    for (const line of pg.lines) {
      if (FURNITURE.some((re) => re.test(line.text.trim()))) continue;
      // A running header or footer is dropped where it runs: at the edge of the page. The same words in the
      // middle of a page ("Or", a repeated short answer, a bare mark) are content.
      if (atEdge(line, pg) && !structural(line.text)) {
        if (line.bbox[3] > pg.height * 0.88 && PTO_FOOTER.test(line.text)) continue;
        if (repeated.has(normalise(line.text))) continue;
      }
      const { text, marksText } = splitMarks(line, pg.width, ingested.kind, ingested.method);
      if (!text && !marksText) continue;
      const unreadable = !!line.broken || isGarbled(text, legacy);
      const centred =
        Math.abs((line.bbox[0] + line.bbox[2]) / 2 - pg.width / 2) < pg.width * 0.12 &&
        line.bbox[2] - line.bbox[0] < pg.width * 0.55;
      const block: Block = {
        id: id(), doc: docKey, page: pg.page, type: 'line', bbox: round(line.bbox), text, marksText, centred, unreadable,
        label: unreadable ? 'unreadable' : labelLine(text, centred), confidence: line.confidence ?? null,
      };
      const table = tableBlocks.find((t) => inside(block.bbox, t.bbox));
      if (table) {
        block.tableId = table.id;
        block.cells = cellsFor(line, table.columns!);
        table.rows!.push({ blockId: block.id, cells: block.cells });
      }
      blocks.push(block);
    }
    // A grid with at least two columns and two rows is a real table, unless questions start inside it:
    // then the whole page is laid out as a grid and the lines are ordinary text.
    for (const t of tableBlocks) {
      const lines = blocks.filter((b) => b.tableId === t.id);
      t.real = t.columns!.length >= 3 && t.rows!.length >= 2 && !lines.some((b) => b.label === 'qstart' || b.label === 'heading');
      if (!t.real) for (const b of lines) delete b.tableId;
    }
  }
  return blocks;
}

function round(b: number[]) { return b.map((v) => Math.round(v * 10) / 10); }
function normalise(t: string) { return t.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase(); }
function inside(b: number[], t: number[]) { return b[0] >= t[0] - 2 && b[2] <= t[2] + 2 && b[1] >= t[1] - 2 && b[3] <= t[3] + 2; }

const atEdge = (l: IngestedLine, pg: IngestedPage) => l.bbox[1] < pg.height * 0.12 || l.bbox[3] > pg.height * 0.88;
const structural = (text: string) => STRUCTURAL.includes(labelLine(text.trim(), false));

// Lines whose text (digits ignored) repeats at the top or bottom of most pages are headers and footers.
// The caller removes them only at the page edge. Text with no letters stays in the set on purpose:
// a bare page number is the most common footer there is.
function repeatedLines(pages: IngestedPage[]) {
  const seen = new Map<string, number>();
  if (pages.length < 2) return new Set<string>();
  for (const pg of pages) {
    const edge = pg.lines.filter((l) => atEdge(l, pg) && !structural(l.text));
    for (const l of new Set(edge.map((x) => normalise(x.text)))) seen.set(l, (seen.get(l) ?? 0) + 1);
  }
  // Two pages are little evidence: there only a line that differs by its numbers ("... answer key 1/2",
  // "... 2/2") counts, the way a page number runs.
  const threshold = pages.length === 2 ? 2 : Math.max(3, Math.ceil(pages.length / 2));
  return new Set([...seen].filter(([t, c]) => c >= threshold && t.length < 60 && (pages.length > 2 || t.includes('#'))).map(([t]) => t));
}

// Marks sit in the right-hand margin: a bare number, "1×2=2", "1 ½ X2", or the marking scheme's two columns.
const MARKS_RE = /^(\d+(?:\.\d+)?(?:\s*\+\s*\d+(?:\.\d+)?)+|\d+(?:\.\d+)?|\d+\s*[½¼]?\s*[×xX]\s*\d+(?:\s*=\s*\d+)?(?:\s+\d+(?:\.\d+)?)?|[½¼])$/;
// Marks in brackets at the end of the line, wherever it sits.
// With the word, any number: "[3 marks]", "(3 M)". A small "m" alone is not taken: "(5 m)" is five metres.
const WORDED_MARKS_RE = /^(.*?)\s*[[(]\s*(\d+(?:\.\d+)?)\s*(?:[Mm]arks?|MARKS?|M)\s*[\])]\s*$/;
// Square brackets hold little else than marks: "[3]". Four digits are a year: "[2019]".
const SQUARE_MARKS_RE = /^(.*?)\s*\[\s*(\d{1,3}(?:\.\d+)?)\s*\]\s*$/;
// Round brackets hold many other things, so only a mark-sized number counts: "(3)", "(2.5)", not "(2019)".
const ROUND_MARKS_RE = /^(.*?)(\s*)\(\s*(\d{1,2}(?:\.5)?)\s*\)\s*$/;
// "... as shown in figure (2)", "... statements (1) and (2)", "... x = (5)": the number belongs to the sentence.
// A full stop is allowed only after a real abbreviation ("Fig. (2)", "eqn. (3)", "Q. No. (4)"). After a whole
// word it ends the sentence, and what follows is the marks: "Complete the following table. (3)".
// "no." is the abbreviation of "number" except where it is the word: "Answer yes or no. (1)", "yes/no. (1)".
const REFERS_RE = /(?:\b(?:figures?|fig|equations?|eqn?|tables?|steps?|statements?|options?|columns?|lists?|reactions?|cases?|rules?|and|or|both|in|of|see|from|to|by|only|no)|\b(?:fig|eqn?)\.|(?<!\bor\s|[/,]\s?)\bno\.|[,&=+×*/<>-])$/i;

function bracketMarks(text: string): { text: string; marksText: string } | null {
  const sure = text.match(WORDED_MARKS_RE) ?? text.match(SQUARE_MARKS_RE);
  if (sure) return { text: sure[1].trim(), marksText: sure[2] };
  const round = text.match(ROUND_MARKS_RE);
  if (!round) return null;
  const before = round[1].trim();
  // glued to a word it is a formula or a function: "f(2)", "Fe(3)"; glued to a full stop it is still the marks
  if (before && !round[2] && !/[.?!:;।_]$/.test(before)) return null;
  if (REFERS_RE.test(before)) return null;
  return { text: before, marksText: round[3] };
}

function splitMarks(line: IngestedLine, pageWidth: number, kind: string, method?: string): { text: string; marksText: string | null } {
  if (kind === 'docx') {
    // A Word paragraph can hold line breaks, and every later rule reads one line.
    // The tab stays: it carries the marks of a table row.
    const src = line.text.replace(/[^\S\t]*\n\s*/g, ' ').trim();
    // A key row can end in two marks columns: the split ("1×2", "2+1+1") and the total. All of them are marks.
    const cells = src.split('\t');
    const marks: string[] = [];
    while (cells.length > 1 && MARKS_RE.test(cells[cells.length - 1].trim())) marks.unshift(cells.pop()!.trim());
    if (marks.length && /^\d+(?:\.\d+)?$/.test(marks[marks.length - 1])) return { text: cells.join('\t').trim(), marksText: marks.join(' ') };
    return bracketMarks(src) ?? { text: src, marksText: null };
  }
  const marginX = pageWidth * 0.68;
  const textItems = line.items.map((i) => ({ ...i }));
  const marginItems: Item[] = [];
  while (textItems.length) {
    const it = textItems[textItems.length - 1];
    if (!(it.x >= marginX && MARKS_RE.test(it.str.trim()))) break;
    const prev = textItems[textItems.length - 2];
    if (prev && it.x - (prev.x + prev.w) < 6 && !MARKS_RE.test(prev.str.trim())) break;
    marginItems.unshift(textItems.pop()!);
  }
  if (marginItems.length) return { text: rejoin(textItems), marksText: marginItems.map((i) => i.str.trim()).join(' ') };
  // Marks glued to the last word at the far right, e.g. "...sibs.2" from a Word table column.
  // Only in a PDF text layer, where one item is one word: an OCR item is the whole line, and the end of
  // a line ("... vitamin B12", "... in 2019") is not marks. The word must also end its sentence before the digit.
  const last = textItems[textItems.length - 1];
  const word = last ? last.str.trim() : '';
  // (a line can come with no items at all, from stored or hand-made data: then there is no last word)
  const glued = last != null && method === 'pdf-text' && !/\s/.test(word) && last.x + last.w > pageWidth * 0.8 && word.match(/^(.*\S)(\d{1,2})$/);
  if (glued && /[.)?]$/.test(glued[1]) && last.x < marginX) {
    last.str = glued[1];
    return { text: rejoin(textItems), marksText: glued[2] };
  }
  const text = rejoin(textItems);
  const bracket = last && last.x + last.w > pageWidth * 0.6 ? bracketMarks(text) : null;
  return bracket ?? { text, marksText: null };
}
function rejoin(items: Item[]) {
  let out = '';
  let cursor: number | null = null;
  for (const it of items) {
    if (cursor !== null && it.x - cursor > 1.5 && !out.endsWith(' ') && !it.str.startsWith(' ')) out += ' ';
    out += it.str;
    cursor = it.x + it.w;
  }
  return out.replace(/\s+/g, ' ').trim();
}

// Old non-Unicode Indian fonts come out as Latin symbol soup: "g‘¶ … 3 KÊQ>o ] [ nyUmªH$ … 100".
// What gives them away is letters mixed with these Latin-1 symbols. The signs of ordinary science text
// (° ± µ) are not in the list, and > | ~ ^ $ only count beside one of the symbols: "x > y", "a | b" and
// "$5" are ordinary text.
const LEGACY_SYMBOL = /[¶ÊÎÔª§¢£¥©®¿ÀÁÂÃÄÅÆÇÈÉËÌÍÏÐÑÒÓÕÖØÙÚÛÜÝÞßãåæçðñõøþÿ]/g;
/**
 * `legacy` says the file itself declares an old Indian font. Only then are the weaker signs used too
 * (a word with no vowel, a capital inside a word): in any other file those are "rhythm", "NaCl", "kWh".
 */
export function isGarbled(text: string, legacy = false) {
  // the label in front ("(b)", "12.") is ours to read, not part of the sentence
  const body = text.replace(/^\s*(?:\(\s*[0-9A-Za-z]{1,4}\s*\)|\d{1,3}\s*[.)])\s*/, '');
  const tokens = body.split(/\s+/).filter((t) => /[A-Za-z]/.test(t));
  if (!tokens.length) return false;
  const symbols = (t: string) => (t.match(LEGACY_SYMBOL) ?? []).length;
  // One or two words are too few for a share: they need two symbols between them, one of them unmistakable.
  if (tokens.length < 3) {
    const sure = tokens.reduce((n, t) => n + symbols(t), 0);
    return sure >= 1 && sure + tokens.reduce((n, t) => n + (t.match(/[>|~^$]/g) ?? []).length, 0) >= 2;
  }
  const bad = tokens.filter(
    (t) => symbols(t) > 0 || (legacy && ((t.length > 3 && !/[aeiouAEIOU]/.test(t)) || /[a-z][A-Z][a-z]/.test(t))),
  ).length;
  return bad / tokens.length >= 0.5;
}

// First labels are hints for the structurer, not decisions.
export function labelLine(text: string, centred: boolean): Label {
  if (/^(SECTION|OPTIONAL\s+MODULE|MODULE|PART|UNIT)\s*[–—-]?\s*([A-Z]|[IVX]+)\b/i.test(text)) return 'heading';
  if (/^\(\s*[A-Z][^)]*\)$/.test(text) && centred) return 'subheading';
  if (/^(Or|OR)$/.test(text)) return 'or';
  // "2. Define ...", "2) ...". Not "2.5 g of salt" or "10.30 a.m.": a digit right after the dot is a decimal.
  if (/^(\d{1,3})\s*[.)](?!\d)/.test(text)) return 'qstart';
  if (/^Q\.?\s*(No\.?)?\s*\d{1,3}/i.test(text)) return 'qstart';
  if (/^\(([a-z]|[ivx]{1,4})\)\s*/.test(text)) return 'part';
  if (/^\(([A-D])\)\s*/.test(text)) return 'option';
  // A header or an instruction opens with a capital and a whole word. A wrapped line of a question that
  // goes on "answer in brief", "columns of the table" or "Notebooks are ..." is neither.
  if (/^(Column|COLUMN|Col\.)/.test(text)) return 'columns';
  if (/^[A-Z]/.test(text) && /^(Answer|Attempt|Note|General Instructions|Instructions|Read the)\b/i.test(text)) return 'instruction';
  if (/^(Time|Maximum Marks|Max\.? Marks|Roll No|Code No|Day and Date|Signature)/i.test(text)) return 'meta';
  return 'text';
}

// A table: at least 3 horizontal rules spanning the same width, with vertical rules giving the columns.
function detectTables(rules: IngestedPage['rules']) {
  const hs = rules.filter((r) => r.orientation === 'h').sort((a, b) => a.bbox[1] - b.bbox[1]);
  const vs = rules.filter((r) => r.orientation === 'v');
  const tables: { bbox: number[]; columns: number[] }[] = [];
  let group: typeof hs = [];
  const flush = () => {
    if (group.length >= 3) {
      const x0 = Math.min(...group.map((r) => r.bbox[0])), x1 = Math.max(...group.map((r) => r.bbox[2]));
      const y0 = group[0].bbox[1], y1 = group[group.length - 1].bbox[3];
      const cols = [...new Set(
        vs.filter((v) => v.bbox[1] < y1 && v.bbox[3] > y0 && v.bbox[0] >= x0 - 3 && v.bbox[2] <= x1 + 3)
          .map((v) => Math.round((v.bbox[0] + v.bbox[2]) / 2)),
      )].sort((a, b) => a - b);
      tables.push({ bbox: [x0, y0, x1, y1], columns: cols });
    }
    group = [];
  };
  for (const h of hs) {
    const last = group[group.length - 1];
    if (last && Math.abs(last.bbox[0] - h.bbox[0]) < 20 && Math.abs(last.bbox[2] - h.bbox[2]) < 20 && h.bbox[1] - last.bbox[3] < 400) group.push(h);
    else { flush(); group = [h]; }
  }
  flush();
  return tables;
}

function cellsFor(line: IngestedLine, columns: number[]) {
  if (columns.length < 2) return [line.text];
  const cells: string[] = Array(columns.length - 1).fill('');
  for (const it of line.items) {
    let c = columns.findIndex((x, i) => i < columns.length - 1 && it.x >= x - 2 && it.x < columns[i + 1]);
    if (c < 0) c = it.x < columns[0] ? 0 : cells.length - 1;
    cells[c] = (cells[c] + ' ' + it.str).trim();
  }
  return cells;
}
