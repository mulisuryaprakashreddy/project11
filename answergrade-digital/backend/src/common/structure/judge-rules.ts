// The parts of marking by meaning that are not the model: what is asked of it, and how its answer becomes marks.
// The model only says, idea by idea, whether the student wrote it and with which words. It never adds up marks,
// and a "given" counts only when the words it quotes are really in the student's answer.

/** "Any three: technology; education; ..." */
const ANY_RE = /^\s*(?:write\s+|name\s+|give\s+)?any\s+(one|two|three|four|five|six|\d{1,2})\b\s*(?:of\s+(?:the\s+)?following\s*)?[:\-–]?\s*([\s\S]+)$/i;
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

export type Ideas = { items: string[]; /** how many of the items earn the point's marks; 1 for an ordinary point */ need: number };

/**
 * What the student must have written for one value point. An ordinary point is one idea. "Any three: a; b; c; d"
 * is four ideas of which three earn the marks, so a student who gives two of them gets two thirds.
 */
export function ideasOf(point: string): Ideas {
  const m = point.match(ANY_RE);
  if (!m) return { items: [point.trim()], need: 1 };
  const need = WORDS[m[1].toLowerCase()] ?? Number(m[1]);
  // listed with ";" or "/", or with "," when no ";" is used
  const sep = m[2].includes(';') ? /\s*;\s*/ : /\s*[,/]\s*|\s+\/\s+/;
  const items = m[2].split(sep).map((s) => s.replace(/\.$/, '').trim()).filter(Boolean);
  return items.length > need ? { items, need } : { items: [point.trim()], need: 1 };
}

const words = (s: string) =>
  s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);

/**
 * True when the words the model quotes are in the student's answer. The text was read from handwriting, so the
 * model may tidy a word or two: most of the quoted words must be there, not all.
 */
export function quoted(quote: string, answer: string): boolean {
  const q = words(quote);
  if (!q.length) return false;
  const have = new Set(words(answer));
  return q.filter((w) => have.has(w)).length / q.length >= 0.7;
}

export type Verdict = 'given' | 'partly' | 'missing';
export type IdeaResult = { quote: string; verdict: Verdict };

/** The marks of one value point from the verdicts on its ideas, in steps of half a mark. */
export function pointMarks(ideas: Ideas, results: IdeaResult[], marks: number, answer: string): { marks: number; evidence: string | null } {
  const found: string[] = [];
  let score = 0;
  ideas.items.forEach((_, i) => {
    const r = results[i];
    if (!r || r.verdict === 'missing' || !quoted(r.quote, answer)) return;
    score += r.verdict === 'given' ? 1 : 0.5;
    found.push(r.quote.trim());
  });
  const raw = (Math.min(ideas.need, score) / ideas.need) * marks;
  return { marks: Math.min(marks, Math.round(raw * 2) / 2), evidence: found.length ? found.join(' · ') : null };
}

export const JUDGE_SYSTEM =
  "You are a fair school examiner. You check whether a student's answer contains each idea from the answer key. " +
  'Judge by meaning, not by exact words: other wording, synonyms, simple language and another language count. ' +
  "The student's text was read from handwriting by a machine, so ignore spelling mistakes and odd characters. " +
  'An idea is "given" only if the student actually states it; "partly" if only half of it is there; "missing" otherwise. ' +
  "Do not reward ideas that are not in the student's text. For each idea, first copy the exact words from the " +
  "student's answer that state it (empty if missing), then give the verdict.";

/** The request for one question: every idea of every value point, numbered in one list. */
export function judgePrompt(question: string, ideas: string[], answer: string) {
  const list = ideas.map((x, i) => `${i + 1}. ${x}`).join('\n');
  return `Question: ${question}\n\nIdeas from the answer key:\n${list}\n\nStudent's answer:\n"""\n${answer}\n"""`;
}

/** The shape the model must answer in: one entry per idea, in order. */
export const judgeSchema = (n: number) => ({
  type: 'object',
  properties: {
    ideas: {
      type: 'array', minItems: n, maxItems: n,
      items: {
        type: 'object',
        properties: { idea: { type: 'integer' }, quote: { type: 'string' }, verdict: { enum: ['given', 'partly', 'missing'] } },
        required: ['idea', 'quote', 'verdict'],
      },
    },
  },
  required: ['ideas'],
});
