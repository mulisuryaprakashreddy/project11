"""Cuts one answer into its pieces (a line of words, a line of working, a formula, a matrix) with three experts,
each where it is good. Chosen with CUTTER=hybrid (the default); CUTTER=rules is the older cutting (the line
detector's boxes put together by joining rules, extract.rule_rows).

  1  layout model (PP-DocLayoutV3)   a matrix or determinant is one piece: the rows of tall brackets (3.5 x H and
                                     more) inside a region it calls a formula. Its ink is taken out first.
  2  slicer (OpenCV, no model)       everything else. The ink is widened by 3.0 x H sideways and 0.45 x H up and
                                     down, so the words of a line and the parts of a fraction grow into one blob
                                     and two lines do not. Every blob is a piece.
  3  line detector (PP-OCRv6 det)    only for a blob taller than 2.2 x H: when the detector saw lines one above
                                     the other in it, it is divided, unless a fraction bar lies between them:
                                     along the empty row between the lines, or, where the lines slant or touch
                                     (Hindi and Telugu marks above and below reach into the next line), into
                                     the detector's own tilted boxes.
  4  shadows                         a faint streak down the side of the page is taken out before slicing; a very
                                     tall box with hardly any ink, and slivers, are dropped.

H is the middle height of the student's signs in this answer, so the cutting follows large and small writing.

Measured on 8 December 2026 against the joining rules: 108 labelled formulas cut out whole 91% against 77%, and
read right in every sign by TexTeller 70% against 57%; 55 lines on three real pages of maths notes whole 93%
against 78%, and on two more pages not looked at before 86% against 81%. Still wrong: a large matrix with round
brackets is cut into rows, and lines whose letters touch can stay joined.
"""
import cv2
import numpy as np

WIDE, HIGH = 3.0, 0.45      # the widening, in H
TALL = 2.2                  # a blob taller than this many H may be two lines
FORMULA = 3.0               # a piece taller than this many H, and built in two directions, is a formula
BRACKET = 3.5               # a bracket of a matrix, or the bar of a determinant, is at least this many H tall


def writing(picture):
    """(ink without page-edge shadows and ruled lines, H). H is 0 when nothing is written.
    A shadow is judged against the writing, not against the picture: a one-word answer fills its picture."""
    ink = (cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY) < 160).astype(np.uint8)
    high, wide = ink.shape
    count, labels, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    signs = [n for n in range(1, count) if stats[n][4] >= 12 and stats[n][3] >= 8]
    if not signs:
        return ink, 0.0
    H = float(np.median([stats[n][3] for n in signs]))
    heights = []
    for n in signs:
        x, y, w, h, _ = stats[n]
        edge = x <= 2 or y <= 2 or x + w >= wide - 2 or y + h >= high - 2
        # only a streak or a ruled line at the edge of the picture is a shadow: tall and thin, or long and flat
        shadow = (edge and ((h > 6 * H and w < 0.25 * h) or (w > 15 * H and h < 0.6 * H))) or (w > 0.9 * wide and h < 0.6 * H)
        if shadow:
            ink[labels == n] = 0
        else:
            heights.append(h)
    return ink, (float(np.median(heights)) if heights else 0.0)


def components(ink):
    count, labels, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    return labels, [(n, *[int(v) for v in stats[n][:4]]) for n in range(1, count)]


def locked(regions, parts, H):
    """Boxes of matrices and determinants: the rows of tall brackets inside a formula region of the layout model."""
    out = []
    for r in sorted((r for r in regions if r['kind'] == 'formula' and r['score'] >= 0.45), key=lambda r: -r['score']):
        x0, y0, x1, y1 = r['box']
        tall = sorted((y, y + h) for _, x, y, w, h in parts if h >= BRACKET * H and w <= 0.5 * h + H
                      and x >= x0 - H and x + w <= x1 + H and y >= y0 - H and y + h <= y1 + H)
        runs = []                                       # brackets side by side are one matrix, or two on one line
        for top, bottom in tall:
            if runs and top < runs[-1][1]:
                runs[-1][1] = max(runs[-1][1], bottom)
            else:
                runs.append([top, bottom])
        for top, bottom in runs:
            box = [max(0, x0), top - 0.3 * H, x1, bottom + 0.3 * H]
            if not any(min(box[3], o[3]) > max(box[1], o[1]) and min(box[2], o[2]) > max(box[0], o[0]) for o in out):
                out.append(box)
    return out


def lines_in(found, box):
    """The line detector's lines that lie in a box, top to bottom: [{'y': middle, 'thick': height of the line
    itself (not of the upright box round a slanting line), 'box', 'points'}]."""
    out = []
    for f in found:
        a, b, c, d = f['box']
        area = max(1e-6, (c - a) * (d - b))
        if max(0, min(c, box[2]) - max(a, box[0])) * max(0, min(d, box[3]) - max(b, box[1])) >= 0.7 * area:
            (_, cy), (w, h), _ = cv2.minAreaRect(np.array(f.get('points') or [[a, b], [c, b], [c, d], [a, d]], np.float32))
            out.append({'y': float(cy), 'thick': float(min(w, h)), 'box': f['box'], 'points': f.get('points')})
    return sorted(out, key=lambda l: l['y'])


