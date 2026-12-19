# The fixed structure (version 2)

Every question paper, answer key and student answer sheet is converted into this one structure.
The screens and the marking only ever read this structure, so any model or program can do the conversion
as long as it returns exactly this. The code definition is [src/common/structure/types.ts](../src/common/structure/types.ts).

## The four rules for whatever does the conversion

1. **Copy, never edit.** Text is copied character for character. No spelling fixes, no rewording, no translation,
   no filling in missing words. A student's mistake stays a mistake.
2. **Only sort into blocks.** The converter decides what kind of thing each part of the page is
   (text, formula, table, figure) and which question it belongs to.
3. **When unsure, cut out the picture.** Anything that cannot be sorted with confidence becomes a `figure` block:
   a rectangle of the page. Nothing is ever dropped.
4. **Say where it came from.** Every block carries `src`: the document, the page, and the rectangle on that page.

A doubtful reading is marked `"conf": "low"`. It is never "corrected".

## Blocks

Any content (a question, an option, a value point, a student answer) is an ordered list of blocks.

| Block | Fields | Notes |
| --- | --- | --- |
| `text` | `text` | Line breaks are kept. A formula inside a sentence goes between `$...$`; a real dollar sign is `\$`. |
| `formula` | `latex` | An equation on its own line, as LaTeX. |
| `table` | `rows`, `header` | `rows` is a list of rows of cell strings. `header: true` makes the first row the header. |
| `figure` | `kind`, `caption` | `kind` is `diagram`, `chart`, `map`, `photo`, `other` or `crop`. The picture is the `src` rectangle of the page image; there is no separate image file. |

Every block has `src`:

```json
{ "doc": "qp", "page": 2, "box": [0.08, 0.31, 0.84, 0.12] }
```

`doc` is `qp` (question paper), `key` (answer key) or `sheet` (student sheet). `box` is left, top, width, height
as fractions of the page. `box` is empty (`[]`) when the source has no page image (a DOCX file).

Any block may also have `"crop": true`: the teacher decided the extracted content is wrong, so the screen shows
the page cut-out instead.

## Paper

```json
{
  "version": 2,
  "title": "General Science", "code": "SCI-10", "totalMarks": 30, "language": "en",
  "tf": ["True", "False"],
  "documents": {
    "qp":  { "label": "Question paper", "pages": 2, "sim": false, "method": "pdf-text" },
    "key": { "label": "Answer key",     "pages": 2, "sim": false, "method": "ocr" }
  },
  "sections": [ { "id": "A", "title": "Multiple choice", "instruction": "1 mark each", "printedTotal": 4 } ],
  "shared":   [ { "id": "S1", "label": "Chart for Q3 and Q4", "content": [ /* blocks */ ] } ],
  "questions": [ /* below */ ],
  "warnings": [ "2 line(s) use an old non-Unicode font and could not be read ..." ]
}
```

- `documents.*.method` says how the text was obtained: `pdf-text` (copied from the PDF, no model), `ocr`, or `docx`.
  `sim: true` means there is no page image, so the viewer redraws the document from the structure.
- `shared` holds a passage, chart, table or stem that several questions refer to. Each question points to it
  with `"shared": "S1"`.
- A section may have `"choice": "MODULE"`. Sections with the same `choice` tag are alternatives
  (optional modules): the student answers one of them and only that one counts towards the total.
- `tf` is the pair of words the paper prints for true and false (for example `["सत्य", "असत्य"]`).
- `warnings` lists what extraction could not place. It is shown to the teacher.
- A section `id` is its printed letter or code (`A`, `M1`). When a paper prints the same one twice, the later
  section gets a suffix: `A-2`.

## Question

```json
{ "id": "q6", "number": "6", "section": "B", "type": "written", "marks": 3,
  "content": [ /* blocks */ ], "shared": "S2",
  "src": [ { "doc": "qp", "page": 1, "box": [0.08, 0.4, 0.84, 0.1] } ],
  "keySrc": [ { "doc": "key", "page": 1, "box": [0.1, 0.5, 0.8, 0.08] } ],
  "flags": [ "anything the teacher must check" ],
  "or": { /* the alternative question: content plus the type fields below */ } }
```

`id` is made from the question number (`q6`). When a number repeats, the section is added, and a counter when
that still repeats: `q1-A`, `q1-A-2`. Ids hold only letters, digits, `_` and `-`. Code must not take an id apart
to find the number or the section; `number` and `section` are fields of their own.

