# AnswerGrade Digital

A copy of AnswerGrade (`../answergrade`) in which one step is different: what happens to a student's
handwritten sheet after it is uploaded. Everything else (sign-in, academic structure, question paper and
answer key, results) is the same code.

## What is different

In AnswerGrade an uploaded sheet is read line by line and the text is placed under the questions.
Here nothing is read except the question numbers:

1. **Digital paper.** Every page is cleaned: shadows, the colour of the paper, the desk and ink showing
   through from the back become plain white. The handwriting is not redrawn; its pixels are the student's own.
2. **Split by question.** The lines are found, the number at the start of each margin line is read, and the
   numbers of the whole sheet are checked against each other (a misread number is repaired from the order,
   a list inside an answer stays in it, a number written out of order is believed and marked).
   Every stroke of ink goes to exactly one answer, so a drawing, a table or a formula of several lines is
   simply part of its answer.

   Which line starts which question is decided by a rule book in plain Python, `ai/question_rules.py`. No
   model decides. Every way a student is known to write a question number is listed at the top of that file
   with the rule that handles it (the forms "7." "(7)" "Q7" "Ans 7:", parts "(a)" "7(b)" "(ii)", working that
   begins with a number, lists inside an answer, answers out of order, "7 contd.", misread and unread numbers,
   rough work, crossed-out lines, headings, page numbers, two columns, ruled paper), and each rule has a test
   of the same name in `ai/test_question_rules.py`. A way of writing that is not in the list is a new case:
   add it to the list, add a rule, add a test.
   `ai/sequence.py`, a best-path search over the same readings, runs as a second check: every line it would
   file under another question is marked for the teacher (`linesInDoubt` in `split.json`). When the paper's
   questions are not known, `ai/numbering.py` decides from the numbers alone (`SPLITTER=numbers` forces it).
   The rules themselves take no time; reading the first word of every line does (about five seconds a
   line), so a handwritten page takes one and a half to two minutes. The made-up edge sheets and their
   scores are in `pproject/digital-paper/edge-tests` (`run_edge.sh`, `score_edge.py`, `replay_rules.py`,
   `bench_rules.py`, `fuzz_rules.py`).

3. **One row per question.** The teacher opens the sheet and sees, for every question of the paper:
   the question, the teacher's answer, and the student's handwriting as a picture.
4. **Extraction and evaluation.** The button under the rows. Every answer picture is cut into its lines,
   formulas and matrices, and each piece goes to the reader for its kind. Who cuts is decided for every
   answer (`CUTTER=auto`, the default, in `backend/.env`):

   - an answer with a formula or a matrix in it: `ai/cutter.py`. The layout model keeps a matrix as one piece,
     an OpenCV slicer that follows the size of the writing cuts the lines, and the line detector divides lines
     that touch;
   - an answer of words only: the line detector and the joining rules of the original app, which keep lines
     of words apart better.

   `CUTTER=hybrid` uses `ai/cutter.py` for every answer, `CUTTER=rules` the line detector and joining rules.

   | Piece | Expert |
   | --- | --- |
   | where the lines are | PP-OCRv6 text detector (`ai/linedet.py`) |
   | where drawings, tables and formula regions are | PP-DocLayoutV3 (`ai/layout.py`) |
   | a line of words (English) | PaddleOCR-VL with the app's adapter (`ai/reader.py`), line by line |
   | a formula, a fraction, a limit, a matrix | TexTeller (`ai/formula_reader.py`, weights in `ai/model-storage-digital/texteller`) |
   | a drawing, a hand-drawn table, a formula that could not be read | none: kept as a picture for the teacher |

   The experts check each other: a "drawing" whose ink lies in lines of writing is writing, and a formula
   reading that is mostly words is dropped.

   There is no reader for Hindi, Telugu or the other Indian languages, and none for hand-drawn tables.
   IndicOCR read them (Hindi 2.2%, Telugu 4.6% wrong characters) and was taken out on 8 December 2026: its
   licence (Indic Open Model License v1.0) requires the notice "Built with IndicOCR from Bodhan AI /
   AI4Bharat" to be shown to users, and the product is to carry its own name only.

   The question of every piece is known from the split, so no question number is looked for in the text.
   The sheet then goes to `CHECK` and is checked and marked as in the original app: MCQ and true/false by
   code, formulas by comparing them with the key's formula, sentences by the local marking model.

The sheet's state after the upload is `SPLIT` (shown as "Split by question"); after the button it is read
in the background (progress on the students list) and ends in `CHECK`. If reading fails the sheet goes
back to `SPLIT` and the students list says why.

## Where the changes are

