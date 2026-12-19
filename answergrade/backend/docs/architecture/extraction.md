# Extraction: how it works and how well

Measured on 10 November 2026 on the development machine (Intel i5-10400, 16 GB RAM, no GPU).
Run it again with `pnpm exec tsx scripts/benchmark.ts`; the raw numbers are in `test/bench/results.json`.
The paper table was measured again on the same day after the last rule changes (`benchmark.ts papers`);
the sheet tables are from the earlier run and were not measured again.

## The steps

1. **Read the file** (`ai/ingest.py`, `ai/sheet.py`). Output: lines of text with their position, drawn rules,
   picture boxes, and one PNG per page. Nothing is interpreted here.
2. **Label the lines** (`paper/blocks.ts`). Page headers and footers are removed, the marks in the right margin are
   split from the text, lines in old non-Unicode fonts are flagged, ruled tables are found.
3. **Build the question tree** (`paper/structure-rules.ts`). Sections, questions, sub-parts, options, "OR"
   alternatives, marks such as `1×5=5`. The answer key is read the same way and joined to the questions by number.
4. **Convert to the fixed structure** (`paper/to-paper.ts`). Anything the rules could not settle becomes a flag
   on the question or a warning on the paper.
5. **Student sheets** (`sheet/map-sheet.ts`). Lines are placed under the question number written in front of
   them; a line without a number stays with the answer above it. Drawings found by the layout model become
   figure blocks. Writing before the first number, and writing after a number that cannot be told apart,
   stays "unassigned" for the teacher.
6. **Marking what can be marked** (`common/structure/auto-mark.ts`). A letter, true/false and value points
   that must match exactly. Everything else waits for the teacher.

Steps 2 to 6 are plain rules. They never invent text, so a mistake shows up as a wrong split or a flag,
not as made-up content.

## The rules

Every rule below has a test with a small made-up layout: `paper/paper-rules.spec.ts`, `sheet/map-sheet.spec.ts`,
`common/structure/auto-mark.spec.ts`. `paper/build-paper.spec.ts` runs the whole pipeline on the real paper.

### Question paper and answer key

**Page furniture.** A line in the top or bottom 12% of a page is dropped when the same words (digits ignored)
stand there on at least three pages and on at least half of the pages, and a footer that ends in "P.T.O." is
dropped. A line that opens or splits a question ("Or", "12.", "(a)", "(A)") is never dropped, however often
it repeats.

**Marks.** Marks are a number, "1×5=5" or "½" in the right-hand margin (the last 32% of the page width), or a
number in brackets at the end of the line:

- with the word, any number: "[3 marks]", "(3 M)". A small "m" alone is metres, not marks: "(5 m)".
- in square brackets, up to three digits: "[3]". Four digits are a year: "[2019]".
- in round brackets, only a mark-sized number (one or two digits, or with ".5") and only when it can be
  nothing else. It is not marks when it is glued to a word ("f(2)"), or when the words before it refer to it:
  "figure (2)", "statements (1) and (2)", "x = (5)".
- A full stop ends the sentence, so the number after it is the marks: "Complete the following table. (3)".
  It stays a reference only after an abbreviation: "Fig. (2)", "eq. (3)", "eqn. (3)", "Q. No. (4)". "no." is
  the word, not the abbreviation, in "yes or no." and "yes/no.": "Answer yes or no. (1)" has one mark.
- A mark glued to the last word ("...sibs.2") is read only from a PDF's text layer, never from OCR.

**Parts.** Parts that each carry marks become questions of their own ("20(a)", "20(b)"). "1×4=4" over five
parts means any four of them: it stays one question. One mark printed once after the last part is the mark of
the whole question. When marks are printed on only some of the parts, a mark was missed somewhere: the
question is left without marks and flagged for the teacher instead of adding up what was read.

**Lists and the first question.** A numbered line that is set in from the question number above it, and
does not carry on the question numbers, is an item of a list inside that question (or inside an answer of
the key), not a new question. In a paper without section headings the questions start at the first "1."
that has a mark before the next "1."; a numbered list of instructions in front of it is skipped and reported.

**The key.** Answers are joined to questions by number, in the order they are printed, section by section.

- A part takes the row with its own letter. Rows are matched by their place only when the key letters its
  rows differently from the paper, so a part the key leaves out is flagged "no answer for this part" instead
  of being given another part's answer.
- A list "(i) ... (ii) ..." under an answer is that answer's value points, one each, also when the key
  prints them on one line.
- Text after "Or" is always the answer to the alternative, lettered or not, and so is a list
  "(i) ... (ii) ..." after "Or". It is never added to the answer above the "Or". When both sides are lists,
  each side gets its own.
