import assert from "node:assert/strict";
import { test } from "node:test";
import { LOOSE, moveBody, moveValue, questionChoices } from "./sheet.ts";

const q = (id, number, section) => ({ id, number, section });
const paper = {
  sections: [
    { id: "A", title: "Section A" },
    { id: "M1", title: "Module 1", choice: "module" },
    { id: "M2", title: "", choice: "module" },
  ],
  questions: [q("q1", "1", "A"), q("q2", "2", "A"), q("q47", "47", "M1"), q("q47-M2", "47", "M2")],
};

test("a line can be moved to every question but its own", () => {
  assert.deepEqual(
    questionChoices(paper, "q2").map((c) => c.id),
    ["q1", "q47", "q47-M2"],
  );
  assert.equal(questionChoices(paper).length, 4);
  assert.deepEqual(questionChoices(null), []);
});

test("a number that two optional modules share says which section it is in", () => {
  const labels = Object.fromEntries(questionChoices(paper).map((c) => [c.id, c.label]));
  assert.equal(labels.q1, "Q1");
  assert.equal(labels.q47, "Q47 · Module 1");
  // a section without a title falls back to its code
  assert.equal(labels["q47-M2"], "Q47 · M2");
});

test("the move request names the line and where it goes", () => {
  assert.deepEqual(moveBody("q1", 2, moveValue("q47-M2")), {
    questionId: "q1",
    blockIndex: 2,
    toQuestionId: "q47-M2",
  });
  // "not matched to any question" is sent as null, also when a question id looks like the word
  assert.deepEqual(moveBody("q1", 0, LOOSE), { questionId: "q1", blockIndex: 0, toQuestionId: null });
  assert.equal(moveBody("q1", 0, moveValue("loose")).toQuestionId, "loose");
});

test("a line moves only on an explicit step, never while the list is being browsed", async () => {
  const { MOVE_CLOSED, moveStep } = await import("./sheet.ts");
  let at = moveStep(MOVE_CLOSED, { type: "open" });
  assert.deepEqual(at, { state: { open: true, to: "" }, send: null });
  // Move with nothing chosen sends nothing and stays open
  assert.deepEqual(moveStep(at.state, { type: "move" }), at);
  // an arrow key on the closed select changes the choice: each change is only remembered
  at = moveStep(at.state, { type: "choose", value: moveValue("q1") });
  assert.deepEqual(at, { state: { open: true, to: "q:q1" }, send: null });
  at = moveStep(at.state, { type: "choose", value: moveValue("q2") });
  assert.equal(at.send, null);
  // the Move button sends the last choice and closes the control
  assert.deepEqual(moveStep(at.state, { type: "move" }), { state: MOVE_CLOSED, send: "q:q2" });
  assert.equal(moveStep({ open: true, to: LOOSE }, { type: "move" }).send, LOOSE);
  // Cancel and Escape forget the choice
  assert.deepEqual(moveStep(at.state, { type: "cancel" }), { state: MOVE_CLOSED, send: null });
  // a late event on a closed control does nothing; opening again starts with no choice
  assert.deepEqual(moveStep(MOVE_CLOSED, { type: "move" }), { state: MOVE_CLOSED, send: null });
  assert.equal(moveStep({ open: false, to: "q:q1" }, { type: "open" }).state.to, "");
});