`src` and `keySrc` have one rectangle per page the question (or its answer) sits on.
`or` is the alternative after "OR". It has the same type and the same marks as the main question.

| Type | Extra fields |
| --- | --- |
| `mcq` | `options`: list of `{ label, content }`. `correct`: positions of the accepted options. |
| `truefalse` | `statements`: list of `{ label, content, answer }`. `attempt`: how many the student must answer. It may be smaller than the number of statements ("any four of five"): each is then worth `marks / attempt`, and right answers beyond `attempt` add nothing. |
| `match` | `pairs`: list of `{ left, right, printed }`. `right` is the correct match; `printed` is what the paper printed beside `left`. |
| `written` | `points`: the answer key as value points. `best` (on the question): count only the best N points. |

### How sub-parts are stored

- Parts that have **their own marks** ("20. Fill in the blanks (a) … (b) …  1×5=5") become separate questions
  numbered `20(a)`, `20(b)`. The stem is stored once in `shared`.
- Parts with **no marks of their own** stay inside one question; the part labels remain in the text.
- "(a) … OR (b) …" is one question with an `or`.

### Value points (the answer key of a written question)

```json
{ "content": [ { "type": "text", "text": "Answer with unit" } ], "marks": 1, "by": "ai" }
```

`by` says who judges the point:

- `exact`: the student's text must contain it exactly (a one-word answer, a fill-in).
- `ai`: to be compared with the student's text by meaning. No judge model is installed, so today these wait for the teacher.
- `teacher`: judged from the image (a diagram, graph or map). The machine never marks it.

The marks of the points add up to the question's marks. When `best` is N, the N highest points add up to it.

## Student sheet

```json
{
  "version": 2, "pages": 3, "reader": "paddleocr-vl",
  "answers": {
    "q6": { "alt": 0, "page": 1,
            "blocks": [ { "type": "text", "text": "I = V / R = 12 / 6", "src": { "doc": "sheet", "page": 1, "box": [0.1, 0.2, 0.6, 0.03] } },
                        { "type": "text", "text": "I = 24", "conf": "low", "src": { "doc": "sheet", "page": 1, "box": [0.1, 0.24, 0.3, 0.03] } } ],
            "ticks": [true, true, null], "final": null, "approved": false }
  },
  "unassigned": [ { "page": 3, "hint": "Written before the first question number.", "blocks": [ /* … */ ] } ]
}
```

- `reader` is the model that read the text. `none` means nothing was read: every block is only a cut-out
  and its `text` is empty.
- One text block is one line of writing. A drawing is a `figure` block; it is never described in words.
- A formula the student wrote on a line of its own is a `formula` block: `latex` is what the reader's formula
  task read, and `src` is the rectangle round the whole formula (both halves of a fraction, the limits of an
  integral). A formula inside a line of words stays in the text block, between `$...$`.
  A formula of several pieces that could not be read is a `figure` block of kind `crop`: the cut-out, no text.
- `alt` is 0 for the main question and 1 when the student answered the OR question.
- `unassigned` is writing that is filed under no question. The teacher assigns it or ignores it; it is never
  attached to a question by guessing. Each entry has a `hint` saying why it is there:

  | Where it comes from | `hint` |
  | --- | --- |
  | Writing with no recognisable question number in front of it | for example "Written before the first question number." |
  | A line that starts with a number which may be a question number, or only a numbered point inside an answer | "Starts with a number that may be a question number." |
  | Writing whose question was removed from the paper after the sheet was read | "The question this was filed under was changed. Place it again." |
  | A line the teacher moved out of an answer | "Moved here by the teacher." |

  An entry may hold `figure` blocks as well as text. Screens show the hint; they decide nothing from its wording.

Student blocks may also have:

| Field | Meaning |
| --- | --- |
| `conf: "low"` | The reader was unsure. The teacher sees "unsure reading". |
| `status: "crossed"` or `"rough"` | Struck-out text or rough work. Shown greyed and not counted. |
| `misread: true` | The teacher rejected the reading; the line is marked from the handwriting. |

## What marking adds

These are not produced by the converter:

- `ticks`: one entry per value point: `true` given, `false` not given, `null` waiting for the teacher.
- `auto`: the mark of an objective answer worked out by the machine; `null` when it could not decide.
  `chosen` (mcq) and `picks` (true/false) record what it understood the student to have answered.
- `final`: marks typed by the teacher; they override everything else.
- `approved`: the teacher accepted the marks for this answer.

## Changing the structure

Add a field only when a real paper needs one, keep old fields working, and raise `version` when stored data
would be read differently.
