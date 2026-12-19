// Step 4: the question tree -> the fixed structure (src/common/structure/types.ts).
// Text is copied as it is. Anything that could not be sorted with confidence becomes a flag for the teacher.
import {
  STRUCTURE_VERSION,
  type Block as SBlock,
  type Paper,
  type Question,
  type QuestionBody,
  type Section,
  type Shared,
  type Src,
  type ValuePoint,
} from '../../../common/structure/types.js';
import type { Block, Ingested } from './blocks.js';
import type { KeyInfo, PartNode, QuestionNode, Tree } from './structure-rules.js';

type Docs = { qp: Ingested; key: Ingested };

const text = (t: string, src?: Src): SBlock => ({ type: 'text', text: t, ...(src && { src }) });

/** m marks over n value points, in halves: 3 over 2 -> [1.5, 1.5]; 2 over 3 -> [1, 0.5, 0.5]. */
export function splitMarks(m: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor((m / n) * 2) / 2;
  const extra = Math.round((m - base * n) * 2);
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 0.5 : 0));
}

export function toPaper(tree: Tree, blocks: Block[], docs: Docs, warnings: { ref: string; message: string }[]): Paper {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const size = new Map<string, { width: number; height: number }>();
  for (const [key, doc] of [['q', docs.qp], ['m', docs.key]] as const)
    for (const p of doc.pages) size.set(`${key}:${p.page}`, { width: p.width, height: p.height });
  const sim = { q: docs.qp.sim, m: docs.key.sim };

  /** Where a set of blocks sits: one rectangle per page. */
  const regions = (ids: string[], doc: 'qp' | 'key'): Src[] => {
    const key = doc === 'qp' ? 'q' : 'm';
    const pages = new Map<number, number[]>();
    for (const id of ids) {
      const b = byId.get(id);
      if (!b || b.doc !== key) continue;
      const cur = pages.get(b.page);
      const box = pad(b.bbox, 3);
      pages.set(b.page, cur ? [Math.min(cur[0], box[0]), Math.min(cur[1], box[1]), Math.max(cur[2], box[2]), Math.max(cur[3], box[3])] : box);
    }
    const out: Src[] = [...pages].sort((a, b) => a[0] - b[0]).map(([page, box]) => ({ doc, page, box: sim[key] ? [] : fraction(box, size.get(`${key}:${page}`)!) }));
    return out.length ? out : [{ doc, page: 1, box: [] }];
  };
  const figure = (b: Block): SBlock =>
    b.imagePage
      ? { type: 'figure', kind: 'other', image: null, src: { doc: 'qp', page: b.imagePage, box: [0, 0, 1, 1] } }
      : { type: 'figure', kind: 'other', image: null, src: { doc: 'qp', page: b.page, box: fraction(pad(b.bbox, 4), size.get(`q:${b.page}`)!) } };
  const attachments = (q: QuestionNode): SBlock[] =>
    (q.attachments ?? []).map((a) => {
      const b = byId.get(a.blockId)!;
      if (a.type === 'table' && b.rows?.length)
        return { type: 'table', header: true, rows: b.rows.map((r) => r.cells), src: regions([b.id], 'qp')[0] } as SBlock;
      return figure(b);
    });

  const sections: Section[] = tree.groups.map((g) => {
    const printed = g.title.match(/(\d+)\s*marks?\b/i);
    return {
      id: g.code, title: g.title.replace(/^(SECTION|PART|UNIT)\s*[–—-]?\s*([A-Z]|[IVX]+)\b\s*[:–—-]?\s*/i, '').trim(),
      instruction: g.instructions.slice(0, 4).map((i) => i.text).join(' ').slice(0, 400),
      printedTotal: printed ? Number(printed[1]) : null,
      ...(g.choiceOf && { choice: g.choiceOf }),
    };
  });

  const shared: Shared[] = [];
  const questions: Question[] = [];
  const ids = new Set<string>();
  const flagsOf = (q: QuestionNode) => warnings.filter((w) => w.ref === q.id).map((w) => w.message.replace(/^Q\d+(\([a-z]+\))?: /, ''));
  // The same number again (optional modules, sections that start again at 1) takes the section code,
  // and after that a counter: every id is checked, so no two questions ever share one.
  const newId = (number: string, group: string) => {
    const base = 'q' + number.replace(/[^0-9a-z]/gi, '');
    let id = base;
    if (ids.has(id)) id = `${base}-${group}`;
    for (let n = 2; ids.has(id); n++) id = `${base}-${group}-${n}`;
    ids.add(id);
    return id;
  };

  for (const g of tree.groups) for (const q of g.questions) {
    // The question as printed: its own lines, every part and option under it (the statements of a
    // true/false question, both sides of an OR) and its marks.
    const src = regions(printedBlocks(q), 'qp');
    const stemSrc = regions(q.blockIds, 'qp');
    const keySrc = regions([...(q.key?.blockIds ?? []), ...q.parts.flatMap((p) => p.key?.blockIds ?? [])], 'key');
    const flags = flagsOf(q);
    const extra = attachments(q);
    const base = { section: g.code, src, keySrc };
    const alternatives = q.parts.filter((p) => p.alternative);
    const ownMarks = q.parts.length > 0 && !q.choiceGroup && q.parts.every((p) => p.marks != null);
    if (q.key?.total != null && q.marks != null && q.key.total !== q.marks)
      flags.push(`The paper says ${q.marks} marks, the key says ${q.key.total}.`);

    // Several true/false statements under one number: one question, one statement each.
    if (q.type === 'TRUE_FALSE' && q.parts.length && !q.choiceGroup && q.parts.every((p) => /^(true|false)$/i.test(p.key?.correctOption ?? ''))) {
      questions.push({
        id: newId(q.number, g.code), number: q.number, marks: q.marks ?? 0, ...base, type: 'truefalse',
        // "any four of five": the count comes from the printed "1×4=4"
        content: [text(stemOf(q)), ...extra], attempt: Math.min(q.attemptCount ?? q.parts.length, q.parts.length),
        statements: q.parts.map((p) => ({ label: p.label, content: [text(p.text, regions(p.blockIds, 'qp')[0])], answer: /^t/i.test(p.key!.correctOption!) })),
        ...flagList(flags),
      });
      continue;
    }
    const pairs = q.type === 'MATCH' && !q.choiceGroup ? matchPairs(q) : null;
    if (pairs) {
      questions.push({
        id: newId(q.number, g.code), number: q.number, marks: q.marks ?? 0, ...base, type: 'match',
        content: [text([stemOf(q), q.columnsHeader].filter(Boolean).join('\n')), ...extra], pairs, ...flagList(flags),
      });
      continue;
    }

    if (ownMarks) {
      // Sub-parts with their own marks become questions "20(a)", "20(b)"; the shared stem is stored once.
      let sharedId: string | undefined;
      const stem = stemOf(q);
      if (stem.trim() || extra.length) {
        sharedId = 'S' + (shared.length + 1);
        shared.push({ id: sharedId, label: `Question ${q.number}`, content: [text(stem, stemSrc[0]), ...extra] });
      }
      q.parts.forEach((p, i) => {
        const number = `${q.number}(${p.label})`;
        // a part with options of its own is a choice question whatever the stem says ("Answer the following :")
        const body = bodyOf((p.options?.length ?? 0) >= 2 ? 'MCQ' : q.type, p.text, p.options, p.key, p.marks ?? 0, []);
        questions.push({
          id: newId(number, g.code), number, marks: p.marks ?? 0, ...base, ...body.body, type: body.type, ...(body.best && { best: body.best }),
          src: regions(p.blockIds, 'qp'), keySrc: p.key ? regions(p.key.blockIds, 'key') : keySrc,
          ...(sharedId && { shared: sharedId }),
          ...(flagList([...(i === 0 ? flags : []), ...body.flags])),
        });
      });
      continue;
    }

    const marks = q.marks ?? 0;
    let main: Built;
    let or: QuestionBody | undefined;
    if (q.choiceGroup && alternatives.length) {
      // One side of the OR. A side with a single part is that part: its options and its key. A side with
      // several parts keeps them as lines of one text (options under their part), with one value point per part.
      // A split of the marks ("2+1+1") printed once, at the end of the OR, is the split of both alternatives.
      const split = [q.key, ...q.parts.map((p) => p.key)].map((k) => k?.distribution).find((d) => d != null && /^\d+(?:\.\d+)?(?:\+\d+(?:\.\d+)?)+$/.test(d)) ?? null;
      const sideOf = (parts: PartNode[], lead: string, options: PartNode['options'], key: KeyInfo | undefined, extras: SBlock[]) => {
        const one = parts.length === 1 ? parts[0] : null;
        const stem = [lead, ...parts.map((p) => partLine(p, !one))].filter(Boolean).join('\n');
        let own = one ? one.key ?? key : joinKeys(parts, key);
        if (own && !own.distribution && split) own = { ...own, distribution: split };
        return bodyOf(q.type, stem, one ? one.options ?? options : options, own, marks, extras);
      };
      main = sideOf(q.parts.filter((p) => !p.alternative), q.text, q.options, q.key, extra);
      const altBody = sideOf(alternatives, '', null, undefined, []);
      or = altBody.body;
      // both alternatives must be the same kind of question
      if (altBody.type !== main.type) { main = asWritten(main, marks); or = asWritten(altBody, marks).body; }
      main.flags.push(...altBody.flags.map((f) => 'OR: ' + f));
    } else {
      // parts with no marks of their own stay inside one question
      const stem = [q.text, ...q.parts.map((p) => partLine(p, true))].filter(Boolean).join('\n');
      let key = q.key && (q.key.answerText || q.key.correctOption) ? q.key : joinKeys(q.parts, q.key);
      if (q.attemptCount != null && q.unitMarks != null) {
        // "1×4=4" over five parts: every part is a value point worth the unit and the best four count
        if (key) key = { ...key, distribution: `${q.unitMarks}×${q.attemptCount}` };
        flags.push(`Any ${q.attemptCount} of the ${q.parts.length} parts are to be answered.`);
      }
      main = bodyOf(q.type, stem, q.options, key, marks, extra);
    }
    if (q.marks == null) main.flags.push('No marks were found for this question. Type them in.');
    questions.push({
      id: newId(q.number, g.code), number: q.number, marks, ...base, ...main.body, type: main.type,
      ...(main.best && { best: main.best }), ...(or && { or }), ...(flagList([...flags, ...main.flags])),
    });
  }

  // every block says where it came from
  for (const q of questions) for (const x of [q, q.or]) {
    if (!x) continue;
    const stamp = (list: SBlock[] | undefined, src: Src) => list?.forEach((b) => { b.src ??= src; });
    stamp(x.content, q.src[0]);
    x.options?.forEach((o) => stamp(o.content, q.src[0]));
    x.statements?.forEach((s) => stamp(s.content, q.src[0]));
    x.points?.forEach((p) => stamp(p.content, q.keySrc[0]));
  }

  return {
    version: STRUCTURE_VERSION,
    title: tree.meta.title ?? '',
    code: tree.meta.subjectCode ?? '',
    totalMarks: tree.meta.maximumMarks ?? null,
    language: docs.qp.language,
    tf: ['True', 'False'],
    documents: {
      qp: { label: 'Question paper', pages: docs.qp.pageCount, sim: docs.qp.sim, method: docs.qp.method },
      key: { label: 'Answer key', pages: docs.key.pageCount, sim: docs.key.sim, method: docs.key.method },
    },
    sections,
    shared,
    questions,
    warnings: warnings.filter((w) => !tree.groups.some((g) => g.questions.some((q) => q.id === w.ref))).map((w) => w.message),
  };
}

