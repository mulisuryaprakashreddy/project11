"""Compares four ways of deciding which line belongs to which question, on the line records of the test sheets
(out/lines/*.json, written by anchors.py) and on changed copies of them.

    python bench_hybrid.py                       rules and stage 1+2 only (no model, seconds)
    python bench_hybrid.py --qwen                also stage 1+2+3 (arbiter) on every case
    python bench_hybrid.py --qwen --full         also the full-Qwen mapping, on the sheets named in FULL_ON
    python bench_hybrid.py --show <case>         the lines of one case with what each way decided

The ways:   rules      numbering.py, as in the app today
            s12        sequence.py
            s123       sequence.py + arbiter.py (the model is asked about the doubtful lines)
            full       the model maps every line by itself

The right question of every line of the six sheets is what the rules give today; that was checked by eye and
against the written-down answers (run_split_tests.py) and is checked again here. The changed copies are made
from those lines, so their right answers are known exactly:

  misread    one start in five is read as a digit that looks like it, or not read at all
  indent     one start in four is written a little right of the margin
  prefix-*   the numbers are written "Q7", "Ans 7", "7)", "(7)"
  reorder    the second half of the paper is answered first
  skip       three questions are not answered
  parts      answers of three lines and more become (a) (b) (c), or (i) (ii) (iii)
  contd      the end of an answer is written after the next answer, under "7 contd."
  labels     equation labels "(1)" "(2)" inside the page and list points "1." "2." at the margin, inside answers
  pagebreak  pages end in the middle of answers
  all        misread + indent + labels + pagebreak together

What the changed copies cannot test is the reading of "(a)" or "Ans" in real handwriting: the changed lines are
given the reading a correct reader would give.
"""
import argparse
import copy
import json
import random
import re
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / 'answergrade' / 'backend' / 'ai'))
import numbering  # noqa: E402
import sequence  # noqa: E402

LINES = HERE / 'out' / 'lines'
# the answers of each page from top to bottom, as written on the sheets
PAGES = {
    'english_handwritten': [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 11, 13, 14, 15], [16, 17, 18, 19, 20, 21, 22], [23, 24, 25]],
    'hindi_handwritten': [list(range(1, 16)), list(range(16, 22)), [22, 23, 24, 25]],
    'telugu handwritten': [list(range(1, 15)), list(range(15, 24)), [23, 24, 25]],
    'maths_handwritten': [list(range(1, 13)), list(range(13, 20)), [20, 21, 22, 23], [24, 25]],
}
FULL_ON = ('english_handwritten', 'maths_handwritten')
STYLES = {'prefix-q': 'Q{n}', 'prefix-ans': 'Ans {n}', 'prefix-paren': '{n})', 'prefix-both': '({n})'}


def rules(lines, paper):
    """The app's rules today. They know numbers only, so a part of a question cannot be named."""
    import qnumbers as qn
    rows = []
    for line in lines:
        read = qn.parse(line.get('anchor'), line['shaped']) if (line.get('conf') or 0) >= 0.5 and (line['margin'] or line['shaped']) else None
        if not read and line['margin'] and (line.get('ink_conf') or 0) >= 0.5:
            read = qn.parse(line.get('ink'), line['shaped'])
        rows.append({'read': int(read) if read else None, 'margin': line['margin'], 'near': line['near'], 'shaped': line['shaped'], 'page': line['page']})
    total = max(q['n'] for q in paper)
    return [{'q': None if d['question'] is None else str(d['question']), 'starts': d['starts']} for d in numbering.number_rows(rows, total=total)]


def base_cases():
    cases = []
    for path in sorted(LINES.glob('*.json')):
        data = json.loads(path.read_text(encoding='utf8'))
        lines = data['lines']
        if path.stem in PAGES:
            total = 25
        else:
            made = HERE.parent / 'ai-training-assets' / 'math-test' / 'made' / (path.stem + '.json')
            total = max(int(k) for k in json.loads(made.read_text(encoding='utf8'))['questions'])
        paper = sequence.paper_of(total)
        truth = [r['q'] for r in rules(lines, paper)]
        if path.stem in PAGES:                      # the rules' answer is the written-down one, page by page
            for page, want in enumerate(PAGES[path.stem]):
                got = [q for k, q in enumerate(truth) if lines[k]['page'] == page]
                runs = [int(q) for k, q in enumerate(got) if k == 0 or got[k - 1] != q]
                assert runs == want, f'{path.stem} page {page + 1}: {runs} is not {want}'
        cases.append({'name': path.stem, 'sheet': path.stem, 'change': 'as written', 'lines': lines, 'paper': paper, 'truth': truth,
                      'seconds': data['seconds']})
    return cases


