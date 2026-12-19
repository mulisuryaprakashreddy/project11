"""The maths pilot paper, made like the Sociology papers of make_papers.py: a question paper, a marking scheme, and
an answer script to copy by hand, with the marks the script is written to score.

  python make_maths.py      (writes maths/ and expected-results-maths.pdf beside this file)

Formulas are written here as LaTeX between $ signs. In the PDFs they are drawn as formulas (matplotlib's
mathtext, installed in .pylib beside this file: pip install --target pilot/.pylib matplotlib). In the Word
files, which the app reads, they stay as $LaTeX$: the app compares a key formula and a formula read from
handwriting in that form.

The answer script is deliberately not all correct (right, partly right and wrong answers and one OR choice).
After writing it by hand, put the scan in handwritten_sets/ as maths_handwritten.pdf.
"""
import hashlib
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / '.pylib'))
import pymupdf  # noqa: E402

FONTS = HERE.parent / 'ai-training-assets' / 'finetune' / 'fonts'
OUT = HERE / 'maths'
PICS = OUT / '_formulas'
DPI = 300

# (number, marks, question, options or 'fill' or 'tf' or None, key, distribution, the student's answer as lines, marks the student should get)
# MCQ keys are a letter; fill-ins a value; true/false the word; a written key is [(point, marks)], an OR question two of those.
MA = {
    'lang': 'en', 'font': 'NotoSerif', 'title': 'MATHEMATICS', 'code': 'Code No. 211/PILOT/E', 'time': 'Time : 1½ Hours', 'max': 'Maximum Marks : 40',
    'note': ['This question paper has 25 questions in all.', 'All questions are compulsory.', 'Marks are given against each question.',
             'Section A has Questions 1 to 15 (1 mark each). Section B has Questions 16 to 25. Show the steps of your working.'],
    'secA': 'SECTION A', 'secB': 'SECTION B', 'fill': 'Fill in the blank :', 'tf': 'State True or False :', 'or': 'OR',
    'key_title': 'MARKING SCHEME', 'key_head': ['Q. No.', 'Expected value points', 'Distribution of marks', 'Total marks'],
    'script_title': 'ANSWER SCRIPT TO COPY BY HAND',
    'questions': [
        (1, 1, r'The value of $\sqrt{144}$ is', ['10', '12', '14', '16'], 'B', None, ['(B) 12'], 1),
        (2, 1, 'The HCF of 12 and 18 is', ['2', '3', '6', '9'], 'C', None, ['(C) 6'], 1),
        (3, 1, r'The roots of $x^{2} - 5x + 6 = 0$ are', ['1 and 6', '2 and 3', '-2 and -3', '5 and 6'], 'B', None, ['(A) 1 and 6'], 0),
        (4, 1, r'The value of $\sin 30^{\circ}$ is', [r'$\frac{1}{2}$', r'$\frac{\sqrt{3}}{2}$', '1', '0'], 'A', None, [r'(A) $\frac{1}{2}$'], 1),
        (5, 1, 'The sum of the angles of a triangle is', [r'$90^{\circ}$', r'$180^{\circ}$', r'$270^{\circ}$', r'$360^{\circ}$'], 'B', None, [r'(B) $180^{\circ}$'], 1),
        (6, 1, r'The area of a circle of radius $r$ is', [r'$2 \pi r$', r'$\pi r^{2}$', r'$\pi d$', r'$4 \pi r^{2}$'], 'B', None, [r'(B) $\pi r^{2}$'], 1),
        (7, 1, 'The 10th term of the AP 2, 5, 8, ... is', ['27', '29', '30', '32'], 'B', None, ['(B) 29'], 1),
        (8, 1, 'The probability of getting a head when a coin is tossed once is', ['0', r'$\frac{1}{4}$', r'$\frac{1}{2}$', '1'], 'C', None, ['(D) 1'], 0),
        (9, 1, r'The value of $2^{5}$ is _____.', 'fill', '32', None, ['32'], 1),
        (10, 1, r'The degree of the polynomial $x^{3} + 2x - 7$ is _____.', 'fill', '3', None, ['3'], 1),
        (11, 1, r'The value of $\tan 45^{\circ}$ is _____.', 'fill', '1', None, ['0'], 0),
        (12, 1, 'Every natural number is a whole number.', 'tf', 'True', None, ['True'], 1),
        (13, 1, r'$\sqrt{2}$ is a rational number.', 'tf', 'False', None, ['False'], 1),
        (14, 1, 'The diameter of a circle is twice its radius.', 'tf', 'True', None, ['True'], 1),
        (15, 1, 'A quadratic equation can have three roots.', 'tf', 'False', None, ['True'], 0),
        (16, 2, r'Solve : $2x + 3 = 11$', None, [(r'$2x = 8$', 1), (r'$x = 4$', 1)], '1×2',
         [r'$2x + 3 = 11$', r'$2x = 8$', r'$x = 4$'], 2),
        (17, 2, r'Simplify : $\frac{3}{4} + \frac{1}{6}$', None, [(r'$\frac{9}{12} + \frac{2}{12}$', 1), (r'$\frac{11}{12}$', 1)], '1×2',
         [r'$\frac{3}{4} + \frac{1}{6} = \frac{9}{12} + \frac{2}{12}$', r'$= \frac{11}{12}$'], 2),
        (18, 2, 'Find the area of a rectangle of length 12 cm and breadth 5 cm.', None,
         [('Area = length × breadth', 1), (r'$12 \times 5 = 60$ square cm', 1)], '1×2',
         ['Area = length + breadth', r'$= 12 + 5 = 17$'], 0),
        (19, 2, r'Find the value of $x$ if $3x - 7 = 8$.', None, [(r'$3x = 15$', 1), (r'$x = 5$', 1)], '1×2',
         [r'$3x - 7 = 8$', r'$3x = 15$', r'$x = 3$'], 1),
        (20, 2, r'Evaluate : $\sqrt{49} + \sqrt{25}$', None, [(r'$7 + 5$', 1), (r'$12$', 1)], '1×2',
         [r'$\sqrt{49} + \sqrt{25} = 7 + 5$', r'$= 12$'], 2),
        (21, 2, 'Find the mean of 4, 6, 8, 10 and 12.', None, [(r'$\frac{4 + 6 + 8 + 10 + 12}{5}$', 1), (r'$8$', 1)], '1×2',
         [r'Mean $= \frac{4 + 6 + 8 + 10 + 12}{5}$', r'$= \frac{40}{5} = 8$'], 2),
        (22, 3, r'Solve by factorisation : $x^{2} - 7x + 12 = 0$', None,
         [(r'$x^{2} - 3x - 4x + 12 = 0$', 1), (r'$(x - 3)(x - 4) = 0$', 1), (r'$x = 3$ or $x = 4$', 1)], '1×3',
         [r'$x^{2} - 7x + 12 = 0$', r'$x^{2} - 3x - 4x + 12 = 0$', r'$(x - 3)(x - 4) = 0$', r'$x = 3$ or $x = 4$'], 3),
        (23, 3, 'Find the 15th term of the AP 3, 7, 11, ...', None,
         [(r'$a = 3$, $d = 4$', 1), (r'$a_{15} = a + 14d$', 1), (r'$3 + 56 = 59$', 1)], '1×3',
         [r'$a = 3$, $d = 4$', r'$a_{15} = a + 14d$', r'$= 3 + 14 \times 4$', r'$= 3 + 52 = 55$'], 2),
        (24, 3, r'Evaluate : $\sin^{2} 30^{\circ} + \cos^{2} 60^{\circ}$', None,
         [(r'$\sin 30^{\circ} = \frac{1}{2}$ and $\cos 60^{\circ} = \frac{1}{2}$', 1), (r'$\frac{1}{4} + \frac{1}{4}$', 1), (r'$\frac{1}{2}$', 1)], '1×3',
         [r'$\sin 30^{\circ} = \frac{1}{2}$, $\cos 60^{\circ} = \frac{1}{2}$',
          r'$\left(\frac{1}{2}\right)^{2} + \left(\frac{1}{2}\right)^{2} = \frac{1}{4} + \frac{1}{4}$', r'$= \frac{1}{2}$'], 3),
        (25, 4, (r'Solve the pair of equations : $x + y = 10$ and $x - y = 4$',
                 'The sum of two numbers is 15 and their difference is 3. Find the numbers.'), None,
         ([(r'Adding the equations, $2x = 14$, so $x = 7$', 2), (r'$7 + y = 10$', 1), (r'$y = 3$', 1)],
          [(r'$x + y = 15$ and $x - y = 3$, so $2x = 18$ and $x = 9$', 2), (r'$9 + y = 15$', 1), (r'$y = 6$', 1)]),
         '2+1+1', [r'$x + y = 10$', r'$x - y = 4$', r'Adding, $2x = 14$', r'$x = 7$', r'$7 + y = 10$', r'$y = 4$'], 3),
    ],
}

