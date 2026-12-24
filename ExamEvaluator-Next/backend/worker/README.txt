PAPERBENCH   |   Teacher demo
=============================

Read DEMO.md for the current Windows launch and presentation steps.
Use start.bat, sign in, enter class details and upload all three papers.
The saved geography demo is available after the class details step.
This build includes a local 4B vision model. Skip the legacy Ollama setup.
Suggestions run automatically while the review page is open. The CSV keeps
them separate from teacher marks. The original capture guide below describes
the older interface and applies only where consistent with DEMO.md.

PAPERBENCH   |   Local exam review   |   Capture-first edition 1.6
=================================================================

One teacher, one computer. Start with a question PDF and official key PDF.
A student PDF is optional. Evaluate proposes original-image crops for each row.
The teacher checks the matches and assigns all marks.

WHAT CHANGED IN 1.6
For a fresh trial, choose New question paper and key, Balanced and Align
photos. Never use prior saved crops to measure a new version.

- A tall connected ink shape or a dense vertical stripe can indicate that
  faint notebook lines have joined answers. The app then compares the
  local paper brightness and stroke contrast using Otsu's method. This
  only affects the temporary boundary mask. Original colours remain in
  the screenshots. Check very light pencil, grids and long vertical figures.
- The question list now permits matching Roman numerals and lettered
  labels when those labels appear in the digital paper. Punctuation,
  isolated margin reads and reader agreement help identify starts.
  An ambiguous stroke, missing number or wrong orientation can still
  split or merge work. Always inspect every row and unassigned material.
- Page-sized hollow borders and separate long outer strips on several
  sides are filtered from boundary analysis. Check annotations at the
  very edge of photographed sheets. An
  otherwise lost, punctuated label may be proposed if two OCR prefixes
  agree and align with at least two other labels. Check these flags.
- The same five capture models ship with this version. The extra readers
  compared in the study are experiments only. No student PDFs, answer
  maps or benchmark-specific lookup files are needed by the application.
- Optional local mark suggestions remain separate. The teacher decides
  and enters each final mark. A crop test does not validate a mark.

PREVIOUS CHANGES IN 1.5
Start a new evaluation with Balanced and Align photos enabled. The five
capture models are the same as in 1.4. This release changes how the app
compares readings and separates handwriting on the page.

- When a model proposes a 180 degree rotation the app compares number
  evidence in both directions. Check the page against Original.
- A weak reading can trigger a closer crop of the digits. Both readers
  examine colour, ink and contrast views. The numeric pass uses the existing
  OCR probabilities with a restricted set of characters. It checks detected
  candidates against the question list. Neighbouring numbers can break a
  tie, but the app never invents a row just to fill a gap.
- The app checks for indented list items, angled paper edges, narrow gaps
  and unnumbered work at the top of a page. It can propose attaching a
  continuation when the previous sheet is nearly full, several text lines
  precede the next answer and the adjacent numbers agree. Check the link.
- These rules depend on the writing and layout. A repeated question can be
  mistaken for a list item and a list item can look like a new answer.
  Clear western numerals (0 through 9) are the best tested. Reading a label
  does not require understanding the language or grading the response.

OPTIONAL LOCAL MARKING SUGGESTIONS
You can use the entire capture and manual marking workflow without Ollama.
For a local second opinion install Ollama from https://ollama.com/download
on the same computer. Start it, then run setup-suggestions.bat on Windows
or sh setup-suggestions.sh on Linux. The equivalent command is

    ollama pull qwen3-vl:2b-instruct

This one-time download is about 1.9 GB in addition to the app, Ollama and
Python packages. Use the exact Instruct tag above. The default 2b tag may
refer to a different variant. Follow local school policies for student data.
Use a trusted installation. Disconnect after installation if desired.

1. Start Paperbench and Ollama. Check the automatic matches, cropped edges
   and maximum marks before judging the answer.
