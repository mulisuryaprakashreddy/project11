"""A student's handwritten sheet -> page images, the lines of writing, and the drawings.

Finding comes first and does not depend on the language: where each line is, where each drawing is.
Three models, all from PaddleOCR:
  PP-OCRv6 text detector  finds where each line of writing is (linedet.py)
  PP-DocLayoutV3          finds drawings and hand-drawn tables (layout.py)
  PaddleOCR-VL-1.6        reads each line, in any of its 111 languages (reader.py)

Reading is chosen by `reader`: paddleocr-vl, or none (nothing is read; the teacher marks from the cut-outs).

Formulas (formulas.py): the pieces of a fraction, a limit or an integral are found as two or three "lines".
They are joined into one formula by their place on the page and read in one go as LaTeX. A line that reads
like a formula ("x^2 + 3x = 10") is read as LaTeX as well. FORMULAS=off in the environment turns this off.
"""
import os
import time
from pathlib import Path

import formulas
import linedet
import ocr
from ingest import MAX_PAGES, RENDER_LONG_SIDE, check_size, figure_boxes

READERS = ('paddleocr-vl', 'none')
# a reading below this is shown to the teacher as unsure
LOW_CONFIDENCE = 0.85
# a plain reading that is one whole formula is kept without a second reading from this confidence on
SURE_INLINE = 0.97


def load_pages(files, out_dir):
    """Every page of the scan as an OpenCV image, also saved as page-N.png."""
    import cv2
    import pymupdf
    images = []
    for path in files:
        with pymupdf.open(path) as doc:
            if doc.needs_pass:
                raise ValueError('Password-protected PDFs are not supported.')
            # counted before anything is drawn, so a 500-page file is refused at once
            if len(images) + len(doc) > MAX_PAGES:
                raise ValueError(f'A sheet can have at most {MAX_PAGES} pages.')
            for page in doc:
                check_size(page)
                scale = min(3, RENDER_LONG_SIDE / max(page.rect.width, page.rect.height))
                pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB, alpha=False)
                images.append(ocr.to_bgr(pix))
    for number, image in enumerate(images, 1):
        cv2.imwrite(str(Path(out_dir) / f'page-{number}.png'), image)
    return images


def merge_rows(found):
    """Text boxes on the same row are one line of writing (a sheet has one column)."""
    rows = []
    for l in sorted(found, key=lambda l: ((l['box'][1] + l['box'][3]) / 2, l['box'][0])):
        x0, y0, x1, y1 = l['box']
        mid, h = (y0 + y1) / 2, y1 - y0
        # same height on the page and side by side: handwriting slants, so two boxes that overlap
        # sideways are two different lines even when their middles are close
        def beside(r):
            if abs(r['mid'] - mid) >= 0.5 * min(r['h'], h):
                return False
            for p in r['parts']:
                overlap = min(p['box'][2], x1) - max(p['box'][0], x0)
                if overlap > 0.1 * min(p['box'][2] - p['box'][0], x1 - x0):
                    return False
            return True
        row = next((r for r in rows if beside(r)), None)
        if row is None:
            rows.append({'mid': mid, 'h': h, 'parts': [l]})
        else:
            row['parts'].append(l)
    lines = []
    for r in rows:
        parts = sorted(r['parts'], key=lambda p: p['box'][0])
        lines.append({
            'box': [min(p['box'][0] for p in parts), min(p['box'][1] for p in parts), max(p['box'][2] for p in parts), max(p['box'][3] for p in parts)],
            'ocrText': ' '.join(p['text'] for p in parts).strip(),
            'score': min(p['score'] for p in parts),
            'points': [pt for p in parts for pt in p.get('points', [])],
            # the box the line starts with: where a question number is written
            'first': parts[0].get('points') or [],
            # a part that was put together from the pieces of a formula (formulas.fuse)
            **({'stacked': True} if any(p.get('stacked') for p in parts) else {}),
        })
    return sorted(lines, key=lambda l: l['box'][1])


def inside(inner, outer, share=0.6):
    x0, y0 = max(inner[0], outer[0]), max(inner[1], outer[1])
    x1, y1 = min(inner[2], outer[2]), min(inner[3], outer[3])
    area = max(0, x1 - x0) * max(0, y1 - y0)
    return area >= share * max(1, (inner[2] - inner[0]) * (inner[3] - inner[1]))


def overlap(a, b):
    """Share of box b that box a covers."""
    x0, y0, x1, y1 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    return max(0, x1 - x0) * max(0, y1 - y0) / max(1, (b[2] - b[0]) * (b[3] - b[1]))


