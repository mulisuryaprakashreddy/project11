"""All the answer pictures of a split sheet on one page, to check by eye.

    python show_answers.py [out/split/<sheet> ...]      default: every sheet in out/split
Writes all-answers.jpg into each sheet's folder.
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

import digital_paper as dp

HERE = Path(__file__).resolve().parent


def montage(folder, columns=3, width=640):
    blocks = json.loads((folder / 'blocks.json').read_text(encoding='utf8'))['blocks']
    tiles = []
    for b in blocks:
        im = cv2.imdecode(np.fromfile(str(folder / b['file']), np.uint8), cv2.IMREAD_COLOR)
        scale = min(1.0, (width - 80) / im.shape[1])
        im = cv2.resize(im, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        tile = np.full((max(34, im.shape[0]) + 8, width, 3), 255, np.uint8)
        tile[4:4 + im.shape[0], 76:76 + im.shape[1]] = im
        mark = '*' if b['notes'] else ''
        cv2.putText(tile, f"Q{b['question']}{mark}", (2, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 255), 2)
        cv2.line(tile, (0, tile.shape[0] - 1), (width - 1, tile.shape[0] - 1), (0, 0, 255), 1)
        tiles.append(tile)
    share = sum(t.shape[0] for t in tiles) / columns
    cols, col, used = [], [], 0
    for t in tiles:
        if used >= share and len(cols) < columns - 1:
            cols.append(col)
            col, used = [], 0
        col.append(t)
        used += t.shape[0]
    cols.append(col)
    tall = max(sum(t.shape[0] for t in c) for c in cols)
    strips = [cv2.copyMakeBorder(np.vstack(c), 0, tall - sum(t.shape[0] for t in c), 0, 6, cv2.BORDER_CONSTANT,
                                 value=(255, 255, 255)) for c in cols if c]
    dp.save(folder / 'all-answers.jpg', np.hstack(strips))


if __name__ == '__main__':
    folders = [Path(a) for a in sys.argv[1:]] or [f for f in sorted((HERE / 'out' / 'split').iterdir()) if (f / 'blocks.json').is_file()]
    for f in folders:
        montage(f)
        print(f / 'all-answers.jpg')