- When the key prints "Or" inside an answer and the paper has no OR there, it is a second accepted answer:
  both are kept in the same value point ("Force is a push Or Force is a pull").

**Pictures.** A picture belongs to the question whose text is nearest above it on its page. Otherwise:

- a rectangle that is in the same place on three or more pages is page furniture wherever it sits (a logo, a
  watermark, a border). It is dropped without a word.
- with no question above it on its page: a rectangle drawn round lines of text (a page border, a box round
  an instruction or round the next question) is dropped. A diagram whose labels are lines of the question
  that runs on from the page before is not such a frame.
- a picture alone in the top or bottom 12% of a page is reported, not attached.
- any other picture at the top of a page belongs to the last question that started on an earlier page.
- a picture before the first question is reported.

The report reads: "A picture on page N of the question paper is in no question: it comes before the first
question or sits in the page margin. Add it by hand if a question needs it." The margin test needs the page
sizes, the third argument of `structureQuestionPaper` (`build-paper.ts` passes them).

**Indian scripts.** The script is settled page by page. A page that no reader is sure of (a bilingual page
with more English than Hindi, or a poor scan) is read with the paper's own script reader when at least 20%
of its letters are in that script.

### Student sheets

**A question number** is "3.", "3)", "Q3", "Q.3", "Q.No. 3", "Question 3", "Ans 3", "Answer 3", "A3", "A. 3",
"3 -", "3:", "3(a)" at the start of a line, or a small number alone in the left margin. "2.5 cm" is a
decimal. A lone "a" before a number is the word, not "Answer": "a 3 : 1 ratio". "(a)" after the number moves
to that part.

**Where a line goes.** A line without a number stays with the answer above it. Writing before the first
number is unassigned ("Written before the first question number."). A number opens its question only when
that question has no answer yet and the number stands in the margin. Otherwise:

- "1. 2. 3." set in from the margin, or of questions that are answered already, is a list inside the
  current answer and stays there with its numbers.
- "Q3" or "Ans 3" written again goes back to answer 3.
- a bare number of an answered question in the margin, or of an unanswered question that is set in, cannot
  be told apart: it and the lines after it go to the teacher as unassigned ("Starts with a number that may
  be a question number.") until the next clear number.

**"2 - 25" and "3 : 4".** A number, a dash or colon, and then figures is either a question answered in
figures or a sum inside an answer. It stays in the current answer when it reads as a sum ("12 - 5 = 7",
"3 : 4 : 5", "9 - 2 x 3"; an "=" counts only right after the number) and the number is not the question that
comes next, or when its question is answered or the line is set in. In every other case it goes to the
teacher as unassigned: "2 - 3 x 10^8 m/s" after answer 1 is never filed under question 1.

**Optional sections.** When two sections are alternatives (optional modules) and share question numbers,
the first number the student writes chooses the section, and the same numbers of the other section never
open a question after that. Only the written heading of an optional section ("OPTIONAL MODULE - II",
"SECTION C") switches; the heading of any other section does not undo the choice.

**The margin.** Whether a number stands in the margin is judged page by page, against the question numbers
already accepted on that page (the middle one, so one number written far to the right does not move it). A
scan is not straightened, so the margin may lean, up to about four degrees. The lean of a page is measured
on lines that start under one another (the lines of one answer, a column of numbers), between lines at
least 15% of the page height apart. A few slopes prove nothing, because nobody starts every line at the
same place: with many of them the page leans only when most point the same way, with three only when every
one is larger than an uneven start can be. A page with too little writing to tell is treated as straight.

Before the first number of a page is accepted there is no margin yet. A numbered line is then taken as set in
when another numbered line of the page starts further left and the margin of the page before was further
left too; the next point of a list that runs on from the page before needs only the second. When the page
itself cannot say (it may lie shifted on the scanner, or a list opens it), only the question that comes
next is opened; any other number goes to the teacher.

### Formulas on student sheets (`ai/formulas.py`, since 2 December 2026)

A line of words is one strip of ink. A formula is not: the detector reports the numerator and the denominator
of a fraction, or the limits of an integral, as two or three "lines", and each read alone means nothing.

**Which pieces are one formula.** Decided from their place on the page, before anything is read. The
detector usually finds a formula written on one line as one piece, fraction and all. When it splits one:

- pieces that lie in one formula region of the layout model with a score of 0.6 or more are one formula,
  when each stands close under the one before and the region is not taller than 3.5 pieces. Below 0.6 the
  model often draws one box round several lines of an answer.
- a much smaller piece on the edge of a larger one, or inside it, belongs to it (a limit, a power, an
  index): under a fifth of its area, lower and narrower, its middle inside the large piece. The large piece
  must be a line (not taller than 2.5 lines, not wider than 60% of the page).

Two more rules were tried on real pages of handwritten maths and taken out. "Two short pieces that overlap
in height" joined seven steps of a working into one formula: the steps are written closer than the halves
of a fraction. "A drawn line between two pieces is a fraction bar" joined underlined headings to the line
below. So a split fraction that the layout model is not sure of stays two lines, as before.

**Which lines are read as a formula.** The pieces put together above, always. A line of one piece when its
plain reading looks like a formula ("x^2 + 3x = 10", "F = ma": an equals sign or two operators, and more
figures and signs than words), when it is at least 1.5 times as tall as the usual line, when the layout
model sees a formula there, or when it is short and its plain reading is unsure.
When both readings of a line are a whole formula, the one read with less doubt is kept.

**How it is read.** The whole formula is cut out and read by PaddleOCR-VL with its formula task
("Formula Recognition:"), which answers in LaTeX. It is read at its own height (72 to 224 pixels), not
squeezed to the 96 pixels of a line, and **without the handwriting adapter**: the adapter was trained on
lines of words and reads formulas worse than the model alone (see the results below). A question number
written in the margin beside the formula is cut off first, or taken off the front of the LaTeX.

**What is kept.** The LaTeX, as a `formula` block, when its brackets and environments are closed, it is not
a sentence and it does not repeat itself. A line that was only suspected (tall, layout, unsure) must also be
read with as much confidence as its plain reading, otherwise it stays a line of words. Pieces that were joined
but do not read as a formula are read once more as plain writing (they may have been joined by mistake);
only when that is unsure too are they kept as a cut-out of the page.
A plain reading that is already one whole formula, read with a confidence of 0.97 or more, is taken as it
is and not read a second time. `FORMULAS=off` in the environment turns all of this off.

### Automatic marking

- **Multiple choice.** The first line decides: a letter in brackets, a letter followed by ")", ".", ":" or
  alone on the line, or the words of one option. "A dog barks" is a sentence, not option A. A letter beside
  the words of another option is left to the teacher.
- **True/false.** The first word after the statement's label decides ("True", "T", "correct", or the words
  the paper prints, such as "सत्य"). An answer that also says the opposite, or "not", is left to the teacher.
