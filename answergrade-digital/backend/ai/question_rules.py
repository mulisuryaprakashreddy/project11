"""The question splitter's rule book: which line of a handwritten answer sheet starts which question.

No model decides here. Every way a student is known to write is listed below with the rule that handles it,
and each rule has a test of the same name in test_question_rules.py. A way of writing that is not in this list
is a new case: add it to the list, add a rule, add a test.

    paper = paper_of(['1', '2', '3a', '3b', '4'])        or paper_of(25)
    decided = decide(rows, paper)                        one dict per line: question, part, key, starts, note

What the rules are given for every line (splitter.py finds the lines, the reader of words reads only their
first word or two): the page and column, how far right of the margin the line starts ('x', share of the page
width), whether its first word is as narrow as a number ('shaped'), what was read at its start and how surely
('anchor', 'ink', 'ext', 'wide_text'), whether the student crossed the line out ('crossed') and whether it is a
page number or a heading ('skip').

THE CASES

A. How the question number is written                                  (rule: marker)
   A1  "7."  "7)"  "7:"  "7,"  "7 -"                    number and a separator
   A2  "(7)"  "[7]"  "7]"                               number in brackets
   A3  "7" alone, the answer after a gap                number without separator. The reader of words drops the
                                                        full stop of real handwriting very often ("16" for "16."),
                                                        so a bare number counts like any other; the order decides (D)
   A4  "Q7"  "Q.7"  "Q-7"  "Q no 7"  "Q.No-7:"  "Qn 7"  "Que 7"  "Ques. 7"  "Question 7"  "#7"
       प्र. ७   प्रश्न ७   प्रश्न संख्या ७        ప్ర. ౭   ప్రశ్న ౭
   A5  "Ans 7"  "Ans. 7)"  "Answer 7:"  "Ans-7"  "Sol 7"  "Soln. 7"  "Solution 7"
       उत्तर ७   उ. ७   हल ७                      జవాబు ౭   జ. ౭   సమాధానం ౭
       and as the reader misreads them: "An5 7", "Ans7:" without the space, "Qus 7", "07." or "O7." for "Q7."
   A6  the number circled or underlined                 the reader still reads the digits; ⑦ ⑺ ⒎ where it
                                                        gives the printed sign
   A7  Hindi or Telugu digits (७, ౭)                    turned into 0-9 before anything else
   A8  a digit read as a letter: "l." "I." "|." (1), "O." (0), "q." "g." (9), "S." (5), "Z." (2)
   A9  digits written apart ("1 1.")                    read once more together ('ext')
   A10 the number stuck to the first word ("7.The")     the separator still shows it

B. Parts of a question                                                 (rules: marker, _leaf)
   B1  "7a"  "7b)"  "7(a)"  "7. (a)"  "7) b)"           number and part together
   B2  "(a)"  "a)"  "(ii)"  "iv)" alone                 part of the question above, when the paper has that part
   B3  "7." alone where the paper has 7a, 7b            starts the first part not yet started
   B4  "(B)" in a question without parts                the letter of an option: starts nothing
   B5  "2a" where the paper has no 2a                   algebra: starts nothing. "25(a)." written out with its
                                                        brackets where the paper has a question 25: question 25

C. A number at the start of a line that is NOT a question number
   C1  "3.5"  "2:30"  "2,000"  "2x"  "3+5"  "12 cm"  "7 - 3 = 4"  "= 23"  a bullet
       working: a digit straight after the stop, a letter, an operator or a unit follows, or the line begins
       with a sign. "22 x2 - 7x + 12 = 0" (an answer that begins with x squared) counts as 22 only straight
       after answer 21 and where 22 is written nowhere else, with a note
   C2  a number the paper does not have ("1947.", "26." in a paper of 25)
   C3  points of a list inside an answer: "1." "2." "3." under one another, starting again from 1. They are
       points and not answers 1, 2, 3 when 1 is already written above, when one of them was answered above as
       the highest number so far, when the sheet carries on to higher numbers below, or when they are written
       another way than the questions ("1." "2." on a sheet numbered "Q1" "Q2" or "1)" "2)": students keep to
       one way). A number written another way than the points ends the list.
       Where the points run on into the next answers (three points under answer 3, then "4." "5."), the
       numbers past the question the list stands under that are written nowhere else are the answers, with a note
   C4  the points of a list whose "1." was not read ("2." "3." written again), a number that heads a list
   C5  a number already used, written again without "contd."   stays in the running answer, with a note
   C6  a number well inside the page (an equation label "(1)", a point of an indented list): further than a
       fifth of the page from the margin it never counts; between an eighth and a fifth only with a separator
       and only as one of the run of numbers that go up (D1)
   C7  "Step 1:", "Case 2:", "Fig. 3", "Table 1"        a word before the number that is not Q/Ans/Sol

D. The order of the answers                                            (rule: decide)
   D1  1, 2, 3 ... in order: the longest run of lines whose numbers go up is the backbone of the sheet. One
       misread number cannot pull the sheet with it, because it does not fit the run
   D2  questions left out (1, 2, 4, 5): the run simply steps over them
   D3  a question answered late or early: a second run of numbers that go up (6-10 first, then 1-5), or one
       number read surely with a separator (... 7, 6 ..., or 3 at the very end): believed, with a note
   D4  the same number claimed by two lines: the one in the run starts the question; where that line only
       continues a list of points (C4) the other one does
   D5  a bare number or an unsure reading outside the run starts a question only where it fits between the
       answers around it
   D6  a number that cannot be itself (written again, not on the paper, out of place) where a question is
       missing: repaired, with a note, when it looks like the missing one (4/9, 1/7, 3/8, 5/6, "2" for "22"),
       when it is the next answer's own number ("25" twice and no 24), or when exactly one question is missing
       there and the number has a separator. Several such lines for as many missing questions: in order
   D7  a number that could not be read at all, where exactly one question is missing between the answers
       above and below: filled in, with a note. Never at the end of the sheet, never for two missing questions
   D8  writing before the first number of the sheet, when the question before that number has no answer: its
       number was lost; the writing is filed under it, with a note

E. Answers that go on
   E1  an answer runs over the page or the column: the lines belong to it until another number comes
   E2  "3 contd."  "3 cont."  "3 continued"  "3 cont'd"  "3 ctd"  "(3 continued)"  "Q.3 (cont.)"  "contd. 3"
       "3 क्रमशः"  later on the sheet: added to answer 3
   E3  "contd." without a number: goes on with the answer above
   E4  the lines after a continued answer belong to it until the next number

F. Things on the page that belong to no answer
   F1  name, roll number, subject, date before the first number        no question ("unnumbered")
   F2  a page number at the top or bottom ("2", "- 2 -", "Page 2", "2/4", "P.T.O.")   splitter.mark_page_numbers;
       a short line there that reads as something else ("= 4") is the end of an answer
   F3  "SECTION B", "PART A" copied from the paper                     splitter.mark_headings; the answer above goes on
   F4  "Rough work"                                                    no question until the next number
   F5  a line crossed out, a crossed-out number, a crossed-out answer  kept apart as "crossed-out", starts nothing
   F6  a number with nothing after it                                  a blank answer (splitter.py notes it)

G. The page itself (all in splitter.py and digital_paper.py, listed here so the list is complete)
   G1  two columns: read down the left one, then the right one
   G2  ruled paper and its margin line: taken off before the lines are found
   G3  a page turned or photographed at an angle, on a desk: levelled and cut to the sheet
   G4  a table, a drawing, a formula of several lines: ink of the answer it stands in
   G5  the margin wandering down the page, lines of an answer coming back to the margin
   G6  an open booklet in one picture (two pages side by side): cut into its two pages, left then right
   G7  a stroke of a letter that crosses a printed line of ruled paper: kept when the line is taken off

NOT HANDLED YET (the sheet is still split, these places are simply not recognised)
   N1  question numbers in Roman numerals (I, II, III) or in words ("First answer")
   N2  an answer crossed out with a big X or a wavy line over several lines
   N3  a heading written across both columns of a two-column page
   N4  answers of two questions on one line ("1. b   2. c   3. a")
   N5  a second attempt at a question written under the same number without "contd." (see C5: it stays in the
       answer it is written in, and the teacher is told)
   N6  a list with more points than the number of its question ("1." to "4." under answer 2) when the student
       then left out exactly questions 3 and 4: the points 3 and 4 are taken for those answers, with a note
   N7  a list "1." "2." at the very end of a sheet that began with a later question (9, 10, 11 first), written
       the same way as the questions, when 1 and 2 were not answered: taken for answers 1 and 2, with a note
"""
import re