const flagList = (flags: string[]) => (flags.length ? { flags: [...new Set(flags)] } : {});

const ROMANS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];
/**
 * "Match column A with column B": each lettered row holds a left item and, beside it, a numbered right item.
 * The key names the right item for each row by letter (C = the third) or by its number. Returns null when
 * any row or key cannot be read that way; the question is then kept as a written answer.
 */
function matchPairs(q: QuestionNode): Question['pairs'] | null {
  const rows = q.parts.map((p) => p.text.match(/^(.*?)\s*\((i{1,3}|iv|v|vi{1,3}|\d)\)\s*(.+)$/));
  if (rows.length < 2 || rows.some((r) => !r)) return null;
  const items = rows.map((r) => r![3].trim());
  const pairs: NonNullable<Question['pairs']> = [];
  for (const [i, p] of q.parts.entries()) {
    const key = p.key;
    const roman = key?.answerText.match(/\((i{1,3}|iv|v|vi{1,3})\)/)?.[1];
    const index = key?.correctOption && /^[A-H]$/.test(key.correctOption) ? key.correctOption.charCodeAt(0) - 65 : roman ? ROMANS.indexOf(roman) : -1;
    if (index < 0 || index >= items.length) return null;
    pairs.push({ left: [text(rows[i]![1].trim())], printed: [text(items[i])], right: [text(items[index])] });
  }
  return pairs;
}

