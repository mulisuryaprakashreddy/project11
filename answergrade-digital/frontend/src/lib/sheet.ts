// Pure helpers for the check screen of a student sheet.
import type { Paper } from "./structure";

export type Choice = { id: string; label: string };

/**
 * The questions a piece of writing can be filed under, as "Q<number>".
 * Optional modules repeat the same numbers, so a repeated number also says which section it is in.
 */
export function questionChoices(paper: Paper | null, except?: string): Choice[] {
  if (!paper) return [];
  const seen = new Map<string, number>();
  for (const q of paper.questions)
    seen.set(q.number, (seen.get(q.number) ?? 0) + 1);
  return paper.questions
    .filter((q) => q.id !== except)
    .map((q) => {
      const section = paper.sections.find((s) => s.id === q.section);
      const where = section?.title || q.section;
      return {
        id: q.id,
        label:
          `Q${q.number}` +
          ((seen.get(q.number) ?? 0) > 1 && where ? ` · ${where}` : ""),
      };
    });
}

/** The select of the "Move…" control: one value per question, and one for "not matched to any question". */
export const LOOSE = "loose";
export const moveValue = (questionId: string) => "q:" + questionId;

/** The "Move…" control of one line: closed, or open with the value chosen in its list ("" = none yet). */
export type MoveState = { open: boolean; to: string };
export type MoveEvent =
  | { type: "open" }
  | { type: "choose"; value: string }
  | { type: "move" }
  | { type: "cancel" };
export const MOVE_CLOSED: MoveState = { open: false, to: "" };

/**
 * What the control does next, and the value to send (null = nothing).
 * Choosing in the list only remembers the value: a closed select changes on the first arrow key or
 * typed letter, so sending on a change would move the line before the teacher has picked.
 * Only the Move button sends, and only when something is chosen.
 */
export function moveStep(
  state: MoveState,
  event: MoveEvent,
): { state: MoveState; send: string | null } {
  if (event.type === "open") return { state: { open: true, to: "" }, send: null };
  if (event.type === "cancel" || !state.open)
    return { state: MOVE_CLOSED, send: null };
  if (event.type === "choose")
    return { state: { open: true, to: event.value }, send: null };
  return state.to
    ? { state: MOVE_CLOSED, send: state.to }
    : { state, send: null };
}

/** The body of POST /sheets/:id/move for one line of an answer. */
export function moveBody(questionId: string, blockIndex: number, value: string) {
  return {
    questionId,
    blockIndex,
    toQuestionId: value === LOOSE ? null : value.slice(2),
  };
}
