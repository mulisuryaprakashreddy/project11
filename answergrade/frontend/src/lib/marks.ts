// The mark arithmetic, ported from the prototype. The backend runs the same arithmetic.
import type {
  Answer,
  Paper,
  Question,
  QuestionBody,
  Sheet,
  Tick,
} from "./structure";

export type AnswerState = "approved" | "blank" | "waiting" | "unsure" | "ready";

export const fmt = (n: number) => Math.round(n * 100) / 100;

/** The alternative the student answered: the OR question when they chose it. */
export const side = (q: Question, a: Pick<Answer, "alt">): QuestionBody =>
  a.alt && q.or ? q.or : q;

/** One waiting tick per value point of the alternative the student answered; none for an objective question. */
export const blankTicks = (q: Question, a: Pick<Answer, "alt">): Tick[] =>
  q.type === "written" ? (side(q, a).points ?? []).map(() => null) : [];

/**
 * An answer with nothing written. Its ticks have one entry per value point, as on the server:
 * an answer with the wrong number of ticks looks like one marked against an older paper.
 */
export const emptyAnswer = (q: Question): Answer => ({
  alt: 0,
  page: 1,
  blocks: [],
  ticks: blankTicks(q, { alt: 0 }),
  auto: 0,
  final: null,
  approved: false,
});
/** The student's answer to a question; a question with no entry counts as not attempted. */
export const ans = (sheet: Sheet, q: Question): Answer =>
  sheet.answers[q.id] ?? emptyAnswer(q);

/** The marks one value point gives: ticked in full, not given, or the part of it the judge found (a number). */
export const earned = (t: Tick | undefined, marks: number) =>
  t === true ? marks : typeof t === "number" ? Math.max(0, Math.min(marks, t)) : 0;

export function suggested(q: Question, a: Answer): number {
  if (!a.blocks.length) return 0;
  if (q.type !== "written") return a.auto ?? 0;
  let v = (side(q, a).points ?? []).map((p, i) => earned(a.ticks[i], p.marks));
  if (q.best) v = v.sort((x, y) => y - x).slice(0, q.best);
  return fmt(Math.min(q.marks, v.reduce((x, y) => x + y, 0)));
}

/** Marks nobody has judged yet. */
export function waiting(q: Question, a: Answer): number {
  if (!a.blocks.length || a.final != null) return 0;
  if (q.type !== "written") return a.auto == null ? q.marks : 0;
  const pts = side(q, a).points ?? [];
  // nothing to tick: the whole question waits until the teacher types the final marks
  if (!pts.some((p) => p.marks > 0)) return q.marks;
  const w = pts.reduce(
    (t, p, i) => t + (a.ticks[i] == null ? p.marks : 0),
    0,
  );
  return fmt(Math.max(0, Math.min(w, q.marks - suggested(q, a))));
}

/** Never more than the question is worth, also when the paper was corrected after the marks were typed. */
export const got = (q: Question, a: Answer): number =>
  Math.min(q.marks, a.final ?? suggested(q, a));

/**
 * What the final-marks field sends when the teacher leaves it; null = nothing to send.
 * The number already shown is still sent while the answer waits for marks: that is how 0 is given
 * to a wrong answer that has no value points to tick.
 */
export function finalToSend(
  draft: string,
  q: Question,
  a: Answer,
): number | null {
  const next = Math.min(q.marks, Math.max(0, Number(draft) || 0));
  return next !== got(q, a) || waiting(q, a) > 0 ? next : null;
}

/**
 * The text the final-marks field settles; null = nothing. What the teacher typed always counts,
 * also when it is the number already shown. Enter with nothing typed gives the number shown (that
 * is how 0 is given without retyping it). Only leaving the field untouched settles nothing, so
 * tabbing through the table does not mark answers.
 */
export const draftToSettle = (
  draft: string | null,
  shown: number,
  enter: boolean,
): string | null => draft ?? (enter ? String(shown) : null);

export const unsure = (a: Answer): boolean =>
  a.final == null && a.blocks.some((b) => b.conf === "low" && !b.misread);

/** approved | blank | waiting (something for the teacher to mark) | unsure (doubtful reading) | ready */
export function stateOf(q: Question, a: Answer): AnswerState {
  if (a.approved) return "approved";
  if (!a.blocks.length) return "blank";
  if (waiting(q, a) > 0) return "waiting";
  return unsure(a) ? "unsure" : "ready";
}

export const attention = (q: Question, a: Answer): boolean =>
  ["waiting", "unsure"].includes(stateOf(q, a));

export const score = (sheet: Sheet, qs: Question[]): number =>
  fmt(qs.reduce((t, q) => t + got(q, ans(sheet, q)), 0));

export const waitingOf = (sheet: Sheet, qs: Question[]): number =>
  fmt(qs.reduce((t, q) => t + waiting(q, ans(sheet, q)), 0));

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
        ? paper.questions.filter(
            (q) => q.section === id && sheet.answers[q.id]?.blocks.length,
          ).length
        : 0;
    let keep = group[0];
    for (const s of group) if (answered(s.id) > answered(keep.id)) keep = s;
    for (const s of group) if (s !== keep) drop.add(s.id);
  }
  return paper.questions.filter((q) => !drop.has(q.section));
}

/** What the paper is out of: the marks of the questions that count. */
export const total = (paper: Paper): number =>
  fmt(counted(paper).reduce((t, q) => t + (Number(q.marks) || 0), 0));
