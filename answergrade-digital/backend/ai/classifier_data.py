"""Made-up answer sheets, as lists of lines, for training the line classifier (line_classifier.py).

    python classifier_data.py [sheets] [seed]      prints how many lines of each kind and a few windows

Each sheet is one student: one language (English, Hindi or Telugu), one way of writing question numbers, one
reader that makes its usual mistakes at its own rate. Everything in the rule book's catalogue is drawn:

  numbers      "7." "7)" "(7)" "7" "Q7" "Q.7" "Q no 7" "Ans 7" "Answer 7:" "Sol 7" "[7]" circled, Hindi and Telugu
               digits and words (प्र. ७, उत्तर ७, ప్ర. ౭, జవాబు ౭), stuck to the first word ("7.The")
  parts        "3. (a)" then "(b)" "(c)"; "4a)" "4b)"; "(i)" "(ii)"
  continued    "3 contd." "(3 continued)" "Q.3 (cont.)" "contd." alone; lines that go on at the top of a new page
  traps        working that begins with a number at the margin ("12 g of carbon", "5 cm = 0.05 m", "1947 was"),
               lists of points "1." "2." "3." and "(i)" "(ii)" inside an answer, equation labels
  order        questions left out, a block answered first, one question answered late
  blank        "5." with "6." straight under it
  noise        name, roll number, subject, "SECTION B", page numbers, crossed-out lines, rough work
  reader       the full stop dropped ("16" for "16."), "5." read as "s.", "11." as "ii.", "Q1." as "01.", "Ans" as
               "An5", a digit cut off, a number not read at all, an unsure reading
"""
import random
import sys

LABELS = ('START_Q', 'START_SUB', 'CONT_Q', 'BODY', 'NOISE')

EN = ('The', 'It', 'In', 'A', 'because', 'Water', 'and', 'of', 'Plants', 'This', 'Therefore', 'Hence', 'We', 'is', 'to', 'when', 'Photosynthesis',
      'the', 'energy', 'So', 'Given', 'Let', 'Area', 'Speed', 'Force', 'Thus', 'They', 'People', 'India', 'An', 'For', 'which', 'heat', 'by', 'are',
      'Example', 'Since', 'But', 'After', 'First', 'Then', 'Mean', 'Adding', 'Sub', 'Volume', 'Mass', 'where', 'Friction', 'Soil', 'Rivers', 'Metals')
HI = ('यह', 'पौधे', 'और', 'इसलिए', 'क्योंकि', 'जल', 'भारत', 'हम', 'एक', 'में', 'का', 'है', 'प्रकाश', 'ऊर्जा', 'लोग', 'अतः', 'नदी', 'मिट्टी', 'जब', 'वह',
      'सूर्य', 'हवा', 'किसान', 'गाँव', 'देश', 'इस', 'तथा', 'परंतु', 'उदाहरण', 'से', 'को', 'पर', 'शहर', 'समाज', 'राजा', 'कहानी', 'बच्चे', 'माता')
TE = ('ఇది', 'మొక్కలు', 'మరియు', 'కాబట్టి', 'ఎందుకంటే', 'నీరు', 'భారతదేశం', 'మనం', 'ఒక', 'లో', 'యొక్క', 'ప్రజలు', 'శక్తి', 'నది', 'నేల', 'గ్రామం',
      'దేశం', 'సూర్యుడు', 'గాలి', 'రైతు', 'కానీ', 'ఉదాహరణ', 'నగరం', 'సమాజం', 'కుటుంబం', 'పిల్లలు', 'తల్లి', 'వారు', 'అది', 'ఈ', 'కులం', 'పట్టణం')
MATH = ('x = 3', '= 34', '2x', 'x', 'y =', '\\(x^{2}\\)', '$\\frac{40}{5}=8$', '(x-4)(x', '\\(a_{15}\\)', '=', 'a is', '7+y', 'x - y', '\\(x(x-4)\\)',
        '∴', 'LHS', 'RHS', 'sin', '\\(\\frac{1}{2}\\)', 'a + b', '3x=', 'Ans: x = 7', '\\(=\\left(\\frac{1}{2}\\', 'x=3 or', '∠A', 'πr', '√2')
