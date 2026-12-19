"""Finding the drawings on a student's sheet: one box per drawing, and no oversized scans."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

import ingest
import layout
import sheet


class MergeDrawings(unittest.TestCase):
    def test_the_same_box_twice_is_one_drawing(self):
        box = [404.0, 1174.0, 1007.0, 1426.0]
        self.assertEqual(sheet.merge_drawings([box, list(box)]), [box])

    def test_a_box_inside_another_is_dropped(self):
        self.assertEqual(sheet.merge_drawings([[100, 100, 500, 400], [150, 150, 300, 250]]), [[100, 100, 500, 400]])
        self.assertEqual(sheet.merge_drawings([[150, 150, 300, 250], [100, 100, 500, 400]]), [[100, 100, 500, 400]])

    def test_boxes_that_mostly_cover_each_other_become_the_box_around_both(self):
        self.assertEqual(sheet.merge_drawings([[100, 100, 500, 400], [120, 110, 520, 420]]), [[100, 100, 520, 420]])

    def test_a_merged_box_takes_in_a_third_one(self):
        # the third box is not covered enough by either of the first two, but lies inside the box around both
        boxes = [[0, 0, 100, 100], [30, 0, 130, 100], [80, 10, 130, 90]]
        self.assertEqual(sheet.merge_drawings(boxes), [[0, 0, 130, 100]])

    def test_separate_drawings_stay_separate(self):
        boxes = [[100, 100, 300, 300], [320, 100, 520, 300], [100, 280, 300, 480]]   # side by side; a small overlap below
        self.assertEqual(sheet.merge_drawings(boxes), boxes)
        self.assertEqual(sheet.merge_drawings([]), [])


class FindDrawings(unittest.TestCase):
    image = np.full((1000, 800, 3), 255, np.uint8)

    def test_a_drawing_the_layout_model_reports_twice_is_returned_once(self):
        regions = [
            {'kind': 'figure', 'label': 'image', 'box': [190.0, 690.0, 474.0, 838.0], 'score': 0.9},
            {'kind': 'figure', 'label': 'chart', 'box': [190.0, 690.0, 474.0, 838.0], 'score': 0.6},
            {'kind': 'table', 'label': 'table', 'box': [195.0, 700.0, 470.0, 830.0], 'score': 0.5},
            {'kind': 'text', 'label': 'text', 'box': [190.0, 690.0, 474.0, 838.0], 'score': 0.9},
            {'kind': 'figure', 'label': 'image', 'box': [100.0, 100.0, 300.0, 250.0], 'score': 0.9},
        ]
        with mock.patch.object(layout, 'regions', return_value=regions):
            boxes, finder, _ = sheet.find_drawings(self.image, [], 'layout')
        self.assertEqual(finder, 'layout')
        self.assertEqual(boxes, [[190.0, 690.0, 474.0, 838.0], [100.0, 100.0, 300.0, 250.0]])

    def test_the_image_finder_is_merged_too(self):
        found = [{'bbox': [10, 10, 200, 200], 'name': 'scan'}, {'bbox': [20, 20, 190, 190], 'name': 'scan'}]
        with mock.patch.object(sheet, 'figure_boxes', return_value=found):
            boxes, finder, _ = sheet.find_drawings(self.image, [], 'image')
        self.assertEqual((boxes, finder), ([[10, 10, 200, 200]], 'image'))


class LoadPages(unittest.TestCase):
    def scan(self, folder, pages=1):
        import pymupdf
        doc = pymupdf.open()
        for _ in range(pages):
            page = doc.new_page()
            page.insert_image(page.rect, pixmap=pymupdf.Pixmap(pymupdf.csRGB, (0, 0, 40, 30), False))
        path = str(Path(folder) / 'scan.pdf')
        doc.save(path)
        doc.close()
        return path

    def test_a_normal_scan_is_loaded(self):
        with tempfile.TemporaryDirectory() as folder:
            images = sheet.load_pages([self.scan(folder, 2)], folder)
            self.assertEqual(len(images), 2)
            self.assertTrue((Path(folder) / 'page-2.png').exists())

    def test_a_scan_with_an_oversized_picture_is_refused_before_it_is_drawn(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(ingest, 'MAX_PIXELS', 1000):
            with mock.patch('pymupdf.Page.get_pixmap', side_effect=AssertionError('the page was drawn')):
                with self.assertRaisesRegex(ValueError, 'too large'):
                    sheet.load_pages([self.scan(folder)], folder)

    def test_too_many_pages_are_refused_before_any_is_drawn(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(sheet, 'MAX_PAGES', 3):
            path = self.scan(folder, 4)
            with mock.patch('pymupdf.Page.get_pixmap', side_effect=AssertionError('a page was drawn')):
                with self.assertRaisesRegex(ValueError, 'at most 3 pages'):
                    sheet.load_pages([path], folder)


if __name__ == '__main__':
    unittest.main()
