"""Stage 2 of the hybrid question splitter: which lines start which question, decided for the whole sheet at once.

No images and no model here. Input: the line records of anchors.py and the question list of the paper.
Every line either goes on with the answer above it or starts a question of the paper. Each choice has a cost:

  * what stands at the start of the line (a number, "Q7", "Ans 7", "7)", "(b)", "7 contd", nothing), how surely
    it was read, and whether a digit that looks like it would fit better;
  * where the line starts: at the margin, a little right of it, or well inside the page (an equation label);
  * the step down from the line above (a wider step, or the top of a page, speaks for a new question);
  * the order of the paper: the next question costs nothing, a skipped one a little, going back a few
    questions a little more, going back far a lot.

The cheapest way through all lines is found exactly (a best-path search), so one misread number cannot pull
the rest of the sheet with it. A question started twice is settled by trying each place. For every line the
price of the second-best choice is known as well: where it is close to the best, the line is `doubtful` and
is given to the arbiter (arbiter.py) or marked for the teacher.

    paper = paper_of(['1', '2', '3a', '3b', '4'])            or paper_of(25)
    result = solve(lines, paper)                             one dict per line: q, starts, note, doubt, options
"""
import re

import numbering

INF = 1e9
DIGITS = str.maketrans('०१२३४५६७८९౦౧౨౩౪౫౬౭౮౯', '01234567890123456789')
LETTER_DIGIT = str.maketrans('qglIoO|', '9911001')
PART = r'(?:[a-h]|i{1,3}|iv|vi{0,3}|ix|x)'
PREFIX_RE = re.compile(r'^(?:q(?:ue(?:s(?:tion)?)?|n)?|ans(?:wer)?|sol(?:n|ution)?)(?![a-z])[\s.:\-–]*(?:no\b\.?\s*)?', re.I)
CONTD_RE = re.compile(r'\b(?:contd?|continued?|continuation)\b', re.I)
DOUBT = 1.0                      # a second-best choice this close to the best makes a line doubtful


def paper_of(questions):
    """The questions of a paper for the splitter. questions: the highest number (int), or the labels in the
    paper's order ('7', '7a', '7(b)', '8 (ii)'). Returns [{'id', 'n', 'part'}]."""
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


def marker(text, shaped):
    """What stands at the start of a line, read from its first word(s): {'n', 'part', 'prefix', 'contd', 'sep'}
    or None. A number counts when a full stop or bracket follows it, when a prefix ("Q", "Ans") stands before
    it, or when the word is the digits alone and as narrow as a number. "2x", "3+52" and "3.5" are not markers."""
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
        if attached and not s:                                  # "7a", "7b)"
            n, part, sep, attached_part = int(m.group(2)), attached.group(1).lower(), True, True
        elif closed or s:
            if not (s and rest[:1] == '.' and after[:1].isdigit()):      # "3.5" is a decimal
                n, sep = int(m.group(2)), True
                p = re.match(r'^\s*\(?(' + PART + r')\)', after, re.I)     # "7. (a)", "7) b)"
                part = p.group(1).lower() if p else None
        elif not rest.strip() and (prefix or contd or (shaped and len(t) <= 4)):
            n = int(m.group(2))                                 # the digits alone
        elif prefix and re.match(r'^\s+\S', rest):
            n = int(m.group(2))                                 # "Ans 7 the ..."
        if n == 0:
            n = None
    if n is None:
        p = re.match(r'^\(?(' + PART + r')\)', t, re.I)        # "(b)", "ii)"
        part = p.group(1).lower() if p else None
        if part is None and not (contd and prefix):
            return {'n': None, 'part': None, 'prefix': False, 'contd': True, 'sep': False, 'attached': False} if contd else None
    return {'n': n, 'part': part, 'prefix': prefix, 'contd': contd, 'sep': sep, 'attached': attached_part}


def _markers(line, leaves=None):
    """The markers read on a line, each with the price of how unsure its reading was. leaves: the (number,
    part) pairs of the paper; a "2a" the paper does not have is a formula, not a marker."""
    out = []
    for text, conf in ((line.get('anchor'), line.get('conf') or 0.0), (line.get('ink'), line.get('ink_conf') or 0.0), (line.get('ext'), line.get('ext_conf') or 0.0)):
        mk = marker(text, line.get('shaped')) if text else None
        if mk and mk['attached'] and leaves is not None and (mk['n'], mk['part']) not in leaves:
            mk = None
        if mk and mk['n'] is not None and mk['part'] and leaves is not None and (mk['n'], mk['part']) not in leaves:
            mk = dict(mk, part=None)                # "1. (B)": the letter of an option, not a part of the question
        if mk:
            out.append((mk, 0.0 if conf >= 0.5 else 0.6))
    return out


