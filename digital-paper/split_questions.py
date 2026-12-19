"""A handwritten answer sheet -> one picture per answer, each under its question number.

    python split_questions.py <sheet.pdf or image> [...] [--out DIR] [--total N] [--no-deskew]

  --total N   the highest question number of the paper, when known (a "27" on a 25-question paper is refused)

Steps, per sheet (a PDF is one sheet; its pages follow one another):
  1. every page becomes a digital paper (digital_paper.py)
  2. the app's line detector finds the lines of writing
  3. only the first word of a line that starts at the margin is read, with the app's reader
  4. numbering.py decides which of those numbers start a question
  5. every stroke of ink goes to the answer of the line it lies on: nothing is left out, nothing is in two answers

Written to <out>/<sheet>/:
  q<number>.png             the answer as one picture (its parts from several pages one under the other)
  <page>-split.jpg          the page with the answers outlined, to check by eye
  blocks.json               every answer: question, pages, lines, notes, size
"""
import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'answergrade' / 'backend' / 'ai'))
import digital_paper as dp  # noqa: E402
import numbering  # noqa: E402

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


def find_rows(paper):
    """(the paper with its lines level, the lines of writing on it from first to last). Each line carries
    what its first word looks like."""
    import linedet
    import qnumbers as qn
    import sheet
    found = linedet.find(paper)
    angle = linedet.tilt(found)                     # the long lines themselves say how far the page is turned
    if 0.15 <= abs(angle) <= 10:
        paper = dp._turn(paper, angle)
        found = linedet.find(paper)
    found = without_specks(found)
    slope = slope_of(found)
    found = found + missed_writing(paper, found)
    rows = join_lines(sheet.merge_rows([dict(f, text='') for f in found]), slope, paper.shape[1])
    width = paper.shape[1]
    a, b = margin_line(rows, width)
    for r in rows:
        y = (r['box'][1] + r['box'][3]) / 2
        r['margin'] = bool(r['box'][0] <= a + b * y + 0.06 * width)
        r['near'] = bool(r['box'][0] <= a + b * y + 0.12 * width)
        word = qn.first_word(linedet.straighten(paper, r['first'])) if r['first'] else None
        r['word'], r['shaped'] = (word[0], bool(word[1])) if word is not None else (None, False)
        r['read'] = None
    return paper, rows


KEPT = HERE / 'out' / 'readings.json'


def read_kept(reader, crops):
    """reader.read, but a crop that was read before is not read again (out/readings.json)."""
    import hashlib
    kept = json.loads(KEPT.read_text(encoding='utf8')) if KEPT.is_file() else {}
    keys = [hashlib.sha1(repr(c.shape).encode() + c.tobytes()).hexdigest() for c in crops]
    new = [i for i, k in enumerate(keys) if k not in kept]
    if new:
        for i, (text, conf) in zip(new, reader.read([crops[i] for i in new], max_new_tokens=10)):
            kept[keys[i]] = [text, conf]
        KEPT.parent.mkdir(parents=True, exist_ok=True)
        KEPT.write_text(json.dumps(kept, ensure_ascii=False), encoding='utf8')
    return [tuple(kept[k]) for k in keys]


def read_numbers(rows):
    """Reads the first word of the lines that may start with a number (margin lines, and any line whose first
    word is as narrow as a number). A miss is read once more as plain black on white."""
    import qnumbers as qn
    import reader
    todo = [r for r in rows if r['word'] is not None and (r['margin'] or r['shaped'])]
    if not todo:
        return 0
    missed = []
    for r, (text, conf) in zip(todo, read_kept(reader, [r['word'] for r in todo])):
        r['seen'] = text
        number = qn.parse(text, r['shaped']) if conf >= 0.5 else None
        if number:
            r['read'] = int(number)
        elif r['margin']:
            missed.append(r)
    if missed:
        again = read_kept(reader, [qn.ink_only(r['word']) for r in missed])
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


