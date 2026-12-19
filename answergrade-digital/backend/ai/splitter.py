"""A handwritten answer sheet -> one picture per answer, each under its question number.

Used by worker.py ("split"). Nothing is recognised except the question numbers:

  1. every page becomes a digital paper (digital_paper.py): the same handwriting on plain white
  2. the line detector finds the lines of writing; writing it misses (a drawing, a table, a blurred formula)
     is added from the ink itself, so nothing on the page is without a line. A page written in two columns is
     taken one column at a time, left then right. A page number, a "SECTION B" heading and a line the student
     crossed out are marked: they start no answer and belong to none
  3. only the first word of a line that starts at the margin is read
  4. numbering.py decides which of those numbers start a question
  5. every stroke of ink goes to the answer of the line it lies on or nearest to: nothing is left out,
     nothing is in two answers. A drawing, a table or a formula of several lines is simply ink of its answer.

Written into the sheet's folder:
  page-<n>.png      the digital paper of page n, its lines level
  split-<n>.png     the same page with every answer outlined, to check the cuts by eye
  answer-<key>.png  one answer as a picture (its parts from several pages one under the other);
                    <key> is the question number, "unnumbered" (writing under no number, headings, page
                    numbers) or "crossed-out"
"""
import json
from pathlib import Path

import os
import re

import cv2
import numpy as np

import digital_paper as dp
import numbering
import question_rules

COLOURS = [(200, 60, 40), (40, 140, 40), (40, 80, 210), (170, 40, 170), (0, 140, 180), (120, 90, 20)]


def margin_line(rows, width):
    """Where question numbers are written, as x = a + b*y: the leftmost straight edge that lines start from.

    A straight line and not one x, because a page that was turned to level its lines has a slanting margin.
    The LEFTMOST edge and not the most common one: on a maths sheet most lines are formulas written further
    in, and only the question numbers stand at the margin. One stray mark may lie left of it.
    """
    if not rows:
        return 0.0, 0.0
    ys = np.array([(r['box'][1] + r['box'][3]) / 2 for r in rows], np.float64)
    xs = np.array([r['box'][0] for r in rows], np.float64)
    if len(rows) < 4:
        return float(xs.min()), 0.0
    stray = len(rows) // 15
    best = None
    for i in range(len(rows)):
        for j in range(i + 1, len(rows)):
            if abs(ys[j] - ys[i]) < 0.1 * (ys.max() - ys.min() + 1):
                continue
            b = (xs[j] - xs[i]) / (ys[j] - ys[i])
            if abs(b) > 0.27:          # the lines are level by now, but a student who writes uphill leaves the margin leaning: 15 degrees at most
                continue
            rest = xs - (xs[i] + b * (ys - ys[i]))
            if (rest < -0.02 * width).sum() > stray:
                continue                                    # lines start left of it: not the margin
            score = (int((np.abs(rest) <= 0.03 * width).sum()), -abs(b))
            if best is None or score > best[0]:
                best = (score, float(xs[i] - b * ys[i]), float(b))
    if best is None:
        return float(np.sort(xs)[min(stray, len(xs) - 1)]), 0.0
    return best[1], best[2]


def slope_of(found):
    """How much the lines of writing still climb or fall across the page (dy/dx), from the parts found."""
    slopes = []
    for f in found:
        pts = np.array(f['points'], np.float32)
        e1, e2 = pts[1] - pts[0], pts[2] - pts[1]
        edge, other = (e1, e2) if np.hypot(*e1) >= np.hypot(*e2) else (e2, e1)
        if np.hypot(*edge) < 2 * max(float(np.hypot(*other)), 1.0) or abs(edge[0]) < 1:
            continue
        slopes.append(float(edge[1] / edge[0]))
    return float(np.median(slopes)) if len(slopes) >= 3 else 0.0


def parts_of(points):
    """The parts of a line, left to right: for each its x range and the (x, y, height) of its two ends."""
    out = []
    for quad in np.array(points, np.float32).reshape(-1, 4, 2):
        order = quad[:, 0].argsort()
        left, right = quad[order[:2]], quad[order[2:]]
        out.append({'x0': float(quad[:, 0].min()), 'x1': float(quad[:, 0].max()),
                    'left': (float(left[:, 0].mean()), float(left[:, 1].mean()), float(abs(left[0, 1] - left[1, 1]))),
                    'right': (float(right[:, 0].mean()), float(right[:, 1].mean()), float(abs(right[0, 1] - right[1, 1])))})
    return sorted(out, key=lambda q: q['x0'])


