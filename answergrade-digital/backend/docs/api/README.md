# API

Base URL: `http://localhost:3020/api/v1`. Swagger UI: `http://localhost:3020/docs`.
Every route except `POST /auth/login` and `GET /health` needs `Authorization: Bearer <accessToken>`.
A teacher sees only their own exams; an admin sees all. What belongs to another teacher answers 404, as if it
did not exist. Errors are `{ "statusCode", "message" }`; `message` is a sentence that can be shown to the user
(a list of sentences when several fields of a body are wrong).

The shapes `Paper`, `Question`, `Block`, `Sheet`, `Answer` are the fixed structure:
[src/common/structure/types.ts](../../src/common/structure/types.ts), explained in [STRUCTURE.md](../STRUCTURE.md).

## Sign-in and lookups

| Route | Body | Returns |
| --- | --- | --- |
| `POST /auth/login` | `{ email, password }` | `{ accessToken, user: { id, email, role } }` (401 when the email or password is wrong, 429 after repeated wrong passwords) |
| `GET /auth/me` | | `{ id, email, role, name }` |
| `POST /auth/password` | `{ currentPassword, newPassword }` (new password: 10 to 200 characters, different from the current one) | `{ changed: true }` (400 when the current password is wrong) |
| `GET /health` (no sign-in) | | `{ status: "ok", database: "ok", worker: "ok", jobsWaiting: 0 }`; 503 with the same shape and `status: "degraded"` when the database or the Python worker is missing |
| `GET /academics/units` | | flat list of academic units `{ id, kind, code, name, active, parentId, ... }` |
| `POST /academics/units` (teacher or admin) | `{ kind, name, parentId?, code?, academicYearId?, semesterNumber? }` | the created unit (see Academic structure) |
| `GET /subjects` | | `[{ id, name, code }]`: the whole catalogue for an admin; for a teacher the subjects of their own exams, the ones assigned to them and the ones connected to a class |
| `POST /subjects` (admin) | `{ name, code? }` | the created subject |
| `GET /management/teachers` (admin) | | `[{ id, name, email }]` |
| `POST /management/teachers` (admin) | `{ name, email, password }` (password: 8 to 200 characters) | `{ user: { id, email, role } }` (409 `Email already registered`) |
| `GET /extraction/models` | | `[{ id, installed, purpose }]` |

A wrong email or a wrong password of any length gets the same answer from `POST /auth/login`:
401 `Invalid email or password`. After 8 wrong tries for one email, sign-in for it pauses for 15 minutes:
`POST /auth/login` for that email answers 429 until then.

### Academic structure

The chain is University -> Campus or College -> Department -> Programme -> Class -> Section.
`kind` is one of `UNIVERSITY`, `CAMPUS`, `COLLEGE`, `DEPARTMENT`, `PROGRAMME`, `CLASS`, `SECTION`.

- A `UNIVERSITY` is always a root (no `parentId`). A `CAMPUS` or `COLLEGE` is a root or the child of a `UNIVERSITY`.
  A `DEPARTMENT` sits under a campus or college, a `PROGRAMME` under a department, a `CLASS` under a programme,
  a `SECTION` under a class. A parent of the wrong kind, a missing one or an inactive one is refused with 400
  (`Select a parent academic unit.`, `A university has no parent.`, `Invalid or inactive parent for this academic level.`).
- `GET /academics/units` returns the flat list to every signed-in user; the tree is built from `parentId`.
- `POST /academics/units` may be called by a teacher as well as an admin. It answers 201 with the created unit
  (`id, kind, code, name, active, parentId, academicYearId, semesterNumber, createdAt`).
  - `name` is 1 to 160 characters after the spaces round it are cut off: a section called "A" and a class
    called "9" are ordinary names. For a root unit the `parentId` key is simply left out.
  - `code` is optional. When it is left out the server builds a unique one from the name: capital letters and
    digits, at most 30 characters, with a number at the end when that code is taken.
  - For a `CLASS`, `academicYearId` and `semesterNumber` are optional. The server uses the active academic year
    that contains today, else the newest active one; when there is none it creates one for the current school
    year (June to May, named like "2026-27"). The semester is 1.
  - Two units of the same kind with the same name (capitals and extra spaces ignored) under the same parent
    are refused with 409 and the message `<Kind> "<name>" already exists here.` A code typed by hand that is
    taken answers 409 `This academic code or year already exists.`