def merge_drawings(boxes, share=0.6):
    """One box per drawing.

    The layout model often reports the same drawing twice (once as a figure and once as a chart or table, or a
    box around the whole of it and another around a part). Two boxes are the same drawing when one lies inside
    the other or they cover most of each other; they are replaced by the box around both. Drawings that only
    touch stay separate.
    """
    merged = [list(b) for b in boxes]
    again = True
    while again:   # a joined box can reach a third one
        again = False
        for i in range(len(merged)):
            for j in range(i + 1, len(merged)):
                a, b = merged[i], merged[j]
                if overlap(a, b) >= share or overlap(b, a) >= share:
                    merged[i] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                    del merged[j]
                    again = True
                    break
            if again:
                break
    return merged


def find_drawings(image, found, finder):
    """Boxes (pixels) of drawings, hand-drawn tables and charts, the finder used, and everything the layout
    model found (empty without it). finder: 'layout', 'image' or 'auto'."""
    import layout
    if finder == 'layout' or (finder == 'auto' and layout.available()):
        # formulas in handwriting get low scores, so everything from 0.3 is asked for; drawings keep their own bar
        regions = layout.regions(image[:, :, ::-1].copy(), threshold=0.3)
        # an empty answer is an answer: the image-processing finder mistakes ink showing through the paper for a drawing
        return merge_drawings([r['box'] for r in regions if r['kind'] in ('figure', 'table') and r['score'] >= 0.45]), 'layout', regions
    return merge_drawings([b['bbox'] for b in figure_boxes(image, found, 1.0)]), 'image', []


def with_margin_numbers(rows):
    """A question number written in the margin beside a tall formula joins the formula's row.

    Rows are made of pieces at the same height on the page, and "1." beside a fraction three times its height
    is not: it stays a row of its own, and one that starts a hair lower than the fraction, so the fraction
    would be filed before its own number. A narrow piece left of a formula of several pieces, within its
    height, becomes the first piece of that row; formula_crop leaves it out of the picture again.
    """
    out, used = [], set()
    for r in rows:
        if not r.get('stacked'):
            continue
        for k, n in enumerate(rows):
            b, s = n['box'], r['box']
            h = b[3] - b[1]
            if n is r or n.get('stacked') or k in used or h <= 0 or b[2] - b[0] > 1.8 * h or b[2] > s[0]:
                continue
            if min(b[3], s[3]) - max(b[1], s[1]) >= 0.5 * h:
                used.add(k)
                r['box'] = [min(b[0], s[0]), min(b[1], s[1]), max(b[2], s[2]), max(b[3], s[3])]
                r['points'] = n['points'] + r['points']
                r['first'] = n['first']
                break
    return sorted((r for k, r in enumerate(rows) if k not in used), key=lambda r: r['box'][1])


def formula_crop(image, row):
    """The picture a formula is read from, and whether the question number was left out of it.

    A formula of several pieces is cut out upright, all of it. "3." written in the margin beside it is not part
    of the formula: when the row has a number and its leftmost piece is narrow and stands apart, that piece is
    left out. A formula of one piece is cut out level, as a line is.
    """
    if not row.get('stacked'):
        return linedet.straighten(image, row['points']), False
    points = row['points']
    boxes = []
    for k in range(0, len(points) - 3, 4):
        xs, ys = [p[0] for p in points[k:k + 4]], [p[1] for p in points[k:k + 4]]
        boxes.append([min(xs), min(ys), max(xs), max(ys)])
    boxes.sort(key=lambda b: b[0])
    without = False
    if row.get('number') and len(boxes) > 1:
        first, rest = boxes[0], boxes[1:]
        h = first[3] - first[1]
        if first[2] - first[0] <= 1.8 * h and min(b[0] for b in rest) - first[2] >= 0.3 * h:
            boxes, without = rest, True
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    pad = 0.04 * (y1 - y0)
    h, w = image.shape[:2]
    return image[max(0, int(y0 - pad)):min(h, int(y1 + pad) + 1), max(0, int(x0 - pad)):min(w, int(x1 + pad) + 1)], without


