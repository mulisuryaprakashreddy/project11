"""The question number a student writes at the start of a line, read on its own.

A line the reader cannot read (Hindi or Telugu handwriting before fine-tuning) still starts with a number in
ordinary digits: "16.", "17·", "9)". Read inside the whole line, the number is lost with the rest. Cut out and
read alone, the same reader gets it right, so answers are filed under the right question even when their words
are not read; the teacher then marks from the picture.
"""
import re

import cv2
import numpy as np

# handwritten digits the reader takes for letters, in a token that is only a number
LOOKALIKE = str.maketrans({'q': '9', 'g': '9', 'l': '1', 'I': '1', '|': '1', 'O': '0', 'o': '0'})
NUMBER_RE = re.compile(r'^\(?(\d{1,3})\)?\s*([.:·,)\-–]|$)')
# a reading that already starts with a clear number: "16. Society is ..."
CLEAR_START_RE = re.compile(r'^\s*\d{1,3}\s*[.:)]\s+\S')
LEADING_NUMBER_RE = re.compile(r'^\s*\(?\d{1,3}\)?\s*[.:·,)\-–]?\s*')


def first_word(strip):
    """The first word of a level line strip: the ink from the left up to the first wide gap, or None.
    Returns (crop, narrow): narrow when the word is no wider than a number of two or three digits."""
    gray = cv2.cvtColor(strip, cv2.COLOR_BGR2GRAY) if strip.ndim == 3 else strip
    _, ink = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    h = strip.shape[0]
    cols = (ink[int(h * 0.1):int(h * 0.9)] > 0).sum(0) > max(1, h * 0.04)
    xs = np.flatnonzero(cols)
    if not len(xs):
        return None
    start = end = int(xs[0])
    gap = 0
    for x in range(start, len(cols)):
        if cols[x]:
            end, gap = x, 0
        else:
            gap += 1
            # a gap wider than about a third of the line height ends the word
            if gap > 0.28 * h and end - start > 0.15 * h:
                break
    end = min(end, start + int(2.6 * h))
    return strip[:, max(0, start - 4):end + 5], (end - start) <= 1.6 * h


def ink_only(crop):
    """The crop as black ink on white, paper shading and colour gone."""
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY) if crop.ndim == 3 else crop
    _, bw = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return cv2.cvtColor(bw, cv2.COLOR_GRAY2BGR)


def parse(text, narrow):
    """The number in the reading of a first word, or None. A wide word counts only when its number is followed
    by a full stop or a bracket ("13.असत्य" written without a gap); a narrow one may be the digits alone."""
    t = re.sub(r'\\[()\[\]]|[{}$\\]', '', text or '').strip()
    head = t.split()[0] if t.split() else ''
    if 0 < len(head) <= 4 and re.fullmatch(r'\(?[\dqglIoO|]{1,3}\)?[.:·,)\-–]?', head) and re.search(r'[\dq]', head):
        t = head.translate(LOOKALIKE) + t[len(head):]
    m = NUMBER_RE.match(t)
    if not m:
        return None
    if not m.group(2) and not (narrow and len(t) <= 4):
        return None
    number = m.group(1).lstrip('0')
    return number or None


def with_number(text, number):
    """The line's reading with the number read on its own in front, in place of whatever number it had."""
    rest = LEADING_NUMBER_RE.sub('', text or '', count=1) if re.match(r'^\s*\(?\d', text or '') else (text or '')
    return f'{number}. {rest.strip()}'.strip()
