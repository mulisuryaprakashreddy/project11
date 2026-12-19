# Academic structure

Where a subject is taught: University -> Campus or College -> Department -> Programme -> Class -> Section.
The teachers build it themselves, by typing names, in step 1 of "Create subject" or on the Academic structure
page. An admin can do everything a teacher can, and is the only one who renames, deactivates or deletes.

The code is in `src/modules/academics`; the rules that need no database are in `academics.rules.ts`.

## The rules

| Kind | May stand under |
| --- | --- |
| `UNIVERSITY` | nothing: always at the top |
| `CAMPUS`, `COLLEGE` | a university, or nothing (structures made before universities were added) |
| `DEPARTMENT` | a campus or a college |
| `PROGRAMME` | a department |
| `CLASS` | a programme |
| `SECTION` | a class |

- **Name.** 1 to 160 characters after the spaces round it are cut off. "A" and "9" are names.
- **No twins.** Two units of one kind with the same name under the same parent are refused (409
  `Section "A" already exists here.`). Capitals and the amount of space do not count. The rule holds when a
  unit is added and when an admin renames one. The same name under another parent is fine.
- **Code.** Every unit has a code that is unique in the whole structure. When none is sent the server builds
  it from the name: capital letters and digits, at most 30 characters ("Class 10" -> `CLASS10`). A name of one
  letter or digit gets the kind in front (`SECTIONA`, `CLASS9`); a name in another script gets the kind alone
  (`SECTION`). A code that is taken gets a number at the end (`SECTIONA2`). An admin may type a code.
- **Class.** A class belongs to an academic year and has a semester number (1 to 30). Left out, the year is the
  active one that contains today, else the newest active one; when there is no year at all the server makes
  one for the current school year (June to May, named like "2026-27"). The semester is 1.
- **One at a time.** Adding takes a database lock (`pg_advisory_xact_lock`), so two requests sent together
  cannot both pass the name check or pick the same code.
- **Deactivate, delete.** A unit with active children cannot be deactivated; a unit with children or
  connected subjects cannot be deleted. An exam keeps the names of its path as they were when it was created
  (`Exam.path`), so later renames do not rewrite old exams.

## Who may do what

| | Teacher | Admin |
| --- | --- | --- |
| Read units and years (`GET /academics/units`, `GET /academics/years`) | yes | yes |
| Add a unit (`POST /academics/units`) | yes | yes |
| Rename, deactivate (`PATCH /academics/units/:id`, `PATCH /management/academic-units/:id`) | no (403) | yes |
| Delete (`DELETE /management/academic-units/:id`) | no (403) | yes |
| Academic years (`POST /academics/years`, `/management/academic-years/:id`) | no (403) | yes |
| Connect a subject to a class (`POST /academics/units/:id/subjects`) | no (403) | yes |

The sign-in token is checked and the role is read from the database on every request. The permission to add
is marked on the one route (`@TeacherMay()` in `academics.controller.ts`); a new route in this module is
admin-only until it is marked.

## Tables

`AcademicUnit` (one row per unit, `parentId` points to the unit above), `AcademicYear`, and `AcademicSubject`
(a subject connected to a class). See [docs/database/README.md](../database/README.md).

## Tests

`src/modules/academics/academics.rules.spec.ts` (codes, years, parents) and `test/academics.e2e-spec.ts`
(a teacher builds the whole chain by names, the refusals, the admin-only routes, one-character names,
renaming to a taken name).