# ---------- changed copies ----------

def _starts(truth):
    return [k for k, q in enumerate(truth) if q is not None and (k == 0 or truth[k - 1] != q)]


def _set_start(line, text, shaped=None):
    rest = re.sub(r'^\s*\(?\d{1,3}\)?\s*[.:)]?\s*', '', line.get('text') or '')
    line.update(anchor=text, conf=0.95, ink=None, ink_conf=None, text=(text + ' ' + rest).strip())
    if shaped is not None:
        line['shaped'] = shaped


def _renumber(lines, sizes=None):
    """ids in order; pages as before by count (or `sizes`), with the top of each page marked."""
    sizes = sizes or [sum(1 for l in lines if l['page'] == p) for p in sorted({l['page'] for l in lines})]
    k = 0
    for page, size in enumerate(sizes):
        for j in range(size):
            if k >= len(lines):
                break
            lines[k]['id'], lines[k]['page'] = k, page
            if j == 0:
                lines[k]['gap'] = None
            elif lines[k]['gap'] is None:
                lines[k]['gap'] = 1.0
            k += 1
    for line in lines[k:]:
        line['id'], line['page'] = lines.index(line), len(sizes) - 1


def misread(case, rng, rate=0.2):
    for k in _starts(case['truth']):
        if rng.random() >= rate:
            continue
        line, n = case['lines'][k], case['truth'][k]
        like = [str(m) for m in sorted(numbering.lookalikes(int(n))) if len(str(m)) == len(n)]
        if like and rng.random() < 0.6:
            _set_start(line, rng.choice(like) + '.')
        else:
            line.update(anchor='', conf=0.2, ink='', ink_conf=0.2)


def indent(case, rng, rate=0.25):
    for k in _starts(case['truth']):
        if rng.random() < rate:
            line = case['lines'][k]
            line.update(x=round(line['x'] + rng.uniform(0.07, 0.11), 3), margin=False, near=True)


def prefix(case, rng, style):
    for k in _starts(case['truth']):
        text = STYLES[style].format(n=case['truth'][k])
        _set_start(case['lines'][k], text, shaped=len(text) <= 4)


