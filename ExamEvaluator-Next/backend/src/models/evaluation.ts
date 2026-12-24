import { Evaluation } from "@prisma/client";
import { HttpException } from "@nestjs/common";
import path from "node:path";
export const worker = path.resolve(__dirname, "../../worker");
export const data = path.join(worker, "data");
export const python = path.join(worker, ".venv", "Scripts", "python.exe");
export function check(
  ok: unknown,
  detail = "Invalid data",
  code = 400,
): asserts ok {
  if (!ok) throw new HttpException({ detail }, code);
}
export type Row = {
  id: string;
  label: string;
  key: string;
  maximum: number | null;
  score: number | null;
  recheck: boolean;
  comment: string;
};
export type Region = {
  id: string;
  row: string | null;
  role: string;
  page: number;
  rect: number[];
  checked: boolean;
  review: string[];
};
export type State = {
  revision: number;
  rows: Row[];
  regions: Region[];
  pages: Record<string, unknown[]>;
};
export type Options = {
  name: string;
  subject: string;
  exam_id?: string;
  classroom: Record<string, string>;
  question_count: number | null;
};
export function summary(e: Evaluation) {
  const o = e.options as unknown as Options;
  return {
    id: e.id,
    name: o.name,
    exam_id: e.examId,
    classroom: o.classroom || {},
    question_count: o.question_count,
    has_student: e.hasStudent,
    status: e.status,
  };
}
export function totals(s: State) {
  const marked = s.rows.filter((r) => r.score != null);
  const sum = (v: number[]) =>
    v.reduce((a, b) => a + Math.round(b * 100), 0) / 100;
  const maximum = s.rows.every((r) => r.maximum != null)
    ? sum(s.rows.map((r) => r.maximum!))
    : null;
  const recheck = s.rows.some((r) => r.recheck);
  const count = s.rows.length;
  return {
    earned: sum(marked.map((r) => r.score!)),
    maximum,
    count,
    marked: marked.length,
    recheck,
    completion: recheck
      ? "Check changed marks"
      : !count || marked.length !== count || maximum === null
        ? "Partial · " + marked.length + " of " + count + " marked"
        : "All marked",
  };
}
export function presentation(s: State, advice: Record<string, any>) {
  const t = totals(s);
  const student = s.pages.s.length > 0;
  const roles = student ? ["q", "k", "s"] : ["q", "k"];
  const review: string[] = [],
    tasks = [];
  let keys = 0;
  for (const row of s.rows) {
    const group = s.regions.filter((g) => g.row === row.id);
    if (group.some((g) => g.role === "k")) keys++;
    const complete = roles.every((k) => group.some((g) => g.role === k));
    if (
      row.maximum === null ||
      row.recheck ||
      !complete ||
      group.some((g) => g.review.length && !g.checked)
    )
      review.push(row.id);
    if (student)
      tasks.push({
        rid: row.id,
        label: row.label,
        result: advice[row.id],
        state:
          !complete || !row.maximum
            ? "missing"
            : advice[row.id]
              ? "done"
              : "queued",
      });
  }
  return {
    totals: t,
    keys,
    review,
    tasks,
    available: Object.values(advice).filter((a) => a.score != null).length,
  };
}
export function normalizeEdits(old: State, body: State) {
  check(Array.isArray(body.rows) && Array.isArray(body.regions));
  for (const row of body.rows) {
    check(row && typeof row.label === "string");
    const prior = old.rows.find((r) => r.id === row.id);
    if (prior?.label === row.label) row.key = prior.key;
    else {
      const parts = row.label
        .trim()
        .toUpperCase()
        .replace(/^Q\.?\s*(?=\d)/, "")
        .replace(/[.(]/g, "/")
        .replace(/[) ]/g, "")
        .split("/")
        .filter(Boolean);
      if (/^\d+$/.test(parts[0]) || parts.length === 1) parts.unshift("MAIN");
      row.key = parts.shift() + "/" + parts.join("/").toLowerCase();
    }
    const boxes = (s: State) =>
      s.regions
        .filter((g) => g.row === row.id)
        .map((g) => [g.id, g.role, g.page, g.rect, g.checked])
        .sort();
    if (
      prior &&
      prior.score != null &&
      prior.score === row.score &&
      JSON.stringify(boxes(old)) !== JSON.stringify(boxes(body))
    )
      row.recheck = true;
  }
}
