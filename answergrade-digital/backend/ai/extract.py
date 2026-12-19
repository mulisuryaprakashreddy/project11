"""Reads the answers of a split sheet: every answer picture is cut into its lines and formulas, and each piece
goes to the reader that knows that kind of writing.

    split.json + answer-<key>.png   ->   lines of words (reader.py, PaddleOCR-VL) and formulas (formula_reader.py, TexTeller)

The question of every piece is known already (the sheet was split by question), so nothing here guesses
question numbers. An answer of words only is cut by the line detector and the joining rules of the original app
(sheet.py, formulas.py); an answer with a formula or a matrix in it is cut by cutter.py (layout model + OpenCV
slicer + line detector). CUTTER=auto (default) decides this for every answer; CUTTER=rules or CUTTER=hybrid
uses one cutter for everything. A drawing is kept as a picture, and a row is read as a formula when it was put
together from pieces, reads like one, is tall, or the layout model says so.

Which expert gets a piece:
    a line of words            PaddleOCR-VL with the app's adapter, line by line (English)
    a formula, a matrix        TexTeller, when its weights are installed; otherwise the reader of words
    a drawing, a table         no reader: kept as a picture for the teacher
"""
import json
import os
import re
import time
from pathlib import Path

import cv2
import numpy as np

import formulas
import linedet
import sheet as sh

PAD = 24            # white round an answer picture, so that writing at its edge is found as on a page
MIN_SIDE = 736      # the line detector enlarges anything smaller than this, which blows a one-line answer up
GAP = 10            # splitter.stack leaves this much white between the pieces of an answer


_NAMES = {'sin', 'cos', 'tan', 'cot', 'sec', 'cosec', 'csc', 'log', 'lim', 'max', 'min', 'mod', 'det', 'exp', 'sinh', 'cosh', 'tanh'}
_WORD_RE = re.compile(r'[A-Za-z][a-z]{3,}')


def wordlike(latex):
    """True when what the formula reader wrote is a word or two, not a formula: "True", "19.True",
    "C_{Nample}:family" (the line said "Example: family").

    The formula reader always answers with a formula and is sure of it, so its sureness cannot be set against
    that of the reader of words. But it spells a word out letter by letter, and a formula has no run of four
    letters in it: names of functions are commands ("\\sin") and chemical formulas change case ("NaOH").
    When half of what was read is such runs, the line is words and keeps its plain reading."""
    plain = re.sub(r'\\[A-Za-z]+', ' ', formulas.tidy_latex(latex))      # without "\[ ... \]" round it
    words =[w for w in _WORD_RE.findall(plain) if w.lower() not in _NAMES]
    signs = re.sub(r'[\s{}]', '', plain)
    return bool(words) and sum(len(w) for w in words) >= 0.5 * len(signs)


class Readers:
    """What sheet.read_formulas asks its reader for, with formulas sent to the formula reader."""

    def __init__(self):
        import formula_reader
        import reader
        self.words, self.words_name = reader, 'paddleocr-vl'
        self.formulas = formula_reader if formula_reader.available() and os.environ.get('FORMULA_READER', 'texteller') == 'texteller' else None
        self.used = {'words': 0, 'formulas': 0}

        self.seen = {}      # a formula picture already read -> its reading (a row is tried, then read for good)

    def read(self, crops, max_new_tokens=160, on_line=lambda done: None, formula=False):
        if formula and self.formulas:
            keys = [(c.shape, c.tobytes()) for c in crops]
            new = [k for k in dict.fromkeys(keys) if k not in self.seen]
            if new:
                first = {k: c for k, c in zip(keys, crops)}
                self.used['formulas'] += len(new)
                # a reading that is words is no reading: the row then keeps what the reader of words made of it
                self.seen.update(zip(new, [('', 0.0) if wordlike(text) else (text, conf)
                                           for text, conf in self.formulas.read([first[k] for k in new])]))
            return [self.seen[k] for k in keys]
        self.used['formulas' if formula else 'words'] += len(crops)
        return self.words.read(crops, max_new_tokens=max_new_tokens, on_line=on_line, formula=formula)


def on_canvas(picture):
    """The answer picture on white, at least as large as the line detector wants, and where it sits."""
    h, w = picture.shape[:2]
    canvas = np.full((max(h + 2 * PAD, MIN_SIDE), max(w + 2 * PAD, MIN_SIDE), 3), 255, np.uint8)
    canvas[PAD:PAD + h, PAD:PAD + w] = picture
    return canvas


