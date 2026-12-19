// The rules of the academic structure that need no database: who may sit under whom,
// how a code is built from a name, and which school year a date falls in.
import type { AcademicKind } from '@prisma/client';

/** The kinds a unit may sit under. `null` means it may stand at the top with no parent. */
export const PARENTS: Record<AcademicKind, (AcademicKind | null)[]> = {
  UNIVERSITY: [null],
  CAMPUS: [null, 'UNIVERSITY'],
  COLLEGE: [null, 'UNIVERSITY'],
  DEPARTMENT: ['CAMPUS', 'COLLEGE'],
  PROGRAMME: ['DEPARTMENT'],
  CLASS: ['PROGRAMME'],
  SECTION: ['CLASS'],
};

export const CODE_MAX = 30;

/** "SECTION" -> "Section", for messages. */
export const kindLabel = (kind: AcademicKind) =>
  kind[0] + kind.slice(1).toLowerCase();

/** Two names are the same when they differ only in capitals or in the amount of space. */
export const nameKey = (name: string) =>
  name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * A code built from the name: capital letters and digits only ("Class 10" -> "CLASS10").
 * Accents are dropped ("École" -> "ECOLE"). A name of one letter or digit gets the kind in front
 * (section "A" -> "SECTIONA", class "9" -> "CLASS9"). A name written in another script leaves nothing
 * usable, so the kind alone is used ("SECTION").
 */
export function codeFrom(name: string, kind: AcademicKind) {
  const code = name
    .normalize('NFKD')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_MAX);
  return code.length >= 2 ? code : kind + code;
}

/** The first code not in `taken`: the base itself, then the base with 2, 3, ... (cut so it still fits). */
export function freeCode(base: string, taken: ReadonlySet<string>) {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : String(n);
    const code = base.slice(0, CODE_MAX - suffix.length) + suffix;
    if (!taken.has(code)) return code;
  }
}

/** The calendar day of `now` as a date-only value (midnight UTC), the form the database keeps dates in. */
export const dayOf = (now: Date) =>
  new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));

/** The school year a day falls in: June to May, named like "2026-27". */
export function schoolYear(now: Date) {
  const start = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
  return {
    name: `${start}-${String((start + 1) % 100).padStart(2, '0')}`,
    startsOn: new Date(Date.UTC(start, 5, 1)),
    endsOn: new Date(Date.UTC(start + 1, 4, 31)),
  };
}

type Year = { startsOn: Date; endsOn: Date };
/** The year a new class goes into: the one that contains today, otherwise the newest. Undefined when there is none. */
export function pickYear<T extends Year>(years: T[], today: Date): T | undefined {
  const newestFirst = [...years].sort(
    (a, b) => b.startsOn.getTime() - a.startsOn.getTime(),
  );
  return (
    newestFirst.find((y) => y.startsOn <= today && today <= y.endsOn) ??
    newestFirst[0]
  );
}
