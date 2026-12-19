// The small rules of the account screens. Nothing here touches the browser, so it can be tested with plain Node.

/** The server refuses a shorter new password. */
export const MIN_PASSWORD = 10;

/** What is wrong with the change-password form, in the order it is filled in; "" when it can be sent. */
export function passwordProblem(
  current: string,
  next: string,
  repeat: string,
): string {
  if (!current) return "Enter your current password.";
  if (!next) return "Enter a new password.";
  if (next.length < MIN_PASSWORD)
    return `The new password must have at least ${MIN_PASSWORD} characters.`;
  if (next === current)
    return "The new password must differ from the current one.";
  if (next !== repeat) return "The two new passwords are not the same.";
  return "";
}

export type SignInNote = { text: string; tone: "" | "bad" };

/**
 * How a failed sign-in is shown. The server's own words are kept.
 * "Too many tries" (429) says to wait: it is a notice, not a mistake in what was typed.
 */
export function signInNote(error: {
  message: string;
  status?: number;
}): SignInNote {
  return { text: error.message, tone: error.status === 429 ? "" : "bad" };
}
