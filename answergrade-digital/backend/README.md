# AnswerGrade backend

NestJS API for the Student Answer Evaluator. A teacher uploads a question paper and its answer key, checks the
extracted questions, then uploads each student's handwritten sheet and marks it on screen.

Everything runs on one machine without a GPU and without sending any document to an outside service.

- NestJS 12, Prisma 6, PostgreSQL
- Python 3.12 workers for reading files (PyMuPDF; PP-OCRv6 text detector, PaddleOCR-VL-1.6, PP-DocLayoutV3)
- Marking written answers by meaning: Qwen3.5-4B in llama.cpp, on this computer
- Swagger UI at `/docs` and NestLens at `http://127.0.0.1:3021/nestlens` (development only)

## Set up

```bash
pnpm install
cp .env.example .env            # set DATABASE_URL and JWT_ACCESS_SECRET
pnpm exec prisma migrate deploy
pnpm seed                       # one admin, one teacher, a small academic structure

python -m venv .venv            # Python 3.12
.venv/Scripts/python -m pip install -r ai/requirements-models.txt     # Linux/macOS: .venv/bin/python
.venv/Scripts/python ai/setup_models.py layout                        # needs the internet once (133 MB)
```

`pnpm seed` prints the two sign-in emails (`admin@school.test`, `teacher@school.test`) and the password
(`ChangeMe123!` unless `SEED_PASSWORD` is set). Change both passwords after the first sign-in: "Change password"
in the top bar of the web app, or `POST /auth/password`.

The models live in `ai/model-storage/` (downloaded once, see `ai/setup_models.py`). After that the server works offline.

## Run

```bash
pnpm start:dev     # development: http://localhost:3020/api/v1, Swagger at http://localhost:3020/docs, restarts on a change
pnpm build && node --env-file=.env dist/main.js     # the built server, as it runs in production
```

The server must be started from this folder: the workers (`ai/worker.py`), `.venv` and `uploads` are found
relative to it. [docs/deployment/README.md](docs/deployment/README.md) describes a production install.

## Check

```bash
pnpm exec tsc -p tsconfig.build.json --noEmit
pnpm lint
pnpm test          # unit tests, including the rule pipeline on a real board paper
pnpm test:e2e      # the teacher's whole flow and the academic structure through HTTP, on the real database
.venv/Scripts/python -m unittest discover -s ai -p "test_*.py"
pnpm exec tsx scripts/benchmark.ts papers                       # accuracy and speed on the test set
pnpm exec tsx scripts/show-paper.ts test/fixtures/nios-331.json # one paper, question by question
```

`pnpm test:e2e` uses the database in `.env`. It creates its own accounts and deletes everything it made.
`node scripts/smoke.mjs <question paper> <answer key> [student sheet ...]` runs the whole flow against a running server.

## Is it working: `GET /api/v1/health`

No sign-in is needed. The answer is `200` with

```json
{ "status": "ok", "database": "ok", "worker": "ok", "jobsWaiting": 0 }
```

and `503` with `"status": "degraded"` when the database cannot be reached or the Python for the workers is not
found (`"worker"` then says so and names `OCR_PYTHON`). `jobsWaiting` counts the papers and sheets that are
being read or wait their turn. It reports no path and no secret, so a monitor may call it from outside.

## What happens on a restart

Reading jobs live in the memory of the server, one at a time. When the server stops:

- **A student sheet that was being read, or waited, is read again by itself** after the start. Its scan is on
  disk, so nothing has to be uploaded again; the row shows "Waiting to be read again after a restart".
  Only a sheet whose scan file is gone becomes "Failed".
- **Papers that were being read are not read again.** The exam goes back to what it was before that upload
  (no paper, or the earlier paper) and shows "The server restarted while the papers were being read. Upload
  them again."
- Everything a teacher saved (paper corrections, ticks, marks, approvals) is in the database at the moment
  the screen shows it. Nothing of that is lost.
- A worker that says nothing for 10 minutes, or runs longer than an hour, is stopped and its sheet or paper
  is marked failed with "Reading took too long and was stopped." (`WORKER_IDLE_MS`, `WORKER_MAX_MS`).

## Accounts and passwords

- An admin creates teacher accounts on the Teachers page (`POST /management/teachers`) with a first password
  of at least 8 characters. There is no self sign-up and no "forgot password": an admin cannot see a
  password, only the teacher can change it.
- Every user changes their own password with `POST /auth/password` (`currentPassword`, `newPassword` of 10 to
  200 characters). The web app has it in the top bar.
- After 8 wrong passwords for one email, sign-in for that email pauses for 15 minutes. The count is kept in
  memory, so a restart clears it.
- A sign-in lasts `JWT_EXPIRES_IN` (12 hours by default). There is no refresh token; the teacher signs in again.

## Who may do what

- A teacher sees and changes only their own exams, sheets and results; everything else answers 404.
  An admin sees all exams and creates an exam for a teacher.
- **The academic structure is built by the teachers themselves.** University -> Campus or College ->
  Department -> Programme -> Class -> Section. Any signed-in user reads it; a teacher or an admin adds a unit
  by its name alone (`POST /academics/units`): the server makes the code, and gives a class the current
  academic year and semester 1. Two units of one kind with the same name in the same place are refused.
  Renaming, deactivating and deleting units, academic years, connecting subjects to classes, the subject
  catalogue and teacher accounts are for admins only.
- The subject catalogue (`GET /subjects`) shows an admin everything. A teacher sees the subjects of their
  own exams and the ones an admin connected to a class.

