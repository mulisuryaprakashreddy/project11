# Handwriting capture study

Open [the offline gallery](study/index.html) to inspect each synthetic student PDF and its actual PNG crops. Each page also has a JSON file with row assignments, review flags, normalized rectangles and per-answer scores. Expand **Original captures** on changed pages to compare versions where a baseline was recorded.

## What the test measures

The generator creates image-only student PDFs using five installed Windows handwriting fonts, varying position, stroke shape, slope, paper ruling and ink contrast. It shuffles short English answers from several subjects. The 18 configurations include two columns, dense spacing, a diagram, an upside-down scan, different question prefixes, subparts, letters and Roman numerals.

The test passes a sorted exam ID list to the student processor. This simulates a correctly reviewed digital question paper. The app receives no answer locations, pages in a known order, or reference solutions. The test calls the Balanced student pipeline, row matcher and PNG clipping functions. It bypasses the browser, question extraction and scoring.

While generating each page the test records which answer owns each stroke. It aligns that reference mask with the processed page using feature matches and an estimated affine transform. Each score pair in `results.json` records

1. The fraction of the intended answer's ink inside the crop.
2. The fraction of captured answer ink belonging to the intended answer.

An answer passes when exactly one crop matches that row and both fractions reach 99%. A missing assignment fails. Extra white space, notebook lines and extra unassigned crops do not reduce these scores. Registration is approximate. Review flags can occur on passing crops.

The two-page checks separately test numeric and lettered-subpart continuations, plus an unknown marker that should stay unassigned. They check page order, row assignment and approximate vertical bounds.

## Repeat locally

From this folder in PowerShell, after setup, use an unused output directory for each new run. The generator writes PDF, PNG and JSON files to the named directory. The continuation script refreshes its own three fixtures. The gallery script rebuilds the comparison from the supplied baseline and release folders.

```powershell
.venv\Scripts\python.exe -m unittest discover -s tests
.venv\Scripts\python.exe capture_study.py study/trial --seed 991
.venv\Scripts\python.exe continuation_study.py
.venv\Scripts\python.exe study_gallery.py
```

The generator uses Segoe Print, Ink Free, Bradley Hand ITC, Segoe Script and Lucida Handwriting. No extra models, network services or fonts are needed to view the saved gallery. The application runs independently of the study files.

## Limits

The first three seeds informed development. The fourth seed tests a new shuffle with the same fonts, content pool and layout generator. The pages have relatively clear labels and short answers. Different writers, unlabelled or crossed-out work, complex tables, other scripts, curved pages and severe camera distortion still need real-world evaluation. These measurements do not establish grading accuracy or parity with digital papers.