GARBAGE = ('வழு', 'α', '三', '二', 'eu', 'show', 'laïzen', 'C x', 'ऐसा', '~', 'll', 'oo', 'ν', '—', 'வே', 'ಕ', '∂', 'ɔ', '··', 'w')
HEADERS = ('Name:', 'Name', 'Roll', 'Roll No', 'Class', 'Subject', 'Date', 'MATHEMA', 'SCIENCE', 'ENGLISH', 'Section:', 'नाम', 'कक्षा', 'विषय', 'పేరు', 'తరగతి',
           'School', 'Exam', 'Reg', 'Sub:', 'Std')
SECTIONS = ('SECTION', 'SECTIO', 'SECTIC', 'Section', 'SECTION A', 'SECTION-B', 'PART', 'PART A', 'PART-II', 'Sec B', 'खंड', 'విభాగం')
UNITS = ('cm', 'g', 'kg', 'm', 'ml', 'marks', 'sides', 'years', 'km', 'sec', 'times', 'days', 'units', '%')

EN_FORMS = ('{}.', '{}.', '{}.', '{})', '({})', '{}', '{}', 'Q{}', 'Q{}.', 'Q.{}', 'Q {}', 'Q-{}', 'Q no {}', 'Q.No-{}:', 'Qn {}', 'Que {}', 'Ques. {}',
            'Question {}', 'Ans {}', 'Ans. {})', 'Ans {}:', 'Answer {}:', 'Ans-{}', 'Sol {}', 'Soln. {}', 'Solution {}', '{}:', '{} -', '{},', '[{}]', '#{}')
HI_FORMS = ('प्र. {}', 'प्रश्न {}', 'उत्तर {}', 'उ. {}', 'उत्तर-{}', 'हल {}', '{}.', '{})', '({})', '{}')
TE_FORMS = ('ప్ర. {}', 'ప్రశ్న {}', 'జవాబు {}', 'జ. {}', 'సమాధానం {}', '{}.', '{})', '({})', '{}')
CONTD = ('{} contd.', '{} contd', '({} continued)', 'Q.{} (cont.)', '{} continued', 'Ans {} contd.', '{} cont.', "{} cont'd", 'contd. {}', '{} क्रमशः')
HI_DIGITS = str.maketrans('0123456789', '०१२३४५६७८९')
TE_DIGITS = str.maketrans('0123456789', '౦౧౨౩౪౫౬౭౮౯')
CIRCLED = {n: chr(0x2460 + n - 1) for n in range(1, 21)}