def reorder(case, rng):
    order = [q['id'] for q in case['paper']]
    late = set(order[len(order) // 2:])
    pairs = list(zip(case['lines'], case['truth']))
    first = [p for p in pairs if p[1] in late]
    rest = [p for p in pairs if p[1] not in late]
    sizes = [sum(1 for l in case['lines'] if l['page'] == p) for p in sorted({l['page'] for l in case['lines']})]
    if rest and first:
        rest[0][0]['gap'] = 1.5
    case['lines'], case['truth'] = [p[0] for p in first + rest], [p[1] for p in first + rest]
    _renumber(case['lines'], sizes)


def skip(case, rng, count=3):
    answered = sorted({q for q in case['truth'] if q is not None}, key=lambda q: int(q))
    gone = set(rng.sample(answered[1:-1], min(count, max(0, len(answered) - 2))))
    keep = [k for k, q in enumerate(case['truth']) if q not in gone]
    case['lines'], case['truth'] = [case['lines'][k] for k in keep], [case['truth'][k] for k in keep]
    _renumber(case['lines'])


def parts(case, rng, labels=('a', 'b', 'c')):
    ids = []
    for q in case['paper']:
        rows = [k for k, t in enumerate(case['truth']) if t == q['id']]
        runs = sum(1 for j, k in enumerate(rows) if j == 0 or rows[j - 1] != k - 1)
        if len(rows) < 3 or runs != 1:
            ids.append(q['id'])
            continue
        count = min(len(labels), len(rows))
        cuts = [round(j * len(rows) / count) for j in range(count)]
        for j, at in enumerate(cuts):
            line = case['lines'][rows[at]]
            if j == 0:
                if rng.random() < 0.5:
                    _set_start(line, f"{q['id']}. ({labels[0]})", shaped=False)
            else:
                line.update(anchor=f'({labels[j]})', conf=0.95, ink=None, ink_conf=None, shaped=True,
                            text=f"({labels[j]}) " + (line.get('text') or ''), x=round(max(line['x'], 0) * 0.5 + rng.choice([0.0, 0.04]), 3))
                line.update(margin=line['x'] <= 0.06, near=line['x'] <= 0.12)
            for k in rows[at:(cuts[j + 1] if j + 1 < count else len(rows))]:
                case['truth'][k] = q['id'] + labels[j]
            ids.append(q['id'] + labels[j])
    case['paper'] = sequence.paper_of(ids)


def contd(case, rng, count=2):
    done = 0
    for q in [q['id'] for q in case['paper']]:
        rows = [k for k, t in enumerate(case['truth']) if t == q]
        if done >= count or len(rows) < 3 or rows[-1] - rows[0] != len(rows) - 1:
            continue
        after = rows[-1] + 1
        nxt = case['truth'][after] if after < len(case['truth']) else None
        if nxt is None or nxt == q:
            continue
        end = after
        while end < len(case['truth']) and case['truth'][end] == nxt:
            end += 1
        if case['lines'][rows[-1]]['page'] != case['lines'][end - 1]['page']:
            continue
        moved = rows[-1]
        line = case['lines'][moved]
        line.update(anchor=rng.choice([f'{q} contd.', f'Q{q} contd']), conf=0.95, ink=None, ink_conf=None, shaped=False, x=0.0, margin=True, near=True,
                    text=f'{q} contd. ' + (line.get('text') or ''), gap=1.3)
        order = list(range(moved)) + list(range(after, end)) + [moved] + list(range(end, len(case['truth'])))
        case['lines'], case['truth'] = [case['lines'][k] for k in order], [case['truth'][k] for k in order]
        done += 1
    _renumber(case['lines'])


def labels(case, rng):
    out_lines, out_truth = [], []
    for k, (line, q) in enumerate(zip(case['lines'], case['truth'])):
        out_lines.append(line)
        out_truth.append(q)
        inside = q is not None and k + 1 < len(case['truth']) and case['truth'][k + 1] == q
        if not inside:
            continue
        roll = rng.random()
        if roll < 0.35:                 # equation labels well inside the page
            for text in ('(1)', '(2)'):
                out_lines.append(dict(copy.deepcopy(line), anchor=text, conf=0.9, ink=None, ink_conf=None, shaped=True, text=text + ' x + y = 10',
                                      x=round(rng.uniform(0.22, 0.4), 3), margin=False, near=False, gap=0.9))
                out_truth.append(q)
        elif roll < 0.6 and int(re.match(r'\d+', q).group()) > 6:      # points of a list at the margin
            for text in ('1.', '2.'):
                out_lines.append(dict(copy.deepcopy(line), anchor=text, conf=0.9, ink=None, ink_conf=None, shaped=True, text=text + ' a point',
                                      x=round(rng.choice([0.0, 0.03, 0.08]), 3), gap=1.0))
                out_lines[-1].update(margin=out_lines[-1]['x'] <= 0.06, near=True)
                out_truth.append(q)
    sizes = []
    for p in sorted({l['page'] for l in out_lines}):
        sizes.append(sum(1 for l in out_lines if l['page'] == p))
    case['lines'], case['truth'] = out_lines, out_truth
    _renumber(case['lines'], sizes)


def pagebreak(case, rng, count=2):
    inside = [k for k in range(1, len(case['truth'])) if case['truth'][k] is not None and case['truth'][k] == case['truth'][k - 1]]
    if not inside:
        return
    cuts = sorted(rng.sample(inside, min(count, len(inside))))
    sizes, last = [], 0
    for c in cuts + [len(case['lines'])]:
        sizes.append(c - last)
        last = c
    for line in case['lines']:
        line['gap'] = 1.0 if line['gap'] is None else line['gap']
    _renumber(case['lines'], sizes)


CHANGES = {
    'misread': misread, 'indent': indent,
    **{name: (lambda c, r, s=name: prefix(c, r, s)) for name in STYLES},
    'reorder': reorder, 'skip': skip, 'parts-abc': parts, 'parts-roman': lambda c, r: parts(c, r, ('i', 'ii', 'iii')),
    'contd': contd, 'labels': labels, 'pagebreak': pagebreak,
    'all': lambda c, r: (misread(c, r), indent(c, r), labels(c, r), pagebreak(c, r)),
}


def all_cases():
    cases = base_cases()
    out = list(cases)
    for base in cases:
        for name, change in CHANGES.items():
            case = copy.deepcopy(base)
            case.update(name=f"{base['sheet']} / {name}", change=name)
            change(case, random.Random(f"{base['sheet']}-{name}"))
            if case['lines'] != base['lines'] or [q['id'] for q in case['paper']] != [q['id'] for q in base['paper']]:
                out.append(case)
    return out


def texts_for(sheet):
    """The questions of the paper in words, where they are known (the pilot papers in English)."""
    sys.path.insert(0, str(HERE.parent / 'pilot'))
    try:
        if sheet == 'english_handwritten':
            import make_papers
            return {str(q[0]): q[2] if isinstance(q[2], str) else q[2][0] for q in make_papers.EN['questions']}
        if sheet == 'maths_handwritten':
            import make_maths
            return {str(q[0]): q[2] if isinstance(q[2], str) else q[2][0] for q in make_maths.MA['questions']}
    except Exception:
        pass
    return None


def score(result, truth):
    return sum(r['q'] == t for r, t in zip(result, truth)), len(truth)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--qwen', action='store_true')
    parser.add_argument('--full', action='store_true')
    parser.add_argument('--show')
    parser.add_argument('--only', help='only the cases whose name holds this')
    parser.add_argument('--changes', help='only these changes, by name with commas; "as written" for the sheets themselves')
    parser.add_argument('--out', default='bench-hybrid.json')
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding='utf8')
    cases = [c for c in all_cases() if (not args.only or args.only in c['name']) and (not args.changes or c['change'] in args.changes.split(','))]
    if args.show:
        case = next(c for c in cases if c['name'] == args.show)
        a, b = rules(case['lines'], case['paper']), sequence.solve(case['lines'], case['paper'])
        for line, t, ra, rb in zip(case['lines'], case['truth'], a, b):
            flag = ('R' if ra['q'] != t else ' ') + ('S' if rb['q'] != t else ' ')
            print(f"{flag} {line['id']:3} p{line['page'] + 1} x={line['x']:5.2f} gap={line['gap']!s:4} {line.get('anchor')!r:14} truth {t!s:4} rules {ra['q']!s:4} s12 {rb['q']!s:4} doubt {rb['doubt']:5.2f} {rb['note']} {rb['options'][:3]}")
        return
    server = None
    if args.qwen or args.full:
        import arbiter
        server = arbiter.Server().__enter__()
    rows = []
    try:
        for case in cases:
            row = {'case': case['name'], 'sheet': case['sheet'], 'change': case['change'], 'lines': len(case['truth'])}
            started = time.time()
            row['rules'] = score(rules(case['lines'], case['paper']), case['truth'])[0]
            row['rules_s'] = round(time.time() - started, 3)
            started = time.time()
            solved = sequence.solve(case['lines'], case['paper'])
            row['s12'], row['s12_s'] = score(solved, case['truth'])[0], round(time.time() - started, 3)
            row['doubtful'] = len(sequence.doubtful(solved))
            row['doubtful_wrong'] = sum(1 for i in sequence.doubtful(solved) if solved[i]['q'] != case['truth'][i])
            row['wrong_not_doubtful'] = sum(1 for i, r in enumerate(solved) if r['q'] != case['truth'][i] and r['doubt'] >= sequence.DOUBT)
            if args.qwen:
                started = time.time()
                judged, info = arbiter.arbitrate(case['lines'], case['paper'], solved, texts_for(case['sheet']))
                row['s123'], row['s123_s'], row['asked'] = score(judged, case['truth'])[0], round(time.time() - started, 1), info['asked']
            if args.full and case['sheet'] in FULL_ON:
                started = time.time()
                row['full'] = score(arbiter.full_mapping(case['lines'], case['paper'], texts_for(case['sheet'])), case['truth'])[0]
                row['full_s'] = round(time.time() - started, 1)
            rows.append(row)
            print(json.dumps(row, ensure_ascii=False), flush=True)
    finally:
        if server:
            server.__exit__()
    (HERE / 'out' / args.out).write_text(json.dumps(rows, indent=1, ensure_ascii=False), encoding='utf8')
    for way in ('rules', 's12', 's123', 'full'):
        have = [r for r in rows if way in r]
        if have:
            right, total = sum(r[way] for r in have), sum(r['lines'] for r in have)
            whole = sum(r[way] == r['lines'] for r in have)
            print(f"{way:6} {right}/{total} lines right ({100 * right / total:.1f}%), {whole}/{len(have)} cases with every line right")


if __name__ == '__main__':
    main()