INF = 10 ** 9
MARGIN, NEAR, INSIDE = 0.06, 0.12, 0.2          # how far right of the margin a line starts, as a share of the page width
# A7: Hindi and Telugu digits; A6: digits in a printed circle or bracket as the reader sometimes gives them; "[7]"
DIGITS = {ord(c): str(i % 10) for i, c in enumerate('०१२३४५६७८९౦౧౨౩౪౫౬౭౮౯')}
DIGITS.update({0x2460 + i: f'({i + 1})' for i in range(20)})           # ① ... ⑳
DIGITS.update({0x2474 + i: f'({i + 1})' for i in range(20)})           # ⑴ ... ⒇
DIGITS.update({0x2488 + i: f'{i + 1}.' for i in range(20)})            # ⒈ ... ⒛
DIGITS.update({ord('['): '(', ord(']'): ')'})        # not the Hindi full stop "।": the reader gives "३।" for words
LETTER_DIGIT = str.maketrans('qglIoO|', '9911001')                                                  # A8, inside a number
LETTER_ALONE = {'s': '5', 'z': '2', 'l': '1', 'i': '1', '|': '1', 'q': '9', 'g': '9'}              # A8, letters and a separator, nothing else
PART = r'(?:[a-h]|i{1,3}|iv|vi{0,3}|ix|x)'
# A4, A5: the word before the number, in English, Hindi and Telugu, and as the reader misreads it ("An5", "Qus")
PREFIX_WORDS = r'(?:q(?:ue(?:s(?:tion)?)?|us|s|n)?|an[s5](?:wer)?|sol(?:n|ution)?|#|प्रश्न|प्र|उत्तर|उ|हल|ప్రశ్న|ప్ర|జవాబు|జ|సమాధానం)'
PREFIX_RE = re.compile(r'^' + PREFIX_WORDS + r'(?![a-z\u0900-\u097F\u0C00-\u0C7F])[\s.:\-–]*(?:(?:no\b|number\b|संख्या|సంఖ్య)[\s.:\-–]*)?', re.I)
PREFIX_ALONE_RE = re.compile(r'^\W*' + PREFIX_WORDS + r'(?:[\s.:\-–]*(?:no|number|संख्या|సంఖ్య))?\W*$', re.I)      # "Ans" read without its number
CONTD_RE = re.compile(r"\b(?:cont(?:['’]?d|inued?|inuation|inuing)?|ctd)\b|क्रमशः", re.I)      # E2, E3 (not "जारी": the reader gives it for other Hindi words)
ROUGH_RE = re.compile(r'^\W*rough\b', re.I)                                                         # F4
# C1: what follows a number in working, never in "7 The heart ..."
WORKING_RE = re.compile(r'^\s*(?:[+\-−–×*/÷=<>^%]|x\s*\d|(?:cm|mm|km|kg|gm?|ml|rs|sec|min|hrs?|m|l|s|degrees?|marks?|years?|days?|times|percent|units?)\b|°)', re.I)
LOOKALIKE = {'0': '6', '1': '7', '2': '7', '3': '85', '4': '9', '5': '63', '6': '50', '7': '12', '8': '3', '9': '4'}   # D6


