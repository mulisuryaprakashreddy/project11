# Answer Evaluator: frontend

Teachers upload a question paper and its answer key, then the handwritten answer sheets of their
students, and mark them on screen. This is the web app. It talks to the backend API
(`student_avaluator_backend`, contract in its `docs/api/README.md`).

Next.js 16 (App Router), React 19, TypeScript. Every screen is a client component that calls the API
with the helper in `src/lib/api.ts`. There is no state library and no CSS framework: the whole look
is in `src/app/globals.css`. The only extra package is `katex`, which draws formulas.

## Run it

```bash
pnpm install
cp .env.example .env.local   # only if the API is not at http://localhost:3020/api/v1
pnpm dev                     # http://localhost:3000
```

The backend must be running for anything past the sign-in screen.

```bash
pnpm build   # production build, also type-checks
pnpm start   # serves that build on http://localhost:3000
pnpm lint
pnpm test    # the rules in src/lib (marks, account, moving a line, academic structure, wording), run by Node itself
```

`NEXT_PUBLIC_API_URL` is built into the app: after changing it, build again. Installing both parts on a
server, behind one address, is described in the backend's `docs/deployment/README.md`.

The tests are the `*.test.mjs` files next to the code in `src/lib`. They use Node's built-in test
runner (Node 23.6 or newer, which reads TypeScript directly), so no test package is installed.
Only files without imports that Node cannot follow (`@/…`, React) can be tested this way.

## Screens

| Route | Screen |
| --- | --- |
| `/login` | Sign in (teacher or admin). The session is kept in `sessionStorage`. An error shows the server's own message; "too many tries" (status 429) is shown as an amber notice to wait, not as a mistake. |
| `/` | My subjects: one card per exam, with its paper status and student counts. A teacher with no subject and no academic structure is told to set up where they teach first. |
| `/new` | Create subject in three steps: where (university → campus or college → department → programme → class → sections), details, confirm. Anything missing in "where" is added on the spot. An admin also picks the teacher. |
| `/s/[id]/papers` | Upload the two papers, watch them being read, then check them: the page viewer on the left, the number board and the question editor on the right. |
| `/s/[id]/students` | Students and their answer sheets; add a student, retry a failed sheet. |
| `/s/[id]/check/[sheetId]` | Check what was read from one sheet, move a line that was filed under the wrong question, assign unmatched writing, confirm. |
| `/s/[id]/eval/[sheetId]` | The marking table for one student. `/s/[id]/eval` opens the first evaluated student. |
| `/s/[id]/results` | Results table, CSV export (built in the browser), publish. |
| `/academics`, `/academics/[id]` | Academic structure, for teachers and admins: the whole tree, and "+ Add" under every unit. Rename, deactivate and delete are shown to an admin only. |
| `/academics/years`, `/academics/[id]/subjects` | Academic years and the subjects connected to a class. Only an admin can change them. |
| `/subjects`, `/teachers` | Admin: subject catalogue and teacher accounts. |

Students, Evaluation and Results stay locked until the paper is confirmed.
Without a session every route goes to `/login`; a 401 from the API clears the session.

## Where things are

```
src/app/                    routes only; each page file renders one component
src/components/
  app-shell.tsx             sign-in gate and the signed-in user
  fresh.tsx                 makes a screen start afresh each time the teacher goes to it (see below)
  top-bar.tsx               the navy bar: brand, exam tabs or admin links, who is signed in, change password, sign out
  change-password.tsx       the change-password dialog
  exam-shell.tsx            loads one exam, shares it with the tabs, saves paper edits
  home.tsx, wizard.tsx      my subjects, create subject
  where-step.tsx            step 1 of create subject: the cascading selects and the "+ Add new…" forms
  paper/                    upload, page viewer, number board, question editor
  students-screen.tsx       students table and the add-student dialog
  sheet/                    check screen, marking table, handwriting cut-outs
  results-screen.tsx
  blocks.tsx, block-editor.tsx, crop.tsx, page-view.tsx   the four block types, read-only and editable
  academic-*.tsx            the academic structure pages
  directory.tsx, record-*.tsx, modal.tsx   the admin pages and their forms
src/hooks/                  use-resource, use-page-image, use-sheet, use-students
src/lib/
  structure.ts              the fixed structure; an exact copy of the backend's types.ts
  marks.ts                  the mark arithmetic; the backend runs the same rules
  account.ts                checks of the change-password form, how a sign-in error is shown
  sheet.ts                  the question list, the steps and the request body of the "Move…" control
  academics.ts              the kinds of the academic structure and the rules of the "where" step
  exam.ts                   what is read again after a confirmed paper was saved
  words.ts                  "1 mark" / "2 marks", and the sentence after "approve all ready"
  paper.ts, rich.ts, update.ts, csv.ts, page-image.ts, api.ts, types.ts
```

