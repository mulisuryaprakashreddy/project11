"""Sheets built at random from the ways of writing in the rule book, read without mistakes, decided by the rule
book and compared line by line with how they were built.      python fuzz_rules.py [sheets] [-v]

Each sheet draws: how many questions the paper has, which the student left out, one way of writing the number for
the whole sheet (students keep to one), answers of one to eight lines, lists of points at the margin, parts,
working that begins with a number, a block of questions answered first or last, "contd." at the end, a page break
anywhere. A sheet that comes out wrong is printed with -v; the count per ingredient shows where the rules are weak."""
import collections
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / 'answergrade-digital' / 'backend' / 'ai'))
from question_rules import decide, paper_of  # noqa: E402

FORMS = ('{}.', '{})', '({})', '{}', 'Q{}', 'Q.{}', 'Ans {}', 'Ans. {})', '{}:', '{} -', 'Q no {}', 'Sol {}',
         '[{}]', '#{}', 'Q.No-{}:', 'An5 {}', 'प्र. {}', 'उत्तर {}', 'ప్ర. {}', 'జవాబు {}')
WORKING = ('{} cm', '{} + 4 = 9', '{}x = 12', '{}.5 kg', '= {}', '{} × 3', '{}/4', '{}%', '{} marks', '{}:30 pm', '{},000')


def word(text='the', x=0.0, shaped=False, conf=0.9, wide=None):
    r = {'anchor': text, 'conf': conf, 'shaped': shaped, 'x': x}
    if wide:
        r.update(wide_text=wide, wide_conf=0.9)
    return r


def sheet(rng):
    total = rng.choice((5, 8, 10, 12, 20, 25, 30))
    form = rng.choice(FORMS)
    bare = form == '{}'
    used = set()
    order = [n for n in range(1, total + 1) if rng.random() > 0.12] or [1]
    if rng.random() < 0.2 and len(order) > 4:                   # a block answered first or last
        cut = rng.randrange(2, len(order) - 1)
        order = order[cut:] + order[:cut]
        used.add('block out of order')
    rows, truth = [], []

    def put(r, key):
        rows.append(r)
        truth.append(key)

    for n in order:
        key = str(n)
        text = form.format(n)
        put(word(text, shaped=len(text) <= 4, wide=f'{text} The' if bare else None), key)
        for _ in range(rng.randrange(0, 8)):
            put(word(rng.choice(('the', 'Water', 'because', 'A', 'It', 'In'))), key)
        if rng.random() < 0.15:                                 # a list of points at the margin
            used.add('list')
            for k in range(1, rng.randrange(2, 6) + 1):
                put(word(f'{k}.', shaped=True), key)
                if rng.random() < 0.3:
                    put(word('and', x=0.05), key)
        if rng.random() < 0.15:                                 # parts
            used.add('parts')
            for p in rng.choice((('(a)', '(b)', '(c)'), ('a)', 'b)'), ('(i)', '(ii)', '(iii)'))):
                put(word(p, shaped=True, x=rng.choice((0.0, 0.04))), key)
                put(word('the', x=0.08), key)
        if rng.random() < 0.15:                                 # working that begins with a number
            used.add('working')
            for _ in range(rng.randrange(1, 4)):
                w = rng.choice(WORKING).format(rng.randrange(1, total + 1))
                first = w.split()[0]
                put(word(first, shaped=len(first) <= 4, x=rng.choice((0.0, 0.05, 0.1)), wide=w), key)
    if rng.random() < 0.1 and len(order) > 2:                   # "contd." of an earlier answer at the end
        used.add('contd')
        n = rng.choice(order[:-1])
        put(word(f'{n}', shaped=True, wide=f'{n} contd.'), str(n))
        put(word('the'), str(n))
    page = 0
    for i, r in enumerate(rows):
        if i and rng.random() < 0.04:
            page += 1
        r.update(page=page, col=0)
    used.add(f'written as "{form.format(7)}"')
    return total, rows, truth, used


def main():
    count = int(next((a for a in sys.argv[1:] if a.isdigit()), 3000))
    rng = random.Random(7)
    seen, wrong, lines, bad_lines, shown = collections.Counter(), collections.Counter(), 0, 0, 0
    for _ in range(count):
        total, rows, truth, used = sheet(rng)
        got = [d['key'] for d in decide(rows, paper_of(total))]
        miss = sum(g != t for g, t in zip(got, truth))
        lines += len(rows)
        bad_lines += miss
        for u in used:
            seen[u] += 1
            wrong[u] += bool(miss)
        if miss and '-v' in sys.argv and shown < 12:
            shown += 1
            print(f'--- paper of {total}, {miss} lines wrong, {sorted(used)}')
            for r, g, t in zip(rows, got, truth):
                print(f"   {'  ' if g == t else '!!'} {r.get('wide_text') or r['anchor']:22s} x={r['x']:.2f} p{r['page']}  is {t:>3s}  filed {g}")
    print(f'sheets {count}, lines {lines}, lines wrong {bad_lines} ({100 - 100 * bad_lines / lines:.2f}% right)')
    for u in sorted(seen):
        print(f'   {u:28s} sheets {seen[u]:5d}   with a mistake {wrong[u]:4d}')


if __name__ == '__main__':
    main()
