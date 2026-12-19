"""Shows how one answer picture is cut, step by step, without reading anything.

    python show_rows.py <answer picture> [out.jpg]

Prints the boxes the line detector found, the formula regions of the layout model, and the rows after the
joining rules; draws the rows on the picture (green: plain row, red: put together from pieces).
"""
import sys
from pathlib import Path

import cv2

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import formulas  # noqa: E402
import linedet  # noqa: E402
import sheet as sh  # noqa: E402
from extract import on_canvas  # noqa: E402

picture = cv2.imread(sys.argv[1])
image = on_canvas(picture)
found = [dict(f, text='') for f in linedet.find(image)]
print('found by the line detector:')
for f in found:
    print('   ', [round(v) for v in f['box']])
drawings, _, regions = sh.find_drawings(image, found, 'auto')
print('drawings:', [[round(v) for v in d] for d in drawings])
print('regions:')
for r in regions:
    print('   ', r)
fused = formulas.fuse(found, regions)
print('after fuse:', [[round(v) for v in r['box']] for r in fused])
rows = sh.merge_rows(fused)
print('after merge_rows:', [[round(v) for v in r['box']] for r in rows])
rows = sh.with_margin_numbers(formulas.group(rows, page_width=image.shape[1]))
print('rows:')
for r in rows:
    print('   ', [round(v) for v in r['box']], 'stacked' if r.get('stacked') else '', {k: v for k, v in r.items() if k not in ('box', 'points', 'text', 'stacked')})
    x0, y0, x1, y1 = [round(v) for v in r['box']]
    cv2.rectangle(image, (x0, y0), (x1, y1), (0, 0, 255) if r.get('stacked') else (0, 160, 0), 2)
out = sys.argv[2] if len(sys.argv) > 2 else str(Path(sys.argv[1]).with_suffix('.rows.jpg'))
cv2.imwrite(out, image)
print('drawn in', out)
