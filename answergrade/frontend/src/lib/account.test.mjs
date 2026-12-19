import assert from "node:assert/strict";
import { test } from "node:test";
import { passwordProblem, signInNote } from "./account.ts";

test("the change-password form is checked before it is sent", () => {
  assert.match(passwordProblem("", "new-password-1", "new-password-1"), /current password/);
  assert.match(passwordProblem("OldPass123!", "", ""), /new password/);
  assert.match(passwordProblem("OldPass123!", "short", "short"), /at least 10/);
  assert.match(passwordProblem("OldPass123!", "new-password-1", "new-password-2"), /not the same/);
  assert.match(passwordProblem("same-password-1", "same-password-1", "same-password-1"), /differ/);
  assert.equal(passwordProblem("OldPass123!", "new-password-1", "new-password-1"), "");
  // exactly ten characters is enough
  assert.equal(passwordProblem("OldPass123!", "1234567890", "1234567890"), "");
});

test("a sign-in error keeps the server's words; 'too many tries' is a notice", () => {
  assert.deepEqual(signInNote({ message: "Invalid email or password", status: 401 }), {
    text: "Invalid email or password",
    tone: "bad",
  });
  assert.deepEqual(
    signInNote({ message: "Too many wrong passwords for this account. Wait 15 minutes and try again.", status: 429 }),
    { text: "Too many wrong passwords for this account. Wait 15 minutes and try again.", tone: "" },
  );
  // the server could not be reached: no status at all
  assert.equal(signInNote(new Error("Cannot reach the server.")).tone, "bad");
});
