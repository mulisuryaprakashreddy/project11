// The academic structure: University → Campus or College → Department → Programme → Class → Section.
export type AcademicKind =
  | "UNIVERSITY"
  | "CAMPUS"
  | "COLLEGE"
  | "DEPARTMENT"
  | "PROGRAMME"
  | "CLASS"
  | "SECTION";
export type AcademicYear = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  active: boolean;
};
export type AcademicUnit = {
  id: string;
  kind: AcademicKind;
  code: string;
  name: string;
  parentId: string | null;
  academicYearId: string | null;
  semesterNumber: number | null;
  active: boolean;
  academicYear: AcademicYear | null;
  subjects: { subject: { id: string; name: string; code?: string } }[];
  _count: { children: number };
};
export const labels: Record<AcademicKind, string> = {
  UNIVERSITY: "University",
  CAMPUS: "Campus",
  COLLEGE: "College",
  DEPARTMENT: "Department",
  PROGRAMME: "Programme",
  CLASS: "Class",
  SECTION: "Section",
};
export const children: Record<AcademicKind, AcademicKind[]> = {
  UNIVERSITY: ["CAMPUS", "COLLEGE"],
  CAMPUS: ["DEPARTMENT"],
  COLLEGE: ["DEPARTMENT"],
  DEPARTMENT: ["PROGRAMME"],
  PROGRAMME: ["CLASS"],
  CLASS: ["SECTION"],
  SECTION: [],
};
/** What can stand at the top. A campus or college may stand alone: structures made before universities existed. */
export const ROOT_KINDS: AcademicKind[] = ["UNIVERSITY", "CAMPUS", "COLLEGE"];
/** "Campus / College" */
export const kindsLabel = (kinds: AcademicKind[]) =>
  kinds.map((k) => labels[k]).join(" / ");

/** The rows of step 1 of Create subject, top down. Sections come after them as checkboxes. */
export const LEVELS: { label: string; noun: string; kinds: AcademicKind[] }[] = [
  { label: "University", noun: "university", kinds: ["UNIVERSITY"] },
  {
    label: "Campus / College",
    noun: "campus or college",
    kinds: ["CAMPUS", "COLLEGE"],
  },
  { label: "Department", noun: "department", kinds: ["DEPARTMENT"] },
  { label: "Programme", noun: "programme", kinds: ["PROGRAMME"] },
  { label: "Class", noun: "class", kinds: ["CLASS"] },
];
/** The University choice that means "the campus or college stands alone". */
export const NO_UNIVERSITY = "none";

/** The fields of a unit that the Create subject wizard reads. */
export type UnitRef = Pick<
  AcademicUnit,
  "id" | "kind" | "name" | "parentId" | "active"
>;

/** The parent the units of a level hang under: null = the top, undefined = the level above is not chosen yet. */
export function parentOf(sel: string[], level: number): string | null | undefined {
  if (level === 0) return null;
  const above = sel[level - 1];
  if (!above) return undefined;
  return above === NO_UNIVERSITY ? null : above;
}

/** The units that can be chosen at a level, given what is chosen above it. */
export function levelOptions<T extends UnitRef>(
  units: T[],
  sel: string[],
  level: number,
): T[] {
  const parent = parentOf(sel, level);
  if (parent === undefined) return [];
  return units.filter(
    (u) =>
      u.active &&
      LEVELS[level].kinds.includes(u.kind) &&
      (u.parentId ?? null) === parent,
  );
}

/** True when a campus or college stands at the top, so "No university" must be offered. */
export const offersNoUniversity = (units: UnitRef[]) =>
  units.some(
    (u) =>
      u.active && !u.parentId && (u.kind === "CAMPUS" || u.kind === "COLLEGE"),
  );

export const sectionsOf = <T extends UnitRef>(units: T[], classId?: string) =>
  classId
    ? units.filter(
        (u) => u.active && u.kind === "SECTION" && u.parentId === classId,
      )
    : [];

/**
 * The selection to show: `wanted` as far down as it still exists, then every level that has only one choice.
 * A teacher who set up one chain therefore finds it chosen already for every later subject.
 */
export function fillSelection(units: UnitRef[], wanted: string[]): string[] {
  const sel: string[] = [];
  for (let i = 0; i < LEVELS.length; i++) {
    const ids = levelOptions(units, sel, i).map((u) => u.id);
    if (i === 0 && offersNoUniversity(units)) ids.push(NO_UNIVERSITY);
    const next = ids.includes(wanted[i])
      ? wanted[i]
      : ids.length === 1
        ? ids[0]
        : null;
    // below a level that changed, the old choices belong to another branch
    if (next !== wanted[i]) wanted = [];
    if (!next) break;
    sel.push(next);
  }
  return sel;
}

/** The body of POST /academics/units for a unit added by name; the server makes the code and picks the year. */
export function unitBody(
  kind: AcademicKind,
  name: string,
  parentId?: string | null,
) {
  return { kind, name: name.trim(), ...(parentId ? { parentId } : {}) };
}

/** The tree as loaded, plus units added a moment ago that the next read has not returned yet. */
export function withAdded<T extends { id: string }>(loaded: T[], added: T[]): T[] {
  const known = new Set(loaded.map((u) => u.id));
  return [...loaded, ...added.filter((u) => !known.has(u.id))];
}

/** A teacher with no subject and no structure starts by saying where they teach. */
export const needsSetup = (exams: number, units: Pick<UnitRef, "active">[]) =>
  exams === 0 && !units.some((u) => u.active);
