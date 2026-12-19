"""Scanned copies of the pilot question papers and keys: each page drawn as a picture at 150 dpi, turned a little
and given some grain, as a school scanner or phone would give it. There is no text layer, so the app must read
them with its models.   python make_scans.py"""
from pathlib import Path

import cv2
import numpy as np
import pymupdf

HERE = Path(__file__).resolve().parent
rng = np.random.default_rng(3)

for lang in ('english', 'hindi', 'telugu'):
    for name in ('1-question-paper', '2-answer-key'):
        src = pymupdf.open(HERE / lang / f'{name}.pdf')
        out = pymupdf.open()
        for page in src:
            pix = page.get_pixmap(dpi=150, alpha=False)
            img = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).copy()
            h, w = img.shape[:2]
            turn = cv2.getRotationMatrix2D((w / 2, h / 2), float(rng.uniform(-1.2, 1.2)), 1.0)
            img = cv2.warpAffine(img, turn, (w, h), borderValue=(250, 250, 250))
            img = np.clip(img.astype(np.int16) - 8 + rng.normal(0, 6, img.shape), 0, 255).astype(np.uint8)
            ok, png = cv2.imencode('.png', img)
            p = out.new_page(width=page.rect.width, height=page.rect.height)
            p.insert_image(p.rect, stream=png.tobytes())
        out.save(HERE / lang / f'{name}-scanned.pdf')
        print(lang, name, len(out), 'pages')
