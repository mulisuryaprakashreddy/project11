"""Which lines start a new question, decided from the numbers read at the start of the lines.

Reading a handwritten "4." alone is not reliable (it is read as "9." now and then), and not every number at
the start of a line is a question number ("1." and "2." of a list inside answer 22). So the numbers of a
whole sheet are judged together:

  * the longest run of numbers that go up is trusted;
  * a number that does not fit the run is repaired when a digit that looks like it (4/9, 1/7, 3/8 ...) or a
    lost first digit ("6" for "16") makes it fit the gap exactly;
  * a small number that goes back is a point of a list inside the answer, not a new question;
  * a number that is out of order but used nowhere else is believed ("12" written before "11");
  * a number that was not read at all is filled in when the gap beside it has room for exactly one.

Everything that was not simply read is marked, so that a person can look at exactly those places.
No images here: this file only does the reasoning and is tested on its own (test_numbering.py).
"""

LOOKALIKE = {'0': '6', '1': '7', '2': '7', '3': '85', '4': '9', '5': '63', '6': '50', '7': '12', '8': '3', '9': '4'}


def lookalikes(n):
    """Numbers a reader could have meant when it gave n: one digit swapped for one that looks like it,
    or a first digit that was lost."""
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


def _longest_rising(numbers):
    """Indexes of the longest strictly rising run in numbers; of equal runs, the one with the smallest steps."""
    best = []       # per index: (length, -total step, previous index)
    for i, n in enumerate(numbers):
        cand = (1, 0, -1)
        for j in range(i):
            if numbers[j] < n:
                length, step, _ = best[j]
                cand = max(cand, (length + 1, step - (n - numbers[j]), j))
        best.append(cand)
    if not best:
        return []
    i = max(range(len(best)), key=lambda k: best[k][:2])
    run = []
    while i != -1:
        run.append(i)
        i = best[i][2]
    return run[::-1]


