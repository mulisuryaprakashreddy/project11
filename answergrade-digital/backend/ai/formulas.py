"""Formulas on a handwritten sheet: which pieces of writing belong to one formula, and which lines are formulas.

A line of words is one strip of ink. A formula is not: a fraction has a numerator and a denominator, an
integral or a limit has small figures above and below it. The line detector usually reports a formula written
on one line as one piece, fraction and all, but a large fraction or a limit comes out as two or three "lines",
and reading each alone gives pieces that mean nothing. Here they are put back together, by their place on the
page alone (nothing is read):

  - pieces that stand close together inside one formula the layout model is sure of (fuse),
  - a much smaller piece that sits on the edge of a larger one or inside it: a limit, a power, an index (group).

Two rules were tried on real pages of handwritten maths on 2 December 2026 and taken out again:
  - "two short pieces that overlap in height": the steps of a working ("u1 = (x1, y1)" over "u2 = (x2, y2)")
    are written closer than the halves of a fraction, and seven of them came out as one formula;
  - "a drawn line between the two pieces is a fraction bar": an underlined heading was joined to the line under it.
So a fraction the detector splits is joined only when the layout model is sure of it. Otherwise its halves stay
two lines, as before, and the teacher sees the handwriting beside them.

The whole formula is then read in one go with the reader's formula task, which answers in LaTeX.
"""
import re

# a layout "formula" region is trusted to join pieces only from this score on; below it the model often
# draws one box round several lines of an answer
SURE_REGION = 0.6
# from this score on a region is a hint that a single line is a formula (the line is then read both ways)
HINT_REGION = 0.35


def _overlap_x(a, b):
    return min(a[2], b[2]) - max(a[0], b[0])


def _overlap_y(a, b):
    return min(a[3], b[3]) - max(a[1], b[1])


def _area(b):
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


def _inside(box, region, share):
    return _overlap_x(box, region) > 0 and _overlap_y(box, region) > 0 and \
        _overlap_x(box, region) * _overlap_y(box, region) >= share * _area(box)