def paper_of(questions):
    """The questions of a paper. questions: the highest number (int), or the labels in the paper's order
    ('7', '7a', '7(b)', '8 (ii)'). Returns [{'id', 'n', 'part'}]."""
    if isinstance(questions, int):
        questions = [str(n) for n in range(1, questions + 1)]
    out = []
    for label in questions:
        m = re.match(r'^\D*(\d{1,3})\W*(' + PART + r')?\W*$', str(label).strip(), re.I)
        if not m:
            continue
        part = (m.group(2) or '').lower()
        out.append({'id': f'{int(m.group(1))}{part}', 'n': int(m.group(1)), 'part': part})
    return out


def lookalikes(n):
    """D6: the numbers a reader could have meant when it gave n: one digit swapped for one that looks like it,
    or a first digit that was lost ("6" for "16")."""
    s = str(n)
    out = set()
    for i, d in enumerate(s):
        for other in LOOKALIKE.get(d, ''):
            out.add(int(s[:i] + other + s[i + 1:]))
    if len(s) < 3:
        out.update(int(str(lead) + s) for lead in range(1, 10))
    out.discard(n)
    out.discard(0)
    return out


def marker(text, shaped):
    """Cases A and B: what stands at the start of a line, from the reading of its first word or two:
    {'n', 'part', 'prefix', 'contd', 'sep', 'attached'} or None.
    A number counts when a separator or bracket follows it (A1, A2), when "Q"/"Ans"/"Sol" stands before it
    (A4, A5), or when the word is the digits alone and as narrow as a number (A3). "2x", "3+52" and "3.5" are
    not markers (C1); neither is "Step 1" (C7)."""
    t = re.sub(r'\\[()\[\]]|[{}$\\]', '', text or '').translate(DIGITS).strip()
    if not t:
        return None
    contd = bool(CONTD_RE.search(t))
    m = PREFIX_RE.match(t)
    prefix = bool(m and (len(t) > m.end() or contd))
    if prefix:
        t = t[m.end():]
    if contd:
        t = CONTD_RE.sub('', t).strip(' .:-–')
    head = t.split()[0] if t.split() else ''
    if 0 < len(head) <= 4 and re.fullmatch(r'\(?[\dqglIoO|]{1,3}\)?[.:·,)\-–]?', head) and re.search(r'[\dq]', head):
        t = head.translate(LETTER_DIGIT) + t[len(head):]
    n = part = None
    sep = attached_part = False
    m = re.match(r'^(\()?(\d{1,3})(\))?', t)
    if m:
        rest = t[m.end():]
        closed = bool(m.group(3))
        attached = re.match(r'^([a-h])(?:\)|\.|$)', rest, re.I) if not closed else None
        s = re.match(r'^\s*[.:·,)\-–]', rest)
        after = rest[s.end():] if s else rest
        bracketed = re.match(r'^\s?\((' + PART + r')\)', rest, re.I) if not closed else None
        if attached and not s:                                  # B1: "7a", "7b)"
            n, part, sep, attached_part = int(m.group(2)), attached.group(1).lower(), True, True
        elif bracketed:                                         # B1: "7(a)", "7 (ii)"; "3(x)" in working is dropped by B5
            n, part, sep, attached_part = int(m.group(2)), bracketed.group(1).lower(), True, True
        elif closed or s:
            if not (s and rest[:1] in '.:,' and after[:1].isdigit()):    # C1: "3.5", "2:30", "2,000" are not question numbers
                n, sep = int(m.group(2)), True
                p = re.match(r'^\s*\(?(' + PART + r')\)', after, re.I)     # B1: "7. (a)", "7) b)"
                part = p.group(1).lower() if p else None
        elif not rest.strip() and (prefix or contd or (shaped and len(t) <= 4)):
            n = int(m.group(2))                                 # A3: the digits alone
        elif prefix and re.match(r'^\s+\S', rest):
            n = int(m.group(2))                                 # A5: "Ans 7 the ..."
        if n == 0:
            n = None
    if n is None:
        p = re.match(r'^\(?(' + PART + r')\)', t, re.I)        # B2: "(b)", "ii)"
        part = p.group(1).lower() if p else None
        if part is None and not (contd and prefix):
            return {'n': None, 'part': None, 'prefix': False, 'contd': True, 'sep': False, 'attached': False} if contd else None
    return {'n': n, 'part': part, 'prefix': prefix, 'contd': contd, 'sep': sep, 'attached': attached_part}


