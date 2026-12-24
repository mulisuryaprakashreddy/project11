# Digit data and study dependencies

Alpaydin, E. and Alimoglu, F. (1996). [Pen-Based Recognition of Handwritten Digits](https://doi.org/10.24432/C5MG6K). UCI Machine Learning Repository. [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).

The original [archive](https://archive.ics.uci.edu/static/public/81/pen+based+recognition+of+handwritten+digits.zip) is stored under `source/`. Its SHA-256 is checked in `pages.py`. The trial parses the original pen-down trajectories, inverts the vertical coordinate and normalizes scale. It renders new digit images at several stroke widths. The classifier stores image features and class IDs. Generated pages combine transformed strokes with new backgrounds, punctuation, diagrams and locally rendered font samples. The original authors do not endorse this application.

The trial's local `digit_shapes.npz` feature bank uses 4,996 digit traces from the first 20 writer IDs in the training archive, each rendered twice. Neither development nor blind writers are included. The training script writes to `benchmark/trained.npz` and never replaces the installed bank. If the bank is unavailable or fails its integrity check, the existing OCR path remains available.

The benchmark uses `unlzw3` for decompression. The app does not import that package. Regeneration on Windows also requires Segoe Print, Ink Free, Bradley Hand ITC, Lucida Handwriting and Segoe Script. The report itself needs no extra packages. No font files have been copied into the study.