def join_lines(rows, slope, width):
    """Puts the parts of one written line together and the lines in the order they were written.

    Handwriting climbs or falls across the page, each line by its own amount. The right-hand half of a line can
    then lie higher than the start of the line above it, and "top to bottom" puts it under the wrong question.
    So a part is joined to the line that ends where it begins (end to end, not middle to middle), and the lines
    are ordered by where they begin at the left.
    """
    for r in rows:
        r['parts'] = parts_of(r['points'])
    lines = []
    for r in sorted(rows, key=lambda r: r['parts'][0]['x0']):   # from the left: a line starts at its left part
        start = r['parts'][0]['left']

        def step(l):                # how far r begins, in height, from where the nearest part of l ends
            for q in l['parts']:
                for p in r['parts']:    # one above the other, not one after the other
                    over = min(q['x1'], p['x1']) - max(q['x0'], p['x0'])
                    if over > 0.5 * min(q['x1'] - q['x0'], p['x1'] - p['x0']):
                        return None
            q = min(l['parts'], key=lambda q: abs(q['right'][0] - start[0]))
            gap = start[0] - q['right'][0]
            if gap > 0.5 * width:
                return None
            off = abs(q['right'][1] + slope * gap - start[1])
            return off if off <= 0.6 * max(q['right'][2], start[2], 1.0) else None
        near = [(step(l), l) for l in lines]
        near = [(d, l) for d, l in near if d is not None]
        if not near:
            lines.append(r)
            continue
        line = min(near, key=lambda n: n[0])[1]                 # r is a further part of this line
        line['box'] = [min(line['box'][0], r['box'][0]), min(line['box'][1], r['box'][1]),
                       max(line['box'][2], r['box'][2]), max(line['box'][3], r['box'][3])]
        line['points'] = line['points'] + r['points']
        line['parts'] = sorted(line['parts'] + r['parts'], key=lambda q: q['x0'])
    return sorted(lines, key=lambda l: l['parts'][0]['left'][1] - slope * l['parts'][0]['left'][0])


def _pen(paper):
    """(how dark the pen's strokes are, the hue of the pen or None for black ink or pencil), from all the ink of the page."""
    ink = paper.min(axis=2) < 250
    gray = cv2.cvtColor(paper, cv2.COLOR_BGR2GRAY)[ink]
    hsv = cv2.cvtColor(paper, cv2.COLOR_BGR2HSV)
    hues = hsv[..., 0][ink & (hsv[..., 1] > 60)]
    hue = None
    if len(gray) and len(hues) > 0.15 * len(gray):
        hist = np.bincount(hues, minlength=180).astype(np.float64)
        hue = int(np.convolve(np.concatenate([hist[-10:], hist, hist[:10]]), np.ones(21), 'same')[10:-10].argmax())
    return (float(np.percentile(gray, 10)) if len(gray) else 0.0), hue


def _not_the_pen(paper, labels, stats, c, pen):
    """A loose mark that the pen did not make: the shadow of the page edge or a colour fringe of the camera.
    It is far paler than the pen's strokes, or of quite another colour. Left in a line, it stands where the
    question number should be and hides it."""
    dark, hue = pen
    x, y, w, h = (int(v) for v in stats[c][:4])
    part = paper[y:y + h, x:x + w]
    mine = (labels[y:y + h, x:x + w] == c) & (part.min(axis=2) < 250)
    if mine.sum() < 12:
        return False
    if float(np.percentile(cv2.cvtColor(part, cv2.COLOR_BGR2GRAY)[mine], 10)) > dark + 50:
        return True
    if hue is None:
        return False
    hsv = cv2.cvtColor(part, cv2.COLOR_BGR2HSV)
    strong = mine & (hsv[..., 1] > 60)
    if strong.sum() < 0.2 * mine.sum():
        return False
    away = np.abs(hsv[..., 0][strong].astype(np.int32) - hue)
    return bool((np.minimum(away, 180 - away) > 25).mean() > 0.7)


def missed_writing(paper, found):
    """Writing the line detector did not find (a blurred formula, a number alone in the margin), as extra
    lines: the strokes that lie in no line's outline, put together where they stand side by side."""
    h, w = paper.shape[:2]
    covered = np.zeros((h, w), np.uint8)
    for f in found:
        cv2.fillPoly(covered, [np.array(f['points'], np.float32).round().astype(np.int32)], 1)
    usual = float(np.median([f['box'][3] - f['box'][1] for f in found])) if found else 0.03 * h
    ink = cv2.dilate((paper.min(axis=2) < 250).astype(np.uint8), np.ones((3, 3), np.uint8))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    touched = np.bincount(labels[covered > 0], minlength=count) > 0
    loose = [c for c in range(1, count) if not touched[c] and stats[c, cv2.CC_STAT_AREA] >= 0.02 * usual ** 2]
    pen = _pen(paper)
    loose = [c for c in loose if not _not_the_pen(paper, labels, stats, c, pen)]
    groups = []                              # [x0, y0, x1, y1, area, area of the largest stroke]
    for c in sorted(loose, key=lambda c: stats[c, cv2.CC_STAT_LEFT]):
        x, y, bw, bh, area = (int(v) for v in stats[c])
        box = [x, y, x + bw, y + bh, area, area]
        for g in groups:
            overlap = min(g[3], box[3]) - max(g[1], box[1])
            if overlap > 0.3 * min(g[3] - g[1], bh) and box[0] - g[2] < 2.5 * usual:
                g[:] = [min(g[0], box[0]), min(g[1], box[1]), max(g[2], box[2]), max(g[3], box[3]), g[4] + area, max(g[5], area)]
                break
        else:
            groups.append(box)
    extra = []
    for x0, y0, x1, y1, area, largest in groups:
        # a dot or a comma: it goes with the nearest line later. A digit written with a thin pen has as little
        # ink, but it is as tall as writing: that is a number alone in the margin and stays a line.
        if area < 0.12 * usual ** 2 and (y1 - y0) < 0.35 * usual:
            continue
        if largest < 0.03 * usual ** 2:      # a sprinkle of specks is dirt, however many: writing has a real stroke
            continue
        if (x1 - x0) < 0.6 * usual and (y1 - y0) < 0.6 * usual:     # a blob the size of a full stop, alone
            near = any(max(f['box'][0] - x1, x0 - f['box'][2], 0) < 1.5 * usual and max(f['box'][1] - y1, y0 - f['box'][3], 0) < 1.5 * usual for f in found)
            if not near:
                continue
        points = [[float(x0), float(y0)], [float(x1), float(y0)], [float(x1), float(y1)], [float(x0), float(y1)]]
        extra.append({'box': [float(x0), float(y0), float(x1), float(y1)], 'points': points, 'score': 0.0, 'missed': True})
    return extra