- Admin only (a teacher gets 403): `PATCH /academics/units/:id` (`{ name?, active? }`), `POST /academics/years`
  (`{ name, startsOn, endsOn }`, dates as `YYYY-MM-DD`), `POST /academics/units/:id/subjects` (`{ subjectId }`)
  and every change under `/management`. A rename follows the same rule as adding: a name that another unit
  of the kind has in that place answers 409.
- `GET /academics/units` and `GET /academics/years` are open to every signed-in user.
- `POST /exams`: `sectionIds` are `SECTION` ids of one class, or one `CLASS` id.

### Admin changes (`/management`)

| Route | Body | Notes |
| --- | --- | --- |
| `PATCH /management/teachers/:id` | `{ name?, email? }` | |
| `DELETE /management/teachers/:id` | | 409 while the teacher has exams |
| `PATCH /management/subjects/:id` | `{ name?, code? }` | |
| `DELETE /management/subjects/:id` | | 409 while an exam or a class uses the subject |
| `PATCH /management/academic-units/:id` | `{ name }` | 409 when the name is taken in that place |
| `DELETE /management/academic-units/:id` | | 409 while it has child units or connected subjects |
| `PATCH /management/academic-years/:id` | `{ name?, startsOn?, endsOn? }` | |
| `DELETE /management/academic-years/:id` | | 409 while a class uses the year |
| `DELETE /management/classes/:id/subjects/:subjectId` | | disconnects a subject from a class |

## Exams (one card on the home screen)

`ExamCard`:

```json
{ "id": "…", "name": "General Science", "code": "SCI-10", "exam": "Half-yearly 2026", "total": 30,
  "status": "none | processing | review | confirmed",
  "path": ["Demo University", "Science", "Secondary", "Class 10", "Section A"],
  "stats": { "students": 4, "evaluated": 2, "check": 1, "approved": 1 } }
```

`ExamDetail` is the card plus:

```json
{ "paper": null, "checked": { "q1": true }, "published": false,
  "job": { "progress": 40, "stage": "Reading the question paper", "error": null } }
```

`paper` is a `Paper` once extraction has finished, otherwise `null`. `job` is only meaningful while
`status` is `processing`, or holds the `error` of the last failed run (status is then what it was before
that upload: `none`, or `review` / `confirmed` when an earlier paper is kept).

| Route | Body | Returns |
| --- | --- | --- |
| `GET /exams` | | `ExamCard[]` |
| `POST /exams` | `{ sectionIds: string[], subjectName, subjectCode?, examName?, totalMarks, teacherId? }` | `ExamDetail` |
| `GET /exams/:id` | | `ExamDetail` |
| `DELETE /exams/:id` | | `{ deleted: true }` (409 when it has student sheets) |

`sectionIds` are academic units of kind `SECTION` (or one `CLASS` when it has no sections), all under the same class.
`teacherId` is used only when an admin creates the exam for a teacher.

The card shows the subject name and code that were sent. A subject code belongs to one subject of the
catalogue: the same code with the same name (capitals ignored) is that subject again, also for another
teacher. The same code under another name answers 409
`The subject code SCI-10 is already used for "General Science". Use that name, or give this subject another code.`

## Papers

| Route | Body | Returns |
| --- | --- | --- |
| `POST /exams/:id/papers` | multipart: `questionPaper`, `answerKey` (PDF, DOCX, PNG or JPEG, 20 MB each) | `ExamDetail` with `status: "processing"` |
| `GET /exams/:id/pages/:doc/:page` | `doc` is `qp` or `key`, `page` starts at 1 | `image/png` of that page; the browser may keep it for an hour, for the sign-in that fetched it only (`Vary: Authorization`) |
| `PUT /exams/:id/paper` | `{ paper: Paper, checked: Record<string, boolean> }` | `{ saved: true, issues: string[] }` |
| `POST /exams/:id/paper/confirm` | | `ExamDetail` with `status: "confirmed"` (409 while a written question has nothing to tick, see below) |
| `POST /exams/:id/paper/reset` | | `ExamDetail` with `status: "none"` (409 when it has student sheets) |

