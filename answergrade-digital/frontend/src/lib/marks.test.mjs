// Run with `pnpm test` (Node's own test runner; no package needed).
import assert from "node:assert/strict";
import { test } from "node:test";
import { got, stateOf, waiting } from "./marks.ts";

const text = (t) => ({ type: "text", text: t });
const question = (over = {}) => ({
  id: "q1",
  number: "1",
  section: "A",
  type: "written",
  marks: 5,
  content: [],
  src: [],
  keySrc: [],
  ...over,
});
const answer = (over = {}) => ({
  alt: 0,
  page: 1,
  blocks: [text("something the student wrote")],
  ticks: [],
  final: null,
  approved: false,
  ...over,
});

test("an attempted written answer with no value points waits for the whole question", () => {
  const q = question({ points: [] });
  assert.equal(waiting(q, answer()), 5);
  assert.equal(stateOf(q, answer()), "waiting");
  // value points that carry no marks give the teacher nothing to tick either
  const zero = question({ points: [{ content: [], marks: 0, by: "teacher" }] });
  assert.equal(waiting(zero, answer({ ticks: [null] })), 5);
  assert.equal(waiting(question(), answer()), 5);
});

test("typed final marks settle an answer that has no value points", () => {
  const q = question({ points: [] });
  assert.equal(waiting(q, answer({ final: 3 })), 0);
  assert.equal(stateOf(q, answer({ final: 3 })), "ready");
});

test("the OR alternative is judged by its own value points", () => {
  const q = question({
    points: [{ content: [], marks: 5, by: "teacher" }],
    or: { content: [], points: [] },
  });
  assert.equal(waiting(q, answer({ alt: 1 })), 5);
  assert.equal(waiting(q, answer({ ticks: [true] })), 0);
});

test("a blank answer and a ticked answer wait for nothing", () => {
  const q = question({ points: [{ content: [], marks: 5, by: "teacher" }] });
  assert.equal(waiting(q, answer({ blocks: [] })), 0);
  assert.equal(waiting(q, answer({ ticks: [null] })), 5);
  assert.equal(waiting(q, answer({ ticks: [false] })), 0);
});

test("an answer never scores more than its question is worth", () => {
  // the paper was corrected from 5 marks to 2 after the teacher typed 4
  const q = question({ marks: 2, points: [{ content: [], marks: 2, by: "teacher" }] });
  assert.equal(got(q, answer({ final: 4 })), 2);
  assert.equal(got(q, answer({ final: 1.5 })), 1.5);
  assert.equal(got(q, answer({ ticks: [true] })), 2);
  const mcq = question({ type: "mcq", marks: 1 });
  assert.equal(got(mcq, answer({ auto: 3 })), 1);
});

test("typing the marks already shown still settles an answer that waits", async () => {
  const { finalToSend } = await import("./marks.ts");
  const open = question({ points: [] });
  // 0 for a wrong answer: the field already shows 0, yet it must reach the server
  assert.equal(finalToSend("0", open, answer()), 0);
  assert.equal(finalToSend("9", open, answer()), 5);
  assert.equal(finalToSend("-1", open, answer()), 0);
  // nothing waits and nothing changed: nothing is sent, so an approval is not undone
  const q = question({ points: [{ content: [], marks: 5, by: "teacher" }] });
  assert.equal(finalToSend("5", q, answer({ ticks: [true], approved: true })), null);
  assert.equal(finalToSend("3", q, answer({ ticks: [true] })), 3);
  assert.equal(finalToSend("3", q, answer({ final: 3 })), null);
});

test("a question with no entry on the sheet has one waiting tick per value point", async () => {
  const { ans } = await import("./marks.ts");
  const point = { content: [], marks: 2, by: "teacher" };
  const sheet = { version: 2, pages: 1, reader: "none", answers: {}, unassigned: [] };
  const blank = ans(sheet, question({ points: [point, point, point] }));
  assert.deepEqual(blank.ticks, [null, null, null]);
  assert.equal(blank.blocks.length, 0);
  // the blank answer is on the main question, so the points of the OR do not count
  assert.deepEqual(ans(sheet, question({ points: [point], or: { content: [], points: [point, point] } })).ticks, [null]);
  // an objective question has nothing to tick
  assert.deepEqual(ans(sheet, question({ type: "mcq", points: [point] })).ticks, []);
  assert.deepEqual(ans(sheet, question()).ticks, []);
  // two blank answers do not share one array
  assert.notEqual(ans(sheet, question({ points: [point] })).ticks, ans(sheet, question({ points: [point] })).ticks);
  // an answer that is on the sheet is returned as it is
  const stored = answer({ ticks: [true] });
  assert.equal(ans({ ...sheet, answers: { q1: stored } }, question({ points: [point, point] })), stored);
});

test("Enter settles the marks shown; leaving the field untouched settles nothing", async () => {
  const { draftToSettle, finalToSend } = await import("./marks.ts");
  // the field shows 0 and the teacher presses Enter: 0 is what they give
  assert.equal(draftToSettle(null, 0, true), "0");
  assert.equal(draftToSettle(null, 2.5, true), "2.5");
  // tabbing through the table must not settle answers at 0
  assert.equal(draftToSettle(null, 0, false), null);
  // what was typed wins, also when it is the number already shown
  assert.equal(draftToSettle("0", 0, false), "0");
  assert.equal(draftToSettle("3", 0, true), "3");
  const open = question({ points: [] });
  assert.equal(finalToSend(draftToSettle(null, 0, true), open, answer()), 0);
});
