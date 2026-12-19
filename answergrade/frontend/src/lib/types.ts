import type { ExamStatus, Paper, Sheet, SheetStatus } from "./structure";

/** `name` comes from GET /auth/me after sign-in; it is empty for an account without one. */
export type User = {
  id: string;
  email: string;
  role: "ADMIN" | "TEACHER";
  name?: string;
};
export type Session = { accessToken: string; user: User };
export type Subject = { id: string; name: string; code?: string };
export type Teacher = { id: string; name: string; email: string };

/** One card on the home screen. */
export type ExamCard = {
  id: string;
  name: string;
  code: string;
  exam: string;
  total: number;
  status: ExamStatus;
  path: string[];
  stats: { students: number; evaluated: number; check: number; approved: number };
};
export type Job = { progress: number; stage: string; error: string | null };
export type Checked = Record<string, boolean>;
export type ExamDetail = ExamCard & {
  paper: Paper | null;
  checked: Checked;
  published: boolean;
  job: Job | null;
};

export type StudentRow = {
  id: string;
  name: string;
  roll: string;
  status: SheetStatus;
  progress: number;
  stage: string | null;
  error: string | null;
  pages: number;
  score: number | null;
  waiting: number | null;
  total: number | null;
};
export type SheetDetail = {
  id: string;
  examId: string;
  name: string;
  roll: string;
  status: SheetStatus;
  /** what the marking model is doing with this sheet's written answers; null when it is not at work */
  judging?: string | null;
  /** the server sends null while the sheet is `reading` or `failed`; the screens check the status before they use it */
  sheet: Sheet;
};

export type Results = {
  total: number;
  published: boolean;
  pending: number;
  students: number;
  sections: { id: string; printedTotal: number | null }[];
  questions: { id: string; number: string }[];
  rows: {
    sheetId: string;
    roll: string;
    name: string;
    status: SheetStatus;
    sections: number[];
    marks: number[];
    total: number;
    percent: number;
  }[];
  averages: { sections: number[]; total: number };
};
