"""Layout regressions. No benchmark PDFs or stored page coordinates."""

import unittest
import cv2
import numpy as np
import handwriting as hw


class LabelFamilies(unittest.TestCase):
    def test_roman_requires_paper_support(self):
        for t in ["ix)", "(IX)", "Ⅸ.", "1X. text"]:
            self.assertEqual(hw.label(t, {"IX", "X"}), ("IX", "printed"))
        self.assertIsNone(hw.label("IX.", {"7", "8"}))
        self.assertIsNone(hw.label("I think", {"I", "II"}))

    def test_alphabetic_anchors(self):
        self.assertEqual(hw.label("b) response", {"A", "B"})[0], "B")
        self.assertEqual(hw.label("(F)", {"D", "E", "F"})[0], "F")
        for t in ["B = 8", "Book", "a variable", "B", "K."]:
            self.assertIsNone(hw.label(t, {"A", "B"}))
        self.assertIsNone(hw.label("1.", {"A", "B", "I"}))

    def test_mixed_id_preserves_digits(self):
        self.assertEqual(hw.label("1. statement", {"1", "I"})[0], "1")
        self.assertEqual(hw.label("1(a)", {"1/a", "1/b"})[0], "1/a")
        self.assertIsNone(hw.label("IV.", {"1/a", "1/b"}))

    def test_rules_separate_without_changing_photo(self):
        im = np.full((900, 640, 3), 228, np.uint8)
        cv2.line(im, (85, 70), (85, 810), (192, 192, 192), 2)
        for y in range(80, 810, 54):
            cv2.line(im, (85, y), (458, y), (192, 192, 192), 1)
        for y in [265, 492]:
            cv2.putText(im, "B.", (45, y), cv2.FONT_HERSHEY_SIMPLEX, 1, (45, 32, 35), 2)
            cv2.putText(
                im, "example", (130, y), cv2.FONT_HERSHEY_SIMPLEX, 1, (45, 32, 35), 2
            )
        src = im.copy()
        mask = hw.make_mask(im, 25)
        self.assertGreater(mask[225:275].sum(), 100)
        self.assertFalse(mask[320:425].any())
        self.assertTrue(np.array_equal(im, src))

    def test_photo_frame_is_not_a_baseline(self):
        from unittest.mock import patch

        im = np.full((900, 650, 3), 230, np.uint8)
        # The filter may suppress a hollow outer surround, but must keep
        # separate dark writing in the centre.
        m = np.zeros(im.shape[:2], np.uint8)
        cv2.rectangle(m, (90, 106), (550, 780), 1, 6)
        cv2.rectangle(m, (165, 254), (317, 280), 1, -1)
        with patch.object(hw, "ink_mask", return_value=m.copy()):
            out = hw.make_mask(im, 30)
        self.assertFalse(out[635:700].any())
        self.assertTrue(out[261:270, 170:290].all())
        cv2.line(m, (90, 555), (550, 555), 1, 4)
        with patch.object(hw, "ink_mask", return_value=m.copy()):
            out = hw.make_mask(im, 30)
        self.assertTrue(out[555].any())

    def test_joined_label_needs_agreement(self):
        from unittest.mock import patch

        def run(reads):
            p = {"w": 860, "h": 980, "lines": [], "notes": []}
            m = np.zeros((980, 860), np.uint8)
            for n, y in enumerate([164, 350, 560], 1):
                p["lines"].append(
                    dict(
                        box=[70, y, 155, y + 34],
                        reads=reads if n == 2 else [(str(n) + ")", 0.98)] * 2,
                    )
                )
                if n != 2:
                    m[y : y + 34, 70:122] = 1
            with patch.object(hw, "read_strip", return_value=[]):
                items = hw.locate(
                    p, None, m, {"1", "2", "3"}, 0, 860, 0, 980, 36, False
                )
            return [i["tag"] for i in items]

        self.assertEqual(run([("2) x", 0.95)] * 2), ["1", "2", "3"])
        self.assertEqual(run([("2) x", 0.95), ("3)", 0.92)]), ["1", "3"])
        self.assertEqual(run([("2.5", 0.95)] * 2), ["1", "3"])

    def test_broken_frame_requires_multiple_sides(self):
        from unittest.mock import patch

        im = np.full((800, 610, 3), 220, np.uint8)
        m = np.zeros(im.shape[:2], np.uint8)
        cv2.line(m, (55, 105), (65, 650), 1, 14)
        with patch.object(hw, "ink_mask", return_value=m.copy()):
            self.assertTrue(hw.make_mask(im, 27).any())
        cv2.line(m, (558, 301), (553, 720), 1, 14)
        cv2.line(m, (58, 50), (381, 60), 1, 14)
        cv2.rectangle(m, (265, 410), (335, 466), 1, -1)
        with patch.object(hw, "ink_mask", return_value=m.copy()):
            result = hw.make_mask(im, 27)
        self.assertFalse(result[160:330].any())
        self.assertTrue(result[430:445, 289:309].all())
