// Measures the extraction pipeline on the made-up test set (test/bench/make_test_set.py) and on one real
// handwritten page. Everything runs through the same worker and the same code as the application.
//
//   pnpm exec tsx scripts/benchmark.ts [papers] [sheets] [real]      (no argument = all three)
//   pnpm exec tsx scripts/benchmark.ts sheets --readers rapidocr,none --langs en,hi      (only those cases)
//
// Results are printed and saved to test/bench/results.json. A row replaces the stored row for the same case;
// rows of cases that were not run stay as they are.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { autoMark, normalise } from '../src/common/structure/auto-mark.js';
import type { Block, Paper } from '../src/common/structure/types.js';
import { buildPaper } from '../src/modules/extraction/paper/build-paper.js';
import { mapSheet, type SheetReading } from '../src/modules/extraction/sheet/map-sheet.js';

const SET = resolve('test/bench/set');
const TMP = resolve('test/bench/tmp');
const python = process.env.OCR_PYTHON || resolve(process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
const args = process.argv.slice(2);
/** The comma-separated values after `--name` (or in `--name=a,b`); null when the option was not given. */
function option(name: string): string[] | null {
  const at = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (at < 0) return null;
  const value = args[at].includes('=') ? args[at].slice(args[at].indexOf('=') + 1) : args[at + 1];
  if (!value || value.startsWith('--')) throw new Error(`--${name} needs a list, for example --${name} a,b`);
  return value.split(',').map((v) => v.trim()).filter(Boolean);
}
const readersWanted = option('readers');
const langsWanted = option('langs');
const only = args.filter((a, i) => !a.startsWith('--') && !/^--(readers|langs)$/.test(args[i - 1] ?? ''));
const unknown = [...only.filter((a) => !['papers', 'sheets', 'real'].includes(a)), ...args.filter((a) => a.startsWith('--') && !/^--(readers|langs)(=|$)/.test(a))];
if (unknown.length) throw new Error(`Unknown argument: ${unknown.join(' ')}. Use papers, sheets, real, --readers a,b, --langs a,b.`);
const want = (part: string) => !only.length || only.includes(part);
const wantReader = (reader: string) => !readersWanted || readersWanted.includes(reader);
const wantLang = (lang: string) => !langsWanted || langsWanted.includes(lang);

function worker<T>(args: string[]): { value: T; seconds: number } {
  const started = Date.now();
  const run = spawnSync(python, [resolve('ai/worker.py'), ...args], {
    encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
  });
  const value = JSON.parse(run.stdout || '{"error":"no output"}');
  if (run.status !== 0 || value.error) throw new Error(`worker ${args[0]}: ${value.error ?? run.stderr.slice(-400)}`);
  return { value, seconds: (Date.now() - started) / 1000 };
}

/** Edit distance between two strings, by Unicode character. */
function distance(a: string, b: string) {
  const s = [...a], t = [...b];
  let prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i++) {
    const row = [i];
    for (let j = 1; j <= t.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[t.length];
}
const tidy = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
const words = (s: string) => tidy(s).split(' ').filter(Boolean);
function wordDistance(a: string[], b: string[]) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);
const flat = (blocks: Block[] = []) => blocks.map((b) => (b.type === 'text' ? b.text : '')).filter(Boolean).join(' ');

type Truth = {
  language: string;
  questions: { number: string; kind: string; marks: number; text: string; key: unknown; options: string[] | null; statements: string[] | null }[];
  students: { file: string; pages: number; font: string; answers: Record<string, string[]>; chosen: Record<string, number>; tf: Record<string, boolean[]>; drawings: { question: string }[]; crossed: string[]; unlabelled: string[] }[];
};
const truthOf = (lang: string): Truth => JSON.parse(readFileSync(resolve(SET, lang, 'truth.json'), 'utf8'));
const results: Record<string, unknown[]> = { papers: [], sheets: [], real: [] };
const papers = new Map<string, Paper>();

function paperCase(lang: string, variant: 'digital' | 'scan') {
  const truth = truthOf(lang);
  const out = resolve(TMP, `paper-${lang}-${variant}`);
  rmSync(out, { recursive: true, force: true });
  const suffix = variant === 'scan' ? '-scan' : '';
  const { value, seconds } = worker<any>(['paper', '--out', out, resolve(SET, lang, `qp${suffix}.pdf`), resolve(SET, lang, `key${suffix}.pdf`)]);
  const { paper } = buildPaper(value);
  if (variant === 'digital' || !papers.has(lang)) papers.set(lang, paper);
  let found = 0, marks = 0, type = 0, key = 0, charErrors = 0, chars = 0;
  for (const t of truth.questions) {
    const q = paper.questions.find((x) => x.number === t.number);
    if (!q) { chars += [...tidy(t.text)].length; charErrors += [...tidy(t.text)].length; continue; }
    found++;
    if (q.marks === t.marks) marks++;
    const wantType = t.kind === 'mcq' ? 'mcq' : t.kind === 'tf' ? 'truefalse' : 'written';
    if (q.type === wantType) type++;
    if (t.kind === 'mcq' && q.correct?.[0] === t.key && q.options?.length === 4) key++;
    if (t.kind === 'tf' && JSON.stringify(q.statements?.map((s) => s.answer)) === JSON.stringify(t.key)) key++;
    if ((t.kind === 'written' || t.kind === 'diagram') && q.points?.length === (t.key as string[]).length) key++;
    const have = tidy(q.type === 'truefalse' ? flat(q.content) : flat(q.content));
    const wantText = tidy(t.text);
    chars += [...wantText].length;
    charErrors += Math.min([...wantText].length, distance(wantText, have));
  }
  const n = truth.questions.length;
  const row = {
    language: lang, variant, method: `${paper.documents.qp.method}/${paper.documents.key.method}`, seconds: Math.round(seconds * 10) / 10,
    peakMemoryMb: value.peakMemoryMb, questionsFound: `${found}/${n}`, extraQuestions: paper.questions.length - found, marksRight: `${marks}/${n}`,
    typeRight: `${type}/${n}`, keyRight: `${key}/${n}`, questionTextCharErrorPct: pct(charErrors, chars), detectedLanguage: paper.language,
  };
  results.papers.push(row);
  console.log('paper', JSON.stringify(row));
}

function sheetCase(lang: string, reader: string) {
  const truth = truthOf(lang);
  const paper = papers.get(lang)!;
  const tot = { pages: 0, seconds: 0, read: 0, find: 0, peak: 0, lines: 0, truthLines: 0, located: 0, labelled: 0, chars: 0, charErrors: 0, wordsN: 0, wordErrors: 0,
    drawings: 0, drawingsFound: 0, objective: 0, objectiveRight: 0, objectiveWrong: 0, objectiveLeft: 0, unassigned: 0, lowLines: 0 };
  for (const [i, st] of truth.students.entries()) {
    const out = resolve(TMP, `sheet-${lang}-${reader}-${i + 1}`);
    rmSync(out, { recursive: true, force: true });
    const { value: reading, seconds } = worker<SheetReading & { seconds: { read: number; find: number }; peakMemoryMb: number }>(
      ['sheet', '--out', out, '--reader', reader, resolve(SET, lang, st.file)]);
    const sheet = mapSheet(paper, reading);
    tot.pages += st.pages; tot.seconds += seconds; tot.read += reading.seconds.read; tot.find += reading.seconds.find;
    tot.peak = Math.max(tot.peak, reading.peakMemoryMb);
    tot.lines += reading.lines.length; tot.lowLines += reading.lines.filter((l) => l.low).length;
    tot.truthLines += Object.values(st.answers).reduce((n, l) => n + l.length, 0) + st.drawings.length + st.crossed.length;
    tot.unassigned += sheet.unassigned.reduce((n, u) => n + u.blocks.length, 0);
    for (const t of truth.questions) {
      const q = paper.questions.find((x) => x.number === t.number);
      const a = q && sheet.answers[q.id];
      const labelled = !st.unlabelled.includes(t.number);
      if (labelled) { tot.labelled++; if (a?.blocks.length) tot.located++; }
      if (t.kind === 'diagram') { tot.drawings++; if (a?.blocks.some((b) => b.type === 'figure')) tot.drawingsFound++; continue; }
      if (reader !== 'none') {
        const wantText = tidy(st.answers[t.number].join(' '));
        const have = tidy(flat(a?.blocks.filter((b) => !b.status) ?? []));
        tot.chars += [...wantText].length; tot.charErrors += Math.min([...wantText].length, distance(wantText, have));
        tot.wordsN += words(wantText).length; tot.wordErrors += Math.min(words(wantText).length, wordDistance(words(wantText), words(have)));
      }
      if (q && a?.blocks.length && (t.kind === 'mcq' || t.kind === 'tf')) {
        autoMark(paper, q, a, sheet.reader);
        tot.objective++;
        const right = t.kind === 'mcq'
          ? (a.chosen === st.chosen[t.number])
          : a.auto != null && a.auto === st.tf[t.number].filter((v, k) => v === (t.key as boolean[])[k]).length * (q.marks / 2);
        if (a.auto == null) tot.objectiveLeft++; else if (right) tot.objectiveRight++; else tot.objectiveWrong++;
      } else if (t.kind === 'mcq' || t.kind === 'tf') { tot.objective++; tot.objectiveLeft++; }
    }
  }
  const row = {
    language: lang, reader, sheets: truth.students.length, pages: tot.pages,
    secondsPerPage: Math.round((tot.seconds / tot.pages) * 10) / 10, findSecondsPerPage: Math.round((tot.find / tot.pages) * 10) / 10,
    readSecondsPerPage: Math.round((tot.read / tot.pages) * 10) / 10, peakMemoryMb: tot.peak,
    linesFound: `${tot.lines}/${tot.truthLines}`, answersLocated: `${tot.located}/${tot.labelled}`, drawingsFound: `${tot.drawingsFound}/${tot.drawings}`,
    unassignedBlocks: tot.unassigned,
    charErrorPct: reader === 'none' ? null : pct(tot.charErrors, tot.chars), wordErrorPct: reader === 'none' ? null : pct(tot.wordErrors, tot.wordsN),
    objectiveRight: `${tot.objectiveRight}/${tot.objective}`, objectiveWrong: tot.objectiveWrong, objectiveLeftToTeacher: tot.objectiveLeft,
    linesMarkedUnsure: tot.lowLines,
  };
  results.sheets.push(row);
  console.log('sheet', JSON.stringify(row));
}

// The one real handwritten page available (a blue-ink answer to two questions), transcribed by hand.
const REAL = [
  '1. Evaporation is the change of the', 'liquid into vapour from its surface', 'at temperatures below its boiling', 'point. For Ex- water in wet clothes',
  'surrounds air, cloths will dry.', '2. Roots anchor a plant in the soil &', 'help it remains upright. They also', 'absorb dissolved mineral nutrients',
  'which support healthy growth &', 'the formation of plant tissues.', 'Therefore it is the last process.',
];
function realCase(reader: string) {
  const file = resolve('test/bench/real/handwritten-page.png');
  if (!existsSync(file)) return console.log('real: test/bench/real/handwritten-page.png is missing, skipped');
  const out = resolve(TMP, `real-${reader}`);
  rmSync(out, { recursive: true, force: true });
  const { value, seconds } = worker<SheetReading & { peakMemoryMb: number }>(['sheet', '--out', out, '--reader', reader, file]);
  const wantText = normalise(REAL.join(' ')), have = normalise(value.lines.map((l) => l.text).join(' '));
  const row = {
    reader, seconds: Math.round(seconds * 10) / 10, peakMemoryMb: value.peakMemoryMb, linesFound: `${value.lines.length}/${REAL.length}`,
    charErrorPct: pct(distance(wantText, have), [...wantText].length), wordErrorPct: pct(wordDistance(words(wantText), words(have)), words(wantText).length),
    linesMarkedUnsure: value.lines.filter((l) => l.low).length,
  };
  results.real.push(row);
  console.log('real ', JSON.stringify(row));
}

// the readers the application uses: RapidOCR for English, nothing read (cut-outs only) for the rest
const SHEET_READERS: Record<string, string[]> = {
  en: ['rapidocr', 'none'],
  hi: ['none'],
  te: ['none'],
};
const sheetCases = Object.entries(SHEET_READERS).flatMap(([lang, readers]) =>
  wantLang(lang) && want('sheets') ? readers.filter(wantReader).map((reader) => ({ lang, reader })) : []);
const realReaders = want('real') ? ['rapidocr'].filter(wantReader) : [];

mkdirSync(TMP, { recursive: true });
for (const lang of Object.keys(SHEET_READERS)) {
  if (!wantLang(lang)) continue;
  // the paper is always needed: the sheets are mapped onto it
  if (want('papers') || sheetCases.some((c) => c.lang === lang)) paperCase(lang, 'digital');
  if (want('papers')) paperCase(lang, 'scan');
}
// a paper read only so that sheets can be mapped onto it was not asked for: its stored row is left alone
if (!want('papers')) results.papers.length = 0;
for (const { lang, reader } of sheetCases) sheetCase(lang, reader);
for (const reader of realReaders) realCase(reader);

/** The stored rows with each new row put in place of the row for the same case; new cases go to the end. */
function merged(kind: string, stored: unknown, rows: unknown[]) {
  const key = (row: any) => (kind === 'papers' ? `${row.language}/${row.variant}` : kind === 'sheets' ? `${row.language}/${row.reader}` : String(row.reader));
  const out = Array.isArray(stored) ? [...stored] : [];
  for (const row of rows) {
    const at = out.findIndex((old) => key(old) === key(row));
    if (at >= 0) out[at] = row;
    else out.push(row);
  }
  return out;
}
const file = resolve('test/bench/results.json');
const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const ran = Object.entries(results).filter(([, rows]) => rows.length);
if (ran.length) {
  writeFileSync(file, JSON.stringify({
    ...previous, ...Object.fromEntries(ran.map(([kind, rows]) => [kind, merged(kind, previous[kind], rows)])),
    machine: '16 GB RAM, CPU only', date: new Date().toISOString().slice(0, 10),
  }, null, 1));
}
rmSync(TMP, { recursive: true, force: true });