| Part | File |
| --- | --- |
| Cleaning a page | `backend/ai/digital_paper.py` |
| Splitting by question | `backend/ai/splitter.py`, `backend/ai/question_rules.py` (the rule book), `backend/ai/sequence.py`, `backend/ai/numbering.py` (tests: `test_question_rules.py`, `test_sequence.py`, `test_numbering.py`) |
| Worker command `split` | `backend/ai/worker.py` |
| The upload job, `GET /sheets/:id/split`, `/answers/:key`, `/cuts/:page` | `backend/src/modules/sheets/` |
| The screen | `frontend/src/components/sheet/split-screen.tsx`, route `/s/[id]/split/[sheetId]` |
| Cutting inside an answer and sending each piece to its reader | `backend/ai/extract.py` (worker command `extract`) |
| The cutter (lines, formulas, matrices) | `backend/ai/cutter.py`; benchmark: `ai-training-assets/math-test/scripts/bench_cut.py hybrid` and `read_cut.py hybrid` |
| The formula reader | `backend/ai/formula_reader.py` (check: `test_formula_reader.py`) |
| The reading as a `Sheet`, `POST /sheets/:id/extract` | `backend/src/modules/extraction/sheet/map-split.ts` (tests beside it), `backend/src/modules/sheets/` |
| Trying one file outside the app, with scores | `backend/ai/try_extract.py`; how one answer is cut: `backend/ai/show_rows.py` |

The experiments these came from, with their test sheets and scoring scripts, are in `../digital-paper`.

## Running it

`start-digital.ps1` starts both servers and opens the browser. It runs beside the original app:

| | Original | This copy |
| --- | --- | --- |
| Web | http://localhost:3000 | http://localhost:3001 |
| API | 3020 | 3030 |
| Database | `student_answer_evaluator` | `answergrade_digital` (a copy made on 3 December 2026) |

The Python environment and the model weights are those of the original app (`OCR_PYTHON` and
`MODEL_STORAGE` in `backend/.env`); they are not stored twice. After changing code: `pnpm build` in
`backend`, `pnpm build` in `frontend`.

## Known limits

- Splitting a 3-page sheet takes 4 to 5 minutes on this computer (reading about 40 question numbers).
- The repair of numbers relies on their order; a sheet answered in a very mixed order can go wrong. Such
  places are marked on the screen, never changed silently.
- Something written above the line that carries the question number (a label over a drawing) is filed
  under the question before it.
- A page photographed sideways or upside down is not turned upright.
- Reading the 25 answers of the English pilot sheet takes about 290 seconds on this computer (PaddleOCR-VL
  reads line by line; TexTeller reads a formula in about 1.2 seconds). Measured on 8 December 2026 against the
  text the students copied: 2.4% wrong characters.
- Hindi and Telugu sheets are split by question but not read: there is no reader for them (see above).
- A one-word answer with one wrong letter is not marked by code: it waits for the teacher.
- The formula reader reads ONE formula a picture. Lines of a working that the layout model boxes together
  are cut apart again (`extract.split_working`), but only when at least two of them hold "=", "<", ">" ...
- Measured on the two labelled maths sheets (`ai-training-assets/math-test/made`, 18 formulas) on
  7 December 2026: sheet 1, 7 of 9 formulas right in every sign, 1.7% of signs wrong; sheet 2, 5 of 9.
  Two formulas of sheet 2 never reach the reader: one written very lightly is washed out by the cleaning
  (writing under about 40% of the darkness of the page's ink cannot be told from ink showing through), and
  one scribbled formula is taken for a drawing and kept as a picture.
- Diagrams have no reader: they stay pictures. Small local models mark hand-drawn diagrams at about chance.
- Tried and not used (7 December 2026, `ai-training-assets/math-test/scripts/bench_cut.py`): Docling's layout
  models box a whole handwritten answer as one picture; Pix2Text's formula detector and PP-DocLayout plus-L
  find fewer formulas whole than PP-DocLayoutV3 with the joining rules; the larger PP-OCRv6 detector finds
  more formulas whole (83% against 77% of 108) but is not yet checked on real pages.

## The cutter, measured on 8 December 2026

The whole path with `ai/cutter.py` for every answer (`CUTTER=hybrid`) against the line detector and joining
rules for every answer (`CUTTER=rules`), reader of words PaddleOCR-VL:

| Sheet | Hybrid | Rules |
| --- | --- | --- |
| Maths sheet 1 | 6 of 9 formulas right, 3.4% wrong signs, 83 s | 7 of 9, 1.7%, 97 s |
| Maths sheet 2 | 7 of 9, 10.3%, 88 s | 6 of 9, 15.5%, 118 s |
| English | 6.7% wrong characters, 285 s | 2.4%, 291 s |

English is worse with the hybrid cutter: two lines that touch come out as one piece, and PaddleOCR-VL reads one
line from a piece, so the second line is lost. That is why `CUTTER=auto` sends an answer of words only to the
line detector and its rules, and only an answer with a formula or a matrix to `ai/cutter.py`.

Cutting alone (`ai-training-assets/math-test/scripts/bench_cut.py hybrid`, `read_cut.py hybrid`): 108 labelled
formulas cut out whole 91% against 77% with the rules, and read right in every sign by TexTeller 70% against
57%. Still wrong: a large matrix with round brackets is cut into rows, and what is written small under a limit
can be cut off as a piece of its own.