After `POST …/papers`, poll `GET /exams/:id` every 1.5 s until `status` is no longer `processing`.
`PUT …/paper` is allowed in `review` and `confirmed`. `issues` lists marks that do not add up; they do not block saving.
A paper whose sections, questions, options, statements, pairs, value points or blocks have the wrong shape is refused with 400.
Section and question ids hold only letters, digits, `_` and `-` (`A-2`, `q1-A-2`). A name every JavaScript object
already has, such as `constructor` or `__proto__`, is refused as an id.

`POST …/paper/confirm` answers 409 when a written question worth marks has an alternative (the main question or
its OR) with no value point worth marks. The message names the questions, for example
`Add value points worth marks to questions 26, 27 (OR) before confirming: there is nothing to tick for them.`
Saving such a paper with `PUT …/paper` is still allowed.

`POST …/papers` answers 409 while the papers are already being read; of two uploads sent at the same moment one gets 409.
If the job fails, or the server restarts while it runs, the exam goes back to the status it had before the upload
and `job.error` says why.

**Saving a confirmed paper that already has marked sheets.** When the save changes what marks depend on
(the type, the marks or `best` of a question, its options, correct answers, statements, pairs or value points,
on the main question or its OR, or the paper's `tf` words), then in the same transaction:

- answers to the changed questions are marked again by the machine, their typed `final` is cleared and they are
  no longer `approved`; a tick stays only on a value point that did not change. Other answers are not touched.
- writing filed under a question that was removed is moved to `sheet.unassigned`
  (hint "The question this was filed under was changed. Place it again.") and that sheet goes back to `check`.
- each sheet's status is worked out again, and `published` becomes `false` if any student is no longer `approved`.

Changing only wording or a source rectangle changes no sheet.

Because such a save can change marks, statuses and `published` behind the screen, the web app reads these again
after every `PUT …/paper` on a confirmed exam: `GET /exams/:id` (it keeps the paper it is editing),
`GET /exams/:id/students`, the sheet that is open (`GET /sheets/:id`) and `GET /exams/:id/results`.
Any other client that shows marks must do the same.

## Students and their sheets

`StudentRow`:

```json
{ "id": "sheetId", "name": "Ananya Gupta", "roll": "01",
  "status": "reading | check | evaluated | approved | failed",
  "progress": 60, "stage": "Reading handwriting · page 2 of 3", "error": null,
  "pages": 3, "score": 21.5, "waiting": 4, "total": 30 }
```

`score`, `waiting` and `total` are numbers once the sheet is `evaluated` or `approved`, otherwise `null`.

`SheetDetail`: `{ id, examId, name, roll, status, sheet: Sheet | null }`.
`sheet` is `null` while the sheet is `reading` and when it `failed`: nothing was read yet.
It is a `Sheet` in `check`, `evaluated` and `approved`.

| Route | Body | Returns |
| --- | --- | --- |
| `GET /exams/:id/students` | | `StudentRow[]` ordered by roll |
| `POST /exams/:id/students` | multipart: `studentName`, `rollNumber`, `files` (one PDF, or up to 30 page images in order) | `StudentRow` with `status: "reading"` |
| `GET /sheets/:id` | | `SheetDetail` |
| `GET /sheets/:id/pages/:page` | | `image/png` of that scanned page |
| `POST /sheets/:id/retry` | multipart, optional `files` to replace the scan | `StudentRow` |
| `DELETE /sheets/:id` | | `{ deleted: true }` |
| `POST /sheets/:id/assign` | `{ index, questionId }` (`questionId: null` = not an answer, ignore) | `SheetDetail` |
| `POST /sheets/:id/move` | `{ questionId, blockIndex?, index?, toQuestionId }` (see below) | `SheetDetail` |
| `POST /sheets/:id/misread` | `{ questionId, blockIndex }` | `SheetDetail` |
| `POST /sheets/:id/confirm` | | `SheetDetail` with `status: "evaluated"` |
| `PUT /sheets/:id/answers/:questionId` | any of `{ tick: { index, value }, final, approved, alt }` | `SheetDetail` |
| `POST /sheets/:id/approve-ready` | | `{ approved, left, detail: SheetDetail }` |

While any row is `reading`, poll `GET /exams/:id/students` every 2 s.
The text read from a sheet is never changed through the API; the teacher can only reject a reading (`misread`),
move a line to the question it belongs to (`move`), tick value points, type final marks and approve.

`POST /sheets/:id/move` moves **one block** and is allowed only while the sheet is in `check` (409 otherwise).
The block's text and `src` are never changed.

- From an answer: `questionId` is the question it is filed under and `blockIndex` its position in that answer's `blocks`.
- From the unmatched writing: `questionId: null` and `index` is the position in `sheet.unassigned`; the first block of that entry is moved.
- To an answer: `toQuestionId` is the question. The block is placed in page order among the blocks already there.
- To the unmatched writing: `toQuestionId: null`. It appears in `sheet.unassigned` with the hint "Moved here by the teacher."

An answer left with no blocks is removed (the question counts as not attempted). 400 when the block does not exist,
the question is not in the paper, or source and target are the same.

`PUT /sheets/:id/answers/:questionId` is allowed in `evaluated` and `approved`:

- `tick: { index, value }` gives or refuses one value point of a written answer.
- `final` is the marks typed by the teacher (never more than the question is worth); `null` clears them.
- `approved` accepts the marks. 409 while something still waits: an unticked value point, an objective answer
  the machine could not decide, or an attempted written answer whose question has no value points
  (type `final` first).
- `alt` says which alternative the student answered: `0` the main question, `1` the OR question (400 when the
  question has no OR). Switching marks the answer again against the other alternative's key and clears `final` and `approved`.

`POST /sheets/:id/retry` is allowed for a `failed` or `check` sheet. 409 while the sheet is being read (of two
retries sent at the same moment one gets 409) and once it is marked. A sheet that was marked and came back to
`check` (see below) still counts as marked while it carries a tick, typed marks or an approval: reading it again
would throw them away, so it has to be deleted and added again. A sheet is placed under the questions of the
paper as it is when the reading job runs. After a server restart, sheets that were `reading` are queued again by
themselves; only a sheet whose scan file is gone becomes `failed`.

A sheet can come back from `evaluated` or `approved` to `check` when a question it answers is removed from the
paper (see Papers). Confirming it again keeps approved answers, typed marks and given ticks.

Every route that changes a sheet (`assign`, `move`, `misread`, `confirm`, `answers`, `approve-ready`) writes only
if neither the paper nor the sheet was changed since the route read them. When a corrected paper is saved at that
very moment, the action is done again on the re-marked sheet; if it is overtaken a second time the answer is
409 `The paper or this sheet was changed at the same moment. Load the sheet again.` The web app fetches the
sheet again after any refused action.

Adding a student to an exam whose results are published withdraws the publication (`published` becomes
`false`) until that student is approved too.

## Results

| Route | Returns |
| --- | --- |
| `GET /exams/:id/results` | see below |
| `POST /exams/:id/publish` | `ExamDetail` with `published: true` (409 until every student is approved) |

```json
{ "total": 30, "published": false, "pending": 2, "students": 5,
  "sections": [{ "id": "A", "printedTotal": 4 }],
  "questions": [{ "id": "q1", "number": "1" }],
  "rows": [{ "sheetId": "…", "roll": "01", "name": "Ananya Gupta", "status": "approved",
             "sections": [4, 9, 6.5, 2], "marks": [1, 1, 1, 0], "total": 21.5, "percent": 72 }],
  "averages": { "sections": [3.5, 8, 6, 2], "total": 19.5 } }
```
