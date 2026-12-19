"""Decides the edge sheets again from what was read in their last run, without reading anything.

    python replay_rules.py [-v] [name...]

run_edge.sh leaves out/<name>/result/split-lines.json: every line of the sheet with what was read at its start.
This runs the rule book (question_rules.py of the app) on those lines again and scores it line by line against
truth.json, in seconds. For trying a change to a rule before the sheets are run through the reader again.
-v prints every line with what was read and what was decided.
"""
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / 'answergrade-digital' / 'backend' / 'ai'))
import question_rules  # noqa: E402

OUT = HERE / 'out'


def main():
    args = [a for a in sys.argv[1:] if a != '-v']
    loud = '-v' in sys.argv
    names = args or sorted(p.name for p in OUT.iterdir() if (p / 'result' / 'split-lines.json').is_file())
    total = right = 0
    for name in names:
        folder = OUT / name
        truth = json.loads((folder / 'truth.json').read_text(encoding='utf8'))
        rows = json.loads((folder / 'result' / 'split-lines.json').read_text(encoding='utf8'))
        text = (folder / 'result' / 'out.txt').read_text(encoding='utf8')
        sizes = json.loads(text[text.index('{'):])['pageInfo']
        decided = question_rules.decide(rows, question_rules.paper_of(truth['questions']))
        if loud:
            print(f'\n== {name}')
            for i, (r, d) in enumerate(zip(rows, decided)):
                print(f"{i:3d} p{r['page']}c{r.get('col') or 0} x{r['x']:6.3f} {'S' if r['shaped'] else ' '} a={r.get('anchor')!r}:{(r.get('conf') or 0):.2f}"
                      f" ink={r.get('ink')!r} ext={r.get('ext')!r} wide={r.get('wide_text')!r} {'CROSSED ' if r.get('crossed') else ''}{r.get('skip') or ''}"
                      f" -> {d['key']}{'*' if d['starts'] else ''} {d['note'] or ''}")
        if not truth['exact']:
            print(f"{name:28s} starts: {[d['key'] for d in decided if d['starts']]}")
            continue
        wrong, n = [], 0
        for l in truth['lines']:
            want = 'crossed-out' if 'struck' in l['what'] else l['key']
            w, h = sizes[l['page'] - 1]['width'], sizes[l['page'] - 1]['height']
            cx, cy = (l['box'][0] + l['box'][2]) / 2 * w, (l['box'][1] + l['box'][3]) / 2 * h
            hit = [d for r, d in zip(rows, decided) if r['page'] == l['page'] - 1 and r['box'][0] - 8 <= cx <= r['box'][2] + 8 and r['box'][1] - 4 <= cy <= r['box'][3] + 4]
            got = hit[0]['key'] if hit else 'NO LINE'
            if want is None:
                if got not in (None, 'NO LINE'):
                    wrong.append(f'{l["what"]} (no answer) under {got}')
                continue
            if l['what'] in ('table', 'drawing'):
                continue                                    # ink of several lines: scored on the pictures by score_edge.py
            n += 1
            if got != want:
                wrong.append(f'{l["what"]} of {want} at y {l["box"][1]:.3f} under {got}')
        bad = sum(1 for x in wrong if '(no answer)' not in x)
        total, right = total + n, right + n - bad
        print(f'{name:28s} {n - bad:3d} of {n:3d}' + ''.join(f'\n      WRONG: {x}' for x in wrong))
    print(f'\nALL exact sheets, by line: {right} of {total}')


if __name__ == '__main__':
    main()