def fuse(found, regions):
    """The detector's boxes, with those that are pieces of one formula made into one box marked 'stacked'.

    found: [{'box', 'points', 'score', ...}] from linedet.find. regions: layout regions ({'kind', 'box', 'score'}).
    Pieces are fused when at least 70% of each lies in the same formula region with a score of SURE_REGION or
    more, the region is not taller than 3.5 of the usual pieces (it is then a box round several lines), and
    each piece stands close under the one before: two equations a line apart are two lines of the answer.
    This is done before boxes are put into rows, so "1." written in the margin beside a fraction stays a
    piece of its own.
    """
    if len(found) < 2:
        return found
    heights = sorted(f['box'][3] - f['box'][1] for f in found)
    usual = heights[len(heights) // 2]
    taken, fused = set(), []
    for region in sorted(regions, key=lambda r: -r.get('score', 0)):
        if region.get('kind') != 'formula' or region.get('score', 0) < SURE_REGION:
            continue
        box = region['box']
        if box[3] - box[1] > 3.5 * usual:
            continue
        inside = sorted((i for i, f in enumerate(found) if i not in taken and _area(f['box']) and _inside(f['box'], box, 0.7)),
                        key=lambda i: found[i]['box'][1])
        if len(inside) < 2:
            continue
        # every piece must be close to the pieces above it: under them, or beside them
        chain = [inside[0]]
        for i in inside[1:]:
            b = found[i]['box']
            bottom = max(found[k]['box'][3] for k in chain)
            if b[1] - bottom < 0.8 * min(b[3] - b[1], min(found[k]['box'][3] - found[k]['box'][1] for k in chain)):
                chain.append(i)
        if len(chain) < 2:
            continue
        taken.update(chain)
        members = [found[i] for i in chain]
        fused.append(dict(members[0], stacked=True, score=min(m['score'] for m in members),
                          box=[min(m['box'][0] for m in members), min(m['box'][1] for m in members),
                               max(m['box'][2] for m in members), max(m['box'][3] for m in members)],
                          points=[pt for m in sorted(members, key=lambda m: m['box'][0]) for pt in m['points']]))
    return [f for i, f in enumerate(found) if i not in taken] + fused


def satellite(a, b, usual=0, page_width=0):
    """True when one of the two rows is a small piece of the other: a limit under "lim", a power, an index.

    The small one has under a fifth of the area, is clearly lower and narrower, lies within the width of the
    large one, and its middle is inside the large one or on its edge. The large one must be a line, not a box
    round half the page (a watermark, a stain): the lines inside such a box are not its indices. A short line
    under a long one is a line of its own, and so is a short piece under a line of words that runs across the
    page: a formula with a limit is rarely wider than 60% of the page.
    """
    A, B = a['box'], b['box']
    small, large = (A, B) if _area(A) < _area(B) else (B, A)
    lh, sh = large[3] - large[1], small[3] - small[1]
    lw, sw = large[2] - large[0], small[2] - small[0]
    if min(lh, sh, lw, sw) <= 0 or (usual and lh > 2.5 * usual) or (page_width and lw > 0.6 * page_width):
        return False
    if _area(small) >= 0.2 * _area(large) or sh >= 0.6 * lh or sw >= 0.5 * lw:
        return False
    if _overlap_x(small, large) < 0.5 * sw:
        return False
    centre = (small[1] + small[3]) / 2
    return large[1] - 0.1 * lh <= centre <= large[3] + 0.1 * lh


def group(rows, usual=None, page_width=0):
    """Rows that are a formula and its small pieces become one row, marked 'stacked'. Returns the new list of rows.
    rows: the output of sheet.merge_rows."""
    if len(rows) < 2:
        return rows
    if usual is None:
        heights = sorted(r['box'][3] - r['box'][1] for r in rows)
        usual = heights[len(heights) // 2]
    parent = list(range(len(rows)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(rows)):
        for j in range(i + 1, len(rows)):
            if satellite(rows[i], rows[j], usual, page_width):
                parent[find(j)] = find(i)
    groups = {}
    for i, r in enumerate(rows):
        groups.setdefault(find(i), []).append(r)
    out = []
    for members in groups.values():
        if len(members) == 1:
            out.append(members[0])
            continue
        leftmost = min(members, key=lambda m: (m['box'][0], m['box'][1]))
        out.append({
            'box': [min(m['box'][0] for m in members), min(m['box'][1] for m in members),
                    max(m['box'][2] for m in members), max(m['box'][3] for m in members)],
            'ocrText': ' '.join(m.get('ocrText', '') for m in members).strip(),
            'score': min(m['score'] for m in members),
            'points': [pt for m in sorted(members, key=lambda m: m['box'][0]) for pt in m.get('points', [])],
            'first': leftmost.get('first') or [],
            'stacked': True,
        })
    return sorted(out, key=lambda r: r['box'][1])


def hinted(row, regions):
    """True when the layout model sees a formula where this row is."""
    box = row['box']
    for region in regions:
        if region.get('kind') != 'formula' or region.get('score', 0) < HINT_REGION:
            continue
        rb = region['box']
        if _overlap_x(box, rb) > 0 and _overlap_y(box, rb) > 0 and _overlap_x(box, rb) * _overlap_y(box, rb) >= 0.6 * _area(box) \
                and _area(rb) <= 2.5 * _area(box):
            return True
    return False


MATH_SIGNS = set('=+−-×÷*/^<>≤≥≠≈±√∫∑∏∞∂∆∇πθαβγλμσωΩφ→⇒∴∵°%|()[]{}')
WORD_RE = re.compile(r"[^\W\d_]{3,}", re.U)


def mathy(text):
    """True when a plain reading looks like a formula, not like a sentence: "x^2 + 3x = 10", "F = ma", "2H2 + O2 -> 2H2O".

    A sentence that holds a figure or two ("it has 3 sides.") is not one: it must hold an equals sign, an arrow
    or two operators, and more figures and signs than words of three letters or more.
    """
    t = (text or '').strip()
    if len(t) < 3:
        return False
    if re.search(r'\\(frac|sqrt|int|sum|lim|times|div|alpha|beta|theta|pi|Delta|rightarrow|cdot)\b', t) or '$' in t or '^' in t or '_{' in t:
        return True
    signs = sum(ch in MATH_SIGNS for ch in t)
    digits = sum(ch.isdigit() for ch in t)
    words = len(WORD_RE.findall(t))
    relation = bool(re.search(r'=|->|→|⇒|<|>|≤|≥', t))
    operators = len(re.findall(r'[+×÷*/^√∫∑±]|(?<=[\w)\]])\s*[-−]\s*(?=[\w(\[])', t))
    if not (relation or operators >= 2):
        return False
    if relation and words <= 1 and len(t) <= 40:   # "F = ma", "v = u + at"
        return True
    return signs + digits >= 2 * max(1, words) and words <= 3


def without_number(latex, number):
    """The formula without the question number it was read with: "3. x = 5" and "3) x = 5" become "x = 5".
    A number with nothing between it and the formula ("3x = 5") is part of the formula and stays."""
    m = re.match(r'^\s*\(?\s*' + re.escape(number) + r'\s*(?:\\?\.(?!\d)|\\?\)|\\cdot(?![A-Za-z])|:)\s*', latex or '')
    return latex[m.end():].strip() if m and latex[m.end():].strip() else latex


# what a LaTeX reading must look like to be kept
_ENV_RE = re.compile(r'\\begin\{(\w+\*?)\}')


def tidy_latex(latex):
    """The reader's formula without its wrapper: "\\[ x \\]" and "$x$" become "x"."""
    t = (latex or '').strip()
    for opener, closer in (('\\[', '\\]'), ('\\(', '\\)'), ('$$', '$$'), ('$', '$')):
        if t.startswith(opener) and t.endswith(closer) and len(t) >= len(opener) + len(closer):
            t = t[len(opener):len(t) - len(closer)].strip()
            break
    return t


def sound(latex):
    """True when the LaTeX can be shown: brackets and environments closed, not empty, not one sign said over and over
    (what the reader writes when it has lost its place)."""
    t = latex or ''
    if not t.strip() or len(t) > 600:
        return False
    depth = 0
    for i, ch in enumerate(t):
        if ch in '{}' and (i == 0 or t[i - 1] != '\\'):
            depth += 1 if ch == '{' else -1
            if depth < 0:
                return False
    if depth:
        return False
    if len(_ENV_RE.findall(t)) != len(re.findall(r'\\end\{\w+\*?\}', t)):
        return False
    # \leftarrow and \rightarrow are arrows, not brackets
    if len(re.findall(r'\\left(?![A-Za-z])', t)) != len(re.findall(r'\\right(?![A-Za-z])', t)):
        return False
    return not re.search(r'(.{2,12}?)\1{5,}', t)


def inline_latex(text):
    """The formula, when a plain reading is one formula from end to end ("\\(x = 5\\)"); otherwise None."""
    t = (text or '').strip()
    for opener, closer in (('\\(', '\\)'), ('\\[', '\\]'), ('$', '$')):
        if t.startswith(opener) and t.endswith(closer) and len(t) > len(opener) + len(closer):
            inner = t[len(opener):len(t) - len(closer)]
            if opener not in inner and closer not in inner:
                return inner.strip() or None
    return None


def wordy(latex, strict=False):
    """True when a formula reading is really a sentence: the reader was given a line of words.
    `strict` is for a line that was only suspected of being a formula: two words without a sign are enough."""
    plain = re.sub(r'\\(text|mathrm|operatorname|mathbf|textbf)\s*\{([^{}]*)\}', r' \2 ', latex or '')
    words = WORD_RE.findall(re.sub(r'\\[A-Za-z]+', ' ', plain))
    signs = sum(ch in MATH_SIGNS or ch.isdigit() or ch == '\\' for ch in latex or '')
    if strict and len(words) >= 2 and not re.search(r'[=+<>^_]|\\(frac|sqrt|int|sum|lim|times|div)', latex or ''):
        return True
    return len(words) >= 4 and signs < 2 * len(words)
