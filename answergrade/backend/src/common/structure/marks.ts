// Mark arithmetic. The frontend runs the same rules (src/lib/marks.ts) so the screen and the server agree.
import type { Answer, Paper, Question, QuestionBody, Sheet, Tick } from './types.js';

export const fmt = (n: number) => Math.round(n * 100) / 100;

/** The alternative the student answered: the main question, or the one after "OR". */
export const side = (q: Question, a: Pick<Answer, 'alt'>): QuestionBody =>
  a.alt && q.or ? q.or : q;

/** One waiting tick per value point of the alternative the student answered; none for an objective question. */
export const blankTicks = (q: Question, a: Pick<Answer, 'alt'>): Tick[] =>
  q.type === 'written' ? (side(q, a).points ?? []).map(() => null) : [];

/**
 * An answer with nothing written. Give the question so the ticks have one entry per value point:
 * an answer stored with the wrong number of ticks looks like one marked against an older paper.
 */
export const emptyAnswer = (q?: Question): Answer => ({
  alt: 0,
  page: 1,
  blocks: [],
  ticks: q ? blankTicks(q, { alt: 0 }) : [],
  auto: 0,
  final: null,
  approved: false,
});

export const answerOf = (sheet: Sheet, q: Question): Answer =>
  sheet.answers[q.id] ?? emptyAnswer(q);

/** The marks one value point gives: ticked in full, not given, or the part of it the judge found (a number). */
export const earned = (t: Tick | undefined, marks: number) =>
  t === true ? marks : typeof t === 'number' ? Math.max(0, Math.min(marks, t)) : 0;

/** Marks from the ticked value points (written) or from the machine's check (objective). */
export function suggested(q: Question, a: Answer): number {
  if (!a.blocks.length) return 0;
  if (q.type !== 'written') return a.auto ?? 0;
  let v = (side(q, a).points ?? []).map((p, i) =>
    earned(a.ticks[i], p.marks),
  );
  if (q.best) v = v.sort((x, y) => y - x).slice(0, q.best);
  return fmt(Math.min(q.marks, v.reduce((x, y) => x + y, 0)));
}

/** Marks nobody has judged yet. */
export function waiting(q: Question, a: Answer): number {
  if (!a.blocks.length || a.final != null) return 0;
  if (q.type !== 'written') return a.auto == null ? q.marks : 0;
  const points = side(q, a).points ?? [];
  // nothing to tick: the whole question waits until the teacher types the final marks,
  // otherwise an answer nobody looked at would count as judged with 0
  if (!points.some((p) => p.marks > 0)) return q.marks;
  const w = points.reduce(
    (t, p, i) => t + (a.ticks[i] == null ? p.marks : 0),
    0,
  );
  return fmt(Math.max(0, Math.min(w, q.marks - suggested(q, a))));
}

/** Never more than the question is worth, also when the paper was corrected after the marks were typed. */
export const got = (q: Question, a: Answer) => Math.min(q.marks, a.final ?? suggested(q, a));

export const unsure = (a: Answer) =>
  a.final == null && a.blocks.some((b) => b.conf === 'low' && !b.misread);

export type AnswerState = 'approved' | 'blank' | 'waiting' | 'unsure' | 'ready';
export function stateOf(q: Question, a: Answer): AnswerState {
  if (a.approved) return 'approved';
  if (!a.blocks.length) return 'blank';
  if (waiting(q, a) > 0) return 'waiting';
  return unsure(a) ? 'unsure' : 'ready';
}

/**
 * The questions that count. Sections that share a `choice` tag are alternatives (optional modules):
 * only one of them counts. For a student it is the one they answered most of; with no sheet it is the first.
 */
export function counted(paper: Paper, sheet?: Sheet): Question[] {
  const drop = new Set<string>();
  const tags = new Set(paper.sections.map((s) => s.choice).filter(Boolean));
  for (const tag of tags) {
    const group = paper.sections.filter((s) => s.choice === tag);
    const answered = (id: string) =>
      sheet
        ? paper.questions.filter((q) => q.section === id && sheet.answers[q.id]?.blocks.length).length
        : 0;
    let keep = group[0];
    for (const s of group) if (answered(s.id) > answered(keep.id)) keep = s;
    for (const s of group) if (s !== keep) drop.add(s.id);
  }
  return paper.questions.filter((q) => !drop.has(q.section));
}