- **Exact value points.** Case, spacing and sentence punctuation are ignored; a decimal point, a comma
  between digits and a minus sign are kept ("2.5" is not "25", "-5" is not "5"). A dash that may or may not
  be a minus sign is never decided against the student, whichever side wrote it with spaces: "10 - 20" in
  the key and "10-20" in the answer, or the other way round, wait for the teacher. So does an answer with
  an unsure reading.
- **Formulas.** When the answer or the value point holds a formula, the two are compared as formulas, not as
  characters: "x = 1/2", "x=\frac{1}{2}" and "$x = \dfrac{1}{2}$" are the same. The point is given when a line
  of the answer is that formula, or when the key gives only a value ("1/2") and a line ends with "= 1/2".
  When it is not found the point waits for the teacher (or the judge): a formula is never refused by the
  machine, because its reading from handwriting is the least sure of all readings.
- Value points to be judged by meaning, and anything on a sheet that was not read, wait for the teacher.

## Models

| Model | Job | Licence | Size |
| --- | --- | --- | --- |
| PP-OCRv6 text detector (small) | finds every line of text on scanned papers and on student sheets | Apache-2.0 | 5 MB |
| PaddleOCR-VL-1.6 | reads scanned papers and keys, handwritten lines and question numbers; 111 languages | Apache-2.0 | 0.9B parameters |
| PP-DocLayoutV3 | finds drawings and tables on a student sheet | Apache-2.0 | 133 MB |
| Qwen3.5-4B (Q4_K_M, in llama.cpp) | marks written answers by meaning, value point by value point | Apache-2.0 (llama.cpp: MIT) | 2.7 GB |

RapidOCR read scanned papers until 11 November 2026; it was replaced by PaddleOCR-VL so that one model reads
every script. The measurements below that name RapidOCR are kept as the record of that time.

## Results: question paper and answer key

Real paper: NIOS Sociology 331, 8 + 5 pages, digital PDF. **2.2 seconds.** 49 printed questions became 70
entries (sub-parts with their own marks are separate entries). The marks add up to the printed 100, every key
row was matched, and the one real inconsistency in the paper (Q18: paper 2 marks, key 1) was flagged.
The same paper is the fixture for the unit tests.

Made-up test papers (10 questions: MCQ, short and long answers, true/false, a diagram question):