CSS = '''
@font-face {font-family: NotoSerif; src: url(NotoSerif.ttf);}
body {font-size: 11.5pt; line-height: 1.6;}
h1 {font-size: 15pt; text-align: center; margin: 0;}
.c {text-align: center;} .meta {font-size: 10.5pt;}
h2 {font-size: 12pt; text-align: center; margin: 14px 0 6px 0;}
table {width: 100%; border-collapse: collapse;}
td {vertical-align: top; padding: 4px 4px;}
td.m {text-align: right; font-weight: bold;}
td.d {text-align: right;} td.t {text-align: right; font-weight: bold;}
table.key td {border-bottom: 1px solid #999;}
.or {text-align: center; font-weight: bold;}
.ans {margin: 0 0 16px 0;}
.line {margin: 6px 0 6px 22px;}
'''
ESC = lambda s: s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
MATH_RE = re.compile(r'\$([^$]+)\$')


def picture(latex, size=11.5):
    """The formula drawn as a picture: (file name, width and height in points)."""
    from matplotlib import mathtext
    from matplotlib.font_manager import FontProperties
    PICS.mkdir(parents=True, exist_ok=True)
    name = hashlib.md5(f'{latex}|{size}'.encode()).hexdigest()[:12] + '.png'
    if not (PICS / name).exists():
        mathtext.math_to_image('$' + latex.replace(chr(92) + 'frac', chr(92) + 'dfrac') + '$', str(PICS / name), dpi=DPI, format='png', prop=FontProperties(size=size))
    pix = pymupdf.Pixmap(str(PICS / name))
    return name, pix.width * 72 / DPI, pix.height * 72 / DPI


