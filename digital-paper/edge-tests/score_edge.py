"""Scores the edge sheets split by run_edge.sh against their truth.    python score_edge.py [name...]

For a sheet whose truth is exact, every written thing (a line, a table, a drawing) is looked up in the answer
pictures: the answer whose box on that page holds its middle is the one it was filed under. Where two boxes
hold it, the smaller one counts (a tall answer's box can reach over a short one beside it).
A turned or photographed sheet is only listed: its answers have to be checked on the split pictures.

Since 11 December 2026 a line the student struck out is expected in the picture "crossed-out", not under its
question (OLD_TRUTH=1 scores it the old way, under its question). RESULT=result-before scores the kept results
of the run of 10 December, from before the five fixes.
"""
import json
import os
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent / 'out'
RESULT = os.environ.get('RESULT') or 'result'
OLD_TRUTH = bool(os.environ.get('OLD_TRUTH'))


def result_of(folder):
    text = (folder / RESULT / 'out.txt').read_text(encoding='utf8')
    return json.loads(text[text.index('{'):])


def filed_under(blocks, page, box):
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    best = None
    for b in blocks:
        for piece in b['boxes']:
            x0, y0, x1, y1 = piece['box']
            if piece['page'] == page and x0 - 0.01 <= cx <= x1 + 0.01 and y0 - 0.004 <= cy <= y1 + 0.004:
                area = (x1 - x0) * (y1 - y0)
                if best is None or area < best[0]:
                    best = (area, b['key'])
    return best[1] if best else 'NOWHERE'


def main():
    names = sys.argv[1:] or sorted(p.name for p in OUT.iterdir() if (p / RESULT / 'out.txt').is_file())
    total = right = 0
    per = []
    for name in names:
        truth = json.loads((OUT / name / 'truth.json').read_text(encoding='utf8'))
        if not OLD_TRUTH:
            for l in truth['lines']:
                if 'struck' in l['what']:
                    l['key'] = 'crossed-out'
        try:
            r = result_of(OUT / name)
        except Exception as e:
            print(f'\n== {name}: NO RESULT ({e})')
            continue
        if 'error' in r:
            print(f'\n== {name}: WORKER ERROR {r["error"]}')
            continue
        keys = [b['key'] for b in r['blocks']]
        print(f'\n== {name}: {truth["about"]}')
        print(f'   splitter {r["splitter"]}, note {r.get("splitterNote")}, lines in doubt {r.get("linesInDoubt")}')
        print('   page model saw:', [[i['label'] for i in page] for page in (r.get('pageModelSaw') or [])])
        print('   answers cut:', keys)
        asked = truth['questions']
        written = {l['key'] for l in truth['lines'] if l['key']}
        print('   missing answers:', [q for q in asked if q in written and q not in keys] or 'none',
              '| answers for questions not written:', [k for k in keys if k not in written and k != 'unnumbered'] or 'none')
        notes = {b['key']: b['notes'] for b in r['blocks'] if b['notes']}
        if notes:
            print('   notes for the teacher:', notes)
        if not truth['exact']:
            print('   (turned or photographed: check split pictures by eye)')
            continue
        wrong = []
        for l in truth['lines']:
            got = filed_under(r['blocks'], l['page'], l['box'])
            if l['key'] is None:
                if got not in ('unnumbered', 'NOWHERE'):
                    wrong.append(f'{l["what"]} (not an answer) filed under {got}')
                continue
            total += 1
            if got == l['key']:
                right += 1
            else:
                wrong.append(f'{l["what"]} of {l["key"]} on page {l["page"]} at y {l["box"][1]:.3f} filed under {got}')
        n = sum(1 for l in truth['lines'] if l['key'])
        print(f'   written things under the right question: {n - sum(1 for w in wrong if "not an answer" not in w)} of {n}')
        per.append((name, n - sum(1 for w in wrong if "not an answer" not in w), n, sum(1 for w in wrong if "not an answer" in w)))
        for w in wrong:
            print('     WRONG:', w)
    print()
    for name, ok, n, extra in per:
        print(f'   {name:28s} {ok:3d} of {n:3d}' + (f'   (+{extra} headings or page numbers inside an answer)' if extra else ''))
    print(f'\nALL exact sheets: {right} of {total} written things under the right question')


if __name__ == '__main__':
    main()
