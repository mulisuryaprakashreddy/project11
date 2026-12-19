"""A whole sheet photographed at an angle on a desk, with a shadow across it: is it straightened and cleaned?

There is no such photograph among the test pages, so this one is made up from a real page of
handwritten_sets/english_handwritten.pdf. Writes out/angle-test.jpg (before | after).
"""
from pathlib import Path

import cv2
import numpy as np

import digital_paper as dp

HERE = Path(__file__).resolve().parent
page = dp.load_pages(HERE.parent / 'handwritten_sets' / 'english_handwritten.pdf')[1][1]
page = page[40:-40, 60:-20]                      # only paper
h, w = page.shape[:2]
H, W = 2000, 1600
noise = np.random.default_rng(1).normal(0, 6, (H, W, 3))
desk = np.clip(np.array([60, 110, 160]) + noise, 0, 255).astype(np.uint8)
corners = np.float32([[230, 160], [1380, 250], [1450, 1820], [140, 1760]])
m = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), corners)
warped = cv2.warpPerspective(page, m, (W, H))
mask = cv2.warpPerspective(np.full((h, w), 255, np.uint8), m, (W, H)) > 0
photo = desk.copy()
photo[mask] = warped[mask]
photo = (photo * np.linspace(1.0, 0.6, W, dtype=np.float32)[None, :, None]).astype(np.uint8)
out, info = dp.convert(photo)
print(info, 'result', out.shape[1], 'x', out.shape[0])
(HERE / 'out').mkdir(exist_ok=True)
dp.save(HERE / 'out' / 'angle-test.jpg', dp.side_by_side(photo, out, 1000))