class Student:
    def __init__(self, rng):
        self.rng = rng
        self.lang = rng.choices(('en', 'hi', 'te', 'math'), (5, 2, 2, 2))[0]
        self.words = {'en': EN, 'hi': HI, 'te': TE, 'math': EN}[self.lang]
        self.form = rng.choice({'en': EN_FORMS, 'hi': HI_FORMS, 'te': TE_FORMS, 'math': EN_FORMS}[self.lang])
        self.own_digits = self.lang in ('hi', 'te') and rng.random() < 0.4
        self.circled = rng.random() < 0.03
        self.drop_stop = rng.choice((0.0, 0.0, 0.1, 0.3, 0.6))      # how often the reader loses the separator
        self.misread = rng.choice((0.0, 0.02, 0.06))
        self.unsure = rng.choice((0.0, 0.05, 0.15))
        self.garbage = {'en': 0.03, 'math': 0.15, 'hi': 0.5, 'te': 0.5}[self.lang] if rng.random() < 0.7 else 0.05
        self.gap_habit = rng.choice(('large', 'medium', 'medium', 'none', 'none'))       # the room left before a new answer
        self.indent = rng.choice((0.0, 0.0, 0.07, 0.1, 0.14))                   # where the lines of an answer start
        self.margin_drift = rng.choice((0.0, 0.0, 0.01, 0.02))
        self.page, self.col, self.rows, self.labels = 0, 0, [], []
        self.two_columns = rng.random() < 0.06

    # ---------------------------------------------------------------- one line
    def number(self, n):
        s = str(n)
        if self.circled and n <= 20:
            return CIRCLED[n]
        if self.own_digits:
            s = s.translate(HI_DIGITS if self.lang == 'hi' else TE_DIGITS)
        return self.form.format(s)

    def read(self, text, is_number=False):
        """What the reader gives for a number written as `text`: mostly right."""
        rng = self.rng
        conf = rng.uniform(0.75, 1.0)
        if is_number:
            if rng.random() < self.drop_stop:
                text = text.rstrip('.:,)-– ').lstrip('(') if text[:1].isdigit() or text[:1] == '(' else text
            r = rng.random()
            if r < self.misread:
                kind = rng.choice(('letter', 'cut', 'unread', 'typo', 'look'))
                digits = ''.join(ch for ch in text if ch.isdigit())
                if kind == 'letter' and digits in ('5', '11', '1', '2', '9'):
                    text = {'5': 's.', '11': 'ii.', '1': 'l.', '2': 'z.', '9': 'q.'}[digits]
                elif kind == 'cut' and len(digits) == 2:
                    text = text.replace(digits, digits[0], 1)
                elif kind == 'unread':
                    text, conf = rng.choice(GARBAGE), rng.uniform(0.05, 0.45)
                elif kind == 'typo':
                    text = text.replace('Q', rng.choice(('0', 'O', '9')), 1).replace('Ans', rng.choice(('An5', 'Aus', 'Ans')), 1).replace('.', rng.choice((',', '.', '')), 1)
                elif kind == 'look' and digits:
                    swap = {'4': '9', '9': '4', '1': '7', '7': '1', '3': '8', '8': '3', '5': '6', '6': '5'}
                    if digits[-1] in swap:
                        text = text.replace(digits, digits[:-1] + swap[digits[-1]], 1)
            if rng.random() < self.unsure:
                conf = rng.uniform(0.2, 0.49)
        return text, conf

    def body_word(self):
        rng = self.rng
        if rng.random() < self.garbage:
            return rng.choice(GARBAGE), rng.uniform(0.1, 0.6)
        if self.lang == 'math' and rng.random() < 0.6:
            return rng.choice(MATH), rng.uniform(0.4, 1.0)
        return rng.choice(self.words), rng.uniform(0.6, 1.0)

    def put(self, label, text, conf, x=0.0, gap='small', shaped=None, wide=None, crossed=False, skip=None):
        rng = self.rng
        if rng.random() < 0.035 and self.rows:                  # the page ends anywhere
            self.page, self.col, gap = self.page + 1, 0, None
        elif self.two_columns and rng.random() < 0.03 and self.col == 0 and self.rows:
            self.col, gap = 1, None
        if gap is not None:
            gap = {'large': rng.uniform(0.3, 1.5), 'medium': rng.uniform(0.08, 0.3), 'small': rng.uniform(0.0, 0.07)}[gap]
            if rng.random() < 0.15:
                gap = None                                      # as on sheets whose line boxes were not kept
        row = {'page': self.page, 'col': self.col, 'x': max(-0.01, x + rng.uniform(-0.012, 0.012) + self.margin_drift * rng.random()),
               'gap': None if gap is None else round(gap, 2), 'shaped': len(text) <= 4 if shaped is None else shaped,
               'anchor': text, 'conf': round(conf, 2), 'crossed': crossed, 'skip': skip}
        if wide:
            row.update(wide_text=wide, wide_conf=round(rng.uniform(0.6, 0.95), 2))
        self.rows.append(row)
        self.labels.append(label)

    def start_gap(self):
        rng = self.rng
        if self.gap_habit == 'none':
            return rng.choice(('small', 'small', 'medium'))
        return self.gap_habit if rng.random() < 0.8 else rng.choice(('small', 'medium', 'large'))

    def body(self, count, x=None):
        for _ in range(count):
            text, conf = self.body_word()
            self.put('BODY', text, conf, x=self.indent if x is None else x, gap='small' if self.rng.random() < 0.9 else 'medium')

    # ---------------------------------------------------------------- the things on a sheet
    def header(self):
        rng = self.rng
        for _ in range(rng.randrange(0, 4)):
            self.put('NOISE', rng.choice(HEADERS), rng.uniform(0.6, 1.0), x=rng.choice((0.0, 0.1, 0.3, 0.5)), gap=rng.choice(('small', 'medium')), shaped=False)

    def noise(self):
        rng = self.rng
        kind = rng.choice(('section', 'page', 'strike', 'rough'))
        if kind == 'section':
            self.put('NOISE', rng.choice(SECTIONS), rng.uniform(0.7, 1.0), x=rng.choice((0.0, 0.25, 0.4)), gap='large', shaped=False,
                     skip='heading' if rng.random() < 0.7 else None)
        elif kind == 'page':
            n = rng.randrange(1, 9)
            self.put('NOISE', rng.choice((f'{n}', f'- {n} -', f'Page {n}', f'({n})', f'{n}/8', 'P.T.O')), rng.uniform(0.5, 1.0), x=rng.choice((0.4, 0.45, 0.8)),
                     gap='large', skip='page number' if rng.random() < 0.7 else None)
        elif kind == 'strike':
            for _ in range(rng.randrange(1, 3)):
                text, conf = self.body_word()
                if rng.random() < 0.3:
                    text = self.number(rng.randrange(1, 20))
                self.put('NOISE', text, conf * 0.7, x=rng.choice((0.0, self.indent)), crossed=True)
        else:
            self.put('NOISE', rng.choice(('Rough', 'Rough work', 'rough', 'ROUGH')), rng.uniform(0.7, 1.0), x=rng.choice((0.0, 0.3)), gap='large', shaped=False)
            for _ in range(rng.randrange(1, 4)):
                self.put('NOISE', rng.choice(MATH), rng.uniform(0.4, 0.9), x=rng.choice((0.0, 0.1, 0.3)))

    def question(self, n, blank=False):
        rng = self.rng
        written = self.number(n)
        glued = rng.random() < 0.04 and written[-1:] in '.)'
        text, conf = self.read(written + (rng.choice(self.words) if glued else ''), is_number=True)
        bare = text.isdigit()
        wide = f'{text} {self.body_word()[0]}' if bare and rng.random() < 0.8 and not blank else None
        self.put('START_Q', text, conf, x=0.0 if rng.random() < 0.93 else rng.uniform(0.03, 0.1), gap=self.start_gap(), shaped=len(text) <= 4 or bare, wide=wide)
        if blank:
            return
        self.body(rng.randrange(0, 8))
        r = rng.random()
        if r < 0.14:                                            # a list of points at the margin or a little inside
            x = rng.choice((0.0, 0.0, 0.05, 0.1))
            style = rng.choice(('{}.', '{})', '({})', '{}', '({})' if False else '{}.'))
            romans = rng.random() < 0.15
            for k in range(1, rng.randrange(2, 7)):
                label = ('i', 'ii', 'iii', 'iv', 'v', 'vi')[k - 1] if romans else str(k)
                t, c = self.read(style.format(label) if not romans else f'({label})', is_number=not romans)
                self.put('BODY', t, c, x=x, gap='small', shaped=True)
                if rng.random() < 0.3:
                    self.body(1, x=x + 0.05)
        elif r < 0.26:                                          # parts
            names = rng.choice((('a', 'b', 'c'), ('a', 'b'), ('i', 'ii', 'iii'), ('a', 'b', 'c', 'd')))
            style = rng.choice(('({})', '{})', '({})', f'{n}{{}})', f'{n}({{}})'))
            for k, name in enumerate(names):
                if k == 0 and rng.random() < 0.5:
                    continue                                    # "3. (a)" was the start itself
                self.put('START_SUB', style.format(name), rng.uniform(0.7, 1.0), x=rng.choice((0.0, 0.04, 0.08)), gap=rng.choice(('small', 'medium')), shaped=True)
                self.body(rng.randrange(1, 4), x=0.08)
        elif r < 0.40:                                          # working that begins with a number
            for _ in range(rng.randrange(1, 4)):
                m = rng.randrange(1, 40)
                kind = rng.choice(('unit', 'equation', 'year', 'label', 'decimal', 'words'))
                if kind == 'unit':
                    first, rest = str(m), f'{rng.choice(UNITS)} of'
                elif kind == 'equation':
                    first, rest = rng.choice((f'{m}', f'{m}x', '=', f'{m}+')), rng.choice(('+ 4 = 9', '= 12', f'× {m} =', '- 3 = 4'))
                elif kind == 'year':
                    first, rest = str(rng.randrange(1500, 2030)), 'was the'
                elif kind == 'label':
                    first, rest = f'({m})', ''
                elif kind == 'decimal':
                    first, rest = rng.choice((f'{m}.5', f'{m}:30', f'{m},000', f'{m}/4', f'{m}%')), 'kg'
                else:
                    first, rest = str(m), rng.choice(('sides of a', 'people were', 'types of', 'x 3 = 21'))
                x = 0.3 if kind == 'label' else rng.choice((0.0, 0.0, 0.05, 0.1, self.indent))
                self.put('BODY', first, rng.uniform(0.7, 1.0), x=x, shaped=len(first) <= 4, wide=f'{first} {rest}'.strip() if first.isdigit() and rng.random() < 0.85 else None)
            self.body(rng.randrange(0, 3))

    def contd(self, n):
        rng = self.rng
        form = rng.choice(CONTD)
        text = form.format(n)
        first = text.split()[0]
        if first.strip('(').isdigit():
            self.put('CONT_Q', first.strip('('), rng.uniform(0.7, 1.0), gap=self.start_gap(), shaped=True, wide=text)
        else:
            self.put('CONT_Q', text, rng.uniform(0.7, 1.0), gap=self.start_gap(), shaped=False)
        self.body(rng.randrange(1, 5))


