"""The rule book on the changed copies of the six real sheets (bench_hybrid.py: 90 cases, about 3,200 lines whose
right question is known), beside the best-path search.    python bench_rules.py [-v]

The changed copies change what was read and where a line starts (misread numbers, prefixes, parts, "contd.",
answers out of order, lists and equation labels, page breaks), not the handwriting.
"""
import collections
import importlib.util
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import bench_hybrid as bench  # noqa: E402

spec = importlib.util.spec_from_file_location('question_rules', HERE.parent.parent / 'answergrade-digital' / 'backend' / 'ai' / 'question_rules.py')
rules = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rules)


def main():
    loud = '-v' in sys.argv
    per = collections.defaultdict(lambda: [0, 0, 0])
    for case in bench.all_cases():
        mine = [d['key'] for d in rules.decide(case['lines'], case['paper'])]
        other = [r['q'] for r in bench.sequence.solve(case['lines'], case['paper'])]
        n = len(case['truth'])
        a = sum(1 for g, t in zip(mine, case['truth']) if g == t)
        b = sum(1 for g, t in zip(other, case['truth']) if g == t)
        for key in (case['change'], 'ALL'):
            per[key][0] += n; per[key][1] += a; per[key][2] += b
        if loud and a < n:
            print(f"{case['name']}: rule book {a} of {n}")
            for i, (g, t) in enumerate(zip(mine, case['truth'])):
                if g != t:
                    l = case['lines'][i]
                    print(f"     line {i} p{l['page']} x{l['x']:.2f} read {l.get('anchor')!r} ink {l.get('ink')!r} ext {l.get('ext')!r}: {g}, should be {t}")
    print(f"{'change':14s} {'lines':>6s} {'rule book':>10s} {'search':>8s}")
    for key, (n, a, b) in per.items():
        print(f'{key:14s} {n:6d} {100 * a / n:9.1f}% {100 * b / n:7.1f}%   wrong: {n - a} / {n - b}')


if __name__ == '__main__':
    main()
