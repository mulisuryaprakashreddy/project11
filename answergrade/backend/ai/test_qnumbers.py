import unittest

import numpy as np

import qnumbers as qn


class ParseTest(unittest.TestCase):
    def test_numbers_as_the_reader_gives_them(self):
        # readings of first words from the Hindi and Telugu pilot sheets (11 November 2026)
        cases = {('6.', True): '6', ('8', True): '8', ('10.', True): '10', ('7.(A)', False): '7', ('13.3224', False): '13',
                 ('15. 24.21', False): '15', ('16.걱혼이', False): '16', (r'21. \(242\div', False): '21', ('17. We are', False): '17',
                 ('q.', True): '9', (r'\(q\)', True): '9', ('11.', True): '11', ('20', True): '20'}
        for (text, narrow), want in cases.items():
            self.assertEqual(qn.parse(text, narrow), want, text)

    def test_words_that_are_not_numbers(self):
        for text, narrow in (('2013', False), ('212', False), ('24시간', False), (r'\(\frac{1}{3}\)', False), ('4/22', False),
                             (r'(B) \(\frac{1}{2', False), ('Goodbye', False), ('விஜய', False), ('', True), ('ω', True), ('e', True)):
            self.assertIsNone(qn.parse(text, narrow), text)

    def test_the_number_goes_in_front_of_the_reading(self):
        self.assertEqual(qn.with_number('걱혼이 garbled', '16'), '16. 걱혼이 garbled')
        self.assertEqual(qn.with_number('1(B) सामाजिक', '1'), '1. (B) सामाजिक')
        self.assertEqual(qn.with_number('', '9'), '9.')


class FirstWordTest(unittest.TestCase):
    def test_the_first_word_ends_at_a_wide_gap(self):
        strip = np.full((40, 400), 255, np.uint8)
        strip[8:32, 10:40] = 0      # "16."
        strip[8:32, 70:380] = 0     # the words after a gap
        crop, narrow = qn.first_word(strip)
        self.assertTrue(narrow)
        self.assertLess(crop.shape[1], 50)

    def test_a_blank_strip_has_no_word(self):
        self.assertIsNone(qn.first_word(np.full((40, 200), 255, np.uint8)))


class TiltTest(unittest.TestCase):
    """How far a scanned page is turned, from the boxes of its lines."""
    @staticmethod
    def box(x, y, length, height, degrees):
        import math
        a = math.radians(degrees)
        dx, dy = math.cos(a) * length, math.sin(a) * length
        hx, hy = -math.sin(a) * height, math.cos(a) * height
        # the corners in an order the detector may give them: not always starting top-left
        return {'points': [[x + dx, y + dy], [x, y], [x + hx, y + hy], [x + dx + hx, y + dy + hy]], 'box': [x, y, x + dx, y + dy + hy]}

    def test_the_turn_of_a_page_is_the_median_of_its_long_lines(self):
        import linedet
        lines = [self.box(50, 100 + 40 * i, 600, 30, 0.7) for i in range(6)] + [self.box(50, 600, 600, 30, 8.0)]
        self.assertAlmostEqual(linedet.tilt(lines), 0.7, places=3)

    def test_short_pieces_and_too_few_lines_say_nothing(self):
        import linedet
        self.assertEqual(linedet.tilt([self.box(800, 100 + 40 * i, 25, 30, 3.0) for i in range(6)]), 0.0)
        self.assertEqual(linedet.tilt([self.box(50, 100, 600, 30, 1.0)]), 0.0)


if __name__ == '__main__':
    unittest.main()