# ------------------------------------------------------------------ what one line says

def _after_number(text):
    """What follows the number in the reading of the start of a line ("12 cm long" -> " cm long"), or None."""
    m = re.match(r'^\W*\(?\d{1,3}\)?(.*)$', (text or '').translate(DIGITS).strip())
    return m.group(1) if m else None


def way(text):
    """How a number is written, as far as the reading shows it: 'word' ("Q7", "Ans 7"), 'bracket' ("7)", "(7)"),
    'stop' ("7." "7:" "7 -") or None (the number alone: the reader often drops a full stop, so that says nothing).
    A student keeps to one way for the question numbers; the points of a list are often written another way."""
    t = (text or '').translate(DIGITS).strip()
    if PREFIX_RE.match(t) and re.search(r'\d', t):
        return 'word'
    m = re.match(r'^(\()?\s*[\dA-Za-z|]{1,3}\s*([).:,·\-–])?', t)
    if not m:
        return None
    if m.group(1) or m.group(2) == ')':
        return 'bracket'
    return 'stop' if m.group(2) else None


def read_line(row, leaves):
    """What the start of one line claims: None, or {'kind', 'n', 'part', 'strong', 'sure', 'prefix', 'seen'}.
    kind: 'number' | 'part' | 'contd' | 'rough' | 'letter' | 'unread' | 'maybe' (a number or working, C1). leaves: {(number, part)} of the paper."""
    shaped = bool(row.get('shaped'))
    x = float(row.get('x') or 0.0)
    readings = [(row.get(t), float(row.get(c) or 0.0)) for t, c in (('wide_text', 'wide_conf'), ('ext', 'ext_conf'), ('anchor', 'conf'), ('ink', 'ink_conf'))]
    wide = readings[0][0] if readings[0][1] >= 0.5 else None
    if ROUGH_RE.match(row.get('anchor') or '') and (row.get('conf') or 0) >= 0.5:
        return {'kind': 'rough'}                                # F4
    found = None
    for sure in (True, False):
        for k, (text, conf) in enumerate(readings):
            if not text or (conf >= 0.5) != sure:
                continue
            mk = marker(text, shaped)
            if not mk or (k == 0 and not mk['contd']):          # the two-word reading is asked only for "contd." (E2)
                continue
            if mk['attached'] and (mk['n'], mk['part']) not in leaves:
                # B5: "2a" where the paper has no 2a is algebra. But "25(a)." written out with its brackets where the
                # paper has a question 25 is that question: the student numbered a part the paper does not have
                whole = re.fullmatch(r'\(?\d{1,3}\)?\s?\(([a-h]|i{1,3}|iv|vi{0,3})\)[.:)\-–]?', text.translate(DIGITS).strip(), re.I)
                if not whole or not any(n == mk['n'] for n, _ in leaves):
                    continue
                mk = dict(mk, part=None, attached=False)
            if mk['n'] is not None and mk['part'] and (mk['n'], mk['part']) not in leaves:
                mk = dict(mk, part=None)                        # B4: "1. (B)", the letter of an option
            found = (mk, sure, text)
            break
        if found:
            break
    if found:
        mk, sure, text = found
        if mk['contd']:
            return {'kind': 'contd', 'n': mk['n'], 'part': mk['part'], 'seen': text}
        if mk['n'] is not None:
            strong = bool(mk['sep'] or mk['prefix'] or mk['part'])
            after = _after_number(wide) if wide else None
            if after is not None and not mk['prefix']:
                dash = re.match(r'^\s*[-–]\s*\d', after)       # C1: "7 - 3 = 4" is working, "7 - The heart" a question
                if dash or (not strong and WORKING_RE.match(after)):
                    if not dash and re.match(r'^\s*x\s*\d', after, re.I) and sure:
                        # "7 x 3 = 21" is working, "22 x2 - 7x + 12 = 0" is answer 22 beginning with x squared:
                        # the number counts only straight after the answer before it (see decide)
                        return {'kind': 'maybe', 'n': mk['n'], 'seen': wide}
                    return None
            return {'kind': 'number', 'n': mk['n'], 'part': mk['part'], 'strong': strong, 'sure': sure, 'prefix': mk['prefix'], 'seen': text,
                    'way': way(text) if sure else None}
        return {'kind': 'part', 'part': mk['part'], 'sure': sure, 'seen': text}
    text, conf = (row.get('anchor') or '').strip(), float(row.get('conf') or 0.0)
    for t in (text, (row.get('ink') or '').strip()):            # A8: "S." for "5."
        m = re.fullmatch(r'\(?([sSzZqg]|[liI|1]{1,2})\)?[.:)\-–]', t)       # one letter, or "ii." "l1." for 11
        if m and shaped and x <= NEAR:
            return {'kind': 'letter', 'n': int(''.join(LETTER_ALONE.get(ch.lower(), ch) for ch in m.group(1))), 'seen': t}
    if conf >= 0.5 and re.match(r'^[=+\-−–—×÷*/<>∴∵→⇒➔%≈≠≤≥•·]', text):
        return None                                             # C1: "= 23", a bullet: read surely, and no number
    if shaped and x <= MARGIN and (conf < 0.5 or not re.search(r'[A-Za-z]{2,}|\d', text)):     # "12 g" read surely is working (C1), not unread
        return {'kind': 'unread', 'seen': text}                 # D7: a narrow word at the margin that is no word
    return None


