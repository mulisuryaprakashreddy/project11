"""Made-up answer sheets for the edge cases of the question splitter, each with its truth beside it.

    python make_edge.py            -> out/<name>/page-N.jpg, out/<name>/truth.json

The writing is a handwriting font with every word placed a little off, not a real hand. truth.json:
  {"questions": [...labels of the paper...], "exact": true|false, "about": "...",
   "lines": [{"page", "box": [x0, y0, x1, y1] as shares of the page, "key": question id or null, "what"}]}
exact: false when the page was turned or photographed, so the boxes no longer say where the lines are.
"""
import json
import math
import random
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
FONTS = HERE.parent.parent / 'answergrade' / 'backend' / 'test' / 'bench' / 'fonts'
OUT = HERE / 'out'
W, H = 1240, 1754
INK = (25, 40, 120)          # RGB: blue pen

WORDS = ('Photosynthesis is the process by which green plants make their food',
         'Water is absorbed by the roots and carried to the leaves',
         'The capital of the state is the seat of its government',
         'A democracy is a government chosen by the people',
         'Friction is the force that opposes motion between two surfaces',
         'The heart pumps blood to every part of the body',
         'Evaporation changes a liquid into vapour below its boiling point',
         'Trade between villages grew when roads were built',
         'The moon has no light of its own and reflects sunlight',
         'Soil erosion is the loss of the top layer of soil by wind and water',
         'Metals are good conductors of heat and electricity',
         'The constitution gives every citizen equal rights',
         'Sound needs a medium to travel and cannot pass through vacuum',
         'Rivers deposit fertile soil on the plains during floods',
         'An acid turns blue litmus paper red',
         'The lungs take in oxygen and give out carbon dioxide')