def _unread(line, leaves=None):
    """A narrow first word at the margin that could not be read as anything: perhaps a number."""
    if not (line.get('shaped') and line['x'] <= 0.06) or _markers(line, leaves):
        return False
    text, conf = line.get('anchor') or '', line.get('conf') or 0.0
    if conf < 0.5 or not re.search(r'[A-Za-z]{2,}', text):
        return 0.6
    return 1.2 if not re.search(r'[A-Za-z]{3,}', text) else False      # "to.", "ii." are numbers read badly now and then


def _align(x, part_only=False):
    """The price of starting a question where the line starts (x: share of the page width right of the margin)."""
    if part_only:
        return 0.0 if x <= 0.2 else 1.0 if x <= 0.35 else 3.0
    return 0.0 if x <= 0.06 else 0.4 if x <= 0.12 else 1.5 if x <= 0.2 else 4.0


def _step(line):
    gap = line.get('gap')
    if gap is None:
        return -0.3                         # top of a page
    return -0.5 if gap >= 1.4 else 0.3 if gap <= 0.7 else 0.0


class _Costs:
    def __init__(self, lines, paper):
        self.lines, self.paper = lines, paper
        self.first = {}                     # number -> index of its first leaf
        self.leaf = {}
        for k, q in enumerate(paper):
            self.first.setdefault(q['n'], k)
            self.leaf[(q['n'], q['part'])] = k
        self.parts = {q['n'] for q in paper if q['part']}
        self.listed = self._lists(lines)
        self.cands = [self._candidates(i, line) for i, line in enumerate(lines)]
        self.ignore = [self._ignore(i, line) for i, line in enumerate(lines)]

    def _lists(self, lines):
        """The lines that are points of a list: "1." and, within a few lines, "2." (and "3." ...) after it,
        starting where it starts: the points of a list stand under one another."""
        read = [next((mk['n'] for mk, _ in _markers(line, self.leaf) if mk['n'] is not None and not mk['prefix'] and not mk['contd']), None) for line in lines]
        listed = set()
        for i, n in enumerate(read):
            if n != 1 or not any(m is not None and m >= 2 for m in read[:i]):
                continue                    # the first "1." of a sheet is question 1, not a list
            run, want = [i], 2
            for j in range(i + 1, min(len(lines), i + 12)):
                if read[j] == want and abs(lines[j]['x'] - lines[i]['x']) <= 0.05:
                    run.append(j)
                    want += 1
            if len(run) >= 2:
                listed.update(run)
        return listed

    def _candidates(self, i, line):
        """leaf index -> (price of the evidence, kind, what was read). kind: 'read' | 'like' | 'cut' | 'next' | 'part' | 'resume' | 'unread'."""
        out = {}

        def put(k, price, kind, seen):
            if k is not None and (k not in out or price < out[k][0]):
                out[k] = (price, kind, seen)
        for mk, unsure in _markers(line, self.leaf):
            n, part = mk['n'], mk['part']
            form = -0.5 if mk['prefix'] else 0.0 if mk['sep'] or part else 0.4
            if mk['contd']:
                if n is not None:
                    for q in (k for k, leaf in enumerate(self.paper) if leaf['n'] == n and (not part or leaf['part'] == part)):
                        put(q, unsure, 'resume', n)
                continue
            if n is not None:
                base = unsure + form + _align(line['x']) + _step(line)
                exact = self.leaf.get((n, part)) if part else self.first.get(n)
                put(exact, base, 'read', n)
                listed = 1.0 if i in self.listed else 0.0
                for m in numbering.lookalikes(n):
                    put(self.leaf.get((m, part)) if part else self.first.get(m), base + 1.3 + listed, 'like', n)
                for m in (n - 1, n + 1):
                    put(self.leaf.get((m, part)) if part else self.first.get(m), base + 1.3 + listed, 'like', n)
                if not (mk['sep'] or mk['prefix'] or part) and i not in self.listed:
                    for m, k in self.first.items():         # "1" of "11", "2" of "23": digits written apart, one of them read
                        if len(str(m)) > len(str(n)) and (str(m).startswith(str(n)) or str(m).endswith(str(n))):
                            put(k, base + 0.7, 'cut', n)
                if (mk['sep'] or mk['prefix']) and not part and i not in self.listed:
                    for k in range(len(self.paper)):        # a number read as quite another one: only the question that comes next
                        put(k, base + 2.0, 'next', n)
            elif part:
                base = unsure + _align(line['x'], True) + _step(line)
                for k, leaf in enumerate(self.paper):
                    if leaf['part'] == part:
                        put(k, base, 'part', part)
        unread = _unread(line, self.leaf)
        if unread:
            for k in range(len(self.paper)):
                put(k, unread + _step(line), 'unread', None)
        return out

    def _ignore(self, i, line):
        """The price of taking the line as part of the answer above although a marker stands at its start:
        (price, number read or None, part read or None)."""
        best = (0.3 if _unread(line, self.leaf) else 0.0, None, None)
        x = line['x']
        near = 1.0 if x <= 0.06 else 0.7 if x <= 0.12 else 0.2 if x <= 0.2 else 0.05
        for mk, unsure in _markers(line, self.leaf):
            if mk['contd'] and mk['n'] is None:
                continue
            if mk['n'] is not None:
                price = (2.5 if mk['sep'] or mk['prefix'] or mk['part'] else 1.5) * near
            else:
                price = 1.0 * (1.0 if x <= 0.2 else 0.3)
            price *= 0.5 if unsure else 1.0
            if i in self.listed:
                price = min(price, 0.35)
            if price > best[0]:
                best = (price, mk['n'], mk['part'])
        return best

    def keep(self, i, k):
        """Line i goes on with the answer of leaf k (None: before the first question)."""
        price, n, part = self.ignore[i]
        if k is None:
            return 0.2 + price
        cur = self.paper[k]
        if n is not None and n <= 20 and n < cur['n'] - 3 and i not in self.listed:
            price *= 0.7                    # a small number inside a later answer: more likely a point than a question
        if n is None and part and cur['n'] not in self.parts:
            price = 0.0                     # "(a)" in an answer whose question has no parts
        return price

    def move(self, state, k, kind, seen=None):
        """The price of going from `state` to a start of leaf k. state: None (nothing yet) or (leaf of the answer
        above, the furthest leaf started so far). The furthest leaf is kept so that a student who goes back to
        question 11 after 12 and then on to 13 is not charged for "skipping" 12."""
        if kind == 'resume':
            return 0.3
        if state is None:
            if kind in ('unread', 'next', 'part', 'cut'):
                return INF if kind != 'part' else 3.0
            return min(0.3 * k, 2.0)        # a sheet may begin with any question
        cur, far = state
        d = k - cur
        if kind == 'part' and (self.paper[cur]['n'] != self.paper[k]['n'] or d <= 0):
            return 3.0 + min(1.0 * abs(d), 4.0)
        if kind in ('unread', 'cut'):
            return 0.0 if d == 1 else INF   # an unread word, or half a number, can only be the question that comes next
        if kind == 'next':                  # ... and so can a number that lies behind the answer above, or is not in the paper
            return 0.0 if d == 1 and (seen not in self.first or seen <= self.paper[cur]['n']) else INF
        if d == 1:
            return 0.0
        if k > far:
            return min(1.0 * (k - far - 1), 4.0) + (0.0 if cur == far else 0.0)
        if d > 1:
            return min(0.5 * (d - 1), 2.0)  # on through questions passed earlier: some of them may be answered already
        return 0.5 if d >= -3 else 1.5