# a sign that makes a line of working a statement of its own: "= 108 / 3 + 1", "x < 5", "=> x = 2".
# The arrow of a limit ("x -> 0") is not one.
RELATION_RE = re.compile(r'=|<|>|\\(?:leq?|geq?|neq?|approx|equiv|Rightarrow|Leftrightarrow|implies|therefore)(?![A-Za-z])')


def _row_of(members):
    members = sorted(members, key=lambda m: m['box'][0])
    return {'box': [min(m['box'][0] for m in members), min(m['box'][1] for m in members),
                    max(m['box'][2] for m in members), max(m['box'][3] for m in members)],
            'points': [pt for m in members for pt in m['points']], 'score': min(m['score'] for m in members),
            'first': members[0]['points'], 'ocrText': '', 'stacked': True}


def split_working(image, rows, found, readers):
    """Rows put together from pieces, with those that are really several lines of working cut apart again.

    The layout model often draws one formula box round two lines of a working ("(x+1)/5 - (x-1)/7 = 2" and
    under it "= 108 / 3 + 1"), and the pieces inside are then joined. The formula reader reads one formula:
    given two lines it drops half of the signs. So a joined row whose pieces stand in two or more lines, each
    as tall as a line of writing, is read line by line, and when at least two of the lines are statements of
    their own (each holds "=", "<", ">" ...), the lines stay apart. A numerator and a denominator, the rows
    of a matrix and the small figures of a limit or a sum do not: they stay one formula."""
    plain = sorted(r['box'][3] - r['box'][1] for r in rows if not r.get('stacked'))
    usual = plain[len(plain) // 2] if plain else 0
    out = []
    for row in rows:
        members = [f for f in found if row.get('stacked') and sh.inside(f['box'], row['box'], 0.7)]
        lines = []                                   # pieces by line, top to bottom
        for m in sorted(members, key=lambda m: m['box'][1]):
            b = m['box']
            band = lines and [min(x['box'][1] for x in lines[-1]), max(x['box'][3] for x in lines[-1])]
            if band and min(b[3], band[1]) - max(b[1], band[0]) >= 0.5 * min(b[3] - b[1], band[1] - band[0]):
                lines[-1].append(m)
            else:
                lines.append([m])
        height = lambda line: max(x['box'][3] for x in line) - min(x['box'][1] for x in line)
        need = 0.7 * usual if usual else 0.5 * max((height(l) for l in lines), default=0)
        full = [l for l in lines if height(l) >= need]
        if len(full) < 2:
            out.append(row)
            continue
        # the small pieces go with the full line they are nearest to
        for small in (l for l in lines if height(l) < need):
            mid = sum(x['box'][1] + x['box'][3] for x in small) / (2 * len(small))
            nearest = min(full, key=lambda l: min(abs(mid - min(x['box'][1] for x in l)), abs(mid - max(x['box'][3] for x in l))))
            nearest.extend(small)
        parts = [_row_of(l) for l in full]
        readings = readers.read([sh.formula_crop(image, p)[0] for p in parts], formula=True)
        if sum(bool(RELATION_RE.search(text or '')) for text, _ in readings) >= 2:
            out.extend(parts)
        else:
            out.append(row)
    return sorted(out, key=lambda r: r['box'][1])


def written(image, box, found, share=0.7):
    """True when what the layout model took for a drawing is writing: the lines the line detector found in it
    hold most of its ink. (Hindi handwriting, even one word, is often boxed as a picture; in a real drawing
    most of the ink lies outside the few labels.)"""
    x0, y0, x1, y1 = [max(0, int(v)) for v in box]
    ink = cv2.cvtColor(image[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY) < 160
    lines = [f['box'] for f in found if sh.inside(f['box'], box, 0.7)]
    if not lines or not ink.any():
        return False
    covered = np.zeros_like(ink)
    for a, b, c, d in lines:
        covered[max(0, int(b) - y0):max(0, int(d) - y0), max(0, int(a) - x0):max(0, int(c) - x0)] = True
    return (ink & covered).sum() >= share * ink.sum()


def rule_rows(image, found, regions, drawings, readers):
    """CUTTER=rules: the line detector's boxes put together by the joining rules (formulas.fuse and group,
    sheet.merge_rows, split_working)."""
    with_formulas = os.environ.get('FORMULAS', 'on') != 'off'
    rows = sh.merge_rows(formulas.fuse(found, regions) if with_formulas else found)
    rows = [r for r in rows if not any(sh.inside(r['box'], d) for d in drawings)]
    if with_formulas:
        # a formula that took one small piece is larger, and may now take the next: "lim" with its power, then its limit
        while True:
            grouped = formulas.group(rows, page_width=image.shape[1])
            if len(grouped) == len(rows):
                break
            rows = grouped
        rows = sh.with_margin_numbers(split_working(image, rows, found, readers))
    return rows


def hybrid_rows(picture, found, regions, drawings):
    """CUTTER=hybrid: the pieces of cutter.py as rows. A matrix and any piece much taller than the writing is
    'stacked': it goes to the formula reader. A question number standing apart at its left is a piece of its own
    in 'points', which sheet.formula_crop leaves out of the formula's picture. Returns the rows and the drawings
    that stay drawings."""
    import cutter
    back = lambda box: [v - PAD for v in box]
    there = lambda box: [v + PAD for v in box]
    corners = lambda b: [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]
    pieces, kept = cutter.pieces(picture, [dict(f, box=back(f['box']), points=[[x - PAD, y - PAD] for x, y in f['points']]) for f in found],
                                 [dict(r, box=back(r['box'])) for r in regions], [back(d) for d in drawings])
    rows = []
    for p in pieces:
        quads = [[[x + PAD, y + PAD] for x, y in q] for q in p.get('quads') or []] or [corners(there(b)) for b in p['parts']]
        row = {'box': there(p['box']), 'points': [pt for q in quads for pt in q], 'score': 1.0, 'first': quads[0], 'ocrText': ''}
        if p['matrix'] or p['tall']:
            row['stacked'] = True
        rows.append(row)
    return rows, [there(d) for d in kept]


def cut_rows(picture, readers, cutter=None):
    """(the answer on its canvas, the line detector's boxes, the layout model's regions, the drawings, the rows).
    CUTTER says who cuts the rows:
      auto (default)   every answer is first cut by cutter.py; when that finds a formula or a matrix in it, its
                       pieces are the rows; an answer of words only goes to the line detector and its joining rules,
                       which keep lines of words apart better (two lines that touch stay two)
      hybrid           cutter.py for every answer
      rules            the line detector and the joining rules for every answer"""
    image = on_canvas(picture)
    found = [dict(f, text='') for f in linedet.find(image)]
    if not found:
        return image, [], [], [], []
    drawings, _, regions = sh.find_drawings(image, found, 'auto')
    drawings = [d for d in drawings if not written(image, d, found)]
    mode = cutter or os.environ.get('CUTTER', 'auto')
    if mode in ('hybrid', 'auto'):
        rows, kept = hybrid_rows(picture, found, regions, drawings)
        if mode == 'hybrid' or any(r.get('stacked') for r in rows):
            return image, found, regions, kept, rows
    return image, found, regions, drawings, rule_rows(image, found, regions, drawings, readers)


def read_answer(picture, key, readers, numbered=True):
    """The rows of one answer, top to bottom: {'box' (pixels of the picture), 'text', 'conf', 'latex'?, 'cut'?},
    and the boxes of its drawings. numbered: the question number was found on the sheet where the answer starts."""
    import qnumbers as qn
    image, found, regions, drawings, rows = cut_rows(picture, readers)
    if not found:
        return [], []
    with_formulas = os.environ.get('FORMULAS', 'on') != 'off'
    for r in rows:
        r['text'], r['conf'], r['ocrText'] = '', None, ''
    plain = [r for r in rows if not r.get('stacked')]
    for r, (text, conf) in zip(plain, readers.read([linedet.straighten(image, r['points']) for r in plain])):
        r['text'], r['conf'], r['ocrText'] = text, conf, text
    # The answer starts with the number the student wrote. It is known (the sheet was split by it), so it is
    # only taken off: from the words of the first row, or from the picture of a formula that starts the answer.
    if rows and str(key).isdigit():
        first = rows[0]
        m = qn.LEADING_NUMBER_RE.match(first['text'] or '')
        x0, y0, x1, y1 = first['box']
        if first.get('stacked') or (m and re.sub(r'\D', '', m.group(0)) == str(key)):
            first['number'] = str(key)
        elif numbered and len(rows) > 1 and x1 - x0 <= 2 * (y1 - y0) and x1 <= min(r['box'][0] for r in rows[1:]) \
                and len(re.sub(r'\W', '', first['text'] or '')) <= 2:
            # A narrow piece alone in the margin, left of everything else, where the number was found: it is
            # the number, whatever it was read as ("4." comes out as "S." now and then).
            rows = rows[1:]
    if with_formulas:
        sh.read_formulas(image, rows, regions, readers)
    out = []
    for r in rows:
        text = r['text'] or ''
        if r.get('number'):
            text = qn.LEADING_NUMBER_RE.sub('', text, count=1) if re.match(r'^\s*\(?\d', text) else text
        if not (text.strip() or r.get('latex') or r.get('cut')):
            continue                                   # the number alone, or a row nothing could be read from
        x0, y0, x1, y1 = r['box']
        row = {'box': [x0 - PAD, y0 - PAD, x1 - PAD, y1 - PAD], 'text': text.strip(), 'conf': r['conf']}
        if r.get('latex'):
            row['latex'] = r['latex']
        if r.get('cut'):
            row['cut'] = True
        if r.get('formulaTried'):
            row['tried'] = r['formulaTried']
        out.append(row)
    return out, [[d[0] - PAD, d[1] - PAD, d[2] - PAD, d[3] - PAD] for d in drawings]


def to_page(box, pieces):
    """A box of the answer picture as (page, [left, top, width, height] in fractions of that page).
    pieces: [{'page', 'x', 'y', 'w', 'h', 'top' (where the piece starts in the picture), 'pw', 'ph'}]."""
    mid = (box[1] + box[3]) / 2
    piece = next((p for p in pieces if p['top'] - GAP / 2 <= mid < p['top'] + p['h'] + GAP / 2), pieces[-1])
    x0 = min(max(box[0], 0), piece['w']) + piece['x']
    x1 = min(max(box[2], 0), piece['w']) + piece['x']
    y0 = min(max(box[1] - piece['top'], 0), piece['h']) + piece['y']
    y1 = min(max(box[3] - piece['top'], 0), piece['h']) + piece['y']
    return piece['page'], [round(x0 / piece['pw'], 4), round(y0 / piece['ph'], 4), round((x1 - x0) / piece['pw'], 4), round((y1 - y0) / piece['ph'], 4)]


def extract(folder, report=lambda fraction, stage: None, only=None):
    """Reads every answer of the split sheet in `folder`. Returns
    {reader, formulaReader, pages, answers: {key: {question, lines: [{page, box, text, conf, low, latex?, cut?}], figures: [{page, box}]}}, read: {words, formulas}, seconds}."""
    folder = Path(folder)
    split = json.loads((folder / 'split.json').read_text(encoding='utf8'))
    started = time.time()
    report(0.02, 'Loading the readers')
    readers = Readers()
    sizes = split['pageInfo']
    blocks = [b for b in split['blocks'] if (only is None or b['key'] in only) and b['key'] != 'crossed-out']    # crossed out: not read, not marked
    answers = {}
    for n, block in enumerate(blocks):
        report(0.05 + 0.93 * n / max(1, len(blocks)), f"Reading answer {block['key']} ({n + 1} of {len(blocks)})")
        picture = cv2.imread(str(folder / f"{block['file']}.png"))
        if picture is None:
            continue
        pieces, top = [], 0
        for b in block['boxes']:
            pw, ph = sizes[b['page'] - 1]['width'], sizes[b['page'] - 1]['height']
            x0, y0, x1, y1 = b['box'][0] * pw, b['box'][1] * ph, b['box'][2] * pw, b['box'][3] * ph
            pieces.append({'page': b['page'], 'x': x0, 'y': y0, 'w': x1 - x0, 'h': y1 - y0, 'top': top, 'pw': pw, 'ph': ph})
            top += round(y1 - y0) + GAP
        numbered = not {'filled in', 'before the first number'} & set(block.get('notes') or [])
        rows, drawings = read_answer(picture, block['key'], readers, numbered)
        lines = []
        for r in rows:
            page, box = to_page(r['box'], pieces)
            line = {'page': page, 'box': box, 'text': r['text']}
            if r['conf'] is not None:
                line['conf'] = round(r['conf'], 3)
                line['low'] = r['conf'] < sh.LOW_CONFIDENCE
            for k in ('latex', 'cut'):
                if r.get(k):
                    line[k] = r[k]
            if os.environ.get('FORMULAS_DEBUG') and r.get('tried'):
                line['formulaTried'] = r['tried']
            lines.append(line)
        figures = [dict(zip(('page', 'box'), to_page(d, pieces))) for d in drawings]
        answers[block['key']] = {'question': block['question'], 'part': block.get('part'), 'lines': lines, 'figures': figures}
    return {
        'reader': readers.words_name, 'formulaReader': 'texteller' if readers.formulas else readers.words_name,
        'pages': [{'page': i + 1, 'width': s['width'], 'height': s['height']} for i, s in enumerate(sizes)],
        'answers': answers, 'read': readers.used, 'seconds': round(time.time() - started, 1),
    }