def html(text):
    """Words as they are, formulas as pictures."""
    out, at = '', 0
    for m in MATH_RE.finditer(text):
        name, w, h = picture(m.group(1))
        out += ESC(text[at:m.start()]) + f'<img src="{name}" width="{w:.1f}" height="{h:.1f}"/>'
        at = m.end()
    return out + ESC(text[at:])


def typed(text):
    """A formula as it is typed in an option of the Word paper: "1/2", "πr²"."""
    def one(m):
        t = m.group(1)
        t = re.sub(r'\\frac\{\\sqrt\{(\w+)\}\}\{(\w+)\}', r'√\1/\2', t)
        t = re.sub(r'\\frac\{(\w+)\}\{(\w+)\}', r'\1/\2', t)
        t = t.replace(r'^{\circ}', '°').replace('^{2}', '²').replace(r'\pi', 'π').replace(' ', '')
        return t
    return MATH_RE.sub(one, text)


def body(h):
    return f'<body style="font-family:NotoSerif">{h}</body>'


def question_paper(p):
    h = f'<h1>{ESC(p["title"])}</h1><p class="c meta">{ESC(p["code"])}</p>'
    h += f'<table><tr><td class="meta">{ESC(p["time"])} ]</td><td class="meta" style="text-align:right">[ {ESC(p["max"])}</td></tr></table>'
    h += '<p class="meta">' + '<br/>'.join(f'({r}) {ESC(n)}' for r, n in zip(['i', 'ii', 'iii', 'iv'], p['note'])) + '</p>'
    h += f'<h2>{ESC(p["secA"])}</h2><table>'
    for n, marks, q, opts, *_ in p['questions']:
        if n == 16:
            h += f'</table><h2>{ESC(p["secB"])}</h2><table>'
        if n == 9:
            h += f'<tr><td><b>{ESC(p["fill"])}</b></td><td class="m" width="40"></td></tr>'
        if n == 12:
            h += f'<tr><td><b>{ESC(p["tf"])}</b></td><td class="m" width="40"></td></tr>'
        text = f'(a) {html(q[0])}<div class="or">{ESC(p["or"])}</div>(b) {html(q[1])}' if isinstance(q, tuple) else html(q)
        if isinstance(opts, list):
            text += '<br/>' + ' &#160; &#160; &#160; '.join(f'({"ABCD"[i]}) {html(o)}' for i, o in enumerate(opts))
        h += f'<tr><td><b>{n}.</b> {text}</td><td class="m" width="40">{marks}</td></tr>'
    return body(h + '</table>')