2. Choose AI suggestion next to a row with all three crops and a positive
   maximum. Inspect the question, official key and student work. Use Edit
   in the table to correct any crop, then reopen the suggestion window.
3. Select a marking approach. For a social science paper use General for
   explanations or Multiple choice for an option question. Use Language
   and writing for questions that assess written expression. All modes
   use one local vision model with different marking instructions.
4. Optionally give teacher criteria, such as one mark per distinct idea.
   Leave the transcription blank to let the model read the handwriting
   alone before it sees the key. To skip that first pass you can type the
   exact student response. The comparison still uses all three images.
5. Click Get local suggestion. Allow several minutes per row on a CPU.
   Check the reading, reason and proposed score against the images. Edit
   this reading lets you correct a misread symbol and request a new check.
   If the system abstains, examine the paper yourself. An abstention is
   different from an incorrect answer worth zero.
6. Close the dialog. Enter your own mark in the row and press Tab.
   No model score is automatically copied into the grade book. Suggestions,
   notes in the suggestion window and temporary transcriptions are excluded
   from saved results, totals and exported marks. Reopening the dialog
   requires another model run. Closing the window does not cancel inference.

For short list questions the app checks for an explicit "any N" in the
digital question and key. If both agree and the requested number of distinct
student terms match the visible list exactly, a rule can suggest full credit.
It labels this result "Exact list check". A teacher transcription can
supply the terms. Partial or duplicate exact lists go to manual review.
Explanation questions still require judgement. The detector covers common
English phrases and does not handle all languages or complex instructions.

Privacy and limits
Paperbench sends only the selected row's images and relevant grading
instructions to the local Ollama service at 127.0.0.1:11434. It makes no
cloud inference requests and does not pull models during evaluation.
Ollama is a separate program with its own storage, logging and settings.
Check your installation and disable cloud features for a local-only setup.
No model output controls a file operation or changes the teacher's score.

This feature is experimental. A small model can misread digits, make up
evidence, misunderstand partial credit or sound certain while wrong.
In particular check local scripts, equivalences, optional questions,
equations, diagrams and long answers yourself. Use the actual rubric.
Suggestions are one row at a time. Paperbench prevents a new capture job
and a new suggestion from starting together. It uses a 4096-token context,
requests CPU inference and requests unload after the comparison. An
incomplete first pass can leave the model loaded for up to two minutes.
Use ollama stop qwen3-vl:2b-instruct to release it. For memory pressure,
close other large programs. A 10 GB computer is a target, not a memory cap.

HANDWRITTEN CAPTURE
Start a new evaluation. Use Balanced, Automatic columns and Align photos.
Leave the student text option off for photographs of handwritten answers.
The capture stage uses only the five bundled models. It does not grade.

1. The app renders each page in colour. Align photos checks orientation,
   perspective and the direction of the writing. Watch for distortions
   near the edges. The Original button opens the uncorrected page.
2. The local text detector locates potential lines. Two lightweight OCR
   readers examine short line beginnings and separate number strips.
   The app also checks for sections and page numbers. It compares likely
   labels to the question list and allows answers in a different order.
   It needs no transcription of paragraphs, equations or diagram labels.
3. OpenCV and NumPy look for ink, suppress repeated ruling for analysis,
   estimate writing size and locate gaps. A column may have its own set of
   starts. Labels and intervening ink determine what goes in the screenshot.
   Scoring and correctness of the response have no influence on matching.
4. If neighboring lines interleave, the app looks for a path through blank
   space. A curved cut appears in orange in Edit. In the exported PNG,
   white covers the part beyond the cut. The page is still available in
   full. Moving or resizing a crop replaces that cut with a plain rectangle.
   If no safe path is found, the app can include overlap and flag both rows.
5. Review missing rows and Unassigned, including possible continuation
   pages. Check the end of each answer against the full sheet. Look for
   small superscripts and denominators in maths, diagram edges and labels
   in science, and the last lines and closing sentences of English answers.
   Confirm which number each screenshot belongs to before entering marks.