/**
 * The words of the question itself, with the options printed under them ("Choose from the list : (A) east
 * (B) west ..."). Where the parts are stored on their own, this is the one place those options are kept.
 */
function stemOf(q: QuestionNode): string {
  return [q.text, ...(q.options ?? []).map((o) => `(${o.label}) ${o.text}`)].join('\n').trim();
}

/** Every block a question is printed in: its lines, its parts, their options and the marks. */
function printedBlocks(q: QuestionNode): string[] {
  const own = (n: { blockIds: string[]; marksBlockIds?: string[]; options: PartNode['options'] }) =>
    [...n.blockIds, ...(n.marksBlockIds ?? []), ...(n.options ?? []).flatMap((o) => o.blockIds)];
  return [...new Set([...own(q), ...q.parts.flatMap(own)])];
}

/** A part as a line of its question's text: "(a) ...", with its options under it when asked. */
function partLine(p: PartNode, withOptions: boolean): string {
  const line = (p.label ? `(${p.label}) ` : '') + p.text;
  return withOptions && p.options?.length ? [line, ...p.options.map((o) => `(${o.label}) ${o.text}`)].join('\n') : line;
}

/** The keys of several parts as one key: one value point per part. `whole` is the key of the question itself. */
function joinKeys(parts: PartNode[], whole: KeyInfo | undefined): KeyInfo | undefined {
  const keyed = parts.filter((p) => p.key);
  const keys = keyed.map((p) => p.key!);
  if (!keys.length) return whole;
  const point = (p: PartNode) => (p.label ? `(${p.label}) ` : '') + p.key!.answerText;
  return {
    answerText: keyed.map(point).join('\n'),
    valuePoints: keyed.map(point),
    correctOption: null, distribution: whole?.distribution ?? null, total: whole?.total ?? null,
    acceptsOtherPoints: keys.some((k) => k.acceptsOtherPoints), elaborate: keys.some((k) => k.elaborate), alternative: false,
    blockIds: keys.flatMap((k) => k.blockIds),
  };
}

