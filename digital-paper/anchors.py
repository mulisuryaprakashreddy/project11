"""Stage 1 of the hybrid question splitter: every line of a sheet as a record, with what stands at its start.

    python anchors.py <sheet.pdf or image> [...] [--text] [--no-deskew]

Nothing is decided here. For every line of writing, in the order it was written:

  id       its place in the sheet (0, 1, 2 ...)
  page     page index
  box      [x0, y0, x1, y1] on the levelled digital page
  x        how far right of the margin it starts, as a share of the page width (0 = at the margin)
  gap      the step down from the line above, in usual line steps of the sheet (None: first line of a page)
  shaped   its first word is no wider than a number
  anchor   the reading of its first word (and of two words when the first is "Q", "Ans" ...), with its confidence
  ink      the first word read once more as plain black on white, where the first reading held no marker
  text     with --text: the whole line as the reader reads it (for the arbiter and for the full-Qwen variant)

The margin is the leftmost straight edge that lines start from (split_questions.margin_line); a printed margin
line, when the page has one, is found on the page before cleaning and used in its place (printed_margin).
Written to out/lines/<sheet>.json, with the seconds each part took.
"""
import argparse
import json
import re
import sys
import time
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / 'answergrade' / 'backend' / 'ai'))
import digital_paper as dp  # noqa: E402
import split_questions as sq  # noqa: E402

OUT = HERE / 'out' / 'lines'
PREFIX_RE = re.compile(r'^\W*(q|qn|que|ques|question|ans|answer|a|sol|soln|solution)\W*$', re.I)


def printed_margin(image):
    """x of a printed vertical margin line in the left third of a page photo, or None. Looked for before the
    cleaning, which may wash a faint ruled line out."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    h, w = gray.shape
    edges = cv2.Canny(gray, 40, 120)
    lines = cv2.HoughLinesP(edges[:, :w // 3], 1, np.pi / 180, threshold=int(0.25 * h), minLineLength=int(0.6 * h), maxLineGap=int(0.03 * h))
    best = None
    for x0, y0, x1, y1 in (lines.reshape(-1, 4) if lines is not None else []):
        if abs(x1 - x0) > 0.08 * abs(y1 - y0):         # not upright
            continue
        if min(x0, x1) < 0.02 * w:                     # the edge of the sheet itself
            continue
        length = abs(y1 - y0)
        if best is None or length > best[0]:
            best = (length, (x0 + x1) / 2)
    return None if best is None else float(best[1] / w)


def two_words(paper, row):
    """The start of the line wide enough for "Ans 12." or "Q. 7 (a)": four line heights."""
    import linedet
    strip = linedet.straighten(paper, row['first'])
    h = strip.shape[0]
    gray = cv2.cvtColor(strip, cv2.COLOR_BGR2GRAY)
    xs = np.flatnonzero((gray < 200).sum(0) > 0)
    start = int(xs[0]) if len(xs) else 0
    return strip[:, max(0, start - 4):start + int(4 * h)]


def sheet_lines(path, deskew=True, text=False, report=lambda *_: None):
    """The line records of one sheet (a PDF is one sheet) and the seconds spent: {'lines', 'pages', 'seconds'}."""
    import qnumbers as qn
    import reader
    started = time.time()
    pages, rows = [], []
    for index, (name, image) in enumerate(dp.load_pages(Path(path))):
        ruled = printed_margin(image)
        paper, info = dp.convert(image, deskew=deskew)
        paper, found = sq.find_rows(paper)
        h, w = paper.shape[:2]
        a, b = sq.margin_line(found, w)
        centres = [(r['box'][1] + r['box'][3]) / 2 for r in found]
        steps = [c2 - c1 for c1, c2 in zip(centres, centres[1:]) if c2 > c1]
        for k, r in enumerate(found):
            y = centres[k]
            r.update(page=index, paper=paper, x=round((r['box'][0] - (a + b * y)) / w, 4),
                     step=None if k == 0 else centres[k] - centres[k - 1])
        pages.append({'name': name, 'width': w, 'height': h, 'margin': [round(a, 1), round(b, 4)], 'printed_margin': ruled,
                      'turned': info['turned'], 'steps': steps})
        rows += found
    usual = float(np.median([s for p in pages for s in p['steps']])) if any(p['steps'] for p in pages) else 1.0
    seconds = {'lines': round(time.time() - started, 1)}

    started = time.time()
    have = [r for r in rows if r['word'] is not None]
    for r, (seen, conf) in zip(have, sq.read_kept(reader, [r['word'] for r in have])):
        r['anchor'], r['conf'] = seen, round(float(conf), 3)
    wide = [r for r in have if PREFIX_RE.match(r['anchor'] or '')]
    for r, (seen, conf) in zip(wide, sq.read_kept(reader, [two_words(r['paper'], r) for r in wide])):
        r['anchor'], r['conf'] = seen, round(float(conf), 3)
    again = [r for r in have if r['margin'] and not (r['conf'] >= 0.5 and qn.parse(r['anchor'], r['shaped']))]
    for r, (seen, conf) in zip(again, sq.read_kept(reader, [qn.ink_only(r['word']) for r in again])):
        r['ink'], r['ink_conf'] = seen, round(float(conf), 3)
    seconds['anchors'] = round(time.time() - started, 1)

    if text:
        started = time.time()
        crops = []
        for r in rows:
            x0, y0, x1, y1 = (int(round(v)) for v in r['box'])
            crops.append(r['paper'][max(0, y0 - 4):y1 + 4, max(0, x0 - 6):x1 + 6])
        for r, (seen, conf) in zip(rows, reader.read(crops, max_new_tokens=48)):
            r['text'], r['text_conf'] = seen, round(float(conf), 3)
        seconds['text'] = round(time.time() - started, 1)

    lines = []
    for i, r in enumerate(rows):
        lines.append({'id': i, 'page': r['page'], 'box': [round(v) for v in r['box']], 'x': r['x'],
                      'gap': None if r['step'] is None else round(r['step'] / usual, 2),
                      'margin': r['margin'], 'near': r['near'], 'shaped': r['shaped'],
                      'anchor': r.get('anchor'), 'conf': r.get('conf', 0.0), 'ink': r.get('ink'), 'ink_conf': r.get('ink_conf'),
                      'text': r.get('text'), 'text_conf': r.get('text_conf')})
    for p in pages:
        p.pop('steps')
    return {'sheet': Path(path).name, 'lines': lines, 'pages': pages, 'usual_step': round(usual, 1), 'seconds': seconds}


def main():
    parser = argparse.ArgumentParser(description='The lines of a sheet with what stands at their start.')
    parser.add_argument('inputs', nargs='+')
    parser.add_argument('--text', action='store_true')
    parser.add_argument('--no-deskew', action='store_true')
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    for path in args.inputs:
        result = sheet_lines(path, deskew=not args.no_deskew, text=args.text)
        (OUT / (Path(path).stem + '.json')).write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding='utf8')
        print(f"{result['sheet']}: {len(result['lines'])} lines, {result['seconds']}", flush=True)


if __name__ == '__main__':
    main()