def without_specks(found):
    """The detector now and then takes a speck of dirt for a line. A box far smaller than a line of writing,
    with no writing near it, is not kept as a line (its ink is then judged as ink in no line)."""
    if len(found) < 3:
        return found
    usual = float(np.median([f['box'][3] - f['box'][1] for f in found]))

    def gap(a, b):
        dx = max(a[0] - b[2], b[0] - a[2], 0)
        dy = max(a[1] - b[3], b[1] - a[3], 0)
        return float(np.hypot(dx, dy))
    kept = []
    for f in found:
        x0, y0, x1, y1 = f['box']
        tiny = (x1 - x0) < 0.6 * usual and (y1 - y0) < 0.6 * usual
        if tiny and all(gap(f['box'], g['box']) > 1.5 * usual for g in found if g is not f):
            continue
        kept.append(f)
    return kept


def without_edge_strips(paper):
    """The paper without what runs along the edge of the picture for a third of its side or more: the rim of
    the desk or the shadow of the sheet's edge that the cleaning left. Writing does not do that."""
    h, w = paper.shape[:2]
    ink = (paper.min(axis=2) < 250).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(cv2.dilate(ink, np.ones((3, 3), np.uint8)), connectivity=8)
    drop = np.zeros(count, bool)
    for c in range(1, count):
        x, y, bw, bh = stats[c, :4]
        along_side = (x <= 2 or x + bw >= w - 2) and bh >= 0.33 * h
        along_top = (y <= 2 or y + bh >= h - 2) and bw >= 0.33 * w
        drop[c] = along_side or along_top
    if not drop.any():
        return paper
    out = paper.copy()
    out[drop[labels]] = 255
    return out