type Built = { type: Question['type']; body: QuestionBody; flags: string[]; best?: number };

function asWritten(b: Built, marks: number): Built {
  if (b.type === 'written') return b;
  const answer = b.body.options && b.body.correct?.length
    ? b.body.correct.map((i) => `(${b.body.options![i].label}) ${(b.body.options![i].content[0] as { text?: string }).text ?? ''}`).join(', ')
    : '';
  const content = [...b.body.content, ...(b.body.options ?? []).map((o) => text(`(${o.label}) ${(o.content[0] as { text?: string }).text ?? ''}`))];
  return { type: 'written', body: { content, points: answer ? [{ content: [text(answer)], marks, by: 'exact' }] : [] }, flags: b.flags };
}

/** One alternative of a question in the fixed structure. */
function bodyOf(type: QuestionNode['type'], stem: string, options: PartNode['options'], key: KeyInfo | undefined, marks: number, extra: SBlock[]): Built {
  const flags: string[] = [];
  if (options && options.length >= 2 && (type === 'MCQ' || type === 'ASSERTION_REASON')) {
    const correct = key?.correctOption ? options.findIndex((o) => o.label.toUpperCase() === key.correctOption!.toUpperCase()) : -1;
    if (correct < 0) flags.push('The answer key gives no option letter. Click the correct option.');
    if (options.length !== 4) flags.push(`${options.length} options were found. Check that none is missing.`);
    return { type: 'mcq', body: { content: [text(stem), ...extra], options: options.map((o) => ({ label: o.label, content: [text(o.text)] })), correct: correct < 0 ? [] : [correct] }, flags };
  }
  // Options of a question that is not marked as a choice (a fill-in with a word list, a single option
  // that was found) are still part of what is printed: they stay in the text.
  const content: SBlock[] = [text([stem, ...(options ?? []).map((o) => `(${o.label}) ${o.text}`)].join('\n')), ...extra];
  if (type === 'TRUE_FALSE' && key?.correctOption && /^(true|false)$/i.test(key.correctOption))
    return { type: 'truefalse', body: { content: [], statements: [{ label: '', content, answer: /^t/i.test(key.correctOption) }], attempt: 1 }, flags };

  // Everything else is a written answer marked point by point.
  const points: ValuePoint[] = [];
  const exact = type === 'FILL_BLANK' || type === 'TRUE_FALSE' || (key != null && isShortAnswer(key));
  let best: number | undefined;
  if (!key || (!key.answerText && !key.valuePoints.length)) flags.push('No answer was found in the key for this question. Add the value points.');
  else {
    // "Growth of towns ... [2]": a point that carries its own marks at the end
    const tagged = (key.valuePoints.length ? key.valuePoints : [key.answerText]).map((p) => p.match(POINT_MARKS_RE));
    const list = tagged.map((m, i) => (m ? m[1].trim() : (key.valuePoints.length ? key.valuePoints : [key.answerText])[i]));
    const own = tagged.every(Boolean) ? tagged.map((m) => Number(m![2])) : null;
    // "2+1+1": the marks of the points in order
    const split = key.distribution && /^\d+(?:\.\d+)?(?:\+\d+(?:\.\d+)?)+$/.test(key.distribution) ? key.distribution.split('+').map(Number) : null;
    const dist = key.distribution?.match(/^(\d+(?:\.\d+)?)\s*([½¼])?\s*[×xX]\s*(\d+)/);
    const unit = dist ? Number(dist[1]) + (dist[2] === '½' ? 0.5 : dist[2] === '¼' ? 0.25 : 0) : null;
    const count = dist ? Number(dist[3]) : null;
    const adds = (v: number[] | null): v is number[] => v != null && v.length === list.length && Math.abs(v.reduce((a, b) => a + b, 0) - marks) < 0.01;
    let each: number[];
    if (adds(own)) each = own;
    else if (adds(split)) each = split;
    else if (unit != null && count != null && list.length >= count && Math.abs(unit * count - marks) < 0.01) {
      // "1×3": any three of the listed points, one mark each
      each = list.map(() => unit);
      if (list.length > count) best = count;
    } else if (list.length > 1 && key.acceptsOtherPoints && marks >= 1 && list.length > marks) {
      each = list.map(() => 1);
      best = marks;
    } else each = splitMarks(marks, list.length);
    if (each.some((m) => m === 0)) { each = [marks]; list.splice(0, list.length, key.answerText); }
    list.forEach((p, i) => points.push({ content: [text(p)], marks: each[i], by: exact ? 'exact' : 'ai' }));
    if (key.acceptsOtherPoints) flags.push('The key accepts any other relevant point.');
  }
  if (type === 'MATCH') flags.push('Matching question: it is kept as a written answer. Check the pairs in the key.');
  return { type: 'written', body: { content, points }, flags, best };
}

const POINT_MARKS_RE = /^([\s\S]*?\S)\s*\[\s*(\d+(?:\.\d+)?)\s*\]\s*$/;

/** A key that is one or two words: compared exactly instead of judged. */
const isShortAnswer = (key: KeyInfo) => key.valuePoints.length <= 1 && key.answerText.split(/\s+/).length <= 3 && !/[.;]/.test(key.answerText);

function fraction(b: number[], page: { width: number; height: number }): number[] {
  const r = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
  return [r(b[0] / page.width), r(b[1] / page.height), r((b[2] - b[0]) / page.width), r((b[3] - b[1]) / page.height)];
}
const pad = (b: number[], by: number) => [b[0] - by, b[1] - by, b[2] + by, b[3] + by];