def number_rows(rows, before=None, total=None):
    """rows: one dict per line of a sheet, top to bottom (all its pages in order):
         read    the number read at the start of the line (int) or None
         margin  the line starts where question numbers are written
         shaped  its first word is no wider than a number (so it may be a number that was not read)
         near    the line starts a little right of the margin: a number written further in than the others
         page    page index, only to know where a new page begins
       before:  the last question of the sheet before this one, if this continues another file
       total:   the highest question number of the paper, when known

    Returns one dict per row: {'question': number or None, 'starts': bool, 'note': str}.
    'question' is the question the line belongs to; 'starts' marks its first line.
    Notes: '' read as written | 'repaired from N' | 'out of order' | 'filled in' | 'point of a list' |
           'number N ignored' | 'before the first number'.
    """
    out = [{'question': None, 'starts': False, 'note': ''} for _ in rows]
    ok = lambda n: n is not None and n >= 1 and (total is None or n <= total)

    starts = [i for i, r in enumerate(rows) if r.get('margin') and r.get('read') is not None]
    floor = before or 0
    valid = [i for i in starts if ok(rows[i]['read']) and rows[i]['read'] > floor]
    run = [valid[k] for k in _longest_rising([rows[i]['read'] for i in valid])]
    number = {i: rows[i]['read'] for i in run}          # row index -> question number, trusted
    used = set(number.values())
    # of a number read twice, the upper line is the trusted one to begin with
    for i in starts:
        later = next((j for j in number if j > i and number[j] == rows[i]['read']), None)
        if i not in number and later is not None:
            number[i] = number.pop(later)

    def neighbours(i):
        below = [number[j] for j in number if j < i]
        above = [number[j] for j in number if j > i]
        return (max(below) if below else floor), (min(above) if above else None)

    # the numbers that do not fit the run
    for i in starts:
        if i in number:
            continue
        n = rows[i]['read']
        # the same number read twice, and the trusted one is the one above: if the line above sits where
        # exactly one number is missing, it is that number ("24" read as "25", then the real 25)
        holder = next((j for j in number if number[j] == n and j < i and not out[j]['note']), None)
        if holder is not None:
            under = [number[j] for j in number if j < holder]
            low_h = max(under) if under else floor
            if n - low_h == 2 and (n - 1) not in used:
                number[holder] = n - 1
                out[holder]['note'] = f'repaired from {n}'
                used.add(n - 1)
                number[i] = n
                continue
        low, high = neighbours(i)
        fits = lambda m: m > low and (high is None or m < high) and m not in used and ok(m)
        gap_of_one = high is not None and high - low == 2
        repair = sorted((m for m in lookalikes(n) if fits(m)), key=lambda m: m - low)
        distinct = ok(n) and n not in used and n > floor
        near = distinct and (abs(n - low) <= 3 or (high is not None and abs(high - n) <= 3))
        if not distinct and gap_of_one and fits(low + 1):       # one place free, whatever was read
            number[i] = low + 1
            out[i]['note'] = f'repaired from {n}'
        elif repair and (not distinct or (gap_of_one and not near)):
            number[i] = repair[0]
            out[i]['note'] = f'repaired from {n}'
        elif near:
            number[i] = n
            out[i]['note'] = 'out of order'
        elif n < low and n <= 20:
            out[i]['note'] = 'point of a list'
            continue
        elif repair and not distinct:
            number[i] = repair[0]
            out[i]['note'] = f'repaired from {n}'
        elif not distinct and len(free := [m for m in range(low + 1, (high if high is not None else (total or low) + 1)) if m not in used]) == 1:
            # it cannot be what was read, and only one question is left for it: "4." read as "5." on a
            # paper of four questions
            number[i] = free[0]
            out[i]['note'] = f'repaired from {n}'
        else:
            out[i]['note'] = f'number {n} ignored'
            continue
        used.add(number[i])

    # a number that is missing between two trusted ones, and a line between them that begins a little right of
    # the margin with a number: the missing number itself, one that looks like it, or the neighbour's number
    # once more ("24." written further in on a new page and read as "25", then the real 25)
    order = sorted(number)
    edges = [(-1, floor)] + [(i, number[i]) for i in order]
    for (a, low), (b, high) in zip(edges, edges[1:]):
        for i in range(a + 1, b):
            r = rows[i]
            missing = [m for m in range(low + 1, high) if m not in used]
            if not missing or r.get('margin') or not r.get('near') or r.get('read') is None or out[i]['note']:
                continue
            n = r['read']
            below = max([number[j] for j in number if j < i], default=floor)
            fit = [m for m in missing if m > below and (m == n or n in lookalikes(m))]
            if not fit and len(missing) == 1 and n in (low, high) and missing[0] > below:
                fit = missing
            if fit:
                number[i] = fit[0]
                used.add(fit[0])
                out[i]['note'] = '' if fit[0] == n else f'repaired from {n}'

    # a number that was not read, where the gap has room for exactly as many as there are such lines
    order = sorted(number)
    edges = [(-1, floor)] + [(i, number[i]) for i in order]
    for (a, low), (b, high) in zip(edges, edges[1:]):
        missing = [m for m in range(low + 1, high) if m not in used]
        unread = [i for i in range(a + 1, b) if rows[i].get('margin') and rows[i].get('shaped')
                  and rows[i].get('read') is None and not out[i]['note']]
        if missing and len(missing) == len(unread):
            for i, m in zip(unread, missing):
                number[i] = m
                used.add(m)
                out[i]['note'] = 'filled in'

    # every line belongs to the question that started last
    current, first = (before, None)
    first_start = min(number) if number else None
    for i in range(len(rows)):
        if i in number:
            current = number[i]
            out[i]['starts'] = True
        out[i]['question'] = current
        if current is None or (before is None and first_start is not None and i < first_start):
            out[i]['note'] = out[i]['note'] or 'before the first number'
    # writing above the first number of a sheet that starts at question 2 or later is the question before it
    if before is None and first_start is not None and first_start > 0 and number[first_start] > 1:
        guess = number[first_start] - 1
        if guess not in used:
            for i in range(first_start):
                out[i]['question'] = guess
            out[0]['starts'] = True
            out[0]['note'] = 'filled in'
    return out