def gutter_of(paper):
    """Where a page written in two columns divides: the x of the middle of an upright band without ink, between
    35% and 65% of the width, with writing on both sides. None for a page in one column.
    The band has to be empty from the first line to the last: lines of handwriting in one column never leave
    such a band, and a heading written across both columns makes the page count as one column."""
    h, w = paper.shape[:2]
    ink = paper.min(axis=2) < 250
    lines = np.flatnonzero(ink.any(axis=1))
    if len(lines) < 0.05 * h:
        return None
    cols = ink[lines[0]:lines[-1] + 1].sum(axis=0)
    empty = cols <= 0.003 * (lines[-1] - lines[0] + 1)        # a speck may lie in it
    best, start = None, None
    for x in range(int(0.3 * w), int(0.7 * w) + 1):
        if empty[x] and start is None:
            start = x
        if start is not None and (not empty[x] or x == int(0.7 * w)):
            middle = (start + x) / 2
            if 0.35 * w <= middle <= 0.65 * w and (best is None or x - start > best[1] - best[0]):
                best = (start, x)
            start = None
    if best is None or best[1] - best[0] < 0.025 * w:
        return None
    left, right = float(cols[:best[0]].sum()), float(cols[best[1]:].sum())
    if min(left, right) < 0.2 * (left + right):
        return None
    return int((best[0] + best[1]) // 2)


def spread_halves(paper):
    """G6: two pages of an open booklet scanned or photographed as one picture (wider than 1.25 times its
    height): the two pages, left then right, cut at the band without ink between 42% and 58% of the width.
    One page stays as it is."""
    h, w = paper.shape[:2]
    if w <= 1.25 * h:
        return [paper]
    cols = (paper.min(axis=2) < 250).sum(axis=0)
    lo, hi = int(0.42 * w), int(0.58 * w)
    empty = cols[lo:hi] <= 0.003 * h
    best, start = None, None
    for k in range(len(empty) + 1):
        if k < len(empty) and empty[k] and start is None:
            start = k
        if start is not None and (k == len(empty) or not empty[k]):
            if best is None or k - start > best[1] - best[0]:
                best = (start, k)
            start = None
    if best is None or best[1] - best[0] < 0.01 * w:
        return [paper]
    middle = lo + (best[0] + best[1]) // 2
    left, right = float(cols[:middle].sum()), float(cols[middle:].sum())
    if min(left, right) < 0.05 * (left + right):
        return [paper]
    return [np.ascontiguousarray(paper[:, :middle]), np.ascontiguousarray(paper[:, middle:])]


def mark_gaps(rows):
    """r['gap']: the empty space above each line as a share of the usual line height of its page (None for the
    first line of a page or column). Students leave more room before a new answer than inside one."""
    if not rows:
        return
    usual = float(np.median([r['box'][3] - r['box'][1] for r in rows])) or 1.0
    for before, r in zip([None] + rows[:-1], rows):
        same = before is not None and before.get('col', 0) == r.get('col', 0)
        r['gap'] = round(max(0.0, r['box'][1] - before['box'][3]) / usual, 2) if same else None


def _rows_in(part, found, width):
    """The lines of writing in one column (or a whole page), first to last, from what the line detector found
    there. width: the width of the whole page, which the margin is measured by."""
    import linedet
    import qnumbers as qn
    import sheet
    found = without_specks(found)
    slope = slope_of(found)
    found = found + missed_writing(part, found)
    rows = join_lines(sheet.merge_rows([dict(f, text='') for f in found]), slope, part.shape[1])
    a, b = margin_line(rows, width)
    for r in rows:
        y = (r['box'][1] + r['box'][3]) / 2
        r['margin'] = bool(r['box'][0] <= a + b * y + 0.06 * width)
        r['near'] = bool(r['box'][0] <= a + b * y + 0.12 * width)
        r['x'] = round(float((r['box'][0] - (a + b * y)) / width), 4)      # how far right of the margin, as a share of the page
        r['start_y'] = float(r['parts'][0]['left'][1])                      # the height at which the line begins, at its left end
        strip = linedet.straighten(part, r['first']) if r['first'] else None
        word = qn.first_word(strip) if strip is not None else None
        r['wide'] = two_words(strip) if strip is not None else None
        r['number'] = number_word(strip) if strip is not None else None
        r['word'], r['shaped'] = (word[0], bool(word[1])) if word is not None else (None, False)
        r['read'] = None
    return rows


def find_rows(paper):
    """(the paper with its lines level, the lines of writing on it in the order they were written, the x where
    its two columns divide or None). Each line carries what its first word looks like, and 'col': 0, or 1 for
    the right-hand column. A page in two columns is read down the left column, then down the right one."""
    import linedet
    found = linedet.find(paper)
    angle = linedet.tilt(found)                     # the long lines themselves say how far the page is turned
    if 0.15 <= abs(angle) <= 10:
        paper = dp._turn(paper, angle)
        found = linedet.find(paper)
    width = paper.shape[1]
    gutter = gutter_of(paper)
    if gutter:
        halves = []
        for col, (x0, x1) in enumerate(((0, gutter), (gutter, width))):
            part = np.ascontiguousarray(paper[:, x0:x1])
            rows = _rows_in(part, linedet.find(part), width)
            for r in rows:
                r['col'] = col
                r['box'] = [r['box'][0] + x0, r['box'][1], r['box'][2] + x0, r['box'][3]]
                r['points'] = [[x + x0, y] for x, y in r['points']]
            halves.append(rows)
        # two columns of writing, not a drawing or a few labels beside one column
        wide = [float(np.median([r['box'][2] - r['box'][0] for r in rows])) if rows else 0.0 for rows in halves]
        if min(len(rows) for rows in halves) >= 4 and min(wide) >= 0.15 * width:
            return paper, halves[0] + halves[1], gutter
    rows = _rows_in(paper, found, width)
    for r in rows:
        r['col'] = 0
    return paper, rows, None


def mark_page_numbers(rows, shape):
    """Marks (r['skip']) a page number: a short piece of writing alone at the very top or bottom of the page
    (its middle in the first or last 6%), away from the margin, with no line beside it."""
    h, w = shape[:2]
    for r in rows:
        x0, y0, x1, y1 = r['box']
        middle = (y0 + y1) / 2
        if not (middle < 0.06 * h or middle > 0.94 * h) or (x1 - x0) > 0.08 * w or r['margin']:
            continue
        beside = any(o is not r and min(o['box'][3], y1) - max(o['box'][1], y0) > 0.3 * (y1 - y0) for o in rows)
        if not beside:
            r['skip'] = 'page number'


# what a page number reads as: "2", "- 2 -", "(2)", "Page 2", "Pg. 2", "2/4", "2 of 4", "P.T.O."
PAGE_NUMBER_RE = re.compile(r'^[\s\-–—.()\[\]|~]*(?:(?:page|pg|p)[\s.:\-]*)?\d{1,3}(?:\s*(?:/|of)\s*\d{1,3})?[\s\-–—.()\[\]|~]*$'
                            r'|^[\W_]*p[\W_]*t[\W_]*o[\W_]*$', re.I)
HEADING_RE = re.compile(r'^\W*(sect|sec\b|part\b)', re.I)       # the first word is cut short now and then: "SECTIC"


def mark_headings(rows, widths):
    """Marks (r['skip']) a heading the student copied from the paper: a short line that begins with "SECTION"
    (or "PART" in capitals). It belongs to no answer and does not end the answer above it. Needs read_anchors."""
    for r in rows:
        text = (r.get('anchor') or '').strip()
        if r.get('skip') == 'page number' and (r.get('conf') or 0) >= 0.3 and text and not PAGE_NUMBER_RE.match(text):
            r['skip'] = None                                    # "= 4" alone at the foot of the page is the end of an answer
        if r.get('skip') or (r.get('conf') or 0) < 0.5 or not HEADING_RE.match(text):
            continue
        if text.lower().lstrip('\'"([').startswith('part') and not text.strip('\'"([')[:4].isupper():
            continue
        if (r['box'][2] - r['box'][0]) <= 0.4 * widths[r['page']]:
            r['skip'] = 'heading'


def struck(paper, box, usual):
    """True where one stroke is drawn through the whole line of writing: the student crossed it out.
    The stroke runs through the middle of the letters and the letters touch it on both sides. An underline
    lies under them, the bar of a fraction has air above and below, a table's rule lies between the lines."""
    x0, y0, x1, y1 = (int(round(v)) for v in box)
    if (y1 - y0) > 2.2 * usual or (x1 - x0) < 2.5 * usual:
        return False
    ink = (paper[y0:y1, x0:x1].min(axis=2) < 250).astype(np.uint8)
    cols, lines = np.flatnonzero(ink.any(axis=0)), np.flatnonzero(ink.any(axis=1))
    if not len(cols):
        return False
    wide, top, tall = int(cols[-1] - cols[0] + 1), int(lines[0]), int(lines[-1] - lines[0] + 1)
    found = cv2.HoughLinesP(ink * 255, 1, np.pi / 360, threshold=max(20, int(0.4 * wide)), minLineLength=int(0.85 * wide), maxLineGap=3)
    for xa, ya, xb, yb in (found.reshape(-1, 4) if found is not None else []):
        if xb == xa or abs((yb - ya) / (xb - xa)) > 0.12:
            continue
        if not 0.25 <= ((ya + yb) / 2 - top) / max(tall, 1) <= 0.75:
            continue
        xs = np.arange(min(xa, xb), max(xa, xb) + 1)
        ys = (ya + (xs - xa) * (yb - ya) / (xb - xa)).round().astype(int)
        above = ink[np.clip(ys - 6, 0, ink.shape[0] - 1), xs] > 0
        below = ink[np.clip(ys + 6, 0, ink.shape[0] - 1), xs] > 0
        # letters on both sides of the stroke for a third of its length. The headline of Hindi writing has little
        # above it (measured 0.13 and 0.25 on the Hindi test sheet; struck lines 0.43 to 0.57)
        if above.mean() >= 0.3 and below.mean() >= 0.3:
            return True
    return False


def mark_crossed(paper, rows):
    """Marks (r['crossed']) the lines the student crossed out with one stroke."""
    if not rows:
        return
    usual = float(np.median([r['box'][3] - r['box'][1] for r in rows]))
    for r in rows:
        r['crossed'] = struck(paper, r['box'], usual)


def two_words(strip):
    """The start of a line wide enough for "Ans 12." or "Q. 7 (a)": four line heights."""
    h = strip.shape[0]
    gray = cv2.cvtColor(strip, cv2.COLOR_BGR2GRAY) if strip.ndim == 3 else strip
    xs = np.flatnonzero((gray < 200).sum(0) > 0)
    start = int(xs[0]) if len(xs) else 0
    return strip[:, max(0, start - 4):start + int(4 * h)]


def number_word(strip):
    """The start of a line with digits that stand apart kept together ("1 1 .", "2 3."), or None where that is
    no more than the first word. The first word ends at a gap of a third of the line height, and a student who
    writes "11" as two strokes with air between them gets only "1" read."""
    h = strip.shape[0]
    gray = cv2.cvtColor(strip, cv2.COLOR_BGR2GRAY) if strip.ndim == 3 else strip
    _, ink = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    body = ink[int(h * 0.1):int(h * 0.9)] > 0
    cols = body.sum(0) > max(1, h * 0.04)
    xs = np.flatnonzero(cols)
    if not len(xs):
        return None
    chunks, start, end = [], int(xs[0]), int(xs[0])
    for x in xs[1:]:
        if x - end > 0.28 * h and end - start > 0.15 * h:
            chunks.append((start, end))
            start = int(x)
        end = int(x)
    chunks.append((start, end))
    first, last = chunks[0], chunks[0]
    if last[1] - first[0] >= 0.7 * h:
        return None                              # a word, not a digit
    took = 0
    for a, b in chunks[1:]:
        if a - last[1] > 0.85 * h or b - a > 0.7 * h or b - first[0] > 2.4 * h:
            break
        last, took = (a, b), took + 1
        rows = np.flatnonzero(body[:, a:b + 1].sum(1) > 0)
        if len(rows) and rows[-1] - rows[0] < 0.3 * h:
            break                                # a full stop: the number ends here
    if not took:
        return None
    return strip[:, max(0, first[0] - 4):last[1] + 5]


PREFIX_RE = question_rules.PREFIX_ALONE_RE


def read_anchors(rows, on_read=lambda done, of: None):
    """For the hybrid splitter: what stands at the start of every line. The first word of each line is read;
    where it is "Q" or "Ans" alone, two words; where a margin line shows no marker, once more as plain black on
    white; where digits stand apart, all of them together. Fills anchor, conf, ink, ink_conf, ext, ext_conf."""
    import qnumbers as qn
    import reader
    import sequence
    have = [r for r in rows if r['word'] is not None]
    if not have:
        return 0
    for r, (text, conf) in zip(have, reader.read([r['word'] for r in have], max_new_tokens=10, on_line=lambda done: on_read(done, len(have)))):
        r['anchor'], r['conf'], r['seen'] = text, float(conf), text
    wide = [r for r in have if PREFIX_RE.match(r['anchor'] or '') and r['wide'] is not None]
    for r, (text, conf) in zip(wide, reader.read([r['wide'] for r in wide], max_new_tokens=14) if wide else []):
        r['anchor'], r['conf'], r['seen'] = text, float(conf), text
    again = [r for r in have if r['margin'] and not (r['conf'] >= 0.5 and sequence.marker(r['anchor'], r['shaped']))]
    for r, (text, conf) in zip(again, reader.read([qn.ink_only(r['word']) for r in again], max_new_tokens=10) if again else []):
        r['ink'], r['ink_conf'] = text, float(conf)
    apart = [r for r in have if r.get('number') is not None and r['near']]
    for r, (text, conf) in zip(apart, reader.read([r['number'] for r in apart], max_new_tokens=10) if apart else []):
        r['ext'], r['ext_conf'] = re.sub(r'(?<=\d)\s+(?=\d)', '', text or ''), float(conf)       # "1 1": the digits of one number
    # what follows a number that has no full stop or bracket, or a dash, after it: "3 contd." is more of answer 3,
    # "12 cm" and "7 - 3 = 4" are working. (A reading takes seconds, so "7." and "7)" are not read again.)
    numbered = [r for r in have if r['near'] and r['wide'] is not None and 'wide_text' not in r and not PREFIX_RE.match(r['anchor'] or '')
                and any(re.match(r'^\W*\d{1,3}\s*[-–]?$', (r.get(k) or '').translate(question_rules.DIGITS).strip()) for k in ('anchor', 'ink', 'ext'))]
    for r, (text, conf) in zip(numbered, reader.read([r['wide'] for r in numbered], max_new_tokens=14) if numbered else []):
        r['wide_text'], r['wide_conf'] = text, float(conf)
    return len(have) + len(wide) + len(again) + len(apart) + len(numbered)


def decide_hybrid(rows, paper):
    """The hybrid splitter's decision for every line (sequence.py), in the shape numbering.number_rows gives,
    with the part of the question and the key of the answer picture. A line whose second-best choice is nearly
    as good as the best is marked for a look."""
    import sequence
    centres = [(r['box'][1] + r['box'][3]) / 2 for r in rows]
    steps = [b - a for (a, b), (r1, r2) in zip(zip(centres, centres[1:]), zip(rows, rows[1:])) if r1['page'] == r2['page'] and r1.get('col', 0) == r2.get('col', 0) and b > a]
    usual = float(np.median(steps)) if steps else 1.0
    lines = []
    for i, r in enumerate(rows):
        top = i == 0 or rows[i - 1]['page'] != r['page'] or rows[i - 1].get('col', 0) != r.get('col', 0)
        lines.append({'id': i, 'page': r['page'], 'x': r['x'], 'gap': None if top else round((centres[i] - centres[i - 1]) / usual, 2),
                      'margin': r['margin'], 'near': r['near'], 'shaped': r['shaped'], 'anchor': r.get('anchor'), 'conf': r.get('conf', 0.0),
                      'ink': r.get('ink'), 'ink_conf': r.get('ink_conf'), 'ext': r.get('ext'), 'ext_conf': r.get('ext_conf')})
    by_id = {q['id']: q for q in paper}
    out = []
    for d in sequence.solve(lines, paper):
        q = by_id.get(d['q'])
        note = d['note']
        if not note and d['doubt'] < 0.5:
            note = 'not sure this answer starts here' if d['starts'] else 'a line here may start another question'
        out.append({'question': q['n'] if q else None, 'part': (q['part'] or None) if q else None, 'key': d['q'], 'starts': d['starts'], 'note': note})
    return out


def second_opinion(rows, paper, decided):
    """Marks every line the best-path search (sequence.py) would file under another question than the rule
    book did, and returns how many there are. Crossed-out lines and headings are not compared."""
    differ = 0
    for r, d, o in zip(rows, decided, decide_hybrid(rows, paper)):
        if r.get('crossed') or r.get('skip') or d['key'] == o['key']:
            continue
        differ += 1
        where = f"question {o['key']}" if o['key'] is not None else 'no question'
        d['note'] = d['note'] or f'the second check puts this line under {where}'
    return differ


def read_numbers(rows, on_read=lambda done, of: None):
    """Reads the first word of the lines that may start with a number (margin lines, and any line whose first
    word is as narrow as a number). A miss is read once more as plain black on white."""
    import qnumbers as qn
    import reader
    todo = [r for r in rows if r['word'] is not None and (r['margin'] or r['shaped'])]
    if not todo:
        return 0
    missed = []
    first = reader.read([r['word'] for r in todo], max_new_tokens=10, on_line=lambda done: on_read(done, len(todo)))
    for r, (text, conf) in zip(todo, first):
        r['seen'] = text
        number = qn.parse(text, r['shaped']) if conf >= 0.5 else None
        if number:
            r['read'] = int(number)
        elif r['margin']:
            missed.append(r)
    if missed:
        again = reader.read([qn.ink_only(r['word']) for r in missed], max_new_tokens=10)
        for r, (text, conf) in zip(missed, again):
            number = qn.parse(text, r['shaped']) if conf >= 0.5 else None
            if number:
                r['read'], r['seen'] = int(number), text
    return len(todo) + len(missed)


def ink_owners(paper, rows):
    """For every pixel of ink, the index of the line it belongs to (-1: paper; -2: a speck far from all
    writing, left out).

    A stroke that lies in one line's outline goes to that line whole, tail and all. Where the writing of two
    lines touches, the joined strokes are divided: every pixel goes to the line whose outline it is in, or
    nearest to. So a word never moves to the answer below because one of its letters touches it.
    """
    h, w = paper.shape[:2]
    ink = paper.min(axis=2) < 250
    owner = np.full((h, w), -1, np.int32)
    if not rows:
        return owner
    boxes = np.full((h, w), -1, np.int32)
    best = np.full((h, w), np.inf, np.float32)
    yy = np.arange(h, dtype=np.float32)[:, None]
    for i, r in enumerate(rows):            # the detector's own outline of each part of the line
        for quad in np.array(r['points'], np.float32).reshape(-1, 4, 2):
            q = quad.round().astype(np.int32)
            x0, y0 = max(0, int(q[:, 0].min())), max(0, int(q[:, 1].min()))
            x1, y1 = min(w, int(q[:, 0].max()) + 1), min(h, int(q[:, 1].max()) + 1)
            if x1 <= x0 or y1 <= y0:
                continue
            inside = np.zeros((y1 - y0, x1 - x0), np.uint8)
            cv2.fillPoly(inside, [q - np.array([x0, y0])], 1)
            # where two outlines overlap, the pixel is the line's whose middle is nearer
            off = np.broadcast_to(np.abs(yy[y0:y1] - quad[:, 1].mean()) / max(1.0, float(np.ptp(quad[:, 1]))), inside.shape)
            take = (inside > 0) & (off < best[y0:y1, x0:x1])
            best[y0:y1, x0:x1][take] = off[take]
            boxes[y0:y1, x0:x1][take] = i
    outside = boxes < 0
    if outside.all():
        return owner
    far, lab = cv2.distanceTransformWithLabels(outside.astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    lut = np.zeros(int(lab.max()) + 1, np.int32)
    lut[lab[~outside]] = boxes[~outside]
    nearest = lut[lab]                      # every pixel: the line whose outline is nearest (its own, inside one)

    count, labels, stats, _ = cv2.connectedComponentsWithStats(cv2.dilate(ink.astype(np.uint8), np.ones((3, 3), np.uint8)), connectivity=8)
    comp = labels[ink]
    votes = np.zeros((count, len(rows)), np.int64)
    in_box = ~outside[ink]
    np.add.at(votes, (comp[in_box], boxes[ink][in_box]), 1)
    near_votes = np.zeros((count, len(rows)), np.int64)
    np.add.at(near_votes, (comp, nearest[ink]), 1)
    closest = np.full(count, np.inf)
    np.minimum.at(closest, comp, far[ink])
    heights = np.array([r['box'][3] - r['box'][1] for r in rows], np.float64)

    whole = np.full(count, -1, np.int32)    # the line a stroke goes to as one piece; -1: divide it by pixel
    for c in range(1, count):
        inside_total = votes[c].sum()
        if inside_total == 0:               # in no outline at all
            line = int(near_votes[c].argmax())
            # dirt: a few pixels, or a blob no larger than a full stop
            speck = stats[c, cv2.CC_STAT_AREA] < 0.02 * heights[line] ** 2 or max(stats[c, cv2.CC_STAT_WIDTH], stats[c, cv2.CC_STAT_HEIGHT]) < 0.3 * heights[line]
            whole[c] = -2 if speck and closest[c] > 1.5 * heights[line] else line
        elif votes[c].max() >= 0.85 * inside_total:
            whole[c] = int(votes[c].argmax())
    piecewise = whole[labels] == -1
    owner = np.where(piecewise, nearest, whole[labels]).astype(np.int32)
    owner[~ink] = -1
    return owner


def cut_out(paper, owner, wanted, pad=14):
    """The ink of the wanted lines alone on white, cut close. None when there is no ink."""
    mask = np.isin(owner, wanted)
    ys, xs = np.nonzero(mask)
    if not len(ys):
        return None
    y0, y1 = max(0, ys.min() - pad), min(paper.shape[0], ys.max() + pad + 1)
    x0, x1 = max(0, xs.min() - pad), min(paper.shape[1], xs.max() + pad + 1)
    soft = cv2.dilate(mask[y0:y1, x0:x1].astype(np.uint8), np.ones((3, 3), np.uint8)) > 0   # keep the soft edge
    piece = np.full((y1 - y0, x1 - x0, 3), 255, np.uint8)
    piece[soft] = paper[y0:y1, x0:x1][soft]
    return piece, [int(x0), int(y0), int(x1), int(y1)]


def stack(pieces):
    width = max(p.shape[1] for p in pieces)
    out = []
    for i, p in enumerate(pieces):
        if i:
            out.append(np.full((10, width, 3), 255, np.uint8))
        out.append(cv2.copyMakeBorder(p, 0, 0, 0, width - p.shape[1], cv2.BORDER_CONSTANT, value=(255, 255, 255)))
    return np.vstack(out)


def split_files(files, out_dir, total=None, report=lambda fraction, stage: None, questions=None):
    """files: one PDF, or page images in order. Returns what worker.py prints (see worker.py "split").
    questions: the labels of the paper's questions in order ("7", "8a", "8b"); total: its highest number.
    The lines are decided by the rule book (question_rules.py); sequence.py, a best-path search over the same
    readings, marks the lines it would file elsewhere. Without the paper's questions (or with SPLITTER=numbers)
    numbering.py decides from the numbers alone."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    for old in list(out.glob('page-*.png')) + list(out.glob('split-*.png')) + list(out.glob('answer-*.png')):
        old.unlink()
    images = [image for f in files for _, image in dp.load_pages(f)]
    if not images:
        raise ValueError('The file has no pages.')
    pages, all_rows = [], []
    for number, image in enumerate(images):
        report(0.02 + 0.28 * number / len(images), f'Cleaning page {number + 1} of {len(images)}')
        whole, info = dp.convert(image)
        for paper in spread_halves(without_edge_strips(whole)):        # an open booklet in one picture is two pages
            paper, rows, gutter = find_rows(paper)
            mark_page_numbers(rows, paper.shape)
            mark_gaps(rows)
            if not info.get('ruled'):               # what is left of a printed rule could pass for a stroke through a line
                mark_crossed(paper, rows)
            for r in rows:
                r['page'], r['index'] = len(pages), len(all_rows)
                all_rows.append(r)
            pages.append({'paper': paper, 'rows': rows, 'gutter': gutter, 'turned': info['turned'], 'flattened': info['flattened']})
    if not all_rows:
        raise ValueError('No writing was found on this sheet. Check that the right file was uploaded.')
    report(0.32, 'Reading the question numbers')
    asked = question_rules.paper_of(questions or total) if (questions or total) and os.environ.get('SPLITTER') != 'numbers' else None
    differ = None
    reading = lambda done, of: report(0.32 + 0.52 * done / max(of, 1), f'Reading the question numbers ({done} of {of})')
    if asked:                                       # the rule book decides; the best-path search only marks where it differs
        reads = read_anchors(all_rows, reading)
        mark_headings(all_rows, [p['paper'].shape[1] for p in pages])
        decided = question_rules.decide(all_rows, asked)
        differ = second_opinion(all_rows, asked, decided)
    else:                                           # the paper's questions are not known: the numbers alone
        reads = read_numbers(all_rows, reading)
        decided = [dict(d, part=None, key=None if d['question'] is None else str(d['question'])) for d in numbering.number_rows(all_rows, total=total)]
    for r, d in zip(all_rows, decided):
        r.update(question=d['question'], part=d['part'], key=d['key'], starts=d['starts'], note=d['note'])
    kept = ('page', 'col', 'box', 'x', 'margin', 'near', 'shaped', 'anchor', 'conf', 'ink', 'ink_conf', 'ext', 'ext_conf', 'wide_text', 'wide_conf', 'crossed', 'skip', 'gap',
            'question', 'part', 'key', 'starts', 'note')
    (out / 'split-lines.json').write_text(json.dumps([{k: r.get(k) for k in kept} for r in all_rows], ensure_ascii=False, default=float), encoding='utf8')
    blank = set()                                   # a number with nothing written after it: the answer was left blank
    for i, r in enumerate(all_rows):
        alone = i + 1 == len(all_rows) or all_rows[i + 1]['starts'] or all_rows[i + 1]['key'] != r['key']
        if asked and r['starts'] and alone and (r['box'][2] - r['box'][0]) < 0.12 * pages[r['page']]['paper'].shape[1] \
                and not any(o is not r and o['key'] == r['key'] for o in all_rows):
            blank.add(r['key'])
            r['note'] = r['note'] or 'nothing is written under this number'

    report(0.86, 'Cutting out the answers')
    blocks = {}                                     # key -> block, in the order of first appearance
    for number, page in enumerate(pages, 1):
        paper = page['paper']
        h, w = paper.shape[:2]
        owner = ink_owners(paper, page['rows'])
        canvas = paper.copy()
        groups = []                                 # (key, lines): the lines of one answer that follow one another in one column
        for i, r in enumerate(page['rows']):
            before = page['rows'][i - 1] if i else None
            if before is not None and before['key'] == r['key'] and before.get('col', 0) == r.get('col', 0):
                groups[-1][1].append(i)
            else:                                   # an answer taken up again further down, or in the next column, is a piece of its own
                groups.append((r['key'], [i]))
        for answer, idx in groups:
            q, part = page['rows'][idx[0]]['question'], page['rows'][idx[0]]['part']
            cut = cut_out(paper, owner, idx)
            if cut is None:
                continue
            piece, box = cut
            key = 'unnumbered' if answer is None else answer
            block = blocks.setdefault(key, {'question': q, 'part': part, 'key': key, 'pages': [], 'lines': 0, 'notes': [], 'pieces': [], 'boxes': []})
            if number not in block['pages']:
                block['pages'].append(number)
            block['lines'] += len(idx)
            block['notes'] += [page['rows'][i]['note'] for i in idx if page['rows'][i]['note']]
            block['pieces'].append(piece)
            block['boxes'].append({'page': number, 'box': [round(box[0] / w, 4), round(box[1] / h, 4), round(box[2] / w, 4), round(box[3] / h, 4)]})
            colour = COLOURS[(q or 0) % len(COLOURS)]
            cv2.rectangle(canvas, (box[0], box[1]), (box[2] - 1, box[3] - 1), colour, 3)
            flag = '' if not any(page['rows'][i]['note'] for i in idx) else ' *'
            cv2.putText(canvas, f'Q{key}{flag}', (max(box[0] + 6, box[2] - 170), box[1] + 34), cv2.FONT_HERSHEY_SIMPLEX, 1.0, colour, 3)
        page['left_out'] = int((owner == -2).sum())
        dp.save(out / f'page-{number}.png', paper)
        dp.save(out / f'split-{number}.png', canvas)

    listing, sent = [], 0
    for key, block in blocks.items():
        picture = stack(block.pop('pieces'))
        dp.save(out / f'answer-{key}.png', picture)
        sent += picture.shape[0] * picture.shape[1]
        block.update(file=f'answer-{key}', width=int(picture.shape[1]), height=int(picture.shape[0]),
                     notes=sorted(set(block['notes'])), blank=key in blank, crossedOut=key == 'crossed-out')
        listing.append(block)
    whole = sum(p['paper'].shape[0] * p['paper'].shape[1] for p in pages)
    return {
        'pages': len(pages),
        'pageInfo': [{'turned': p['turned'], 'flattened': p['flattened'], 'width': int(p['paper'].shape[1]),
                      'height': int(p['paper'].shape[0]), 'lines': len(p['rows'])} for p in pages],
        'splitter': 'rules' if asked else 'numbers',
        'splitterNote': None,
        'linesInDoubt': differ,
        'columns': [2 if p['gutter'] else 1 for p in pages],
        'linesSetAside': {'crossedOut': sum(1 for r in all_rows if r.get('crossed')), 'headings': sum(1 for r in all_rows if r.get('skip'))},
        'numbersRead': reads,
        'specksLeftOut': sum(p['left_out'] for p in pages),
        'blocks': listing,
        'pixels': {'pages': whole, 'answers': sent, 'share': round(sent / max(whole, 1), 3)},
    }