Known limits include faint pencil, crowded numbering, crossed-out work,
lines that resemble question numbers, graph paper, side notes, mixed
column layouts, and diagrams that run into a different answer. Numeric
labels with clear left alignment work best. Number recognition can fail
even if the writing itself is easy for a human to read. No particular
handwriting style, language, paper structure or accuracy is guaranteed.

DIGITAL CAPTURE
The engine reads the document's recurring number styles and positions.
It can infer repeated labels in different languages, recognize Roman
numerals and some lettered questions, and read compact answer grids.
It searches the full question for marks, including wrapped lines.
A proposed page continuation needs consecutive labels, matching section
and evidence at the break. Review the linked images before grading.
Multiple choice keys, page continuations and missing marks may be flagged
for review even when the label is correct. Look in Unassigned for shared
reading material or extra notes. Use Save copy to attach shared material
to several rows. Some formats still require manual edits. Always compare
the results with Inspect pages before reusing an exam.
Scanned question papers and keys use local OCR and layout detection.

GET STARTED ON WINDOWS
1. Use standard 64-bit CPython 3.10, 3.11, 3.12, 3.13 or 3.14 on an
   Intel/AMD Windows 10/11 computer. If you have Python 3.13 or 3.10,
   you can keep it. The installer checks the Python launcher and PATH.
   Use a regular build, not the optional free-threaded version.
2. Right-click the ZIP and choose Extract All. Use a short, writable folder
   outside any OneDrive or other synced directory if the papers are private.
   A local Desktop folder works if it is not synchronized. Avoid launching
   from inside the ZIP. Leave at least 5 GB free for setup, plus space for papers.
3. Double-click setup.bat once while online. It creates .venv in this folder,
   installs free CPU packages and checks the five included model directories.
   The first install can take several minutes. Wait for "Ready".
4. Disconnect if desired. Double-click start.bat. Leave the console open.
   If your browser does not open, go to http://127.0.0.1:8765
   To stop, wait for "Saved locally" and press Ctrl+C in the console.
   Capture needs no sign-in, API key, GPU or local chat model.
5. If moving the project after setup, extract a fresh copy at the new
   location and rerun setup. Back up data as described below.

Upgrading from 1.0 through 1.5
  Close the old program. Extract this ZIP into a new folder. To keep prior
  evaluations, copy only the old data folder into the new ExamEvaluator
  folder before launching. Do not copy the old .venv or models. Keep the
  old installation until you have checked the saved exams in the new one.
  To fix old boundaries start a NEW evaluation from the original PDFs.
  Reusing a saved exam preserves the previous crops, including wrong ones.
  All five models now use the CPU edition of ONNX Runtime. No PaddlePaddle
  installation or Python downgrade is required.

Selecting a specific version on Windows (optional)
  If more than one interpreter is installed, open Command Prompt inside
  ExamEvaluator and run one of these instead of setup.bat.
      py -3.13 install.py
      py -3.14 install.py
      py -3.10 install.py
  If there is no Python launcher, you can also give an absolute path.
      "C:\path\to\python.exe" install.py
  Then use start.bat. If you change versions, install.py keeps the previous
  incompatible virtual environment in a folder starting .venv.previous-.

Linux x86-64 with Python 3.10 through 3.14
  Run sh setup.sh and then sh start.sh. If needed, set PYTHON to the desired
  executable. Linux may need libGL and GLib for OpenCV. Command-line
  start without opening a browser is sh start.sh --no-browser.
  The development environment was Linux. Windows dependency resolution was
  checked, but the batch files have not been run on a Windows PC.

DIGITAL REVIEW FIRST
1. Give the exam a name. Upload the original question paper and answer key.
   Leave Student work empty. Use Balanced with Force OCR switched off.
2. Click Evaluate. Check the side-by-side pairs, detected maxima, row count
   and numbering against the paper. A shared instruction, when recognized,
   is shown above the question image. PNG files contain only source pixels.
