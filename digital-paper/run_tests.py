"""Convert the test pages and measure what the conversion did.

    python run_tests.py            your three handwritten PDFs + the downloaded maths pages -> out/tests

For every page:
  writing kept   of the firm dark strokes in the photograph (pen, print, and also dark show-through), the
                 share still there on the digital paper; the outer 4% of the picture is not counted
  page white     the share of the digital paper that is pure white (255)
  lines          lines of writing the app's line detector finds before -> after, and how many of the
                 "before" lines have a line in the same place after
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / 'answergrade' / 'backend' / 'ai'))
import digital_paper as dp  # noqa: E402

try:
    import linedet  # noqa: E402
except Exception as error:  # the app's models are not installed here
    linedet = None
    print('line detector not available:', error)

MATHS = ROOT / 'ai-training-assets' / 'math-test'
INPUTS = sorted((ROOT / 'handwritten_sets').glob('*.pdf')) + sorted((MATHS / 'pages').glob('math-*.png')) \
    + sorted((MATHS / 'made').glob('sheet-*.png'))


def firm_strokes(image):
    """Pen strokes of the photograph, found without any of the converter's own code."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    return cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 41, 40) > 0


def same_place(a, b):
    ax0, ay0, ax1, ay1 = a
    bx0, by0, bx1, by1 = b
    iw, ih = min(ax1, bx1) - max(ax0, bx0), min(ay1, by1) - max(ay0, by0)
    if iw <= 0 or ih <= 0:
        return False
    return iw * ih >= 0.5 * min((ax1 - ax0) * (ay1 - ay0), (bx1 - bx0) * (by1 - by0))


def main():
    out = HERE / 'out' / 'tests'
    rows = []
    for path in INPUTS:
        for name, image, paper, info in dp.convert_file(path, out, report=lambda *_: None):
            flat, _ = dp.convert(image, deskew=False)        # same page, not turned: pixels line up
            row = {'page': name, 'turned': info['turned'], 'cut_away': info['cut_away']}
            if flat.shape == image.shape:
                strokes = firm_strokes(image)
                inked = flat.min(axis=2) < 235
                inked = cv2.dilate(inked.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
                h, w = strokes.shape        # not the outer 4%: there the "strokes" are the scanner's black edge
                strokes[:int(.04 * h)] = strokes[int(.96 * h):] = False
                strokes[:, :int(.04 * w)] = strokes[:, int(.96 * w):] = False
                row['writing_kept'] = round(float((strokes & inked).sum() / max(strokes.sum(), 1)), 4)
            row['page_white'] = round(float((flat.min(axis=2) == 255).mean()), 4)
            if linedet:
                before = [f['box'] for f in linedet.find(image)]
                after = [f['box'] for f in linedet.find(flat)]
                row['lines_before'], row['lines_after'] = len(before), len(after)
                row['lines_still_there'] = sum(any(same_place(b, a) for a in after) for b in before)
            rows.append(row)
            print(row, flush=True)
    (out / 'results.json').write_text(json.dumps(rows, indent=1), encoding='utf8')
    print('pictures and results.json in', out)


if __name__ == '__main__':
    main()
