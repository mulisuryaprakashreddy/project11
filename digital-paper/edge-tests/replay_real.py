"""The real sheets decided again from what was read in their last run (real/<name>/split-lines.json), against the
checked splits (real-reference/<name>.txt): lines per answer.    python replay_real.py"""
import collections
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / 'answergrade-digital' / 'backend' / 'ai'))
import question_rules  # noqa: E402

for folder in sorted((HERE / 'real').iterdir()):
    dump = folder / 'split-lines.json'
    if not dump.is_file():
        continue
    rows = json.loads(dump.read_text(encoding='utf8'))
    qs = [str(n) for n in range(1, 24)] + ['24a', '25'] if folder.name.startswith('upload') else [str(n) for n in range(1, 26)]
    decided = question_rules.decide(rows, question_rules.paper_of(qs))
    got = collections.Counter('unnumbered' if d['key'] is None else d['key'] for d in decided)
    t = (HERE / 'real-reference' / f'{folder.name}.txt').read_text(encoding='utf8')
    want = {b['key']: b['lines'] for b in json.loads(t[t.index('{'):])['blocks']}
    diff = {k: (got.get(k, 0), want.get(k, 0)) for k in sorted(set(got) | set(want), key=str) if got.get(k, 0) != want.get(k, 0)}
    print(f"{folder.name:8s} answers {len([k for k in got if k not in ('unnumbered', 'crossed-out')])}  differ (now, then): {diff or 'none'}")
    print('         notes:', {d['key']: d['note'] for d in decided if d['note']})