3. Look at Needs review, Unassigned and Inspect pages. Check both ends of
   each crop, especially where a diagram crosses a column or a page. Use
   Zoom for full resolution. Adjust, copy or assign crops as needed.
4. Download crops saves full-size PNG files grouped by row and an index.csv
   with pixel coordinates. Corrections are saved locally in the app.
5. When ready, click All papers, then Reuse exam on this checked exam.
   Upload student work. This copies the reviewed question/key rectangles
   and starts a separate evaluation, leaving the original exam unchanged.
   You can also submit all three PDFs at once.

FIRST RUN WITH THE INCLUDED EXAMPLES
1. Choose examples/01-questions.pdf, examples/02-key.pdf and
   examples/03-student-image-only.pdf. Enter a short, non-identifying name.
2. Click Evaluate. It processes one job and one page at a time. On first
   use the CPU model libraries may take a while to initialize. The worker
   is released after each job. Do not start multiple copies of the server.
3. Expect four rows. The official key is deliberately out of order.
   Open Unassigned. The diagram above question 1 on student page 2 belongs
   to question 3. Click its picture, choose A/3 and Save crop. You should
   see two images for question 3. Q2(b) is missing. Confirm by inspecting
   all pages before deciding what score to enter.
4. Enter scores in Marks and press Tab. Blank and zero are different.
   2, 2.5, 0, 2.5 tests the arithmetic and gives 7/10. No grades are inferred.
5. Try the alternative 04-student-camera-simulation.pdf in Detailed mode
   or use the separate three files in examples/two-columns. These are
   synthetic examples, not a real handwriting accuracy benchmark.

HOW TO GET BETTER CROPS
- For digital question papers and keys, the engine uses the original PDF
  word positions, embedded pictures, ruling, alignment and visible whitespace
  to choose boundaries. It keeps multiple-choice options, rubric steps and
  OR alternatives together by default. Repeated explicit IDs like 4(a) and
  4(b) can form separate rows. Some standalone subparts need manual splitting.
  It checks common English statements of question count or total marks
  when available. Mismatches can be legitimate for optional questions.
  These diagnostics refer to initial extraction. Always verify the result.
- Image-only pages use local models. Balanced uses an orientation classifier,
  text detection, and two recognizers on likely label areas. It looks for spaces
  in visible ink above new answers and keeps attached drawings and formulas.
- Detailed performs another detection pass and checks more prefixes on
  image pages. Use it for difficult handwriting. Extra detections may also
  generate extra review work. Recognition output is evidence, not a grade.
- For badly encoded digital PDFs try Force OCR. If a student has genuine
  selectable text use the optional text setting. Leave it off for photos.
- Try One column if side notes become separate columns, or Two equal
  columns for consistently split papers. Automatic makes a page-level guess.
- Align photos corrects likely quarter turns, strong page contours and
  consistent small slopes. If an automatic transformation is wrong, compare
  Original in the editor and rerun with Align photos off. If the original
  photo itself is unreadable or clipped, use a new scan. Keep all four
  corners visible, avoid shiny reflections and include the full margin.
- Ask students to write the full question number and section at the left of
  each answer. Repeat it on continuation pages. A dark clear Q2(a) is more
  useful for matching than an isolated (a) or a faint circled number.

TEACHER CORRECTIONS
- Every proposed crop is editable. The table follows question-paper order.
  Click Zoom to open its full-size PNG. Click Edit or the image to see the
  page, current rectangle, other crop outlines and any label evidence.
- Drag the corners of the green frame or drag inside to move. Drag outside
  to replace the rectangle. Shift-drag starts a fresh crop from inside.
  The zoom buttons affect the view only. Save crop accepts the current box.
- To reassign work, select a different question under Assign to. To attach a
  continuation, use + Crop in the relevant cell and select the next page.
  Use the up arrow to move a fragment earlier within its cell.