class Sheet:
    def __init__(self, name, questions, about, font='Kalam.ttf', size=46, gap=74, left=95, indent=190, seed=1,
                 ruled=False, effect='scan'):
        self.name, self.questions, self.about = name, questions, about
        self.font_file, self.size, self.gap, self.left, self.indent = str(FONTS / font), size, gap, left, indent
        self.rng = random.Random(seed)
        self.ruled, self.effect = ruled, effect
        self.pages, self.truth = [], []
        self.new_page()

    # ------------------------------------------------------------ pages
    def new_page(self):
        self.page = Image.new('RGB', (W, H), (255, 255, 255))
        self.draw = ImageDraw.Draw(self.page)
        self.pages.append(self.page)
        self.y = 120
        if self.ruled:
            for y in range(150, H - 60, self.gap):
                self.draw.line([(0, y), (W, y)], fill=(170, 195, 230), width=2)
            self.draw.line([(self.indent - 30, 0), (self.indent - 30, H)], fill=(225, 120, 130), width=3)
            self.y = 150 - self.size - 6

    def font(self, size=None):
        return ImageFont.truetype(self.font_file, size or self.size)

    def words(self, text, x, y, size=None, strike=False):
        """Writes text word by word, each a little off. Returns its box."""
        f = self.font(size)
        x0, top, bottom = x, 10 ** 6, 0
        for word in text.split(' '):
            dy = self.rng.uniform(-3, 3)
            self.draw.text((x, y + dy), word, font=f, fill=INK)
            b = self.draw.textbbox((x, y + dy), word, font=f)
            top, bottom = min(top, b[1]), max(bottom, b[3])
            x = b[2] + f.size * 0.28 + self.rng.uniform(-2, 3)
        if strike:
            ym = (top + bottom) / 2
            self.draw.line([(x0 - 6, ym + self.rng.uniform(-4, 4)), (x - 4, ym + self.rng.uniform(-4, 4))], fill=INK, width=4)
        return [x0, top, x, bottom]

    def note(self, box, key, what):
        self.truth.append({'page': len(self.pages), 'box': [round(box[0] / W, 4), round(box[1] / H, 4), round(box[2] / W, 4), round(box[3] / H, 4)],
                           'key': key, 'what': what})

    def line(self, text, key, x=None, what='line', size=None, strike=False, advance=True):
        box = self.words(text, self.indent if x is None else x, self.y, size, strike)
        self.note(box, key, what)
        if advance:
            self.y += self.gap
        return box

    def start(self, label, text, key, what='start', label_x=None, strike=False, circle=False):
        """A line that begins an answer: the number at the margin, the words after it."""
        lx = self.left if label_x is None else label_x
        a = self.words(label, lx + self.rng.uniform(-6, 6), self.y, strike=strike)
        if circle:
            self.draw.ellipse([a[0] - 12, a[1] - 10, a[2] + 4, a[3] + 10], outline=INK, width=3)
        box = a
        if text:
            b = self.words(text, max(self.indent, a[2] + 22), self.y, strike=strike)
            box = [a[0], min(a[1], b[1]), b[2], max(a[3], b[3])]
        self.note(box, key, what)
        self.y += self.gap

    def answer(self, label, key, lines, **kw):
        self.start(label, lines[0], key, **kw)
        for text in lines[1:]:
            self.line(text, key)

    def space(self, n=0.5):
        self.y += int(self.gap * n)

    def sentence(self, n=1):
        return [self.rng.choice(WORDS)[:44 + self.rng.randrange(0, 12)] for _ in range(n)]

    # ------------------------------------------------------------ things that are not words
    def wobbly(self, points, closed=False, width=3):
        pts = []
        seq = points + (points[:1] if closed else [])
        for (x0, y0), (x1, y1) in zip(seq, seq[1:]):
            steps = max(2, int(math.hypot(x1 - x0, y1 - y0) / 18))
            for i in range(steps):
                t = i / steps
                pts.append((x0 + (x1 - x0) * t + self.rng.uniform(-1.6, 1.6), y0 + (y1 - y0) * t + self.rng.uniform(-1.6, 1.6)))
        pts.append(seq[-1])
        self.draw.line(pts, fill=INK, width=width)

    def table(self, key, cells, col=230, row=70):
        x0, y0 = self.indent, self.y + 10
        rows, cols = len(cells), len(cells[0])
        for r in range(rows + 1):
            self.wobbly([(x0, y0 + r * row), (x0 + cols * col, y0 + r * row)])
        for c in range(cols + 1):
            self.wobbly([(x0 + c * col, y0), (x0 + c * col, y0 + rows * row)])
        for r, line in enumerate(cells):
            for c, text in enumerate(line):
                self.words(text, x0 + c * col + 16, y0 + r * row + 6, size=self.size - 8)
        self.note([x0, y0, x0 + cols * col, y0 + rows * row], key, 'table')
        self.y = y0 + rows * row + 30

    def triangle(self, key):
        x0, y0 = self.indent + 120, self.y + 20
        pts = [(x0, y0 + 230), (x0 + 330, y0 + 230), (x0 + 110, y0)]
        self.wobbly(pts, closed=True)
        for (x, y), name in zip(pts, 'ABC'):
            self.words(name, x - 34 if name != 'B' else x + 12, y - 30, size=self.size - 6)
        self.words('5 cm', x0 + 120, y0 + 236, size=self.size - 10)
        self.note([x0 - 40, y0 - 30, x0 + 380, y0 + 290], key, 'drawing')
        self.y = y0 + 310

    def circuit(self, key):
        x0, y0 = self.indent + 80, self.y + 30
        self.wobbly([(x0, y0), (x0 + 420, y0), (x0 + 420, y0 + 190), (x0, y0 + 190)], closed=True)
        self.draw.rectangle([x0 + 150, y0 - 18, x0 + 270, y0 + 18], fill=(255, 255, 255), outline=INK, width=3)
        self.words('R = 4', x0 + 160, y0 - 70, size=self.size - 8)
        self.words('12 V', x0 + 150, y0 + 200, size=self.size - 8)
        self.note([x0 - 10, y0 - 70, x0 + 440, y0 + 250], key, 'drawing')
        self.y = y0 + 280

    # ------------------------------------------------------------ the camera
    def finish(self, page, seed):
        rng = np.random.default_rng(seed)
        img = np.array(page)[:, :, ::-1].astype(np.float32)             # BGR
        paper = np.array([228, 240, 246], np.float32)                   # warm white
        img = img / 255.0 * paper
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        shade = 1.0 - 0.10 * (xx / W) - 0.07 * (yy / H)                  # light from the top left
        img = img * shade[:, :, None] + rng.normal(0, 3.0, img.shape)
        img = cv2.GaussianBlur(np.clip(img, 0, 255).astype(np.uint8), (0, 0), 0.7)
        if self.effect == 'scan':
            return img
        if self.effect.startswith('turn'):
            m = cv2.getRotationMatrix2D((W / 2, H / 2), float(self.effect[4:]), 1.0)
            return cv2.warpAffine(img, m, (W, H), borderValue=(215, 228, 235))
        # 'photo': the sheet on a wooden desk, seen a little from the side
        desk = np.full((H + 260, W + 260, 3), (60, 105, 150), np.uint8)
        grain = rng.normal(0, 10, (H + 260, 1, 1)) + rng.normal(0, 4, desk.shape)
        desk = np.clip(desk + grain, 0, 255).astype(np.uint8)
        src = np.array([[0, 0], [W, 0], [W, H], [0, H]], np.float32)
        dst = np.array([[150, 110], [W + 120, 140], [W + 150, H + 150], [110, H + 120]], np.float32)
        m = cv2.getPerspectiveTransform(src, dst)
        warped = cv2.warpPerspective(img, m, (W + 260, H + 260))
        mask = cv2.warpPerspective(np.full((H, W), 255, np.uint8), m, (W + 260, H + 260))
        desk[mask > 0] = warped[mask > 0]
        return cv2.GaussianBlur(desk, (0, 0), 0.8)

    def save(self):
        out = OUT / self.name
        out.mkdir(parents=True, exist_ok=True)
        for n, page in enumerate(self.pages, 1):
            cv2.imwrite(str(out / f'page-{n}.jpg'), self.finish(page, 100 + n), [cv2.IMWRITE_JPEG_QUALITY, 90])
        (out / 'truth.json').write_text(json.dumps({'questions': self.questions, 'exact': self.effect == 'scan', 'about': self.about,
                                                    'lines': self.truth}, indent=1), encoding='utf8')
        print(self.name, len(self.pages), 'page(s),', len(self.truth), 'things written')


