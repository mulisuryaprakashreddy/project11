"""Split the test sheets by question and count how many lines end up under the right question.

    python run_split_tests.py            uses what is already in out/split; splits what is not there yet
    python run_split_tests.py --again    splits everything again (several minutes a sheet on a CPU)

The right answers below were written down by looking at the pages: for each page, the question numbers from
top to bottom and how many lines of writing each has. For the two made-up maths sheets the right question of
every formula and line is in their own .json.
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = HERE / 'out' / 'split'

ONE_EACH = lambda numbers: [(n, 1) for n in numbers]
TRUTH = {
    'english_handwritten.pdf': [
        ONE_EACH([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 11, 13, 14, 15]),          # 12 is written before 11
        [(16, 3), (17, 3), (18, 2), (19, 1), (20, 2), (21, 2), (22, 4)],        # 22 has a list "1." "2."
        [(23, 5), (24, 2), (25, 4)],
    ],
    'hindi_handwritten.pdf': [
        ONE_EACH(range(1, 16)),
        [(16, 4), (17, 3), (18, 2), (19, 1), (20, 2), (21, 2)],
        [(22, 3), (23, 4), (24, 3), (25, 4)],
    ],
    'telugu handwritten.pdf': [
        ONE_EACH(range(1, 15)),
        [(15, 1), (16, 3), (17, 3), (18, 1), (19, 1), (20, 2), (21, 2), (22, 3), (23, 2)],
        [(23, 2), (24, 3), (25, 4)],                                            # 23 goes on from the page before
    ],
}
MADE = sorted((ROOT / 'ai-training-assets' / 'math-test' / 'made').glob('sheet-*.png'))


def result_for(path, again, **options):
    saved = OUT / Path(path).stem / 'blocks.json'
    if saved.is_file() and not again:
        return json.loads(saved.read_text(encoding='utf8'))
    import split_questions
    return split_questions.split_sheet(path, OUT, report=lambda *_: None, **options)


def score_handwritten(name, truth, result):
    lines_right = lines_all = answers_right = answers_all = 0
    problems = []
    for page, want in zip(result['pages'], truth):
        got = [r['question'] for r in page['rows']]
        flat = [q for q, n in want for _ in range(n)]
        lines_all += len(flat)
        answers_all += len(want)
        if len(got) == len(flat):                       # same lines: compare one by one
            lines_right += sum(g == w for g, w in zip(got, flat))
        else:                                           # the detector cut the lines differently: per question
            lines_right += sum(min(got.count(q), n) for q, n in want)
            problems.append(f"{page['name']}: {len(got)} lines found, {len(flat)} written")
        for q, n in want:
            if got.count(q) == n:
                answers_right += 1
            else:
                problems.append(f"{page['name']}: question {q} has {got.count(q)} lines, should have {n}")
    notes = [f"{page['name']} Q{r['question']}: {r['note']}" for page in result['pages'] for r in page['rows'] if r['note']]
    return {'sheet': name, 'answers_right': answers_right, 'answers': answers_all, 'lines_right': lines_right,
            'lines': lines_all, 'problems': problems, 'marked_for_a_look': notes,
            'picture_share_of_page': result['pixels']['share']}


def score_made(path, result):
    truth = json.loads(path.with_suffix('.json').read_text(encoding='utf8'))['questions']
    rows = result['pages'][0]['rows']
    right = total = 0
    problems = []
    for q, items in truth.items():
        for item in items:
            x0, y0, x1, y1 = item['box']
            total += 1
            def share(r):
                bx0, by0, bx1, by1 = r['box']
                return max(0, min(x1, bx1) - max(x0, bx0)) * max(0, min(y1, by1) - max(y0, by0))
            best = max(rows, key=share) if rows else None
            got = best['question'] if best is not None and share(best) > 0 else None
            if got is None:         # the detector found no line there: the answer picture its ink went to
                cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
                holds = [b for b in result['blocks'] for part in b['boxes']
                         if part['box'][0] <= cx <= part['box'][2] and part['box'][1] <= cy <= part['box'][3]]
                got = holds[0]['question'] if len(holds) == 1 else None
            if str(got) == q:
                right += 1
            else:
                problems.append(f"{item['type']} of question {q} is under {got}")
    notes = [f"Q{r['question']}: {r['note']}" for r in rows if r['note']]
    return {'sheet': path.name, 'items_right': right, 'items': total, 'problems': problems,
            'marked_for_a_look': notes, 'picture_share_of_page': result['pixels']['share']}


def main():
    again = '--again' in sys.argv
    scores = []
    for name, truth in TRUTH.items():
        scores.append(score_handwritten(name, truth, result_for(ROOT / 'handwritten_sets' / name, again, total=25)))
    for path in MADE:
        last = max(int(q) for q in json.loads(path.with_suffix('.json').read_text(encoding='utf8'))['questions'])
        scores.append(score_made(path, result_for(path, again, deskew=False, total=last)))
    for s in scores:
        print(json.dumps(s, ensure_ascii=False, indent=1))
    (OUT / 'scores.json').write_text(json.dumps(scores, indent=1, ensure_ascii=False), encoding='utf8')


if __name__ == '__main__':
    main()
