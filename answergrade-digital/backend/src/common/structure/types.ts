// The fixed structure (version 2). Every question paper, answer key and student sheet is stored in this shape.
// docs/STRUCTURE.md explains each field; this file is the single definition used by the code.
// The frontend keeps an identical copy in src/lib/structure.ts.

export const STRUCTURE_VERSION = 2;

/** left, top, width, height as fractions of the page (0..1). Empty when the source has no page image (DOCX). */
export type Box = number[];
export type Src = { doc?: 'qp' | 'key' | 'sheet'; page: number; box: Box };

type BlockBase = {
  src?: Src;
  /** show the page cut-out instead of the extracted content */
  crop?: boolean;
  // student blocks only
  conf?: 'low';
  status?: 'crossed' | 'rough';
  misread?: boolean;
};
export type TextBlock = BlockBase & { type: 'text'; text: string };
export type FormulaBlock = BlockBase & { type: 'formula'; latex: string };
export type TableBlock = BlockBase & { type: 'table'; header: boolean; rows: string[][] };
export type FigureBlock = BlockBase & {
  type: 'figure';
  kind: 'diagram' | 'chart' | 'map' | 'photo' | 'other' | 'crop';
  /** always null in stored data: the picture is the `src` rectangle of the page image */
  image?: string | null;
  caption?: string;
};
export type Block = TextBlock | FormulaBlock | TableBlock | FigureBlock;

export type Judge = 'exact' | 'ai' | 'teacher';
export type ValuePoint = { content: Block[]; marks: number; by: Judge };
export type Option = { label: string; content: Block[] };
export type Statement = { label: string; content: Block[]; answer: boolean };
export type Pair = { left: Block[]; right: Block[]; printed?: Block[] };

/** One alternative of a question: the main one, or the one after "OR". */
export type QuestionBody = {
  content: Block[];
  options?: Option[];
  correct?: number[];
  statements?: Statement[];
  attempt?: number;
  pairs?: Pair[];
  points?: ValuePoint[];
};
export type QuestionType = 'mcq' | 'truefalse' | 'match' | 'written';
export type Question = QuestionBody & {
  id: string;
  number: string;
  section: string;
  type: QuestionType;
  marks: number;
  shared?: string;
  src: Src[];
  keySrc: Src[];
  flags?: string[];
  best?: number;
  or?: QuestionBody;
};

export type PaperDocument = {
  label: string;
  pages: number;
  /** true when there is no page image (DOCX): the viewer redraws the document from the structure */
  sim?: boolean;
  /** how the text was obtained */
  method?: 'pdf-text' | 'ocr' | 'docx';
};
export type Section = {
  id: string;
  title: string;
  instruction: string;
  printedTotal: number | null;
  /** sections that share this tag are alternatives: the student answers one of them and only that one counts */
  choice?: string;
};
export type Shared = { id: string; label: string; content: Block[] };
export type Paper = {
  version: number;
  title: string;
  code: string;
  totalMarks: number | null;
  language: string;
  tf?: [string, string];
  documents: { qp: PaperDocument; key: PaperDocument };
  sections: Section[];
  shared: Shared[];
  questions: Question[];
  /** things extraction could not place; shown to the teacher, never dropped silently */
  warnings?: string[];
};

/**
 * One value point of a written answer: true = given in full, false = not given, null = waiting for the teacher,
 * a number = the marks the judge gave for it (part of a point such as "any three of ...").
 */
export type Tick = boolean | number | null;
export type Answer = {
  alt: 0 | 1;
  page: number;
  blocks: Block[];
  ticks: Tick[];
  /** per value point: the student's words the judge found for it, as evidence; null = nothing found */
  evidence?: (string | null)[];
  /** mark of an objective answer; null = the machine could not decide, the teacher marks it */
  auto?: number | null;
  final: number | null;
  approved: boolean;
  note?: string;
  /** mcq: position of the option the student chose */
  chosen?: number | null;
  /** truefalse: positions of the statements the student answered */
  picks?: number[];
};
export type Unassigned = { page: number; hint: string; blocks: Block[] };
export type Sheet = {
  version: number;
  pages: number;
  /** which reader produced the text: 'paddleocr-vl', or 'none' (nothing read, cut-outs only) */
  reader: string;
  answers: Record<string, Answer>;
  unassigned: Unassigned[];
};

export type ExamStatus = 'none' | 'processing' | 'review' | 'confirmed';
/** 'split': cleaned to digital pages and cut into one picture per answer; nothing has been read or marked yet */
export type SheetStatus = 'reading' | 'split' | 'check' | 'evaluated' | 'approved' | 'failed';
