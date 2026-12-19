// Pure helpers for a question paper in the fixed structure.
import { fmt, total } from "./marks";
import type {
  Block,
  Judge,
  Paper,
  Question,
  QuestionBody,
  QuestionType,
  Shared,
  Src,
} from "./structure";

export const ROM = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"];
export const rom = (i: number) => ROM[i] ?? String(i + 1);
export const TYPE: Record<QuestionType, string> = {
  mcq: "Multiple choice",
  truefalse: "True / false",
  match: "Matching",
  written: "Written",
};
export const BY: Record<Judge, string> = {
  exact: "exact match",
  ai: "AI from the text",
  teacher: "teacher, from the image",
};

/** A label as printed, "(a)"; nothing when the paper prints no label. */
export const paren = (label: string) => (label ? `(${label})` : "");

export const text = (t: string): Block => ({ type: "text", text: t });

export const tfWord = (paper: Paper, v: boolean) =>
  (paper.tf ?? ["True", "False"])[v ? 0 : 1];

export const sharedOf = (paper: Paper, q: Question): Shared | undefined =>
  q.shared ? paper.shared.find((x) => x.id === q.shared) : undefined;

/** True when the rectangle is a real region of the page (an empty box means the whole page). */
export const hasBox = (src?: Src): boolean =>
  !!src && src.box.length === 4 && src.box[2] > 0 && src.box[3] > 0;

export function pointSum(q: Question, x: QuestionBody): number {
  let v = (x.points ?? []).map((p) => Number(p.marks) || 0);
  if (q.best) v = v.sort((a, b) => b - a).slice(0, q.best);
  return fmt(v.reduce((a, b) => a + b, 0));
}

/** Marks that do not add up. Same checks as the prototype's number board. */
export function paperIssues(paper: Paper): string[] {
  const issues: string[] = [];
  for (const sec of paper.sections) {
    if (sec.printedTotal == null) continue;
    const v = fmt(
      paper.questions
        .filter((q) => q.section === sec.id)
        .reduce((x, q) => x + (Number(q.marks) || 0), 0),
    );
    if (v !== sec.printedTotal)
      issues.push(
        `Section ${sec.id} adds to ${v}, the paper says ${sec.printedTotal}`,
      );
  }
  for (const q of paper.questions) {
    if (q.type !== "written") continue;
    for (const x of [q, q.or]) {
      if (!x) continue;
      const v = pointSum(q, x);
      if (v !== Number(q.marks))
        issues.push(
          `Q${q.number}${x === q ? "" : " (OR)"}: value points add to ${v}, the question is worth ${q.marks}`,
        );
    }
  }
  return issues;
}

export const paperTotal = total;

/** A new written question at the end of a section. */
export function addQuestion(paper: Paper, section: string): [Paper, string] {
  const n =
    Math.max(0, ...paper.questions.map((x) => Number(x.id.slice(1)) || 0)) + 1;
  const at = paper.questions.map((x) => x.section).lastIndexOf(section);
  const q: Question = {
    id: "q" + n,
    number: String(n),
    section,
    type: "written",
    marks: 1,
    content: [text("")],
    points: [{ content: [text("")], marks: 1, by: "ai" }],
    src: [{ doc: "qp", page: 1, box: [] }],
    keySrc: [{ doc: "key", page: 1, box: [] }],
  };
  const questions = [...paper.questions];
  questions.splice(at < 0 ? questions.length : at + 1, 0, q);
  return [{ ...paper, questions }, q.id];
}

export const newBlock = (type: Block["type"]): Block =>
  type === "text"
    ? text("")
    : type === "formula"
      ? { type: "formula", latex: "x = " }
      : type === "table"
        ? { type: "table", header: true, rows: [["", ""], ["", ""]] }
        : { type: "figure", kind: "diagram", image: null };

/** Where the image of a page lives in the API. */
export type PageRef = { examId: string; sheetId?: string };
export function pagePath(
  ref: PageRef,
  doc: Src["doc"],
  page: number,
): string | null {
  if (doc === "sheet")
    return ref.sheetId ? `/sheets/${ref.sheetId}/pages/${page}` : null;
  return `/exams/${ref.examId}/pages/${doc ?? "qp"}/${page}`;
}