def read_formulas(image, rows, regions, vl, report=lambda: None):
    """Reads as LaTeX every row that is a formula. A row is tried as one when
      - it was put together from several pieces (a fraction, a limit),
      - its plain reading looks like a formula ("x^2 + 3x = 10"),
      - it is much taller than a line of writing (an integral, a tall fraction found as one piece),
      - it is short and its plain reading is unsure (signs the reader of words does not know),
      - the layout model takes it for a formula.

    A row gets 'latex' when the reading can be shown. A row of several pieces that could not be read as a
    formula is read once more as plain writing: the pieces may have been joined by mistake, and a line of
    words must not be lost for it. Only when that reading is unsure too is the row marked 'cut' and kept as a
    picture. Any other row keeps its plain reading.
    """
    import qnumbers as qn
    heights = sorted(r['box'][3] - r['box'][1] for r in rows if not r.get('stacked'))
    usual = heights[len(heights) // 2] if heights else 0
    todo = []
    for r in rows:
        plain = qn.LEADING_NUMBER_RE.sub('', r.get('text') or '', count=1) if r.get('number') else (r.get('text') or '')
        # The plain reading is sometimes a whole formula already, written by the reader as LaTeX and with no doubt:
        # it is taken as it is, which saves a second reading of the line.
        whole = formulas.inline_latex(plain)
        whole = whole if whole and not r.get('stacked') and formulas.sound(whole) and not formulas.wordy(whole) else None
        r['inline'] = whole
        if whole and (r.get('conf') or 0) >= SURE_INLINE:
            r['latex'] = whole
            r['formulaTried'] = {'why': 'plain reading', 'latex': whole, 'conf': r.get('conf'), 'kept': True}
            continue
        tall = usual > 0 and (r['box'][3] - r['box'][1]) >= 1.5 * usual
        unsure = r.get('conf') is not None and r['conf'] < LOW_CONFIDENCE and (r['box'][2] - r['box'][0]) < 0.45 * image.shape[1]
        why = ('stacked' if r.get('stacked') else 'reads' if formulas.mathy(plain) else 'tall' if tall
               else 'layout' if formulas.hinted(r, regions) else 'unsure' if unsure else None)
        if why:
            crop, without = formula_crop(image, r)
            if crop.size:
                todo.append((r, why, crop, without))
    if not todo:
        return
    report()
    failed = []
    for (r, why, _, without), (text, conf) in zip(todo, vl.read([c for _, _, c, _ in todo], max_new_tokens=220, formula=True)):
        latex = formulas.tidy_latex(text)
        # the number in the margin was read with the formula: it is not part of it
        if r.get('number') and not without:
            latex = formulas.without_number(latex, r['number'])
        hint = why in ('tall', 'layout', 'unsure')
        good = formulas.sound(latex) and not formulas.wordy(latex, strict=hint)
        # a line that is only hinted at must also be read with as much confidence as its plain reading
        if good and hint and conf < (r.get('conf') or 0) - 0.03:
            good = False
        # and an unsure line of words becomes a formula only when the formula is read without doubt:
        # handwriting in a script the reader knows badly is unsure too, and is not a formula
        if good and why == 'unsure' and (conf < LOW_CONFIDENCE or conf < r['conf'] + 0.1):
            good = False
        r['formulaTried'] = {'why': why, 'latex': latex, 'conf': round(conf, 3), 'kept': good}
        # Two readings of the same line, both a whole formula: the one read with less doubt is kept.
        if r.get('inline') and (not good or conf < (r.get('conf') or 0)):
            r['latex'] = r['inline']
            r['formulaTried']['kept'] = 'plain reading'
        elif good:
            r['latex'] = latex
            r['conf'] = conf
        elif r.get('stacked'):
            failed.append(r)
    if failed:
        crops = [formula_crop(image, r)[0] for r in failed]
        for r, (text, conf) in zip(failed, vl.read(crops)):
            if text.strip() and conf >= LOW_CONFIDENCE:
                number = r.get('number')
                r['text'] = qn.with_number(text, number) if number else text
                r['ocrText'], r['conf'] = text, conf
            else:
                r['cut'] = True


def read_numbers(image, rows, vl, report=lambda: None):
    """Reads the first word of every line that starts at the left margin on its own, and puts the
    question number found there in front of the line's text (see qnumbers.py). Lines whose reading already starts
    with a clear number, read with confidence, are left as they are."""
    import qnumbers as qn
    width = image.shape[1]
    # where the question numbers are written: the left edge most lines start from, not a stray mark at the edge
    lefts = sorted(r['box'][0] for r in rows)
    margin = lefts[len(lefts) // 10] if lefts else 0
    todo = []
    for r in rows:
        # an indented line ("& manners" in a list) is not where a question number is: its first word is a word
        if r['box'][0] > margin + 0.06 * width:
            continue
        if qn.CLEAR_START_RE.match(r['text'] or '') and (r.get('conf') or 0) >= 0.9:
            continue
        first = qn.first_word(linedet.straighten(image, r['first']))
        if first is not None:
            todo.append((r, first))
    if not todo:
        return
    report()
    missed = []
    for (r, (crop, narrow)), (text, conf) in zip(todo, vl.read([crop for _, (crop, _) in todo], max_new_tokens=10)):
        number = qn.parse(text, narrow) if conf >= 0.5 else None
        if number:
            r['text'] = qn.with_number(r['text'], number)
            r['number'] = number
        else:
            missed.append((r, crop, narrow))
    # A line that starts at the margin and gave no number is read once more as clean black-on-white ink:
    # a "13," run into the word after it is read as letters in colour and as "13." in black and white.
    again = [(r, qn.ink_only(crop), narrow) for r, crop, narrow in missed]
    if again:
        for (r, _, narrow), (text, conf) in zip(again, vl.read([crop for _, crop, _ in again], max_new_tokens=10)):
            number = qn.parse(text, narrow) if conf >= 0.5 else None
            if number:
                r['text'] = qn.with_number(r['text'], number)
                r['number'] = number


def read_sheet(files, out_dir, reader='none', finder='auto', report=lambda fraction, stage: None):
    started = time.time()
    Path(out_dir).mkdir(parents=True, exist_ok=True)
    report(0.02, 'Preparing the pages')
    images = load_pages(files, out_dir)
    pages, lines, figures, timing = [], [], [], {'find': 0.0, 'read': 0.0}
    finder_used = None
    for index, image in enumerate(images):
        number = index + 1
        height, width = image.shape[:2]
        pages.append({'page': number, 'width': width, 'height': height})
        report(0.05 + 0.9 * index / len(images), f'Finding the writing · page {number} of {len(images)}')
        t = time.time()
        found = [dict(f, text='') for f in linedet.find(image)]
        drawings, finder_used, regions = find_drawings(image, found, finder)
        with_formulas = os.environ.get('FORMULAS', 'on') != 'off'
        # the pieces of a formula the layout model is sure of become one piece before the rows are made
        rows = merge_rows(formulas.fuse(found, regions) if with_formulas else found)
        # writing inside a drawing (labels on a diagram) belongs to the drawing
        rows = [r for r in rows if not any(inside(r['box'], d) for d in drawings)]
        if with_formulas:
            rows = with_margin_numbers(formulas.group(rows, page_width=width))
        timing['find'] += time.time() - t
        t = time.time()
        if reader not in READERS:
            raise ValueError('Unknown handwriting reader: ' + reader)
        if reader == 'paddleocr-vl' and rows:
            import reader as vl
            # the pieces of a formula read as words would be noise: such a row is read only as a formula, below
            plain = [r for r in rows if not r.get('stacked')]
            for r in rows:
                r['text'], r['conf'], r['ocrText'] = '', None, ''
            crops = [linedet.straighten(image, r['points']) for r in plain]
            stage = f'Reading handwriting · page {number} of {len(images)}'
            done = lambda k: report(0.05 + 0.9 * (index + 0.2 + 0.6 * k / max(1, len(crops))) / len(images), f'{stage} · line {k} of {len(crops)}')
            for r, (text, conf) in zip(plain, vl.read(crops, on_line=done)):
                r['text'], r['conf'], r['ocrText'] = text, conf, text
            read_numbers(image, rows, vl, lambda: report(0.05 + 0.9 * (index + 0.82) / len(images), f'Reading the question numbers · page {number} of {len(images)}'))
            if with_formulas:
                read_formulas(image, rows, regions, vl, lambda: report(0.05 + 0.9 * (index + 0.86) / len(images), f'Reading the formulas · page {number} of {len(images)}'))
        else:
            for r in rows:
                r['text'], r['conf'] = '', None
        timing['read'] += time.time() - t
        frac = lambda b: [round(b[0] / width, 4), round(b[1] / height, 4), round((b[2] - b[0]) / width, 4), round((b[3] - b[1]) / height, 4)]
        for r in rows:
            line = {'page': number, 'box': frac(r['box']), 'text': r['text'], 'ocrText': r['ocrText']}
            if r['conf'] is not None:
                line['conf'] = round(r['conf'], 3)
                line['low'] = r['conf'] < LOW_CONFIDENCE
            if r.get('latex'):
                line['latex'] = r['latex']
            if r.get('cut'):
                line['cut'] = True
            if os.environ.get('FORMULAS_DEBUG') and r.get('formulaTried'):
                line['formulaTried'] = r['formulaTried']
            lines.append(line)
        for d in drawings:
            figures.append({'page': number, 'box': frac(d)})
    return {
        'reader': reader, 'finder': finder_used, 'pages': pages, 'lines': lines, 'figures': figures,
        'seconds': {'total': round(time.time() - started, 1), 'find': round(timing['find'], 1), 'read': round(timing['read'], 1)},
    }
