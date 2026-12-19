"""Small helpers the workers share: which script a text is in, and page images as OpenCV arrays.

Reading text is done by PaddleOCR-VL (reader.py) after the PP-OCRv6 detector (linedet.py) has found the lines.
"""
import os

import numpy as np

THREADS = min(6, os.cpu_count() or 1)

# first and last code point of each script
SCRIPT_RANGES = {
    'devanagari': (0x0900, 0x097F), 'telugu': (0x0C00, 0x0C7F), 'tamil': (0x0B80, 0x0BFF), 'kannada': (0x0C80, 0x0CFF),
    'bengali': (0x0980, 0x09FF), 'gujarati': (0x0A80, 0x0AFF), 'gurmukhi': (0x0A00, 0x0A7F),
    'malayalam': (0x0D00, 0x0D7F), 'odia': (0x0B00, 0x0B7F), 'arabic': (0x0600, 0x06FF),
}
LANGUAGE_OF_SCRIPT = {'devanagari': 'hi', 'telugu': 'te', 'tamil': 'ta', 'kannada': 'kn', 'bengali': 'bn', 'gujarati': 'gu',
                      'gurmukhi': 'pa', 'malayalam': 'ml', 'odia': 'or', 'arabic': 'ur', 'latin': 'en'}

def script_of(text):
    """The script most of the letters belong to: 'latin' or a key of SCRIPT_RANGES."""
    counts = {'latin': 0}
    for ch in text:
        code = ord(ch)
        if ch.isascii():
            counts['latin'] += ch.isalpha()
            continue
        for name, (lo, hi) in SCRIPT_RANGES.items():
            if lo <= code <= hi:
                counts[name] = counts.get(name, 0) + 1
                break
    best = max(counts, key=counts.get)
    # A bilingual paper is filed under its Indian script: that is the harder one to read.
    indic = {k: v for k, v in counts.items() if k != 'latin'}
    if indic and max(indic.values()) >= 0.15 * sum(counts.values()):
        best = max(indic, key=indic.get)
    return best


def to_bgr(pix):
    """A PyMuPDF pixmap as an OpenCV image."""
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    return arr[:, :, :3][:, :, ::-1].copy()