| Language | Source | Time | Questions | Marks | Type | Key | Wrong characters in question text |
| --- | --- | --- | --- | --- | --- | --- | --- |
| English | digital PDF | 1.6 s | 10/10 | 10/10 | 10/10 | 10/10 | 0% |
| English | scan | 31 s | 10/10 | 10/10 | 10/10 | 10/10 | 5.0% |
| Hindi | PDF with a broken text layer | 11 s | 10/10 | 10/10 | 10/10 | 10/10 | 7.5% |
| Hindi | scan | 26 s | 10/10 | 10/10 | 10/10 | 9/10 | 8.4% |
| Telugu | PDF with a broken text layer | 12 s | 9/10 | 9/10 | 9/10 | 9/10 | 9.4% |
| Telugu | scan | 29 s | 9/10 | 9/10 | 9/10 | 8/10 | 10.4% |

- A digital English PDF is exact. This is the common case and needs no model.
- The Hindi and Telugu test PDFs carry a wrong character map, like many real Indian-language PDFs. The worker
  notices and reads the page picture instead.
- A scan takes about 25 seconds longer on its first page, because each script reader is tried once to find the right one.
- The one key answer the Hindi scan gets wrong is a list whose "(iii)" was read as "(ii)": three value points
  come out as one, and the teacher splits them in the editor.
- Peak memory: 0.1 GB for digital PDFs, 0.7 GB with OCR.

## Results: student sheets

Made-up sheets: three "students" per language, written with handwriting-style fonts, then tilted, blurred and
speckled. They are tidier than real handwriting, so the reading figures are an upper limit.

RapidOCR medium, TrOCR base, TrOCR large and the printed-text readers on Indian-language handwriting were measured
on 10 November 2026 to choose the reader. They lost, and were removed from the code and the server afterwards;
their rows are kept here as the record of that choice.

| Language | Reader | Time per page | Memory | Lines found | Answers placed under the right question | Drawings found | Wrong characters | Wrong words | Objective answers marked right |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| English | RapidOCR small (default) | 8 s | 1.7 GB | 56/56 | 29/29 | 3/3 | 12.6% | 13.8% | 15/15 |
| English | RapidOCR medium | 18 s | 1.8 GB | 56/56 | 29/29 | 3/3 | 12.6% | 13.8% | 14/15 |
| English | TrOCR base | 25 s | 2.8 GB | 56/56 | 28/29 | 2/3 | 24.6% | 52.6% | 2/15 |
| English | TrOCR large | 42 s | 3.6 GB | 56/56 | 28/29 | 2/3 | 20.5% | 50.2% | 13/15 |
| Hindi | none (default) | 8 s | 1.7 GB | 45/56 | 29/29 | 3/3 | not read | not read | 0/15, all left to the teacher |
| Hindi | printed-text reader (experiment) | 10 s | 1.7 GB | 45/56 | 29/29 | 3/3 | 26.5% | 34.1% | 12/15 |
| Telugu | none (default) | 8 s | 1.7 GB | 53/59 | 26/29 | 3/3 | not read | not read | 0/15, all left to the teacher |
| Telugu | printed-text reader (experiment) | 9 s | 1.7 GB | 53/59 | 24/29 | 3/3 | 55.4% | 66.3% | 12/15 |

The "wrong characters" figure counts an answer the student did not number as fully wrong: its lines stay with
the answer above it until the teacher moves them on the check screen. That one answer is about a third of the
English error.

One real handwritten page (blue ink, 11 lines, two answers), compared with a hand transcription:

| Reader | Time | Lines found | Wrong characters | Wrong words |
| --- | --- | --- | --- | --- |
| RapidOCR small (default) | 12 s | 11/11 | 8.9% | 33.8% |
| RapidOCR medium | 18 s | 11/11 | 6.8% | 29.2% |
| TrOCR base | 31 s | 11/11 | 64.0% | 95.4% |
| TrOCR large | 45 s | 11/11 | 53.9% | 76.9% |

## Results: handwritten formulas (2 December 2026)

No maths sheets of real students were at hand, so these are public test data. The scripts, the data and
every reading are in `ai-training-assets/math-test` (not part of the application).

**Single formulas, already cut out.** 25 formulas from each set, read with the formula task. A "token" is
one LaTeX command or character; spacing and braces round a single character do not count.

| Set | Reader | Wrong tokens | Formulas right in every token |
| --- | --- | --- | --- |
| HME100K (photographed handwriting of school students) | model alone | 7.4% | 14 of 25 |
| HME100K | model + handwriting adapter | 11.4% | 13 of 25 |
| CROHME 2019 (written on a tablet) | model alone | 1.6% | 21 of 25 |
| CROHME 2019 | model + handwriting adapter | 1.3% | 21 of 25 |