def _search(c, forbid, force):
    """The cheapest way through the lines, and for every line the cheapest way that starts each leaf there or
    goes on there. forbid: {(line, leaf)} starts not allowed; force: {line: ('start', leaf) | ('keep',)}."""
    m, Q = len(c.lines), len(c.paper)

    def start_price(i, k):
        if (i, k) in forbid or k not in c.cands[i]:
            return INF
        f = force.get(i)
        if f and (f[0] != 'start' or f[1] != k):
            return INF
        return c.cands[i][k][0]

    def keep_price(i, state):
        f = force.get(i)
        if f and f[0] != 'keep':
            return INF
        return c.keep(i, None if state is None else state[0])

    def after(state, k, kind):
        if kind == 'resume' and state is not None:
            return (k, state[1])
        return (k, k if state is None else max(state[1], k))

    # forward: per line, state -> (price, how: ('keep', state before) | ('start', state before))
    layers = []
    prev = {None: (0.0, None)}
    for i in range(m):
        layer = {}
        starts = [(k, start_price(i, k), c.cands[i][k][1], c.cands[i][k][2]) for k in c.cands[i]]
        starts = [st for st in starts if st[1] < INF]
        for state, (price, _) in prev.items():
            v = price + keep_price(i, state)
            if v < INF:
                key = (state, False)
                if key not in layer or v < layer[key][0]:
                    layer[key] = (v, state)
            for k, sp, kind, seen in starts:
                mv = c.move(state, k, kind, seen)
                if mv >= INF:
                    continue
                key = (after(state, k, kind), True)
                v = price + mv + sp
                if key not in layer or v < layer[key][0]:
                    layer[key] = (v, state)
        if not layer:
            return INF, None, None          # what was forced cannot be: no way through the sheet
        layers.append(layer)
        prev = {}
        for (state, started), (v, before) in layer.items():
            if state not in prev or v < prev[state][0]:
                prev[state] = (v, None)
    if not m:
        return 0.0, [], []
    # backward: the cheapest rest of the sheet from each state after each line
    B = [dict() for _ in range(m)]
    for state in {key[0] for key in layers[m - 1]}:
        B[m - 1][state] = 0.0
    for i in range(m - 2, -1, -1):
        nxt = i + 1
        starts = [(k, start_price(nxt, k), c.cands[nxt][k][1], c.cands[nxt][k][2]) for k in c.cands[nxt]]
        starts = [st for st in starts if st[1] < INF]
        for state in {key[0] for key in layers[i]}:
            best = keep_price(nxt, state) + B[nxt].get(state, INF)
            for k, sp, kind, seen in starts:
                mv = c.move(state, k, kind, seen)
                if mv < INF:
                    v = mv + sp + B[nxt].get(after(state, k, kind), INF)
                    if v < best:
                        best = v
            B[i][state] = best
    total, last = min(((v, key) for key, (v, _) in layers[m - 1].items()), key=lambda t: t[0])
    path, key = [None] * m, last
    for i in range(m - 1, -1, -1):
        state, started = key
        path[i] = (None if state is None else state[0], started)
        before = layers[i][key][1]
        if i:
            key = min(((before, flag) for flag in (False, True) if (before, flag) in layers[i - 1]), key=lambda kk: layers[i - 1][kk][0])
    options = []
    for i in range(m):
        best_start, best_keep = {}, None
        for (state, started), (v, _) in layers[i].items():
            whole = v + B[i].get(state, INF)
            if started:
                k = state[0]
                if k not in best_start or whole < best_start[k]:
                    best_start[k] = whole
            elif best_keep is None or whole < best_keep[0]:
                best_keep = (whole, None if state is None else state[0])
        opts = [('start', k, v) for k, v in best_start.items() if v < INF]
        if best_keep and best_keep[0] < INF:
            opts.append(('keep', best_keep[1], best_keep[0]))
        options.append(sorted(opts, key=lambda o: o[2]))
    return total, path, options