def numbers(n):
    return [str(i) for i in range(1, n + 1)]


def e01():
    s = Sheet('e01-subparts', ['1', '2', '3a', '3b', '3c', '4a', '4b', '5'], 'Parts: "3. (a)" then "(b)" "(c)" under it; "4a)" "4b)"', seed=1)
    s.answer('1.', '1', s.sentence(2)); s.space()
    s.answer('2.', '2', s.sentence(1)); s.space()
    s.answer('3. (a)', '3a', s.sentence(2))
    s.answer('(b)', '3b', s.sentence(2), label_x=s.left + 62)
    s.answer('(c)', '3c', s.sentence(1), label_x=s.left + 62); s.space()
    s.answer('4a)', '4a', s.sentence(2))
    s.answer('4b)', '4b', s.sentence(2)); s.space()
    s.answer('5.', '5', s.sentence(2))
    s.save()


def e02():
    s = Sheet('e02-skipped-order', numbers(10), 'Written 1 2 4 5 7 6 9 10 and then 3 at the end; 8 never answered', seed=2)
    for n in (1, 2, 4, 5, 7, 6, 9, 10, 3):
        s.answer(f'{n}.', str(n), s.sentence(2 if n % 2 else 1)); s.space(0.35)
    s.save()


def e03():
    s = Sheet('e03-prefixes', numbers(8), 'Every answer begins another way: Q1. Q.2 Ans 3: Ans. 4) 5) (6) 7 - Answer 8:', font='PatrickHand.ttf', size=50, indent=250, seed=3)
    for label, n in (('Q1.', 1), ('Q.2', 2), ('Ans 3:', 3), ('Ans. 4)', 4), ('5)', 5), ('(6)', 6), ('7 -', 7), ('Answer 8:', 8)):
        s.answer(label, str(n), s.sentence(2)); s.space(0.3)
    s.save()


def e04():
    s = Sheet('e04-numbers-in-working', numbers(6), 'Working that begins with numbers, list points, (i) (ii), and two lines at the margin that begin with a number', seed=4)
    s.answer('1.', '1', ['Area = l x b', '= 12 x 5', '= 60 sq cm'])
    s.line('2 sides of a rectangle are equal', '1', x=s.left, what='trap: line at the margin beginning with 2'); s.space(0.4)
    s.answer('2.', '2', ['2x + 3 = 11', '2x = 8', 'x = 4']); s.space(0.4)
    s.answer('3.', '3', ['Steps to add fractions:'])
    for i, t in enumerate(('Take the LCM of the denominators', 'Add the numerators', 'Simplify the answer'), 1):
        s.line(f'{i}. {t}', '3', what=f'list point {i}')
    s.space(0.4)
    s.answer('4.', '4', ['25 x 3.14 = 78.5'])
    s.line('12 g of carbon gives 44 g of CO2', '4', x=s.left, what='trap: line at the margin beginning with 12')
    s.line('3 moles react with 6 moles', '4'); s.space(0.4)
    s.answer('5.', '5', ['(i) x = 2', '(ii) y = 3', '6 + 4 = 10']); s.space(0.4)
    s.answer('6.', '6', ['Mean = 40 / 5', '= 8'])
    s.save()