## Things worth knowing

- **Every screen starts afresh.** Next.js 16 with `cacheComponents` keeps the last three screens alive
  while they are hidden and shows them again as they were left: a form that was sent still says
  "Creating…", the wizard still holds the last subject, a dialog is still open. This app is written the
  other way round (a screen loads what it shows when it opens), so every page file wraps its screen in
  `<Fresh>`, which keys it on `useRouter().bfcacheId`: a new screen for every link, button or redirect
  that leads to it, the old one only for the browser's Back and Forward. A new page file needs the same
  wrapper. State that must outlive a tab change inside a subject lives in `exam-shell.tsx`, which is a
  layout and is keyed by the subject's id.
- **Signing in and signing out load the page anew** (`window.location`, not the router). Nothing the
  person before had on screen, the typed password included, stays in the browser's memory, and the
  page-image cache starts empty. A 401 ends only the sign-in the request was sent with, so a late
  answer cannot sign the next person out.

- **Page images need the sign-in token**, so an `<img>` cannot point at the API. `use-page-image`
  fetches each page once with the token and keeps it as an object URL.
- **A figure has no image file.** It is a rectangle (`src.box`) of a page image, drawn by `<Crop>`.
  The student's handwriting is shown the same way.
- **Paper edits are saved by themselves** about 0.8 s after the last change, before Confirm, and on
  leaving the exam. The number board shows "Saving…" and "Saved ✓".
- **Sheet actions** (move, assign, misread, tick, final marks, approve, confirm) each call the API and
  show what the server returns.
- **A line under the wrong question.** On the check screen every line of every answer ends with
  "Move…". It opens a short list: the other questions, and "Not matched to any question". Choosing in
  the list sends nothing (an arrow key already changes the choice); the "Move" button beside it
  calls `POST /sheets/:id/move` with `{ questionId, blockIndex, toQuestionId }` (`toQuestionId: null`
  = not matched). Cancel or Escape closes it. When two optional modules use the same question number,
  the list also names the section.
- **Unmatched writing** is shown like an answer: the handwriting and what was read from it. Clicking
  the box marks that writing on the scan.
- **A written question without value points** has nothing to tick, so an attempted answer waits for
  the whole question's marks until the teacher gives the final marks: type the number (0 included,
  also when the field already shows 0) and press Enter or leave the field. Enter alone gives the
  number shown. Leaving the field without typing gives nothing, so tabbing through the table does
  not mark answers. "Approve all ready" does not approve the answer before that.
- **Where a subject is taught** is chosen in step 1 of Create subject: University, Campus / College,
  Department, Programme, Class, then the sections. Every list ends with "+ Add new…", which turns
  the row into a name field (Enter adds). A level with nothing in it shows that field straight away.
  The request is `POST /academics/units` with `{ kind, name, parentId }` only: the server makes the
  code and gives a class the current academic year and semester 1. A refusal, such as a name that
  exists already, is shown on that row. A level with a single choice is chosen by itself, and the
  chain of the last subject is remembered in the browser (`localStorage`), so a teacher sets the
  structure up once. "No university" is offered when a campus or college stands at the top
  (structures made before universities were added).
- **Academic structure pages.** Teachers see the "Academic structure" link too and can add units
  there by name. "More options" (code, academic year, semester) is for admins, as are rename,
  deactivate, delete, academic years and connecting subjects.
- **Correcting a confirmed paper** makes the server mark every sheet again: answers can lose their
  approval, a sheet whose question was removed goes back to "check", and published results are
  withdrawn. After such a save the exam is read again (the paper on screen is kept) and the
  students list, the open sheet and the results are fetched again.
- **A question the student did not answer** counts as an empty answer with one waiting tick per
  value point, the same as on the server.
- **No answer scores more than its question is worth**, also when the paper was corrected after the
  marks were typed.
- **The name in the top bar** comes from `GET /auth/me`, asked once after sign-in and kept with the
  session. An account without a name shows its email.
- **Change password** is in the top bar beside Sign out. The form is checked in the browser first
  (all three fields, at least 10 characters, the two new passwords equal, different from the current
  one), then sent to `POST /auth/password`. A refusal from the server, such as a wrong current
  password, is shown in the dialog.
- **Colour has one meaning each:** blue is the question, green is the answer and anything settled,
  amber needs the teacher, cream is the student's paper.