def solve(lines, paper, force=None):
    """One dict per line: {'q': question id or None, 'starts', 'note', 'doubt', 'options'}; None when what
    `force` asks for cannot be (force: {line index: ('start', leaf index) | ('keep',)}, the arbiter's answers).
    'doubt' is how much dearer the second-best choice for this line is (small = doubtful); 'options' are the
    choices in order of price: ('start', question id, price) and ('keep', question id above, price)."""
    c = _Costs(lines, paper)
    forbid, force = set(), dict(force or {})
    for _ in range(12):
        total, path, options = _search(c, forbid, force)
        if path is None:
            return None
        seen = {}
        for i, (k, starts) in enumerate(path):
            if starts and c.cands[i][k][1] != 'resume':
                seen.setdefault(k, []).append(i)
        twice = next((rows for rows in seen.values() if len(rows) > 1), None)
        if not twice:
            break
        k = next(k for k, rows in seen.items() if rows is twice)
        trials = []
        for keep in twice:                                  # the question may start at one of these lines only
            extra = {(i, k) for i in range(len(lines)) if i != keep and k in c.cands[i] and c.cands[i][k][1] != 'resume'}
            trials.append((_search(c, forbid | extra, force)[0], extra))
        forbid |= min(trials, key=lambda t: t[0])[1]
    first = next((i for i, (k, _) in enumerate(path) if k is not None), None)
    if first and path[first][0] > 0 and not any(path[first][0] - 1 == k for k, _ in path):
        path = [(path[first][0] - 1, i == 0) if i < first else p for i, p in enumerate(path)]
        c.cands[0][path[0][0]] = (0.0, 'unread', None)
    out = []
    for i, (k, starts) in enumerate(path):
        qid = None if k is None else paper[k]['id']
        note = ''
        if starts:
            price, kind, seen_n = c.cands[i][k]
            note = {'like': f'repaired from {seen_n}', 'next': f'repaired from {seen_n}', 'cut': f'repaired from {seen_n}', 'unread': 'filled in', 'resume': 'continued'}.get(kind, '')
            if kind == 'part' and not note:
                note = ''
        opts = options[i]
        best = ('start', k) if starts else ('keep', None)
        chosen = next((o[2] for o in opts if (o[0] == 'start' and starts and o[1] == k) or (o[0] == 'keep' and not starts)), total)
        other = min((o[2] for o in opts if not ((o[0] == 'start' and starts and o[1] == k) or (o[0] == 'keep' and not starts))), default=INF)
        named = [(o[0], None if o[1] is None else paper[o[1]]['id'], round(o[2] - total, 2)) for o in opts[:4]]
        out.append({'q': qid, 'starts': bool(starts), 'note': note, 'doubt': round(other - chosen, 2), 'options': named})
    return out


def doubtful(result, limit=DOUBT):
    """The lines whose second-best choice is close to the best: the places to ask about or to show."""
    return [i for i, r in enumerate(result) if r['doubt'] < limit]