def split_sheet(path, out_dir, total=None, deskew=True, report=print):
    """Returns {'sheet', 'pages': [{'name','rows':[...]}], 'blocks': [...], 'pixels': {...}}."""
    path = Path(path)
    folder = Path(out_dir) / path.stem
    folder.mkdir(parents=True, exist_ok=True)
    pages, all_rows = [], []
    for index, (name, image) in enumerate(dp.load_pages(path)):
        paper, info = dp.convert(image, deskew=deskew)
        paper, rows = find_rows(paper)
        for r in rows:
            r['page'] = index
        pages.append({'name': name, 'paper': paper, 'rows': rows, 'turned': info['turned'], 'flattened': info['flattened']})
        all_rows += rows
    reads = read_numbers(all_rows)
    decided = numbering.number_rows(all_rows, total=total)
    for r, d in zip(all_rows, decided):
        r.update(question=d['question'], starts=d['starts'], note=d['note'])

    blocks = {}                                     # question -> block, in the order of first appearance
    for page in pages:
        owner = ink_owners(page['paper'], page['rows'])
        canvas = page['paper'].copy()
        groups = {}
        for i, r in enumerate(page['rows']):
            groups.setdefault(r['question'], []).append(i)
        for q, idx in groups.items():
            cut = cut_out(page['paper'], owner, idx)
            if cut is None:
                continue
            piece, box = cut
            key = 'unnumbered' if q is None else str(q)
            block = blocks.setdefault(key, {'question': q, 'pages': [], 'lines': 0, 'notes': [], 'pieces': []})
            block['pages'].append(page['name'])
            block['lines'] += len(idx)
            block['notes'] += [page['rows'][i]['note'] for i in idx if page['rows'][i]['note']]
            block['pieces'].append(piece)
            block.setdefault('boxes', []).append({'page': page['name'], 'box': box})
            colour = COLOURS[(q or 0) % len(COLOURS)]
            cv2.rectangle(canvas, (box[0], box[1]), (box[2] - 1, box[3] - 1), colour, 3)
            flag = '' if not any(page['rows'][i]['note'] for i in idx) else ' *'
            cv2.putText(canvas, f'Q{key}{flag}', (box[2] - 150, box[1] + 34), cv2.FONT_HERSHEY_SIMPLEX, 1.0, colour, 3)
        page['left_out'] = int((owner == -2).sum())
        dp.save(folder / f"{page['name']}-split.jpg", canvas)

    listing, sent = [], 0
    for key, block in blocks.items():
        picture = stack(block.pop('pieces'))
        dp.save(folder / f'q{key}.png', picture)
        sent += picture.shape[0] * picture.shape[1]
        block.update(file=f'q{key}.png', size=[int(picture.shape[1]), int(picture.shape[0])],
                     notes=sorted(set(block['notes'])))
        listing.append(block)
    whole = sum(p['paper'].shape[0] * p['paper'].shape[1] for p in pages)
    result = {
        'sheet': path.name, 'numbers_read': reads, 'specks_left_out_pixels': sum(p['left_out'] for p in pages),
        'pages': [{'name': p['name'], 'turned': p['turned'],
                   'rows': [{'box': [round(v) for v in r['box']], 'question': r['question'], 'starts': r['starts'],
                             'note': r['note'], 'read': r['read'], 'seen': r.get('seen'), 'margin': r['margin']}
                            for r in p['rows']]} for p in pages],
        'blocks': listing,
        'pixels': {'whole_pages': whole, 'answer_pictures': sent, 'share': round(sent / max(whole, 1), 3)},
    }
    (folder / 'blocks.json').write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding='utf8')
    report(f"{path.name}: {len(listing)} answers, {reads} small readings, "
           f"pictures are {result['pixels']['share']:.0%} of the pages' pixels -> {folder}")
    return result


def main():
    parser = argparse.ArgumentParser(description='A handwritten answer sheet -> one picture per answer.')
    parser.add_argument('inputs', nargs='+')
    parser.add_argument('--out', default=str(HERE / 'out' / 'split'))
    parser.add_argument('--total', type=int)
    parser.add_argument('--no-deskew', action='store_true')
    args = parser.parse_args()
    for item in args.inputs:
        result = split_sheet(item, args.out, total=args.total, deskew=not args.no_deskew)
        for b in result['blocks']:
            print(f"  Q{b['question']}: {b['lines']} lines, {b['size'][0]}x{b['size'][1]}"
                  + (f"  [{', '.join(b['notes'])}]" if b['notes'] else ''))


if __name__ == '__main__':
    main()
