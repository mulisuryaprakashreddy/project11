"""Checks formula_reader.py against what the TexTeller package itself read from the same pictures
(ai-training-assets/math-test/results/cmp-texteller.json), and against the truth.

    python test_formula_reader.py [how many per set]
"""
import json
import sys
import time
from pathlib import Path

import cv2

HERE = Path(__file__).resolve().parent
MATH = HERE.parents[2] / 'ai-training-assets' / 'math-test'
sys.path.insert(0, str(MATH / 'scripts'))
from compare_models import distance, tokens  # noqa: E402

import formula_reader  # noqa: E402

n = int(sys.argv[1]) if len(sys.argv) > 1 else 20
theirs = json.loads((MATH / 'results' / 'cmp-texteller.json').read_text(encoding='utf8'))
for name in ('hme100k-test', 'crohme2019', 'crohme2014', 'mathwriting'):
    rows = theirs[name]['rows'][:n]
    started = time.time()
    mine = formula_reader.read([cv2.imread(str(MATH / 'sets' / name / r['file'])) for r in rows])
    same = wrong = total = exact = 0
    for r, (got, conf) in zip(rows, mine):
        same += tokens(got) == tokens(r['got'])
        w, g = tokens(r['want']), tokens(got)
        d = min(len(w), distance(w, g))
        wrong += d; total += len(w); exact += d == 0
    print(f'{name:13} same as the package {same}/{len(rows)}   all right {exact}/{len(rows)}   wrong symbols {100 * wrong / total:.1f}%   '
          f'{(time.time() - started) / len(rows):.2f} s each', flush=True)