def _placed(claim, row):
    """C6: a number counts only where question numbers are written. With a separator: at the margin or a
    little right of it. Bare: at the margin. After "Q"/"Ans": also further in, students centre "Answer 7"."""
    x = float(row.get('x') or 0.0)
    if claim['kind'] == 'part':
        return x <= 0.35         # parts are written under the words of the answer, well right of the number
    if claim['kind'] != 'number':
        return True
    if claim['prefix']:
        return x <= 0.45
    # also a bare number: the reader often drops the full stop, and the order decides (D5). With a separator
    # even further in, but then only as one of the run of numbers that go up (see decide)
    return x <= (INSIDE if claim['strong'] else NEAR)


# ------------------------------------------------------------------ the whole sheet

def decide(rows, paper):
    """One dict per line: {'question', 'part', 'key', 'starts', 'note'}. key: the id of the question the line
    belongs to, None (before the first number, a heading, rough work) or 'crossed-out'."""
    by_id = {q['id']: q for q in paper}
    leaves = {(q['n'], q['part']): q['id'] for q in paper}
    of_number = {}
    for q in paper:
        of_number.setdefault(q['n'], []).append(q['id'])
    numbers = list(of_number)                                   # in the paper's order
    place = {n: k for k, n in enumerate(numbers)}
    usable = [not r.get('crossed') and not r.get('skip') for r in rows]     # F2, F3, F5
    said = [read_line(r, leaves) if ok else None for r, ok in zip(rows, usable)]
    said = [c if c and _placed(c, rows[i]) else None for i, c in enumerate(said)]
    xs = [float(r.get('x') or 0.0) for r in rows]

    claims = {i: c for i, c in enumerate(said) if c and c['kind'] == 'number' and c['n'] in of_number}
    notes = {}
    firm = lambda i: claims[i]['strong'] and claims[i]['sure']

    # C3: the points of a list. "1." where a 1 (or a later number) was already written, and "2." (then "3." ...)
    # under it within a few lines. Where no 1 came before, the run is a list only if the sheet goes on to a
    # higher number afterwards: questions 1 and 2 answered at the very end of a sheet are answers.
    # Three points under answer 3 and then "4." "5.": the points run on into the next answers. The end of such a
    # run - numbers past the question the list stands under, written nowhere else on the sheet - is the next
    # answers, not more points (a note asks the teacher to look).
    highest_after = {}
    high = -1
    for i in sorted(claims, reverse=True):
        highest_after[i] = high
        high = max(high, place[claims[i]['n']])
    answers = set()                                             # lines that looked like points and are answers
    other_way = lambda i, j: bool(claims[i]['way'] and claims[j]['way'] and claims[i]['way'] != claims[j]['way'])
    while True:
        listed, before, inorder, runs, under = set(), set(), set(), [], None
        for i in sorted(claims):
            n = claims[i]['n']
            if n == 1 and not claims[i]['prefix'] and before and i not in listed and i not in answers:
                run, want = [i], 2
                for j in sorted(k for k in claims if k > i):
                    if j - run[-1] > 6 or abs(xs[j] - xs[i]) > 0.05:
                        if j - run[-1] > 6:
                            break                               # the list has ended: its points stand a few lines apart
                        continue                                # a number elsewhere on the line (an equation label) is not in the list
                    if claims[j]['n'] != want or claims[j]['prefix'] or j in answers or other_way(i, j):
                        break                                   # another number under the points, or one written another way: the list has ended
                    run.append(j)
                    want += 1
                far = max(place[m] for m in before)
                written_apart = all(other_way(j, under) for j in run)      # "1." "2." on a sheet numbered "1)" "2)" or "Q1" "Q2"
                # "1." "2." are points, not answers 1 and 2, where 1 is written above; where 2 was answered above as the
                # highest number so far; or where 2 is written above and the sheet carries on from the answer they stand under
                answered = 1 in before or any(claims[j]['n'] in inorder for j in run) or (
                    any(claims[j]['n'] in before for j in run) and highest_after[run[-1]] > place[claims[under]['n']])
                if len(run) >= 2 and (answered or highest_after[run[-1]] > far or written_apart):
                    listed.update(run)
                    runs.append((run, claims[under]['n'], written_apart))
            if i not in listed:
                if not before or place[n] > max(place[m] for m in before):
                    inorder.add(n)
                before.add(n)
                under = i
        surely = {j for run, k, apart in runs for j in run if apart or place[claims[j]['n']] <= place[k]}
        more = set()
        for run, k, apart in runs:
            cut = len(run)
            while not apart and cut > 0 and place[claims[run[cut - 1]]['n']] > place[k] and not any(
                    j not in run and j not in surely and not (j in listed and j < run[0]) and c['n'] == claims[run[cut - 1]]['n']
                    for j, c in claims.items()):
                cut -= 1
            more.update(run[cut:] if cut != 1 else run)         # one point is no list: the number written again (C5)
            if more:
                break                                           # one list at a time, from the top: the lists below are looked at again
        if not more:
            break
        answers |= more
    for j in answers:
        if claims[j]['n'] != 1:
            notes[j] = 'not sure this answer starts here'

    # D1-D5: which line starts each number.
    start_of = {}                                               # number -> line

    def rising(pool):
        """The longest run of lines in `pool` whose numbers go up in the paper's order; of equal runs the one
        with more numbers read surely with a separator, then the one with the smaller steps."""
        pool = sorted(pool)
        best = []                                               # per line: (length, firm ones, -steps, the line before)
        for a, i in enumerate(pool):
            cur = (1, int(firm(i)), 0, -1)
            for b in range(a):
                if place[claims[pool[b]]['n']] < place[claims[i]['n']]:
                    length, sure, steps, _ = best[b]
                    via = (length + 1, sure + int(firm(i)), steps - (place[claims[i]['n']] - place[claims[pool[b]]['n']]), b)
                    if via[:3] > cur[:3]:                       # of equal runs, the one through the earlier line
                        cur = via
            best.append(cur)
        run, a = [], max(range(len(pool)), key=lambda k: best[k][:3]) if pool else -1
        while a != -1:
            run.append(pool[a])
            a = best[a][3]
        return run[::-1]

    def fits(i, n):
        lower = [m for m in start_of if place[m] < place[n]]
        higher = [m for m in start_of if place[m] > place[n]]
        below = max(lower, key=lambda m: place[m]) if lower else None
        above = min(higher, key=lambda m: place[m]) if higher else None
        return (below is None or start_of[below] < i) and (above is None or i < start_of[above])

    def after_a_point(i, n, together=()):
        """C4: the line continues a run of points: the nearest number above it (within a few lines, starting
        where it starts) is n-1, and that line does not start question n-1 (nor is it one of the lines being
        considered `together` with this one)."""
        for j in range(i - 1, max(-1, i - 7), -1):
            c = claims.get(j)
            if c and abs(xs[j] - xs[i]) <= 0.05:
                if i in claims and other_way(i, j):
                    return False                                # "(5)" under the points "1." to "4."
                return c['n'] == n - 1 and start_of.get(n - 1) != j and j not in together and not c['part']      # "3b)" is a part, not a point
        return False

    def heads_a_list(i):
        """C4: a list of points begins on the next lines: this number is its heading or a point read wrongly."""
        return any(j in listed for j in range(i + 1, min(len(rows), i + 4)))

    # D1, D2: the longest run of numbers that go up is the sheet's backbone. A bare "16" (the reader often
    # drops the full stop) counts in it like "16.": what makes it a question is that it fits the run.
    free = {i for i in claims if i not in listed}
    for i in rising(free):
        start_of[claims[i]['n']] = i
    # ... but where the same number stands a second time and the run's line only continues a list of points
    # (C4: "2." "3." under answer 2, then the real "3."), the other line is the question
    for n in sorted(start_of, key=lambda n: place[n]):
        i = start_of[n]
        if after_a_point(i, n):
            del start_of[n]
            other = [j for j in sorted(free) if j != i and claims[j]['n'] == n and fits(j, n) and not after_a_point(j, n)]
            start_of[n] = other[0] if other else i
    taken = set(start_of.values())
    # C1: a bare number with "x2 ..." after it is the next answer only where it stands at the margin straight
    # after the answer before it and its own number is written nowhere else
    for i, c in enumerate(said):
        if c and c['kind'] == 'maybe' and c['n'] in place and c['n'] not in start_of and xs[i] <= MARGIN and place[c['n']] > 0:
            above = [m for m, j in start_of.items() if j < i]
            last = max(above, key=lambda m: start_of[m]) if above else None
            if last == numbers[place[c['n']] - 1] and fits(i, c['n']):
                start_of[c['n']] = i
                taken.add(i)
                notes[i] = 'not sure this answer starts here'
    # D6, D7, D8: a question that is missing exactly where a line at the margin shows something that is not
    # a number of its own: a number written again or not on the paper, a letter that looks like a digit (A8),
    # or a narrow word that could not be read.
    def hole_at(i):
        """(the questions missing between the answers above and below line i, whether there is an answer below)."""
        above = [n for n, j in start_of.items() if j < i]
        below = [n for n, j in start_of.items() if j > i]
        last = max(above, key=lambda n: start_of[n]) if above else None        # the answer the line stands in
        nxt = min(below, key=lambda n: start_of[n]) if below else None          # the next answer down the sheet
        low = place[last] if last is not None else -1
        if nxt is None:                                         # the last answer of the sheet: only the question after it
            return ([numbers[low + 1]] if 0 <= low < len(numbers) - 1 and numbers[low + 1] not in start_of else []), False
        if place[nxt] <= low:
            return [], True
        return [numbers[k] for k in range(low + 1, place[nxt]) if numbers[k] not in start_of], True

    def mend(kinds):
        for i, c in sorted(((i, c) for i, c in enumerate(said) if c and c['kind'] in kinds), key=lambda ic: (kinds.index(ic[1]['kind']), ic[0])):
            if i in taken or i in listed:
                continue
            mend_line(i, c)

    def mend_line(i, c):
        missing, closed = hole_at(i)
        if c['kind'] == 'letter':                               # A8: "S." where 5 is missing, or straight after answer 4
            n = c['n']
            above = [m for m, j in start_of.items() if j < i]
            last = max(above, key=lambda m: start_of[m]) if above else None
            follows = n in place and place[n] > 0 and last == numbers[place[n] - 1]
            if n in place and n not in start_of and (n in missing or follows):
                start_of[n] = i
                taken.add(i)
            return
        if c['kind'] == 'number':
            seen = c['n']
            if xs[i] > NEAR or after_a_point(i, seen):
                return
            above = [n for n, j in start_of.items() if j < i]
            last = max(above, key=lambda n: start_of[n]) if above else None
            if seen == last and seen in place and place[seen] > 0:
                # D6: "25." twice and no 24 anywhere: the first of them is 24, read wrongly; this line is 25
                lost = numbers[place[seen] - 1]
                old_line = start_of[seen]
                if lost not in start_of and lost not in {claims[j]['n'] for j in claims} and (c['strong'] or claims[old_line]['strong']):
                    del start_of[seen]
                    if fits(old_line, lost):
                        start_of[lost], start_of[seen] = old_line, i
                        notes[old_line] = f'repaired from {seen}'
                        taken.add(i)
                        return
                    start_of[seen] = old_line
                if missing and missing[0] == numbers[min(place[seen] + 1, len(numbers) - 1)] and c['strong'] and c['sure']:
                    start_of[missing[0]] = i                    # "24." twice and no 25 after it: this line is 25
                    taken.add(i)
                    notes[i] = f'repaired from {seen}'
                    return
            like = [k for k in missing if k in lookalikes(seen) or str(k).startswith(str(seen)) or str(k).endswith(str(seen))]
            below = [n for n, j in start_of.items() if j > i]
            twin = bool(below) and seen == min(below, key=lambda n: start_of[n])       # "25" twice where 24 is missing: the first is 24
            k = None
            if not missing:
                return
            if len(like) == 1:
                k = like[0]                                     # D6: 9 for 4, 1 for 7, "2" for "22"
            elif closed and len(missing) == 1 and (twin or (c['strong'] and c['sure'] and not heads_a_list(i))):
                k = missing[0]                                  # D6: any number with a separator that cannot be itself, where one question is missing
            if k is not None:
                start_of[k] = i
                taken.add(i)
                notes[i] = f'repaired from {seen}'
        elif c['kind'] == 'unread' and missing and closed and len(missing) == 1:
            start_of[missing[0]] = i
            taken.add(i)
            notes[i] = 'filled in'

    mend(['letter', 'unread'])                                  # A8, D7: before a number out of order may take the missing question
    # D3: answers out of order. What is left over and names a question not started yet: a further run of
    # numbers that go up (a section answered late: 6-10, then 1-5), or one number read surely with a separator.
    rest = {i for i in free if i not in start_of.values() and xs[i] <= NEAR}    # C6: further in, a number counts only in the backbone
    while True:
        pool = {i for i in rest if claims[i]['n'] not in start_of}
        pool = {i for i in pool if not after_a_point(i, claims[i]['n'], pool)}
        if not pool:
            break
        run = rising(pool)
        steps = [place[claims[b]['n']] - place[claims[a]['n']] for a, b in zip(run, run[1:])]
        if len(run) >= 2 and (any(firm(i) for i in run) or (len(run) >= 3 and max(steps) <= 2)):
            keep = run
        else:                                                   # D5: a bare or unsure number alone only where it fits
            keep = [i for i in run if firm(i) or fits(i, claims[i]['n'])]
        for i in keep:
            n = claims[i]['n']
            if len(run) == 1 and not fits(i, n) and any(k in lookalikes(n) for k in hole_at(i)[0]):
                continue                                        # D6: a look-alike of a question missing right here: repaired below
            start_of[n] = i
        rest -= set(run)

    taken.update(start_of.values())

    def mend_gaps():
        """D6, D7 together: between two answers exactly as many lines at the margin that cannot be read as a
        number of their own as questions are missing there: they are those questions, in order."""
        gaps = {}
        for i, c in enumerate(said):
            if not c or i in taken or i in listed or c['kind'] not in ('letter', 'number', 'unread') or xs[i] > NEAR:
                continue
            if c['kind'] == 'number' and (not (c['strong'] and c['sure']) or after_a_point(i, c['n']) or heads_a_list(i)):
                continue
            missing, closed = hole_at(i)
            if closed and missing:
                gaps.setdefault(tuple(missing), []).append(i)
        for missing, found in gaps.items():
            if len(found) == len(missing):
                for k, i in zip(missing, found):
                    start_of[k] = i
                    taken.add(i)
                    notes[i] = 'filled in' if said[i]['kind'] == 'unread' else f"repaired from {said[i].get('seen') or said[i]['n']}"

    for _ in range(6):                                          # each repair can make room for the next
        was = dict(start_of)
        mend(['letter', 'unread'])                              # A8, D7
        mend(['number'])                                        # D6
        mend_gaps()
        if start_of == was:
            break
    # D6 for a number that was believed because it stood alone: "7." between 1 and 3 while 2 is missing and 7
    # looks like 2 (no other 7 on the sheet). Without the look-alike it stays 7, out of order (D3).
    for n in sorted(start_of, key=lambda n: start_of[n]):
        i = start_of[n]
        if i not in claims or claims[i]['n'] != n:
            continue
        del start_of[n]
        missing, closed = hole_at(i)
        like = [k for k in missing if k in lookalikes(n)]
        above = [m for m, j in start_of.items() if j < i]
        below = [m for m, j in start_of.items() if j > i]
        jumped = bool(above and below) and place[n] > place[min(below, key=lambda m: start_of[m])] > place[max(above, key=lambda m: start_of[m])]
        if jumped and closed and len(like) == 1:
            start_of[like[0]] = i
            notes[i] = f'repaired from {n}'
        else:
            start_of[n] = i
    # D8: writing before the first number of the sheet, where the question before that number has no answer:
    # its number was not found; the writing is its answer
    if start_of:
        first = min(start_of, key=lambda n: start_of[n])
        if place[first] > 0 and numbers[place[first] - 1] not in start_of and any(usable[:start_of[first]]):
            lead = numbers[place[first] - 1]
            start_of[lead] = usable.index(True)
            notes[start_of[lead]] = 'filled in'

    # the sheet from top to bottom: parts (B), continued answers (E), what belongs to no answer (F)
    number_at = {i: n for n, i in start_of.items()}
    started = {}                                                # question id -> the line it started on
    out, now, far, prev_n = [], None, -1, None
    for i, r in enumerate(rows):
        c = said[i]
        starts, note = False, notes.get(i)
        if not usable[i]:
            crossed = bool(r.get('crossed'))
            out.append({'question': None, 'part': None, 'key': 'crossed-out' if crossed else None, 'starts': False,
                        'note': 'crossed out by the student' if crossed else None})
            continue
        if i in number_at:
            n = number_at[i]
            part = c.get('part') if c and c['kind'] == 'number' and c.get('n') == n else None
            qid = leaves.get((n, part)) if part else None
            if qid is None or qid in started:                   # B3: the first part of the question not started yet
                qid = next((q for q in of_number[n] if q not in started), None)
            if qid is not None:
                now, starts = qid, True
                started[qid] = i
                if place[n] < far and not note:
                    note = 'out of order'                       # D3
                far = max(far, place[n])
                follows = prev_n is not None and place[n] == place[prev_n] + 1
                if c and c['kind'] == 'number' and not (c['strong'] and c['sure']) and not note and not follows:
                    note = 'not sure this answer starts here'   # D5: a bare number that does not simply follow the answer above
                prev_n = n
        elif c and c['kind'] == 'number' and c['part'] and c['n'] in start_of and start_of[c['n']] < i and i not in listed \
                and leaves.get((c['n'], c['part'])) not in started:            # B1: "3b)" after "3a)"
            now, starts = leaves[(c['n'], c['part'])], True
            started[now] = i
        elif c and c['kind'] == 'part' and now is not None:     # B2
            qid = leaves.get((by_id[now]['n'], c['part']))
            if qid is not None and qid not in started and paper.index(by_id[qid]) > paper.index(by_id[now]):
                now, starts = qid, True
                started[qid] = i
        elif c and c['kind'] == 'contd' and c.get('n') in of_number:        # E2
            earlier = [q for q in of_number[c['n']] if q in started]
            if earlier:
                now, starts, note = earlier[-1], True, 'continued'
            else:                                               # "3 contd." with no 3 before it: answer 3 starts here
                qid = of_number[c['n']][0]
                now, starts = qid, True
                started[qid] = i
                far = max(far, place[c['n']])
        elif c and c['kind'] == 'rough':                        # F4
            now = None
        elif now is not None and c and c['kind'] == 'number' and c['n'] in of_number and c['strong'] and c['sure'] and i not in listed and xs[i] <= MARGIN \
                and not after_a_point(i, c['n']):
            note = f"the number {c['n']} is written again here"  # C5
        q = by_id.get(now)
        out.append({'question': q['n'] if q else None, 'part': (q['part'] or None) if q else None, 'key': now, 'starts': starts, 'note': note})
    return out