On HME100K the two readers differed on 6 formulas and the model alone was the better one on all 6 (the
adapter read "1/(x+y) = b" as "x+y=6"). This is why formulas are read without the adapter.

**Whole sheets.** Two made-up answer sheets: question numbers in a handwriting font, lines of English
handwriting (IAM) and 9 formulas each from the two sets above, pasted on a page. They went through
`worker.py sheet` as a scan does. With formulas off, the wrong tokens are counted on the plain reading.

| Sheet | Formulas | Found as one line | Stored as LaTeX | Under the right question | Wrong tokens | Right in every token | Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1, formulas off (as before) | 9 | 7 | none: plain text | 7 | 32.8% | 4 | 137 s |
| 1, formulas on | 9 | 9 | 9 | 9 | 8.6% | 5 | 168 s |
| 2, formulas off (as before) | 9 | 9 | none: plain text | 4 | 22.4% | 4 | 113 s |
| 2, formulas on | 9 | 9 | 8 | 4 | 4.3% | 6 | 189 s |

- "Formulas off" is not zero: the reader of words already writes a formula on one line as LaTeX inside the
  text. What it could not do is a formula the detector split (a large fraction, a limit) and signs it does
  not know (an integral was read as "(int)"; a crossed-out, rewritten fraction as three Chinese characters).
- The 3 lines of words on sheet 1 and the 1 on sheet 2 stayed words.
- On sheet 2 only 4 formulas are under the right question with or without formulas: the "1." was not found
  by the detector and the "4." of the handwriting font was read as "9.". That is the question-number
  reading, not the formulas.
- A sheet takes a quarter to two thirds longer, because a formula line is read twice.

**Real pages.** Two pages of handwritten university maths notes (no transcription to score against) were
read as well. Lines of working written on one line came out as LaTeX that can be shown, for example
`T(\alpha u_{1} + \beta u_{2}) = \alpha T(u_{1}) + \beta T(u_{2})`, and sentences stayed words. What
went wrong on them:

- **Matrices and determinants are not read.** Each row of a matrix is found as a line of its own
  (`A=[1 1]` and `(-2 4)`), and nothing joins them.
- Greek letters are confused with Latin ones in places (α read as "d" or "a").
- Ink showing through from the back of the page, and two columns of working side by side, mislead the line
  detector; the reading of those lines is then wrong whatever task reads them.
- A sentence with a formula in it ("there exist an invertible matrix P such that P^-1 AP = D") is sometimes
  stored as one formula with the words inside `\text{}`.

**What this means.** Fractions, powers, roots, simple integrals and limits on one line or split in two are
read usably on clear writing: about 1 token in 12 to 1 in 25 wrong, and about half of the formulas right
in every token. That helps the teacher and the judge, and is not enough to mark a formula without a look at
the handwriting, which is why a formula is never refused by the machine. Matrices, chemical structures,
long derivations aligned in columns, and anything drawn are not handled. No handwriting of real school
students was tested: measure again on real sheets before relying on any of it.

## What the numbers mean

- **Finding works in every language.** Lines, question numbers and drawings are located without reading the
  language. This is the part the product relies on.
- **RapidOCR beats TrOCR for English handwriting here**, in accuracy, speed and memory. TrOCR expects one clean,
  level line and invents words when the crop is slanted or touches the next line. TrOCR has been removed.
- **On the one real page, about 9 characters in 100 are wrong, which means about 1 word in 3 has an error.**
  That is enough to place answers, mark letters and true/false, and help the teacher read. It is not enough to
  mark a written answer without the teacher looking at the handwriting. One page is too few to state an
  accuracy for a school: measure again on at least 300 real lines from 30 students.
- **The reader's confidence is not a useful warning.** It scored the real page 0.90 to 0.95 on lines that
  contained wrong words, so almost nothing was marked "unsure". The screens show the handwriting beside every
  reading for this reason.
- **Indian-language handwriting is not read.** The printed-text readers got one word in three wrong
  on font-drawn Hindi and two in three on Telugu; real handwriting will be worse.
- **Crossed-out text is not detected.** A struck-out line is read like any other line; the teacher moves it
  out of the answer on the check screen.
- **A leaning page with little writing is treated as straight.** A question number on it can then look set
  in; it goes to the teacher as unassigned writing, it is not filed under another question.

## Speed on a class set

At about 8 seconds a page, 40 students with 6 pages each take about half an hour. Sheets are read one at a
time in a queue, so the teacher can check the first sheets while the rest are being read.