def sheet(rng):
    """(rows, labels) of one made-up sheet."""
    s = Student(rng)
    total = rng.choice((5, 8, 10, 12, 15, 20, 25, 30, 40))
    order = [n for n in range(1, total + 1) if rng.random() > 0.12] or [1]
    r = rng.random()
    if r < 0.15 and len(order) > 4:                             # a block answered first
        cut = rng.randrange(2, len(order) - 1)
        order = order[cut:] + order[:cut]
    elif r < 0.25 and len(order) > 3:                           # one question answered late
        k = rng.randrange(len(order) - 1)
        order.append(order.pop(k))
    s.header()
    done = []
    for n in order:
        if rng.random() < 0.05:
            s.noise()
        s.question(n, blank=rng.random() < 0.04)
        done.append(n)
        if rng.random() < 0.08 and len(done) > 2:
            s.contd(rng.choice(done[:-1]))
        if rng.random() < 0.04:                                 # "contd." alone at the top of a page
            s.put('CONT_Q', rng.choice(('contd.', 'continued', '(contd)', 'Contd...')), rng.uniform(0.7, 1.0), gap=None, shaped=False)
            s.body(rng.randrange(1, 4))
    return s.rows, s.labels


def windows(count, seed=1, per_sheet=14):
    """[(text, label index)]: lines drawn from made-up sheets so that every kind is well represented."""
    from line_classifier import window
    rng = random.Random(seed)
    out = []
    share = {'START_Q': 1.0, 'START_SUB': 1.0, 'CONT_Q': 1.0, 'NOISE': 0.6, 'BODY': 0.22}
    while len(out) < count:
        rows, labels = sheet(rng)
        picked = [i for i, l in enumerate(labels) if rng.random() < share[l]]
        rng.shuffle(picked)
        for i in picked[:per_sheet]:
            out.append((window(rows, i), LABELS.index(labels[i])))
    return out[:count]


if __name__ == '__main__':
    import collections
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 300
    data = windows(n, seed=int(sys.argv[2]) if len(sys.argv) > 2 else 1)
    print(collections.Counter(LABELS[l] for _, l in data))
    for text, label in data[:6]:
        print(LABELS[label], '<-', text)
