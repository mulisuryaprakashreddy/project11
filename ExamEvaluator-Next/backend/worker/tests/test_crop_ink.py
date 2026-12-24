import unittest
import cv2 as cv
import numpy as np

import crop_ink
import handwriting


class ScreenshotBounds(unittest.TestCase):
    def test_faint_answer_and_distant_clutter(self):
        page = np.full((450, 600, 3), 240, np.uint8)
        original = np.zeros(page.shape[:2], np.uint8)
        original[70:100, 30:55] = 1
        page[original > 0] = 30
        cv.line(page, (0, 94), (599, 94), (202,)*3, 2)
        cv.putText(page, 'volume', (135, 90), 0, .85, (185,)*3, 2)
        cv.putText(page, 'noise', (280, 400), 0, 1., (60,)*3, 2)
        snapshot = original.copy()
        expanded = crop_ink.recover(page, original, 30)
        np.testing.assert_array_equal(original, snapshot)
        self.assertTrue(np.all(expanded >= original))
        self.assertTrue(expanded[60:100, 190:240].any())
        self.assertFalse(expanded[300:].any())
        self.assertFalse(expanded[:, 400:].any())

    def test_no_new_anchors_or_borders_on_empty_mask(self):
        page = np.full((1800, 1100, 3), 220, np.uint8)
        cv.putText(page, 'desk', (200, 230), 0, 2., (60,)*3, 4)
        mask = np.zeros(page.shape[:2], np.uint8)
        self.assertFalse(crop_ink.recover(page, mask, 48).any())

    def test_curved_boundary_still_excludes_next_answer(self):
        mask = np.zeros((300, 500), np.uint8)
        mask[90:118, 40:75] = 1
        mask[102:130, 390:440] = 1
        box = handwriting.strip_bounds(mask, 0, 0, 500, 160, None,
                                       [[0, 155], [500, 76]], 8)
        self.assertLess(box[2], 100)
