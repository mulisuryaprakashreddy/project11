"""python -m unittest test_splitter_page      (no models needed)

What splitter.py marks on a page before the rule book runs: the two columns (G1), page numbers (F2), headings
(F3) and crossed-out lines (F5)."""
import unittest

import cv2
import numpy as np

import splitter


def blank():
    return np.full((1000, 1000, 3), 255, np.uint8)


class Page(unittest.TestCase):
    def test_G1_a_band_without_ink_in_the_middle_is_the_gutter(self):
        paper = blank()
        for y in range(100, 900, 60):
            paper[y:y + 20, 60:440] = 0
            paper[y:y + 20, 540:940] = 0
        self.assertTrue(440 <= splitter.gutter_of(paper) <= 540)

    def test_G1_one_column_has_no_gutter(self):
        paper = blank()
        for y in range(100, 900, 60):
            paper[y:y + 20, 60:940] = 0
        self.assertIsNone(splitter.gutter_of(paper))
        paper = blank()
        for y in range(100, 900, 60):                       # short lines, nothing at the right
            paper[y:y + 20, 60:300] = 0
        self.assertIsNone(splitter.gutter_of(paper))

    def test_G6_an_open_booklet_is_two_pages(self):
        paper = np.full((1000, 1600, 3), 255, np.uint8)
        for y in range(100, 900, 60):
            paper[y:y + 20, 60:740] = 0
            paper[y:y + 20, 860:1540] = 0
        halves = splitter.spread_halves(paper)
        self.assertEqual(len(halves), 2)
        self.assertTrue(740 <= halves[0].shape[1] <= 860)
        self.assertEqual(len(splitter.spread_halves(blank())), 1)                       # an upright page
        across = paper.copy()
        across[400:420, 60:1540] = 0                                                    # writing across the middle: one page
        self.assertEqual(len(splitter.spread_halves(across)), 1)

    def test_the_room_above_a_line(self):
        rows = [{'box': [0, 100, 500, 140]}, {'box': [0, 145, 500, 185]}, {'box': [0, 260, 500, 300]}, {'box': [600, 100, 900, 140], 'col': 1}]
        splitter.mark_gaps(rows)
        self.assertEqual([r['gap'] for r in rows], [None, 0.12, 1.88, None])

    def test_F2_a_page_number_is_marked(self):
        rows = [{'box': [60, 100, 900, 140], 'margin': True}, {'box': [480, 950, 520, 975], 'margin': False},
                {'box': [60, 20, 100, 50], 'margin': True}]
        splitter.mark_page_numbers(rows, (1000, 1000))
        self.assertEqual([r.get('skip') for r in rows], [None, 'page number', None])

    def test_F2_a_page_number_that_reads_as_something_else_is_an_answer_line(self):
        for text, conf, kept in (('2', 0.9, True), ('- 2 -', 0.9, True), ('Page 3', 0.9, True), ('2/4', 0.8, True), ('P.T.O', 0.9, True),
                                 ('', 0.0, True), ('~', 0.1, True), ('=', 0.44, False), ('= 4', 0.9, False), ('Ans', 0.9, False)):
            rows = [{'page': 0, 'box': [480, 950, 520, 975], 'anchor': text, 'conf': conf, 'skip': 'page number'}]
            splitter.mark_headings(rows, [1000])
            self.assertEqual(rows[0]['skip'], 'page number' if kept else None, text)

    def test_F3_a_section_heading_is_marked(self):
        rows = [{'page': 0, 'box': [400, 100, 620, 140], 'anchor': 'SECTION', 'conf': 0.9},
                {'page': 0, 'box': [400, 150, 620, 190], 'anchor': 'SECTIC', 'conf': 0.9},      # the word cut short by the reader
                {'page': 0, 'box': [60, 200, 900, 240], 'anchor': 'Section', 'conf': 0.9},      # a full line of an answer
                {'page': 0, 'box': [60, 300, 300, 340], 'anchor': 'Part', 'conf': 0.9}]
        splitter.mark_headings(rows, [1000])
        self.assertEqual([r.get('skip') for r in rows], ['heading', 'heading', None, None])

    def test_F5_a_stroke_through_the_letters_is_crossed_out(self):
        paper = blank()
        cv2.putText(paper, 'heat and light energy', (60, 130), cv2.FONT_HERSHEY_SIMPLEX, 1.6, (0, 0, 0), 3)
        box = [50, 85, 640, 145]
        self.assertFalse(splitter.struck(paper, box, 60))
        under = paper.copy()
        cv2.line(under, (55, 143), (630, 143), (0, 0, 0), 3)                # an underline
        self.assertFalse(splitter.struck(under, box, 60))
        over = paper.copy()
        cv2.line(over, (55, 92), (630, 92), (0, 0, 0), 3)                   # a line along the top, as the headline of Hindi writing
        self.assertFalse(splitter.struck(over, box, 60))
        cv2.line(paper, (55, 114), (630, 117), (0, 0, 0), 4)
        self.assertTrue(splitter.struck(paper, box, 60))


if __name__ == '__main__':
    unittest.main()
