"""Compares two versions of the cleaning (digital_paper.py) on the test pages: what does the new one keep that
the old one made white, and the other way round?

    python compare_cleaning.py <folder of the old digital_paper.py> <folder of the new one> [out folder]

For every page: the share of the page that is ink in each version, the ink only the new one has and the ink
only the old one has (shares of the old ink). A picture of every page that differs by more than 1% is written
to the out folder: black = in both, green = only in the new version, red = only in the old one.
"""
import importlib.util
import sys
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
MATHS = ROOT / 'ai-training-assets' / 'math-test'
INPUTS = sorted((ROOT / 'handwritten_sets').glob('*.pdf')) + sorted((MATHS / 'pages').glob('math-*.png')) \
    + sorted((MATHS / 'made').glob('sheet-*.png'))


def module(folder, name):
    spec = importlib.util.spec_from_file_location(name, str(Path(folder) / 'digital_paper.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main():
    old, new = module(sys.argv[1], 'dp_old'), module(sys.argv[2], 'dp_new')
    out = Path(sys.argv[3]) if len(sys.argv) > 3 else HERE / 'out' / 'compare-cleaning'
    out.mkdir(parents=True, exist_ok=True)
    print(f"{'page':34} {'ink old':>8} {'ink new':>8} {'only new':>9} {'only old':>9}")
    for path in INPUTS:
        for name, image in old.load_pages(path):
            a, _ = old.convert(image, deskew=False)
            b, _ = new.convert(image, deskew=False)
            if a.shape != b.shape:
                print(f'{name:34} the two versions made pages of different size')
                continue
            ia, ib = a.min(axis=2) < 200, b.min(axis=2) < 200
            # one pixel of slack: the same stroke drawn a little bolder is not new writing
            near_a = cv2.dilate(ia.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
            near_b = cv2.dilate(ib.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
            only_new, only_old = ib & ~near_a, ia & ~near_b
            total = max(1, int(ia.sum()))
            print(f'{name:34} {100 * ia.mean():7.2f}% {100 * ib.mean():7.2f}% {100 * only_new.sum() / total:8.2f}% {100 * only_old.sum() / total:8.2f}%', flush=True)
            if (only_new.sum() + only_old.sum()) > 0.01 * total:
                picture = np.full(a.shape, 255, np.uint8)
                picture[ia & ib] = (0, 0, 0)
                picture[cv2.dilate(only_new.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0] = (0, 160, 0)
                picture[cv2.dilate(only_old.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0] = (0, 0, 255)
                cv2.imwrite(str(out / f'{name}.jpg'), picture, [cv2.IMWRITE_JPEG_QUALITY, 80])


if __name__ == '__main__':
    main()
