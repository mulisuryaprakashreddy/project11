// Small pieces of wording that depend on a number.

/** A number with its noun in the right form: "1 mark", "2 marks", "0.5 marks", "0 pages". */
export const count = (n: number, one: string, many = one + "s") =>
  `${n} ${n === 1 ? one : many}`;

/** What "Approve all ready" did, as one or two sentences. */
export function approvedNote(approved: number, left: number): string {
  const done = approved
    ? `Approved ${count(approved, "answer")}.`
    : "Nothing was ready to approve.";
  if (!left) return `${done} Everything is approved.`;
  return `${done} ${left} still ${left === 1 ? "needs" : "need"} you: a value point to tick, marks to type, a figure to mark or an unsure reading.`;
}