def bar_between(parts, box, top, bottom, H):
    """A fraction bar in the box between two rows: a long flat stroke anywhere between them, or a short one in
    the middle half of the gap (a minus sign or the strokes of "=" lie on a row, not between two)."""
    gap = bottom - top
    for _, x, y, w, h in parts:
        if h > 0.4 * H or w < 3 * h or x < box[0] or x + w > box[2] or not top <= y + h / 2 <= bottom:
            continue
        if w >= 2 * H or (w >= 0.8 * H and top + 0.25 * gap <= y + h / 2 <= bottom - 0.25 * gap):
            return True
    return False


def structured(ink, parts, box, found, H):
    """True when a tall piece is built in two directions, as a formula is and a line of words is not: a sign
    much taller than the writing (an integral, a root, a large bracket), a flat stroke with writing above and
    below it (a fraction), or pieces the line detector saw one above the other (a limit with what is under it)."""
    x0, y0, x1, y1 = [int(v) for v in box]
    for _, x, y, w, h in parts:
        if not (x0 <= x + w / 2 <= x1 and y0 <= y + h / 2 <= y1):
            continue
        if h >= 2.6 * H:
            return True
        if w >= 0.6 * H and h <= 0.4 * H and w >= 3 * h and ink[y0:y, x:x + w].any() and ink[y + h:y1, x:x + w].any()                 and y0 + 0.2 * (y1 - y0) <= y + h / 2 <= y1 - 0.2 * (y1 - y0):
            return True
    lines = lines_in(found, box)
    return any(b['y'] - a['y'] >= 0.8 * H for a, b in zip(lines, lines[1:]))


