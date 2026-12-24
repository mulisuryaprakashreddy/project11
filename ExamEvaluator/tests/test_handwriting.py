"""Geometry and OCR evidence tests with generated pixels and mocked readers."""

import copy
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

import engine
import handwriting as hw
import server


class LabelTests(unittest.TestCase):
    def test_choice_or_subpart(self):
        self.assertEqual(hw.label("7. (b) text", {"7"})[0], "7")
        self.assertEqual(hw.label("7. (b) text", {"7/a", "7/b"})[0], "7/b")
        self.assertIsNone(hw.label("7. (b) text", {"7/a"}))

    def test_units_fractions_calculations(self):
        for t in ["5 + 3", "5/9", "5 = 6", "5 kg", "5 cm"]:
            self.assertIsNone(hw.label(t, {"5"}), t)
        self.assertIsNone(hw.evidence([("5.23", 0.99)] * 2, [], {"5"}))

    def test_disagreement_is_not_assigned(self):
        v = hw.evidence([("Q5", 0.95), ("Q6", 0.96)], [], {"5", "6"})
        self.assertIn("Readers disagree", v["reason"])
        g = hw.crop_record(dict(page=1, w=500, h=600), [30, 30, 400, 300], v)
        engine.match([g], [dict(id=k, key="MAIN/" + k) for k in "56"])
        self.assertIsNone(g["row"])

    def test_out_of_order_skips_and_unknown_number(self):
        p = dict(page=1, w=720, h=970, lines=[], notes=[])
        ink = np.zeros((970, 720), np.uint8)
        for i, k in enumerate(["8", "12", "6"]):
            y = 140 + i * 270
            p["lines"].append(
                dict(box=[45, y, 120, y + 35], reads=[("Q" + k + ".", 0.97)] * 2)
            )
            ink[y : y + 35, 45:100] = 1
            ink[y + 50 : y + 87, 145:570] = 1
        keys = ["MAIN/" + k for k in "678"]
        with (
            patch.object(hw, "make_mask", return_value=ink),
            patch.object(hw, "read_strip", return_value=[]),
        ):
            out, _ = hw.segment_page(p, None, "", keys, set(), "auto")
        engine.match(out, [dict(id=k[-1], key=k) for k in keys])
        self.assertEqual([g["row"] for g in out], ["8", None, "6"])
        self.assertTrue(out[0]["rect"][3] * 970 >= 227)

    def test_unlabelled_page_retained(self):
        p = dict(page=1, w=640, h=850, lines=[], notes=[])
        with patch.object(hw, "make_mask", return_value=np.zeros((850, 640), np.uint8)):
            out, _ = hw.segment_page(p, None, "", ["MAIN/1"], set(), "auto")
        self.assertEqual(out[0]["rect"], [0, 0, 1, 1])
        self.assertIsNone(out[0]["row"])


class GeometryTests(unittest.TestCase):
    def test_crowded_boundary(self):
        ink = np.ones((400, 500), np.uint8)
        end, start, path, review = hw.separator(
            ink, 0, 500, [55, 220, 100, 250], 100, 40
        )
        self.assertTrue(review)
        self.assertIsNone(path)
        self.assertLess(start, end)

    def test_interleaved_fraction(self):
        ink = np.zeros((350, 600), np.uint8)
        ink[105:150, 180:240] = 1
        ink[135:185, 410:510] = 1
        ink[160:193, 40:60] = 1
        end, start, path, unsafe = hw.separator(ink, 0, 600, [40, 160, 60, 193], 75, 40)
        self.assertFalse(unsafe)
        self.assertIsNotNone(path)
        yy = hw.envelope(path, 0, 600)
        self.assertFalse(ink[yy, np.arange(600)].any())
        self.assertGreater(yy[215], 149)
        self.assertLess(yy[445], 135)
        self.assertLess(start, end)

    def test_ruled_sheet_preserves_diagram(self):
        im = np.full((860, 640, 3), 235, np.uint8)
        im[40::36, :] = 195
        im[:, 95:97] = 193
        im[140:340, 130:135] = 35
        im[140:145, 130:460] = 35
        im[335:340, 130:460] = 35
        self.assertGreater(hw.ink_mask(im)[140:340, 130:135].mean(), 0.9)

    def test_expanded_slant(self):
        im = np.full((500, 620, 3), 255, np.uint8)
        im[:10, :10] = 0
        im[-10:, -10:] = 0
        for d in [-0.13, 0.12]:
            result = hw.shift(im, d)
            self.assertGreater(result.shape[0], 500)
            self.assertGreater((result[:, :, 0] < 100).sum(), 180)

    def test_mask_is_local_to_crop(self):
        im = Image.new("RGB", (400, 500), "black")
        patch = server.crop_pixels(
            im, (100, 100, 300, 250), {"top": [[0, 0.30], [1, 0.30]]}
        )
        self.assertEqual(patch.getpixel((30, 10)), (255, 255, 255))
        self.assertEqual(patch.getpixel((30, 100)), (0, 0, 0))
        self.assertEqual(im.getpixel((130, 110)), (0, 0, 0))

    def test_edit_keeps_edges_until_moved(self):
        g = hw.crop_record(
            dict(page=1, w=640, h=800),
            [30, 200, 580, 500],
            upper=[[0, 201], [640, 250]],
        )
        old = dict(regions=[g], rows=[], revision=0, pages={"s": [{}]})
        change = copy.deepcopy(old)
        change["regions"][0]["checked"] = True
        saved = server.edits(change, old)
        self.assertEqual(saved["regions"][0]["edges"], g["edges"])
        change["regions"][0]["rect"] = list(g["rect"])
        change["regions"][0]["rect"][0] = 0.02
        self.assertNotIn("edges", server.edits(change, saved)["regions"][0])
