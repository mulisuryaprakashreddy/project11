"""Tries the whole reading path on one file, outside the app: digital paper -> split by question -> each answer
cut into lines and formulas -> each piece to its reader. Prints what was read under every question.

    python try_extract.py <sheet.pdf|png|jpg> <out folder> [--total N] [--truth sheet.json] [--again]

--truth: the .json of a made-up maths sheet (ai-training-assets/math-test/made). Every formula and line of words of
the truth is compared with the nearest reading under the same question: wrong LaTeX tokens for formulas, wrong
characters for words.
--again: read once more although the folder already holds a reading (the split is kept).
"""
import argparse
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parents[2] / 'ai-training-assets' / 'math-test' / 'scripts'))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('file')
    parser.add_argument('out')
    parser.add_argument('--total', type=int)
    parser.add_argument('--questions', help='the labels of the paper\'s questions in order: 1,2,3a,3b')
    parser.add_argument('--truth')
    parser.add_argument('--again', action='store_true')
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding='utf8')
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    say = lambda fraction, stage: print(f'  {round(100 * fraction):3}% {stage}', file=sys.stderr, flush=True)
    if not (out / 'split.json').exists():
        from splitter import split_files
        started = time.time()
        split = split_files([args.file], out, args.total, say, [q for q in (args.questions or '').split(',') if q.strip()] or None)
        (out / 'split.json').write_text(json.dumps(split), encoding='utf8')
        print(f'split: {len(split["blocks"])} answers in {time.time() - started:.0f} s')
    if args.again or not (out / 'extract.json').exists():
        from extract import extract
        reading = extract(out, say)
        (out / 'extract.json').write_text(json.dumps(reading, ensure_ascii=False, indent=1), encoding='utf8')
    reading = json.loads((out / 'extract.json').read_text(encoding='utf8'))
    print(f"read {reading['read']} in {reading['seconds']} s; formulas by {reading['formulaReader']}")
    for key, answer in reading['answers'].items():
        print(f'--- Q{key}')
        for line in answer['lines']:
            kind = 'FORMULA' if line.get('latex') else 'PICTURE' if line.get('cut') else 'words  '
            print(f"   {kind} {line.get('conf', '')!s:6} {line.get('latex') or line['text']}")
        for _ in answer['figures']:
            print('   DRAWING')
    if args.truth:
        from compare_models import distance, tokens
        truth = json.loads(Path(args.truth).read_text(encoding='utf8'))['questions']
        totals = {'formula': [0, 0, 0, 0], 'text': [0, 0, 0, 0]}        # wrong, of, right in everything, items
        for key, items in truth.items():
            lines = list(reading['answers'].get(key, {}).get('lines', []))
            for item in items:
                if item['type'] == 'formula':
                    want = tokens(item['want'])
                    score = lambda l: distance(want, tokens(l.get('latex') or l['text']))
                else:
                    want = list(item['want'].lower().replace(' ', ''))
                    score = lambda l: distance(want, list((l['text'] or '').lower().replace(' ', '')))
                best = min(lines, key=score, default=None)
                d = min(len(want), score(best)) if best is not None else len(want)
                if best is not None:
                    lines.remove(best)
                as_formula = bool(best and best.get('latex'))
                t = totals[item['type']]
                t[0] += d; t[1] += len(want); t[2] += d == 0; t[3] += 1
                flag = '' if d == 0 else f'   <- {d}/{len(want)} wrong' + ('' if as_formula == (item['type'] == 'formula') else ', sent to the other reader')
                print(f"Q{key} {item['type']:7} {item['want'][:60]:60} | {((best or {}).get('latex') or (best or {}).get('text') or '(nothing)')[:70]}{flag}")
        for kind, (wrong, of, right, n) in totals.items():
            if n:
                print(f'{kind}: {right}/{n} right in everything, {100 * wrong / max(1, of):.1f}% wrong')


if __name__ == '__main__':
    main()
