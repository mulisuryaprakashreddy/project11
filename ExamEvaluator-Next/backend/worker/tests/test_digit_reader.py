"""Model and integration guards. No blind examples."""
import unittest
from unittest.mock import patch

import cv2 as cv
import numpy as np

import digit_reader as digits
import handwriting as hw


class DigitTests(unittest.TestCase):
    def test_model_integrity(self):
        vectors, labels = digits.model()
        self.assertEqual(len(vectors), len(labels))
        self.assertEqual(set(labels), set(range(10)))
        self.assertTrue(np.allclose(np.linalg.norm(vectors,axis=1), 1, atol=.001))

    def test_no_model_is_safe(self):
        with patch.object(digits, "model", return_value=None):
            self.assertIsNone(digits.prefix(np.ones((40,50),np.uint8), [0,0,30,40], 50))

    def test_separated_strokes_require_a_delimiter(self):
        mask = np.zeros((120,400),np.uint8)
        cv.rectangle(mask, (10,15), (24,80), 1, -1)
        cv.rectangle(mask, (41,12), (80,80), 1, 6)
        box = [10,10,25,82]
        self.assertIsNone(digits.prefix(mask,box,400))
        cv.circle(mask,(94,76),4,1,-1)
        with patch.object(digits, "classify", side_effect=[("1",9,.9),("0",8,.9)]):
            self.assertEqual(digits.prefix(mask,box,400)[:3],("10",".",8))

    def test_no_assignment_from_shape_alone(self):
        s = ("12",".",9,.94,180)
        self.assertIsNone(hw.verify_prefix(s,None,[],[],{"12"}))
        self.assertIsNone(hw.verify_prefix(s,None,[("12.6",.96)],[],{"12"}))
        self.assertIsNone(hw.verify_prefix(s,None,[("12.",.96)],[],{"13"}))
        for tag in ("12/d","A","IV"):
            original = dict(tag=tag,explicit=False,reason=[])
            self.assertIs(hw.verify_prefix(s,original,[("12.",.95)],[],{"12"}),original)

    def test_truncation_needs_two_lines_and_strip_prefix(self):
        reads = [("38. explanation",.95), ("38.",.88)]
        self.assertEqual(hw.truncated_number(reads,[("3",.9)],{"38"}),"38")
        self.assertIsNone(hw.truncated_number(reads,[("8",.99)],{"38"}))
        self.assertIsNone(hw.truncated_number([("38.5",.95)]*2,[("3",.99)],{"38"}))
        self.assertIsNone(hw.truncated_number(reads[:1],[("3",.99)],{"38"}))
        self.assertIsNone(hw.truncated_number(reads,[("3",.99)],{"3"}))