def e05():
    s = Sheet('e05-table-drawing', numbers(4), 'A table, a triangle and a circuit inside answers', seed=5, gap=70)
    s.answer('1.', '1', ['The three states of matter are:'])
    s.table('1', [['State', 'Shape', 'Volume'], ['Solid', 'fixed', 'fixed'], ['Liquid', 'not fixed', 'fixed'], ['Gas', 'not fixed', 'not fixed']]); s.space(0.3)
    s.answer('2.', '2', ['Area of triangle ABC = 1/2 x base x height'])
    s.triangle('2')
    s.line('= 1/2 x 5 x 4 = 10 sq cm', '2'); s.space(0.3)
    s.answer('3.', '3', ['V = I R'])
    s.circuit('3')
    s.line('I = 12 / 4 = 3 A', '3'); s.space(0.3)
    s.answer('4.', '4', s.sentence(2))
    s.save()


def e06():
    s = Sheet('e06-two-columns', numbers(20), 'Short answers 1-10 in a left column and 11-20 in a right column', seed=6, gap=110)
    top = s.y
    for n in range(1, 21):
        if n == 11:
            s.y = top
        x = s.left if n <= 10 else 680
        a = s.words(f'{n}.', x, s.y)
        b = s.words('(' + s.rng.choice('ABCD') + ')  ' + s.rng.choice(('True', 'False', '12', '3.5', 'oxygen', 'Delhi')), a[2] + 26, s.y)
        s.note([a[0], min(a[1], b[1]), b[2], max(a[3], b[3])], str(n), 'start')
        s.y += s.gap
    s.save()


def e07():
    s = Sheet('e07-ruled-paper', numbers(8), 'Ruled notebook paper with a red margin line; the numbers stand left of it', seed=7, ruled=True, left=60, indent=200, gap=72, size=44)
    for n in range(1, 9):
        s.answer(f'{n}.', str(n), s.sentence(2 + (n % 3 == 0)))
    s.save()


def e08():
    s = Sheet('e08-crossed-blank', numbers(8), 'Answer 3 struck out and written again; 5 left blank; a struck line inside 7', seed=8)
    s.answer('1.', '1', s.sentence(2)); s.space(0.3)
    s.answer('2.', '2', s.sentence(1)); s.space(0.3)
    s.answer('3.', '3', s.sentence(2), strike=True, what='start (struck out)')
    s.truth[-1]['what'] = 'struck line'
    s.draw.line([(s.left, s.y - s.gap + 30), (s.left + 900, s.y - s.gap + 30)], fill=INK, width=4); s.space(0.3)
    s.answer('3.', '3', s.sentence(2), what='start (written again)'); s.space(0.3)
    s.answer('4.', '4', s.sentence(1)); s.space(0.3)
    s.start('5.', '', '5', what='start (blank answer)'); s.space(0.3)
    s.answer('6.', '6', s.sentence(2)); s.space(0.3)
    s.start('7.', s.sentence(1)[0], '7')
    s.line(s.sentence(1)[0], '7', strike=True, what='struck line')
    s.line(s.sentence(1)[0], '7'); s.space(0.3)
    s.answer('8.', '8', s.sentence(1))
    s.save()


def e09():
    s = Sheet('e09-two-pages-contd', numbers(6), 'Lines of an answer go back to the margin; answer 3 runs on to page 2; "3 contd." after 5', font='Caveat.ttf', size=56, gap=72, seed=9)
    def prose(label, key, n):
        s.start(label, s.sentence(1)[0], key)
        for _ in range(n - 1):
            s.line(s.sentence(1)[0] + ' and so on', key, x=s.left)
    prose('1.', '1', 5); s.space(0.4)
    prose('2.', '2', 6); s.space(0.4)
    prose('3.', '3', 7)
    s.new_page()
    for _ in range(3):
        s.line(s.sentence(1)[0] + ' and so on', '3', x=s.left, what='line carried over from page 1')
    s.space(0.4)
    prose('4.', '4', 4); s.space(0.4)
    prose('5.', '5', 3); s.space(0.4)
    prose('3 contd.', '3', 3); s.truth[-3]['what'] = 'start ("3 contd.")'; s.space(0.4)
    prose('6.', '6', 3)
    s.save()


