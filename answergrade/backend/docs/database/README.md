# Database

PostgreSQL, through Prisma. The schema is [prisma/schema.prisma](../../prisma/schema.prisma); the SQL that
builds it is in `prisma/migrations` and is applied with `pnpm exec prisma migrate deploy`.

The files that belong to the rows (the uploaded papers and scans, and one PNG per page) are not in the
database. They are in the uploads folder (`UPLOAD_DIR`, default `./uploads`). A backup needs both.

## The tables that matter

| Table | One row is | Notes |
| --- | --- | --- |
| `User` | an account | `email` (unique, lower case), `passwordHash` (scrypt with its own salt), `role` (`ADMIN` or `TEACHER`) |
| `Admin`, `Teacher` | the person behind an account | `name`; deleted together with the `User` |
| `AcademicUnit` | a university, campus, college, department, programme, class or section | `kind`, `code` (unique), `name`, `active`, `parentId` (the unit above); a class also has `academicYearId` and `semesterNumber` |
| `AcademicYear` | a school year | `name` (unique), `startsOn`, `endsOn`, `active` |
| `AcademicSubject` | a subject connected to a class | `academicUnitId` + `subjectId` |
| `Subject` | an entry of the subject catalogue | `name`, `code` (unique when set). Created by an admin, or when a teacher creates an exam for a subject that is not there yet |
| `Exam` | one card on the teacher's home screen: a subject for some sections, with its question paper | see below |
| `Student` | the student of one answer sheet | `name`, `rollNumber`; made with the sheet and deleted with it |
| `AnswerSheet` | one student's scanned sheet in one exam | see below |

### `Exam`

| Column | Holds |
| --- | --- |
| `teacherId`, `subjectId` | whose it is, and the catalogue subject (the card shows the subject's name and code) |
| `title`, `examName`, `totalMarks` | what the teacher typed |
| `status` | `DRAFT` (no papers) -> `PROCESSING` (papers are being read) -> `PAPERS_REVIEW` (the teacher checks them) -> `READY` (paper confirmed). The API calls these `none`, `processing`, `review`, `confirmed` |
| `path` (JSON) | the names from the university down to the sections, as they were when the exam was created: `["Demo University", "Demo College", "Science", "Senior Secondary", "Class 10", "Section A"]` |
| `sectionIds` (JSON) | the ids of the `AcademicUnit` rows the exam is for: sections of one class, or one class |
| **`paper` (JSON)** | **the question paper and answer key in the fixed structure**: the `Paper` object of [docs/STRUCTURE.md](../STRUCTURE.md) (sections, shared passages, questions with their options, statements, pairs or value points, warnings) |
| `checked` (JSON) | question id -> `true` once the teacher ticked "Looks right" |
| `published` | results are published; goes back to `false` when a student is added or loses an approval |
| `filesKey` | the folder under `uploads/exams` with the original files (`qp.pdf`, `key.pdf`), what the worker read from them (`ingest.json`) and the page images (`qp/page-1.png`, `key/page-1.png`, ...) |
| `prevStatus`, `pendingFilesKey` | only while `PROCESSING`: the status to go back to if the job does not finish, and the folder of the files being read |
| `jobProgress`, `jobStage`, `jobError` | the progress bar of the reading job, and why the last one failed |

### `AnswerSheet`

| Column | Holds |
| --- | --- |
| `examId`, `studentId` | the exam and the student |
| `status` | `READING` -> `CHECK` (the teacher checks what was read) -> `EVALUATED` (marked, waiting for approval) -> `APPROVED`, or `FAILED` |
| **`sheet` (JSON)** | **the student's answers in the fixed structure**: the `Sheet` object of [docs/STRUCTURE.md](../STRUCTURE.md). `answers` is question id -> the lines and drawings filed under it, with what marking added (`ticks`, `auto`, `final`, `approved`, `alt`); `unassigned` is the writing that is under no question. `null` while the sheet is being read or failed |
| `fileUrl` | the folder under `uploads/sheets` with the scan (`scan-01.pdf`, or `scan-01.png`, `scan-02.png`, ...), what the worker read from it (`reading.json`) and the page images (`page-1.png`, ...) |
| `pages` | number of scanned pages |
| `progress`, `stage`, `error` | the progress bar of the reading job, and why it failed |

Marks are not stored as numbers of their own. A score is worked out from `Exam.paper` and `AnswerSheet.sheet`
every time it is shown (`src/common/structure/marks.ts`), so the total can never disagree with the ticks.

## The two JSON columns

Everything the screens show about a paper or a sheet is in `Exam.paper` and `AnswerSheet.sheet`. Their shape
is fixed: [docs/STRUCTURE.md](../STRUCTURE.md) describes it, `src/common/structure/types.ts` is the code
definition, and both carry `"version": 2`. The API checks the shape of a paper before it is saved
(`src/modules/exams/paper-check.ts`).

They are written in one transaction with the status. When a corrected paper changes what marks depend on,
the sheets of the exam are marked again in the same transaction as the paper is saved. A route that changes a
sheet locks the exam row for reading first (`SELECT 1 FROM "Exam" ... FOR SHARE`), so a paper save and a tick
cannot overwrite each other. That query names the table by hand: if the `Exam` model is ever given another
table name (`@@map`), change it in `SheetsService.change()` too.

Useful queries:

```sql
-- how many questions a paper has, and its declared total
SELECT title, jsonb_array_length(paper->'questions') AS questions, paper->>'totalMarks' AS total FROM "Exam";
-- the answers of one sheet, by question id
SELECT key AS question, value->'final' AS typed, value->'approved' AS approved
FROM "AnswerSheet", jsonb_each(sheet->'answers') WHERE id = '...';
```

Change the JSON by hand only with the server stopped, and keep it valid: the screens trust it.

## Older tables

`SchoolClass`, `TeacherSubject`, `QuestionPaper`, `Question`, `AnswerKey`, `StudentAnswer` and `AuditLog` come
from the first design, where every question and every answer was a row. Nothing the web app does writes to
them now (questions and answers live in the two JSON columns). They are kept so that the migrations stay
valid and old data is not lost; some delete rules still look at them (a teacher with subject assignments
cannot be deleted).

## What deleting removes

- Deleting a sheet deletes its `AnswerSheet` row, its `Student` row and its folder under `uploads/sheets`.
- Deleting an exam is refused while it has sheets; then it deletes the row and its folder under `uploads/exams`.
- Deleting a teacher is refused while the teacher has exams; it deletes the `User` and `Teacher` rows.
- A subject is refused while an exam or a class uses it; an academic unit while it has children or connected
  subjects; an academic year while a class uses it.

## Migrations

| Folder | What it added |
| --- | --- |
| `20261030121944_init` | accounts, subjects, exams and the older question and answer tables |
| `20261102051407_academic_structure` | `AcademicUnit`, `AcademicYear`, `AcademicSubject` |
| `20261110060000_fixed_structure` | the JSON columns and the job columns on `Exam` and `AnswerSheet` |
| `20261110120000_paper_job_recovery` | `prevStatus`, `pendingFilesKey` |
| `20261110130000_university_level` | the kind `UNIVERSITY` |

Never edit a migration that was applied. Change `schema.prisma`, run `pnpm exec prisma migrate dev --name what_changed`
on a development database, and commit the new folder.
