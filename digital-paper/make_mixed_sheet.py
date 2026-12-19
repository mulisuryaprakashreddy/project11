"""A made-up science answer sheet with the things a splitter must not trip over: a hand-ruled table, drawings
(geometry, a benzene ring, a circuit), formulas of several lines, and lines of working that begin with a number.
It is then "photographed": warm paper, a shadow across it, a slight turn, camera noise, JPEG.

    python make_mixed_sheet.py            -> out/mixed/mixed-sheet.jpg  (+ mixed-sheet-clean.png)

What is right (to check by eye on the answer pictures):
  Q1  a sentence, then a table of 3 columns and 4 rows
  Q2  a formula, a triangle in a circle with labels, and the working "= 78.5" / "25 x 3.14"
  Q3  a reaction, a benzene ring with OH, and the line "12 g of carbon gives 44 g of CO2" (12 is not a question)
  Q4  a circuit with a battery and a resistor, "V = IR", a fraction and a 2x2 matrix
"""
import math
import random
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FONT = ROOT / 'answergrade' / 'backend' / 'test' / 'bench' / 'fonts' / 'Kalam.ttf'
MATHS = ROOT / 'ai-training-assets' / 'math-test' / 'sets'
W, H = 1240, 1754
INK = (120, 40, 25)         # BGR: blue pen
rng = random.Random(7)


def wobbly(page, points, closed=False, thickness=3):
    """A line drawn by hand: many short pieces, each a little off."""
    pts = []
    for (x0, y0), (x1, y1) in zip(points, points[1:] + (points[:1] if closed else [])):
        steps = max(2, int(math.hypot(x1 - x0, y1 - y0) / 18))
        for i in range(steps):
            t = i / steps
            pts.append([x0 + (x1 - x0) * t + rng.uniform(-1.6, 1.6), y0 + (y1 - y0) * t + rng.uniform(-1.6, 1.6)])
    pts.append(list(points[0] if closed else points[-1]))
    cv2.polylines(page, [np.array(pts, np.int32)], False, INK, thickness, cv2.LINE_AA)


def circle(page, cx, cy, r):
    wobbly(page, [(cx + r * math.cos(a), cy + r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 40)[:-1]], closed=True)


def write(page, text, x, y, size=44):
    pil = Image.fromarray(page)
    ImageDraw.Draw(pil).text((x + rng.randint(-3, 3), y + rng.randint(-3, 3)), text, font=ImageFont.truetype(str(FONT), size), fill=INK[::-1])
    page[:] = np.array(pil)


