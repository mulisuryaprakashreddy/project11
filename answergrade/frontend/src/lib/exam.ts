// What happens around saving the paper of an exam.
import type { ExamDetail } from "./types";

/**
 * Saving a confirmed paper marks every sheet again on the server: answers can lose their approval,
 * a sheet can go back to "check" and published results can be withdrawn.
 */
export const remarks = (exam: Pick<ExamDetail, "status">) =>
  exam.status === "confirmed";

/**
 * The exam after such a save: everything as the server has it now, except the paper itself.
 * The paper on screen is the one the teacher is editing and must not be swapped under them.
 */
export const afterPaperSave = (
  current: ExamDetail,
  fresh: ExamDetail,
): ExamDetail => ({ ...fresh, paper: current.paper, checked: current.checked });