/** Shown on writing whose question was taken out of the paper after the sheet was read. */
export const ORPHAN_HINT = 'The question this was filed under was changed. Place it again.';

/**
 * A copy of the stored sheet, brought in line with the paper as it is now.
 * - An answer whose question is no longer in the paper is not dropped: its writing goes to `unassigned`.
 * - Ticks get one entry per value point. An answer that was marked against other points must be looked at
 *   again; a blank one has nothing to re-judge, so it keeps its approval.
 */
export function aligned(stored: Sheet, paper: Paper): Sheet {
  const sheet = structuredClone(stored);
  sheet.answers ??= {};
  sheet.unassigned ??= [];
  const ids = new Set(paper.questions.map((q) => q.id));
  for (const [id, a] of Object.entries(sheet.answers)) {
    if (ids.has(id)) continue;
    if (a.blocks.length) sheet.unassigned.push({ page: a.blocks[0].src?.page ?? a.page ?? 1, hint: ORPHAN_HINT, blocks: a.blocks });
    delete sheet.answers[id];
  }
  for (const q of paper.questions) {
    const a = sheet.answers[q.id];
    if (!a) continue;
    if (a.alt && !q.or) a.alt = 0;
    const points = blankTicks(q, a);
    if (a.ticks.length !== points.length) {
      a.ticks = points;
      delete a.evidence;
      if (a.blocks.length) a.approved = false;
    }
  }
  return sheet;
}

/**
 * The state of a sheet whose reading was confirmed. Writing that belongs to no question sends it back to
 * the text check; otherwise it is approved exactly when every answer that counts is approved.
 */
export function markedStatus(paper: Paper, sheet: Sheet): 'CHECK' | 'EVALUATED' | 'APPROVED' {
  if (sheet.unassigned.length) return 'CHECK';
  return counted(paper, sheet).every((q) => sheet.answers[q.id]?.approved) ? 'APPROVED' : 'EVALUATED';
}

export const score = (sheet: Sheet, qs: Question[]) =>
  fmt(qs.reduce((t, q) => t + got(q, answerOf(sheet, q)), 0));
export const waitingOf = (sheet: Sheet, qs: Question[]) =>
  fmt(qs.reduce((t, q) => t + waiting(q, answerOf(sheet, q)), 0));
export const totalOf = (paper: Paper) =>
  fmt(counted(paper).reduce((t, q) => t + (Number(q.marks) || 0), 0));

export function pointSum(q: Question, x: QuestionBody): number {
  let v = (x.points ?? []).map((p) => Number(p.marks) || 0);
  if (q.best) v = v.sort((a, b) => b - a).slice(0, q.best);
  return fmt(v.reduce((a, b) => a + b, 0));
}

/**
 * Written questions worth marks in which an alternative has no value point worth marks, by number
 * ("7", "12 (OR)"). Nothing could be ticked for such an answer, so the paper is not confirmed with them.
 */
export function withoutPoints(paper: Paper): string[] {
  const numbers: string[] = [];
  for (const q of paper.questions) {
    if (q.type !== 'written' || !(q.marks > 0)) continue;
    for (const x of [q, q.or])
      if (x && !(x.points ?? []).some((p) => p.marks > 0)) numbers.push(q.number + (x === q ? '' : ' (OR)'));
  }
  return numbers;
}

/** Marks that do not add up. Shown to the teacher; they do not block saving. */
export function paperIssues(paper: Paper, declaredTotal: number | null): string[] {
  const issues: string[] = [];
  const total = totalOf(paper);
  if (declaredTotal != null && total !== declaredTotal)
    issues.push(`The questions add to ${total} marks, the exam is out of ${declaredTotal}.`);
  for (const sec of paper.sections) {
    if (sec.printedTotal == null) continue;
    const v = fmt(
      paper.questions
        .filter((q) => q.section === sec.id)
        .reduce((x, q) => x + (Number(q.marks) || 0), 0),
    );
    if (v !== sec.printedTotal)
      issues.push(`Section ${sec.id} adds to ${v}, the paper says ${sec.printedTotal}`);
  }
  for (const q of paper.questions) {
    if (q.type !== 'written') continue;
    for (const x of [q, q.or]) {
      if (!x) continue;
      const v = pointSum(q, x);
      if (v !== Number(q.marks))
        issues.push(
          `Q${q.number}${x === q ? '' : ' (OR)'}: value points add to ${v}, the question is worth ${q.marks}`,
        );
    }
  }
  return issues;
}
