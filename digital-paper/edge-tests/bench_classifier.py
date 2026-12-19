"""The line classifier measured on lines it was not trained on: the changed copies of the six real sheets
(bench_hybrid.py, 90 cases) and the real sheets as last read (real/<name>/split-lines.json).

    python bench_classifier.py [-v]

1. Alone: does it say "something begins here" (START_Q, START_SUB, CONT_Q) on the lines where an answer begins?
2. As the third voice: where the rule book and the best-path search file a sheet differently, the one that
   agrees with the classifier on more lines is taken. Lines right: rule book, search, the three together.
"""
import collections
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent.parent / 'answergrade-digital' / 'backend' / 'ai'))
import bench_hybrid as bench  # noqa: E402
import line_classifier  # noqa: E402
import question_rules as rules  # noqa: E402

BEGINS = ('START_Q', 'START_SUB', 'CONT_Q')


def agreement(keys, said):
    """On how many lines a filing and the classifier agree about whether something begins there."""
    n = 0
    for i, s in enumerate(said):
        begins = keys[i] is not None and (i == 0 or keys[i] != keys[i - 1])
        if s['conf'] >= 0.8:
            n += begins == (s['label'] in BEGINS)
    return n


def main():
    loud = '-v' in sys.argv
    per = collections.defaultdict(lambda: [0, 0, 0, 0])
    tp = fp = fn = 0
    for case in bench.all_cases():
        lines, truth = case['lines'], case['truth']
        said = line_classifier.classify(lines)
        mine = [d['key'] for d in rules.decide(lines, case['paper'])]
        other = [r['q'] for r in bench.sequence.solve(lines, case['paper'])]
        other = [None if k is None else str(k) for k in other]
        both = mine if mine == other or agreement(mine, said) >= agreement(other, said) else other
        for i, s in enumerate(said):
            begins = truth[i] is not None and (i == 0 or truth[i] != truth[i - 1])
            says = s['label'] in BEGINS
            tp += begins and says
            fp += says and not begins
            fn += begins and not says
            if loud and begins != says:
                l = lines[i]
                print(f"   {case['name']} line {i}: {'missed' if begins else 'extra '} {s['label']} {s['conf']:.2f}  {line_classifier.line_words(l)}")
        n = len(truth)
        right = lambda keys: sum(1 for g, t in zip(keys, truth) if (None if g is None else str(g)) == (None if t is None else str(t)))
        for key in (case['change'], 'ALL'):
            per[key][0] += n; per[key][1] += right(mine); per[key][2] += right(other); per[key][3] += right(both)
    print(f'alone, "something begins here": found {tp} of {tp + fn}, said wrongly {fp}  (recall {100 * tp / max(1, tp + fn):.1f}%, precision {100 * tp / max(1, tp + fp):.1f}%)')
    print(f"{'change':14s} {'lines':>6s} {'rule book':>10s} {'search':>8s} {'together':>9s}")
    for key, (n, a, b, c) in per.items():
        print(f'{key:14s} {n:6d} {100 * a / n:9.1f}% {100 * b / n:7.1f}% {100 * c / n:8.1f}%   wrong: {n - a} / {n - b} / {n - c}')


if __name__ == '__main__':
    main()
