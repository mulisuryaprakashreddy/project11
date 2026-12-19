import assert from "node:assert/strict";
import { test } from "node:test";
import { approvedNote, count } from "./words.ts";

test("a number takes the singular only when it is exactly one", () => {
  assert.equal(count(1, "mark"), "1 mark");
  assert.equal(count(2, "mark"), "2 marks");
  assert.equal(count(0, "page"), "0 pages");
  assert.equal(count(0.5, "mark"), "0.5 marks");
  assert.equal(count(1, "student"), "1 student");
});

test("the note after approving says what is left and why", () => {
  assert.equal(
    approvedNote(9, 0),
    "Approved 9 answers. Everything is approved.",
  );
  assert.equal(
    approvedNote(1, 0),
    "Approved 1 answer. Everything is approved.",
  );
  assert.match(approvedNote(9, 1), /^Approved 9 answers\. 1 still needs you: /);
  assert.match(approvedNote(0, 3), /^Nothing was ready to approve\. 3 still need you: .*marks to type/);
});