def e10():
    s = Sheet('e10-desk-photo', numbers(10), 'Photographed on a wooden desk from the side', font='IndieFlower.ttf', size=44, gap=70, seed=10, effect='photo')
    for n in range(1, 11):
        s.answer(f'{n}.', str(n), s.sentence(2)); s.space(0.15)
    s.save()


def e11():
    s = Sheet('e11-dense-30', numbers(30), '30 one-line answers in small writing on one page', size=34, gap=52, indent=170, seed=11)
    for n in range(1, 31):
        s.start(f'{n}.', '(' + s.rng.choice('ABCD') + ') ' + s.rng.choice(WORDS)[:30], str(n))
    s.save()


def e12():
    s = Sheet('e12-headers', numbers(8), 'Name and roll number, section headings, a page number and a total', seed=12)
    s.line('Name: R. Lakshmi        Roll No: 23', None, x=s.left, what='header')
    s.line('Subject: Science        Class: 8 B', None, x=s.left, what='header'); s.space(0.3)
    s.line('SECTION A', None, x=450, what='heading'); s.space(0.2)
    for n in range(1, 6):
        s.answer(f'{n}.', str(n), s.sentence(1 + (n == 3))); s.space(0.2)
    s.line('SECTION B', None, x=450, what='heading'); s.space(0.2)
    for n in range(6, 9):
        s.answer(f'{n}.', str(n), s.sentence(2)); s.space(0.2)
    s.y = H - 130
    s.line('2', None, x=600, what='page number')
    s.save()


def e13():
    s = Sheet('e13-big-circled-turned', numbers(6), 'Large writing, every number circled, the page turned 4 degrees', size=66, gap=104, indent=230, seed=13, effect='turn4')
    for n in range(1, 7):
        s.answer(str(n), str(n), [t[:30] for t in s.sentence(2)], circle=True); s.space(0.15)
    s.save()


def e14():
    s = Sheet('e14-lists-at-margin', numbers(6), 'Lists of points written at the margin, starting again from 1, inside answers 2 and 5', seed=14)
    s.answer('1.', '1', s.sentence(2)); s.space(0.4)
    s.answer('2.', '2', ['The uses of water are:'])
    for i, t in enumerate(('Drinking and cooking', 'Growing crops', 'Making electricity'), 1):
        s.start(f'{i}.', t, '2', what=f'list point {i} at the margin')
    s.space(0.4)
    s.answer('3.', '3', s.sentence(2)); s.space(0.4)
    s.answer('4.', '4', s.sentence(1)); s.space(0.4)
    s.answer('5.', '5', ['Three kinds of soil:'])
    for i, t in enumerate(('Sandy soil', 'Clay soil', 'Loamy soil'), 1):
        s.start(f'{i}.', t, '5', what=f'list point {i} at the margin')
    s.space(0.4)
    s.answer('6.', '6', s.sentence(2))
    s.save()


def e15():
    s = Sheet('e15-bare-numbers', numbers(8), 'Numbers with no full stop or bracket; working at the margin that begins with a number', font='PatrickHand.ttf', size=50, seed=15)
    s.answer('1', '1', s.sentence(2)); s.space(0.3)
    s.answer('2', '2', ['Length of the rope'])
    s.line('12 cm is cut from each end', '2', x=s.left, what='trap: "12 cm" at the margin'); s.space(0.3)
    s.answer('3', '3', s.sentence(1)); s.space(0.3)
    s.answer('4', '4', ['Take away three from seven'])
    s.line('7 - 3 = 4', '4', x=s.left, what='trap: "7 - 3 = 4" at the margin')
    s.line('5 + 4 = 9', '4', x=s.left, what='trap: "5 + 4 = 9" at the margin'); s.space(0.3)
    s.answer('5', '5', s.sentence(2)); s.space(0.3)
    s.answer('6', '6', s.sentence(1)); s.space(0.3)
    s.answer('7', '7', s.sentence(2)); s.space(0.3)
    s.answer('8', '8', s.sentence(1))
    s.save()