## How a paper becomes data

```
file ──► ai/worker.py ──► lines with positions ──► blocks ──► question tree + key rows ──► fixed structure
          (Python)          + page images          (rules)        (rules)                  (stored on the exam)
```

| Input | How the text is obtained |
| --- | --- |
| Digital PDF | Copied from the PDF's text layer. No model. |
| DOCX | Paragraphs and tables read directly. No model. The viewer redraws the document from what was read. |
| Scanned PDF, PNG, JPEG, or a PDF whose text layer is broken | The PP-OCRv6 detector finds the lines, PaddleOCR-VL reads them: one model for every script (111 languages). |

A student sheet goes the same way: the worker finds each line of writing and each drawing, a reader turns the
lines into text, and rules place the lines under the question numbers the student wrote. Lines without a
number stay with the answer they follow. Writing before the first number, and a number that may or may not
be a question number, is kept as "unassigned" for the teacher. Nothing is filed by guessing.

Read these next:

- [docs/STRUCTURE.md](docs/STRUCTURE.md): the one structure every paper and sheet is stored in
- [docs/api/README.md](docs/api/README.md): every route
- [docs/architecture/extraction.md](docs/architecture/extraction.md): the pipeline step by step, the rules, the models, and measured accuracy and speed
- [docs/architecture/academic-structure.md](docs/architecture/academic-structure.md): the academic structure and its rules
- [docs/database/README.md](docs/database/README.md): the tables and the JSON columns
- [docs/deployment/README.md](docs/deployment/README.md): installing, running as a service, backups, upgrading

## Layout

```
ai/                     Python workers: ingest.py (papers), sheet.py (student sheets), ocr.py, layout.py
prisma/                 schema, migrations, seed
src/common/structure/   the fixed structure, mark arithmetic, automatic marking of objective answers
src/modules/extraction/ runs the workers; paper/ and sheet/ hold the rules that build the structure
src/modules/exams/      exams, papers, results
src/modules/sheets/     students, their sheets, the teacher's marking
src/modules/...         auth, academics, subjects, management (accounts and admin edits)
scripts/                smoke test, benchmark, paper printer
test/                   end-to-end tests, fixtures and the benchmark test set
```

## Settings (`.env`)

| Name | Default | Meaning |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` turns Swagger and NestLens off and makes the three checks below. |
| `PORT` | `3020` | The port the API listens on. |
| `DATABASE_URL` | none | PostgreSQL connection. Required. |
| `JWT_ACCESS_SECRET` | a fixed development key | The key sign-in tokens are signed with. In production: required, at least 32 random characters. |
| `JWT_EXPIRES_IN` | `12h` | How long a sign-in lasts (`8h`, `1d`, ...). |
| `CORS_ORIGIN` | `http://localhost:3000,http://127.0.0.1:3000` | The address of the web app, the only one browsers may call the API from. Several are separated by commas. Required in production. |
| `UPLOAD_DIR` | `./uploads` | Where uploaded papers, scans and page images are kept (`exams/` and `sheets/` inside it). |
| `OCR_PYTHON` | `.venv/Scripts/python.exe` (Windows), `.venv/bin/python` (others) | The Python that runs the workers: a full path, or a command name found on `PATH` such as `python3`. |
| `WORKER_IDLE_MS` | `600000` | A worker that prints nothing for this long is stopped (10 minutes). |
| `WORKER_MAX_MS` | `3600000` | A worker that runs longer than this is stopped (60 minutes). |
| `SWAGGER` | off in production | `true` shows Swagger UI at `/docs` in production too. In development it is always on. |
| `NESTLENS_ENABLED`, `NESTLENS_PORT`, `NESTLENS_DB_PATH` | `true`, `3011`, `ai/nestlens.db` | The request inspector, development only. Its port must differ from `PORT`; `.env.example` sets `3021`. |
| `SEED_PASSWORD` | `ChangeMe123!` | Only read by `pnpm seed`. |

A production server refuses to start when `JWT_ACCESS_SECRET` is missing, a placeholder or shorter than 32
characters, when `DATABASE_URL` is missing, or when `CORS_ORIGIN` is missing; the message lists what to set.

## Known limits

- Handwriting in Indian languages is read badly. The sheet is still split by question and can be marked from the cut-outs.
- Formulas are read on student sheets only (fractions, powers, roots, limits, integrals, as LaTeX; see
  docs/architecture/extraction.md for how well). On a question paper or key a formula of several levels is not
  put together: a digital PDF gives its pieces as separate lines, and the teacher cuts the formula out of the
  page or types it in the editor. Chemical structures and anything drawn stay pictures.
- Crossed-out writing is not recognised. A struck-out line is read like any other; the teacher moves it out of
  the answer on the check screen ("Move…" -> "Not matched to any question" -> "Not an answer · ignore").
- Section headings and option letters are recognised in English forms ("SECTION A", "(A)"). A paper that uses
  only "खण्ड क" or "(क)" needs the teacher to fix the sections.
- A scanned page that leans is followed only when the page has enough writing that starts under one another
  to measure the lean. On a leaning page with little writing a question number can be taken for an indented
  point; it then goes to the teacher as unassigned writing.
- Jobs run one at a time and are not shared between servers: run one backend process, not several.
- On Windows with Smart App Control on, the Prisma schema engine (`prisma migrate`) can be blocked because it is
  not signed. The migration SQL in `prisma/migrations` can be applied with `psql` instead; the API itself is not affected.