def split_tall(ink, parts, box, found, H):
    """The pieces of a tall blob: [{'box', 'quads'?}]. Lines the detector saw one above the other are divided,
    except across a fraction bar. Where an empty row lies between two lines the blob is cut along it; where the
    lines slant or touch (no empty row), the detector's own tilted boxes are the pieces ('quads')."""
    groups = []                                     # lines at the same height, or tied by a fraction bar
    for line in lines_in(found, box):
        last = groups[-1][-1] if groups else None
        if last and (line['y'] - last['y'] < 0.5 * min(line['thick'], last['thick']) or line['y'] - last['y'] < 0.8 * H
                     or bar_between(parts, box, last['y'], line['y'], H)):
            groups[-1].append(line)
        else:
            groups.append([line])
    if len(groups) < 2:
        return [{'box': box}]
    x0, x1 = int(box[0]), int(box[2])
    cuts = []
    for a, b in zip(groups, groups[1:]):
        top, bottom = int(max(l['y'] for l in a)), int(min(l['y'] for l in b))
        rows = ink[top:bottom, x0:x1].sum(axis=1) if bottom > top else np.array([1])
        low = np.where(rows == rows.min())[0]
        cuts.append((top + int(low[len(low) // 2]), int(rows.min())))
    if all(least == 0 for _, least in cuts):
        out, start = [], int(max(0, box[1]))
        for y in [c for c, _ in cuts] + [int(box[3])]:
            piece = ink[start:y, x0:x1]
            if piece.any():
                ys, xs = np.where(piece)
                out.append({'box': [x0 + int(xs.min()), start + int(ys.min()), x0 + int(xs.max()) + 1, start + int(ys.max()) + 1]})
            start = y
        return out or [{'box': box}]
    out = []
    for g in groups:
        b = [min(l['box'][0] for l in g), min(l['box'][1] for l in g), max(l['box'][2] for l in g), max(l['box'][3] for l in g)]
        out.append({'box': b, 'quads': [l['points'] for l in sorted(g, key=lambda l: l['box'][0]) if l['points']]})
    return out


def number_apart(ink, box, H):
    """[the box of a narrow piece standing apart at the left (a question number in the margin), the box of the
    rest], or None. The formula reader is then given the rest only (sheet.formula_crop)."""
    x0, y0, x1, y1 = [int(v) for v in box]
    columns = ink[y0:y1, x0:x1].any(axis=0)
    gap, least = 0, max(3, int(round(0.5 * H)))
    for x, filled in enumerate(columns):
        gap = 0 if filled else gap + 1
        if gap >= least and columns[:x - gap + 1].any():
            left = ink[y0:y1, x0:x0 + x - gap + 1]
            ys, xs = np.where(left)
            rest = ink[y0:y1, x0 + x:x1]
            if not rest.any() or xs.max() + 1 > 0.25 * (x1 - x0) or xs.max() - xs.min() + 1 > 1.8 * (ys.max() - ys.min() + 1):
                return None
            ry, rx = np.where(rest)
            return [[x0 + int(xs.min()), y0 + int(ys.min()), x0 + int(xs.max()) + 1, y0 + int(ys.max()) + 1],
                    [x0 + x + int(rx.min()), y0 + int(ry.min()), x0 + x + int(rx.max()) + 1, y0 + int(ry.max()) + 1]]
    return None


def pieces(picture, found, regions, drawings=()):
    """([{'box': [x0, y0, x1, y1], 'matrix': bool, 'tall': bool, 'parts': [box, ...]}] top to bottom, the drawings
    that stay drawings), in pixels of the picture. found: the line detector's boxes; regions: everything the layout model found; drawings: boxes
    that are kept as pictures (a piece that lies in one is left out). 'parts' is the question number and the rest when a
    number stands apart at the left of a tall piece, else the box itself; 'quads' (instead) are the line
    detector's tilted boxes, for lines that could not be cut apart along an empty row."""
    ink, H = writing(picture)
    if not H:
        return [], list(drawings)
    high, wide = ink.shape
    labels, parts = components(ink)
    gone = set()
    for n, x, y, w, h in parts:
        streak = h > 6 * H and w < 0.25 * h and (x + w < 0.08 * wide or x > 0.92 * wide)
        if streak:
            ink[labels == n] = 0
            gone.add(n)
    parts = [p for p in parts if p[0] not in gone]
    locks = locked(regions, parts, H)
    rest = ink.copy()
    for box in locks:                                   # a sign whose middle lies in a locked box belongs to it
        for n, x, y, w, h in parts:
            if box[0] <= x + w / 2 <= box[2] and box[1] <= y + h / 2 <= box[3]:
                rest[labels == n] = 0
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(3, int(round(WIDE * H))), max(1, int(round(HIGH * H)))))
    count, _, stats, _ = cv2.connectedComponentsWithStats(cv2.dilate(rest, kernel), connectivity=8)
    pad = int(round(0.3 * H))
    out = []
    for x, y, bw, bh, _ in stats[1:count]:
        own = rest[y:y + bh, x:x + bw]
        if int(own.sum()) < 1.5 * H or own.any(axis=0).sum() < 0.6 * H:      # a dot, a speck
            continue
        ys, xs = np.where(own)
        box = [x + int(xs.min()), y + int(ys.min()), x + int(xs.max()) + 1, y + int(ys.max()) + 1]
        for piece in (split_tall(rest, parts, box, found, H) if box[3] - box[1] > TALL * H else [{'box': box}]):
            x0, y0, x1, y1 = [int(v) for v in piece['box']]
            if piece.get('quads'):                      # lines taken from the line detector, tilted as they are
                out.append({'box': [max(0, x0), max(0, y0), min(wide, x1), min(high, y1)], 'matrix': False, 'tall': False,
                            'parts': [], 'quads': piece['quads']})
                continue
            if (y1 - y0 > 8 * H and rest[y0:y1, x0:x1].mean() < 0.02) or x1 - x0 < 0.6 * H:
                continue
            tall = y1 - y0 > FORMULA * H and structured(rest, parts, piece['box'], found, H)
            apart = number_apart(rest, piece['box'], H) if tall else None
            grown = lambda b: [max(0, b[0] - 4), max(0, b[1] - pad), min(wide, b[2] + 4), min(high, b[3] + pad)]
            out.append({'box': grown(piece['box']), 'matrix': False, 'tall': tall,
                        'parts': [grown(b) for b in apart] if apart else [grown(piece['box'])]})
    for b in locks:
        box = [max(0, int(b[0])), max(0, int(b[1])), min(wide, int(b[2])), min(high, int(b[3]))]
        if ink[box[1]:box[3], box[0]:box[2]].any():
            out.append({'box': box, 'matrix': True, 'tall': True, 'parts': [box]})
    def within(box, d):                               # the share of a piece that lies in a drawing
        area = max(1e-6, (box[2] - box[0]) * (box[3] - box[1]))
        return max(0, min(box[2], d[2]) - max(box[0], d[0])) * max(0, min(box[3], d[3]) - max(box[1], d[1])) / area
    # A "drawing" of the layout model that holds one or two pieces no taller than a line of writing is writing
    # (a one-word answer in Hindi or Telugu is often boxed as a picture): its pieces stay and the drawing goes.
    kept = []
    for d in drawings:
        inside = [p for p in out if within(p['box'], d) >= 0.6]
        if not (0 < len(inside) <= 2 and all(p['box'][3] - p['box'][1] <= FORMULA * H + 2 * pad for p in inside)):
            kept.append(d)
    out = [p for p in out if not any(within(p['box'], d) >= 0.6 for d in kept)]
    return sorted(out, key=lambda p: p['box'][1]), kept