def formula(page, name, x, y, height):
    gray = cv2.cvtColor(cv2.imread(str(MATHS / name)), cv2.COLOR_BGR2GRAY).astype(np.float32)
    k = max(15, (min(gray.shape) // 2) | 1)
    paper = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    flat = np.clip((np.clip(gray / np.maximum(paper, 1) * 255, 0, 255) - 110) * (255 / 105), 0, 255)
    f = height / flat.shape[0]
    flat = cv2.resize(flat, (max(8, round(flat.shape[1] * f)), height), interpolation=cv2.INTER_AREA if f < 1 else cv2.INTER_CUBIC)
    flat = np.clip(flat, 0, 255)        # cubic resizing overshoots
    h, w = flat.shape
    w = min(w, W - x - 40)
    alpha = (255 - flat[:, :w])[:, :, None] / 255
    page[y:y + h, x:x + w] = (page[y:y + h, x:x + w] * (1 - alpha) + np.array(INK) * alpha).astype(np.uint8)
    return h


def build():
    page = np.full((H, W, 3), 255, np.uint8)
    # ---- 1: a sentence and a hand-ruled table
    write(page, '1.', 70, 90)
    write(page, 'The readings of the experiment are', 150, 90)
    left, top, cw, ch = 190, 190, 250, 62
    for r in range(5):
        wobbly(page, [(left, top + r * ch), (left + 3 * cw, top + r * ch)])
    for c in range(4):
        wobbly(page, [(left + c * cw, top), (left + c * cw, top + 4 * ch)])
    cells = [['Time (s)', 'Temp (C)', 'State'], ['0', '25', 'solid'], ['60', '48', 'solid'], ['120', '80', 'liquid']]
    for r, row in enumerate(cells):
        for c, text in enumerate(row):
            write(page, text, left + c * cw + 22, top + r * ch + 2, 38)
    # ---- 2: a formula, a drawing with labels, working that starts with numbers
    write(page, '2.', 66, 480)
    formula(page, 'crohme2019/0047.png', 170, 478, 70)
    circle(page, 420, 700, 110)
    wobbly(page, [(420, 590), (325, 755), (515, 755)], closed=True)
    wobbly(page, [(420, 700), (530, 700)])
    for text, x, y in [('A', 405, 540), ('B', 285, 750), ('C', 525, 750), ('O', 395, 690), ('r = 5 cm', 560, 665)]:
        write(page, text, x, y, 36)
    write(page, '= 78.5 sq cm', 720, 610)
    write(page, '25 x 3.14', 160, 830)          # starts with a number, and it is in the margin column
    # ---- 3: chemistry
    write(page, '3.', 70, 930)
    write(page, '2 H2 + O2  ->  2 H2O', 160, 930)
    cx, cy, r = 330, 1100, 70
    hexagon = [(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))) for a in range(-90, 270, 60)]
    wobbly(page, hexagon, closed=True)
    circle(page, cx, cy, 38)
    wobbly(page, [hexagon[1], (hexagon[1][0] + 70, hexagon[1][1] - 30)])
    write(page, 'OH', int(hexagon[1][0]) + 76, int(hexagon[1][1]) - 62, 38)
    write(page, 'phenol', 560, 1085, 40)
    write(page, '12 g of carbon gives 44 g of CO2', 150, 1200)   # "12" is not a question number
    # ---- 4: physics
    write(page, '4.', 68, 1300)
    wobbly(page, [(200, 1330), (640, 1330), (640, 1500), (200, 1500)], closed=True)
    zig = [(330 + 22 * i, 1330 + (18 if i % 2 else -18)) for i in range(1, 8)]
    cv2.line(page, (330, 1330), (506, 1330), (255, 255, 255), 9)
    wobbly(page, [(330, 1330)] + zig + [(506, 1330)])
    cv2.line(page, (400, 1500), (430, 1500), (255, 255, 255), 9)
    wobbly(page, [(400, 1470), (400, 1530)])
    wobbly(page, [(430, 1485), (430, 1515)], thickness=5)
    write(page, 'R = 6 ohm', 345, 1255, 36)
    write(page, '12 V', 385, 1535, 36)
    write(page, 'V = IR', 730, 1320)
    formula(page, 'hme100k/0061.png', 720, 1400, 120)
    formula(page, 'crohme2019/0052.png', 190, 1610, 90)
    return page


def photograph(page):
    """The clean page as a phone would show it."""
    img = page.astype(np.float32)
    img *= np.array([0.86, 0.93, 0.97], np.float32)                       # warm paper
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    shade = 1.0 - 0.33 * np.clip((xx / W) * 0.7 + (yy / H) * 0.5, 0, 1)   # darker towards the far corner
    shade -= 0.12 * np.exp(-(((xx - 300) / 260) ** 2 + ((yy - 1250) / 200) ** 2))   # the shadow of a hand
    img *= shade[:, :, None]
    m = cv2.getRotationMatrix2D((W / 2, H / 2), 2.2, 1.0)
    img = cv2.warpAffine(img, m, (W, H), flags=cv2.INTER_CUBIC, borderValue=(70, 105, 150))   # a desk shows at the corners
    img += np.random.default_rng(3).normal(0, 3.0, img.shape)
    img = cv2.GaussianBlur(np.clip(img, 0, 255).astype(np.uint8), (0, 0), 0.7)
    ok, data = cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, 80])
    return cv2.imdecode(data, cv2.IMREAD_COLOR)


if __name__ == '__main__':
    out = HERE / 'out' / 'mixed'
    out.mkdir(parents=True, exist_ok=True)
    clean = build()
    cv2.imwrite(str(out / 'mixed-sheet-clean.png'), clean)
    cv2.imwrite(str(out / 'mixed-sheet.jpg'), photograph(clean))
    print(out / 'mixed-sheet.jpg')