def points_html(points):
    return '<br/>'.join(f'({r}) {html(t)} [{m}]' for r, (t, m) in zip(['i', 'ii', 'iii', 'iv'], points))


def marking_scheme(p):
    head = p['key_head']
    h = f'<h1>{ESC(p["title"])}</h1><p class="c meta">{ESC(p["code"])}</p><h2>{ESC(p["key_title"])}</h2>'
    h += f'<table class="key"><tr><td><b>{ESC(head[0])} · {ESC(head[1])}</b></td><td class="d" width="85"><b>{ESC(head[2])}</b></td><td class="t" width="70"><b>{ESC(head[3])}</b></td></tr>'
    for n, marks, q, opts, key, dist, *_ in p['questions']:
        if isinstance(opts, list):
            text = f'({key}) {html(opts["ABCD".index(key)])}'
        elif opts in ('fill', 'tf'):
            text = ESC(key)
        elif isinstance(key, tuple):
            text = f'(a) {points_html(key[0])}<div class="or">{ESC(p["or"])}</div>(b) {points_html(key[1])}'
        else:
            text = points_html(key)
        h += f'<tr><td><b>{n}.</b> {text}</td><td class="d" width="85">{dist or ""}</td><td class="t" width="70">{marks}</td></tr>'
    return body(h + '</table>')


def answer_script(p):
    h = f'<h1>{ESC(p["title"])}</h1><h2>{ESC(p["script_title"])}</h2>'
    h += ('<p class="meta">Copy these answers by hand on ruled paper, in blue or black pen. Write the question number first '
          '(for example "16."), then the first line of the answer beside it. Write every line of the working on a line of '
          'its own, as it is set out here, and leave one empty line between answers. Write fractions with the bar, one number '
          'above the other. Some answers are wrong on purpose: copy them as they are. Do not write the marks.</p>')
    for n, _, _, _, _, _, lines, _ in p['questions']:
        h += f'<div class="ans"><b>{n}.</b> {html(lines[0])}' + ''.join(f'<div class="line">{html(l)}</div>' for l in lines[1:]) + '</div>'
    return body(h)


def write(page_html, path, footer):
    archive = pymupdf.Archive(str(FONTS))
    if PICS.is_dir():
        archive.add(str(PICS))
    story = pymupdf.Story(html=page_html, user_css=CSS, archive=archive)
    writer = pymupdf.DocumentWriter(str(path))
    page, where, more = pymupdf.paper_rect('a4'), pymupdf.paper_rect('a4') + (50, 50, -50, -60), True
    while more:
        device = writer.begin_page(page)
        more, _ = story.place(where)
        story.draw(device)
        writer.end_page()
    writer.close()
    doc = pymupdf.open(str(path))
    for i, pg in enumerate(doc):
        pg.insert_text((pg.rect.width / 2 - 40, pg.rect.height - 30), f'{footer}  {i + 1}/{len(doc)}', fontsize=8, color=(0.4, 0.4, 0.4))
    doc.saveIncr()
    return len(doc)