- Save copy creates another crop, useful for a shared question stem, diagram
  or passage. To split an answer, save a copy for one part, then resize the
  original for the other. To combine adjacent same-page work, expand one
  rectangle and remove the redundant one. The source PDF stays unchanged.
- Inspect pages gives access to every page, including missed work. Compare
  the outlines against every original. A model can miss a boundary or join
  two answers without raising a warning. A review indicator is a prompt to
  check. It does not certify correctness when absent.
- Use + Row for missing questions. Click a row label to change it, set the
  maximum or enter a comment. Prefer labels such as A/1 or A/2/a. Review
  subparts, OR choices and shared passages. Remove extra rows or keep
  unused alternatives ungraded and account for their maximum manually.
  This version totals all defined rows, not an automatic best-of-k policy.
- If a crop changes after marking, recheck the affected grade. Export CSV
  includes scores, notes, page references and review flags. Download crops
  exports the current saved PNGs by row plus an index of source coordinates.
  Where curved cuts are used, boundaries.json records the paths by PNG
  name. Paths are normalized to the entire aligned page. The CSV lists
  pixel coordinates on that page. The unassigned folder retains unlinked crops. Exports are working records.
- All papers returns to saved evaluations. Reuse exam copies the reviewed
  question and key crops into a new evaluation. Only the new student PDF is
  required. The earlier student's work and grades stay with the old paper.

OFFLINE OPERATION, PERFORMANCE AND PRIVACY
- The app binds to 127.0.0.1. No external UI assets. The AI process loads
  local weights after verifying hashes. See MODEL-NOTICES.txt. Keep student
  documents on a trusted single-user machine. There is no user login or
  application-level encryption. Never expose this local service publicly.
- PDFs are limited to 60 MiB and 100 pages each. Only use trusted documents.
  Aligned full-color renders use a long-side limit near 2800 pixels before
  geometry correction. Crops are taken from those renders, not from the
  contrast-enhanced OCR input. Zoom cannot restore lost camera detail.
- The data folder under this project contains the originals, aligned pages,
  JSON records including marks, review decisions, and local worker logs.
  To back up, stop the app and copy the entire data folder to a secure
  location. Restore it with the server stopped. Delete an evaluation from
  All papers to remove its local folder. Separately delete backups, browser
  downloads and exports according to your school retention rules.
- The computer has a 10 GB design budget, not a guaranteed memory cap.
  Close heavy apps and local LLMs before processing. Try Balanced first.
  CPU time varies by page complexity. The memory reading in the interface
  samples the worker at stage boundaries and may miss peaks. It excludes
  the web server, browser and OS. Native libraries may use extra buffers.
- Correct rendering is broadly subject independent. Automatic grouping is
  strongest with printed numbers and clear Latin or numeric answer labels.
  Arbitrary handwriting, unnumbered work, local scripts, overlapping work,
  grids, mixed columns, and complex key tables can need manual assignment.
  The system does not transcribe every word or understand subject content.

TROUBLESHOOTING
- Python missing or no matching wheel: confirm standard 64-bit Python 3.10–3.14 and
  supported x86-64 CPU. On Windows a DLL error can require Microsoft's
  current Visual C++ x64 redistributable. See Microsoft's installation
  documentation at https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist
- If a dependency download is interrupted, rerun setup. The full installer
  needs internet once. If files in models/ are missing or damaged,
  extract a fresh copy of this release. Do not mix model versions.
- If an AI model cannot load, check the launch console and worker.log in
  the evaluation folder. Manual mode skips AI inference. Use + Row,
  Inspect pages and + Crop if detection fails. Try a newly exported PDF if
  the original is encrypted or damaged. Port 8765 must be free.
- To run regression tests from the project directory on Windows, use
  .venv\Scripts\python.exe -m unittest discover -s tests -v
  To run the local model smoke check, use .venv\Scripts\python.exe readers.py
