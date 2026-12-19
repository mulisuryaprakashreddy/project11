import assert from "node:assert/strict";
import { test } from "node:test";
import { afterPaperSave } from "./exam.ts";

const exam = (over = {}) => ({
  id: "e1",
  status: "confirmed",
  published: true,
  stats: { students: 3, evaluated: 1, check: 0, approved: 2 },
  paper: { title: "as edited here" },
  checked: { q1: true },
  ...over,
});

test("after a confirmed paper is saved, the server's view of the exam replaces the old one", () => {
  // the correction un-approved a student: results are withdrawn and a sheet went back to "check"
  const fresh = exam({
    published: false,
    stats: { students: 3, evaluated: 1, check: 1, approved: 1 },
    paper: { title: "as the server has it" },
    checked: {},
  });
  const next = afterPaperSave(exam(), fresh);
  assert.equal(next.published, false);
  assert.deepEqual(next.stats, fresh.stats);
  // the paper on screen is the one being edited; it is never swapped under the teacher
  assert.equal(next.paper.title, "as edited here");
  assert.deepEqual(next.checked, { q1: true });
});

test("only a confirmed paper has marked sheets to read again", async () => {
  const { remarks } = await import("./exam.ts");
  assert.equal(remarks(exam()), true);
  assert.equal(remarks(exam({ status: "review" })), false);
});