def expected(p):
    rows = ''.join(f'<tr><td>{q[0]}</td><td>{q[1]}</td><td class="t">{q[7]}</td></tr>' for q in p['questions'])
    h = ('<h1>Expected question-wise valuation: Mathematics</h1><p class="c meta">The answer script is written to score these marks. '
         'Compare the system\'s result sheet with this table.</p>'
         '<table class="key"><tr><td><b>Q.</b></td><td><b>Max</b></td><td class="t"><b>Marks</b></td></tr>'
         f'{rows}<tr><td><b>Total</b></td><td><b>40</b></td><td class="t">{sum(q[7] for q in p["questions"])}</td></tr></table>')
    write(body(h), HERE / 'expected-results-maths.pdf', 'Expected valuation')


def word_files(p, out):
    """The question paper and the key as Word files, which the app reads without a model. Formulas stay $LaTeX$;
    the options of a multiple-choice question are typed ("1/2")."""
    import docx
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Pt

    def new(title):
        d = docx.Document()
        d.styles['Normal'].font.size = Pt(11)
        for text in (p['title'], p['code'], title):
            if text:
                d.add_paragraph(text).alignment = WD_ALIGN_PARAGRAPH.CENTER
        return d

    def line(d, text, marks=None):
        d.add_paragraph(text + (f'\t{marks}' if marks is not None else ''))      # marks behind a tab, as the app reads Word papers

    qp = new(None)
    line(qp, f'{p["time"]} ]   [ {p["max"]}')
    for i, n in enumerate(p['note']):
        line(qp, f'({["i", "ii", "iii", "iv"][i]}) {n}')
    line(qp, p['secA'])
    for n, marks, q, opts, *_ in p['questions']:
        if n == 16:
            line(qp, p['secB'])
        if n == 9:
            line(qp, p['fill'])
        if n == 12:
            line(qp, p['tf'])
        if isinstance(q, tuple):
            line(qp, f'{n}. (a) {q[0]}', marks)
            line(qp, 'OR')
            line(qp, f'(b) {q[1]}')
        else:
            line(qp, f'{n}. {q}', marks)
        if isinstance(opts, list):
            line(qp, '   '.join(f'({"ABCD"[i]}) {typed(o)}' for i, o in enumerate(opts)))
    qp.save(out / '1-question-paper.docx')

    key = new(p['key_title'])
    roman = ['i', 'ii', 'iii', 'iv']

    def points(first, pts, tail):
        for i, (t, _) in enumerate(pts):
            line(key, f'{first if i == 0 else ""}({roman[i]}) {t}', tail if i == len(pts) - 1 else None)

    for n, marks, q, opts, k, dist, *_ in p['questions']:
        tail = f'{dist}\t{marks}' if dist else marks
        if isinstance(opts, list):
            line(key, f'{n}. ({k}) {typed(opts["ABCD".index(k)])}', tail)
        elif opts in ('fill', 'tf'):
            line(key, f'{n}. {k}', tail)
        elif isinstance(k, tuple):
            points(f'{n}. (a) ', k[0], None)
            line(key, 'OR')
            points('(b) ', k[1], tail)
        else:
            points(f'{n}. ', k, tail)
    key.save(out / '2-answer-key.docx')


if __name__ == '__main__':
    assert sum(q[1] for q in MA['questions']) == 40
    OUT.mkdir(exist_ok=True)
    code = 'Mathematics 211/PILOT/E'
    pages = [write(question_paper(MA), OUT / '1-question-paper.pdf', code + ' - question paper'),
             write(marking_scheme(MA), OUT / '2-answer-key.pdf', code + ' - answer key'),
             write(answer_script(MA), OUT / '3-answers-to-copy-by-hand.pdf', code + ' - answers to copy')]
    word_files(MA, OUT)
    expected(MA)
    print('maths pages:', pages, '· expected score', sum(q[7] for q in MA['questions']), '/ 40')