def e16():
    s = Sheet('e16-parts-roman', ['1', '2a', '2b', '3i', '3ii', '3iii', '4'], 'Parts as "2(a)" "2(b)", then "3." with "(i)" "(ii)" "(iii)" under it; option letters in answer 1', seed=16)
    s.answer('1.', '1', ['The right options are:'])
    s.line('(b) oxygen', '1', what='option letter'); s.line('(d) nitrogen', '1', what='option letter'); s.space(0.4)
    s.answer('2(a)', '2a', s.sentence(2))
    s.answer('2(b)', '2b', s.sentence(1)); s.space(0.4)
    s.start('3.', s.sentence(1)[0], '3i')
    s.answer('(i)', '3i', s.sentence(1), label_x=s.left + 50, what='part (i) written under "3."')
    s.answer('(ii)', '3ii', s.sentence(2), label_x=s.left + 50)
    s.answer('(iii)', '3iii', s.sentence(1), label_x=s.left + 50); s.space(0.4)
    s.answer('4.', '4', s.sentence(2))
    s.save()


def e17():
    s = Sheet('e17-prefixes-2', numbers(8), 'Q-1  Que 2  Sol. 3  Question 4  Q no 5  Ans-6  "Answer 7" centred on its own line  Q8)', font='IndieFlower.ttf', size=46, indent=330, seed=17)
    for label, n in (('Q-1', 1), ('Que 2', 2), ('Sol. 3', 3), ('Question 4', 4), ('Q no 5', 5), ('Ans-6', 6)):
        s.answer(label, str(n), s.sentence(2)); s.space(0.3)
    s.line('Answer 7', '7', x=470, what='start (centred heading)')
    s.line(s.sentence(1)[0], '7', x=s.left); s.line(s.sentence(1)[0], '7', x=s.left); s.space(0.3)
    s.answer('Q8)', '8', s.sentence(2))
    s.save()


def e18():
    s = Sheet('e18-section-first', numbers(10), 'Questions 6 to 10 answered first, then 1 to 5', seed=18, gap=70)
    for n in (6, 7, 8, 9, 10, 1, 2, 3, 4, 5):
        s.answer(f'{n}.', str(n), s.sentence(2 if n in (6, 9, 2) else 1)); s.space(0.25)
    s.save()


def e19():
    s = Sheet('e19-contd-rough', numbers(5), 'Answer 3 runs on to page 2 under "contd."; rough work with sums at the end', seed=19)
    s.answer('1.', '1', s.sentence(3)); s.space(0.4)
    s.answer('2.', '2', s.sentence(4)); s.space(0.4)
    s.answer('3.', '3', s.sentence(8))
    s.new_page()
    s.line('contd.', '3', x=s.left, what='"contd." without a number')
    for t in s.sentence(3):
        s.line(t, '3')
    s.space(0.4)
    s.answer('4.', '4', s.sentence(2)); s.space(0.4)
    s.answer('5.', '5', s.sentence(2)); s.space(0.8)
    s.line('Rough work', None, x=s.left, what='rough work heading')
    for t in ('12 x 4 = 48', '48 + 7 = 55', '3. 55 / 5 = 11'):
        s.line(t, None, x=s.left, what='rough work')
    s.save()


def e20():
    s = Sheet('e20-wandering-margin', numbers(7), 'The margin drifts to the right down the page; one number stands alone on its line', font='Caveat.ttf', size=56, gap=74, seed=20)
    for n in range(1, 8):
        s.left, s.indent = 95 + 14 * (n - 1), 190 + 14 * (n - 1)
        if n == 4:
            s.start('4.', '', '4', what='start (number alone on its line)')
            for t in s.sentence(2):
                s.line(t, '4', x=s.left)
        else:
            s.answer(f'{n}.', str(n), s.sentence(2 + (n % 2)))
        s.space(0.3)
    s.save()


if __name__ == '__main__':
    import sys
    for make in (e01, e02, e03, e04, e05, e06, e07, e08, e09, e10, e11, e12, e13, e14, e15, e16, e17, e18, e19, e20):
        if not sys.argv[1:] or any(make.__name__ == a[:3] for a in sys.argv[1:]):
            make()
