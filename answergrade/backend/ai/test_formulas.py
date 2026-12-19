"""Formulas on a sheet: which pieces belong to one formula, which readings are formulas, and the LaTeX that is kept."""
import unittest

import numpy as np

import formulas
import sheet


def row(x0, y0, x1, y1):
    points = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
    return {'box': [float(x0), float(y0), float(x1), float(y1)], 'ocrText': '', 'score': 0.9, 'points': points, 'first': points}


def page(width=1200, height=1700):
    return np.full((height, width, 3), 255, np.uint8)


class Fuse(unittest.TestCase):
    """Pieces inside one formula the layout model is sure of."""

    def test_the_halves_of_a_fraction_become_one_piece(self):
        pieces = [row(300, 400, 500, 440), row(300, 470, 500, 510), row(100, 700, 900, 760)]
        region = {'kind': 'formula', 'box': [290, 390, 510, 520], 'score': 0.8}
        out = formulas.fuse(pieces, [region])
        self.assertEqual(len(out), 2)
        fused = next(f for f in out if f.get('stacked'))
        self.assertEqual(fused['box'], [300.0, 400.0, 500.0, 510.0])
        self.assertEqual(len(fused['points']), 8)

    def test_an_unsure_region_joins_nothing(self):
        pieces = [row(300, 400, 500, 440), row(300, 470, 500, 510)]
        region = {'kind': 'formula', 'box': [290, 390, 510, 520], 'score': 0.45}
        self.assertEqual(formulas.fuse(pieces, [region]), pieces)

    def test_two_equations_a_line_apart_stay_two_even_inside_one_sure_region(self):
        pieces = [row(260, 130, 400, 165), row(275, 225, 575, 320)]
        region = {'kind': 'formula', 'box': [250, 120, 585, 330], 'score': 0.8}
        self.assertEqual(len(formulas.fuse(pieces, [region])), 2)

    def test_a_region_round_several_lines_joins_nothing(self):
        pieces = [row(200, 400, 900, 460), row(200, 500, 900, 560), row(200, 600, 900, 660), row(200, 700, 900, 760)]
        region = {'kind': 'formula', 'box': [190, 390, 910, 770], 'score': 0.9}
        self.assertEqual(len(formulas.fuse(pieces, [region])), 4)

    def test_the_number_in_the_margin_stays_a_piece_of_its_own(self):
        # "1." beside the numerator: the detector's boxes, before they are put into rows
        number, top, bottom = row(70, 110, 100, 160), row(290, 110, 440, 175), row(280, 180, 450, 240)
        region = {'kind': 'formula', 'box': [275, 105, 455, 245], 'score': 0.81}
        out = formulas.fuse([dict(number, text=''), dict(top, text=''), dict(bottom, text='')], [region])
        self.assertEqual(sorted(len(f['points']) for f in out), [4, 8])
        rows = sheet.merge_rows(out)
        self.assertTrue(any(r.get('stacked') for r in rows))


class Group(unittest.TestCase):
    """A small piece beside a larger one."""

    def test_a_limit_written_under_a_sign_belongs_to_it(self):
        # "lim" with a long expression, and "x -> 0" small beneath its left end
        rows = formulas.group([row(280, 1560, 640, 1660), row(285, 1640, 400, 1680)])
        self.assertEqual(len(rows), 1)
        self.assertTrue(rows[0]['stacked'])
        self.assertEqual(rows[0]['box'], [280.0, 1560.0, 640.0, 1680.0])

    def test_two_lines_of_an_answer_stay_two_lines(self):
        # full lines, one under the other, their boxes overlapping a little as the detector draws them
        rows = formulas.group([row(120, 200, 1050, 262), row(125, 250, 1010, 312)])
        self.assertEqual(len(rows), 2)
        self.assertFalse(any(r.get('stacked') for r in rows))

    def test_two_short_lines_that_only_overlap_in_height_stay_two(self):
        # the steps of a working, written close under one another: "u1 = (x1, y1)", "u2 = (x2, y2)"
        rows = formulas.group([row(290, 110, 540, 180), row(285, 160, 530, 235), row(290, 215, 640, 290)])
        self.assertEqual(len(rows), 3)

    def test_a_short_line_under_a_long_one_is_not_a_limit(self):
        rows = formulas.group([row(260, 130, 800, 200), row(275, 190, 420, 255)])
        self.assertEqual(len(rows), 2)

    def test_lines_inside_a_box_round_half_the_page_are_not_its_indices(self):
        # a watermark found as one huge "line", and three lines of the answer written across it
        lines = [row(200, 300 + 80 * i, 620, 360 + 80 * i) for i in range(3)]
        rows = formulas.group(lines + [row(650, 440, 1000, 790), row(700, 500, 800, 540)])
        self.assertEqual(len(rows), 5)

    def test_a_short_piece_under_a_line_across_the_page_is_not_its_index(self):
        pieces = [row(105, 1280, 1092, 1360), row(125, 1345, 230, 1385)]
        self.assertEqual(len(formulas.group(pieces, page_width=1200)), 2)
        self.assertEqual(len(formulas.group([row(280, 1560, 640, 1660), row(285, 1640, 400, 1680)], page_width=1200)), 1)


class Mathy(unittest.TestCase):
    def test_formulas(self):
        for text in ('x^2 + 3x = 10', 'F = ma', 'a = -5', '2H2 + O2 -> 2H2O', '25 x 60 = 1500 dm2', 'I = V / R = 12 / 6',
                     '= 108 + 3 + 1', r'\frac{1}{2}mv^2', 'v = u + at'):
            self.assertTrue(formulas.mathy(text), text)

    def test_sentences(self):
        for text in ('it has 3 sides.', 'Society is a web of relations', 'Then the mapping T: U -> V is said to be a linear',
                     'T is linear.', 'Socialisation - a process', 'Force is equal to mass times acceleration', '', '5'):
            self.assertFalse(formulas.mathy(text), text)


class Latex(unittest.TestCase):
    def test_the_wrapper_is_taken_off(self):
        self.assertEqual(formulas.tidy_latex(r'\[\frac{1}{2}\]'), r'\frac{1}{2}')
        self.assertEqual(formulas.tidy_latex('$x=5$'), 'x=5')
        self.assertEqual(formulas.tidy_latex(' x = 5 '), 'x = 5')

    def test_what_can_be_shown(self):
        self.assertTrue(formulas.sound(r'\frac{F E}{B C}=\frac{A D}{A B}'))
        self.assertTrue(formulas.sound(r'\begin{cases}x=1\\y=2\end{cases}'))
        self.assertFalse(formulas.sound(r'\frac{1}{2'))
        self.assertFalse(formulas.sound(r'\begin{cases}x=1'))
        self.assertFalse(formulas.sound(''))
        self.assertFalse(formulas.sound(r'x+' + r'\frac{1}{2}+' * 12))   # the reader lost its place

    def test_an_arrow_is_not_an_open_bracket(self):
        self.assertTrue(formulas.sound(r'\lim\limits_{x\rightarrow\pm\infty}P(\frac{i k x}{k})'))
        self.assertTrue(formulas.sound(r'\left(x+1\right)^{2}'))
        self.assertFalse(formulas.sound(r'\left(x+1)^{2}'))

    def test_a_plain_reading_that_is_one_whole_formula(self):
        self.assertEqual(formulas.inline_latex(r'\(W = -x^{2} + 7x\)'), 'W = -x^{2} + 7x')
        self.assertIsNone(formulas.inline_latex(r'so \(x = 5\)'))
        self.assertIsNone(formulas.inline_latex(r'\(x = 5\) and \(y = 2\)'))
        self.assertIsNone(formulas.inline_latex('x = 5'))

    def test_two_words_are_enough_for_a_line_that_was_only_suspected(self):
        self.assertTrue(formulas.wordy(r'\text{Thank you}', strict=True))
        self.assertFalse(formulas.wordy(r'\text{Thank you}'))
        self.assertFalse(formulas.wordy(r'\text{speed}=\frac{\text{distance}}{\text{time}}', strict=True))

    def test_a_sentence_read_as_a_formula_is_not_one(self):
        self.assertTrue(formulas.wordy(r'\text{Then the mapping is said to be linear}'))
        self.assertTrue(formulas.wordy('payments demanded. The definition of an'))
        self.assertFalse(formulas.wordy(r'\frac{x+1}{5}-\frac{x-1}{7}=2'))
        self.assertFalse(formulas.wordy(r'\sin \theta = \frac{opp}{hyp}'))

    def test_the_question_number_is_not_part_of_the_formula(self):
        self.assertEqual(formulas.without_number('3. x = 5', '3'), 'x = 5')
        self.assertEqual(formulas.without_number(r'(3) \frac{1}{2}', '3'), r'\frac{1}{2}')
        self.assertEqual(formulas.without_number('3x = 5', '3'), '3x = 5')
        self.assertEqual(formulas.without_number('3.5 + 2', '3'), '3.5 + 2')
        self.assertEqual(formulas.without_number('3.', '3'), '3.')


class FormulaCrop(unittest.TestCase):
    def test_the_number_in_the_margin_is_left_out(self):
        image = page()
        number, top, bottom = row(70, 110, 100, 160), row(290, 110, 440, 170), row(280, 180, 450, 240)
        stacked = {'box': [70.0, 110.0, 450.0, 240.0], 'points': number['points'] + top['points'] + bottom['points'],
                   'first': number['points'], 'stacked': True, 'number': '1'}
        crop, without = sheet.formula_crop(image, stacked)
        self.assertTrue(without)
        self.assertLess(crop.shape[1], 200)   # from 280 to 450, not from 70
        # without a number read there, the first piece is part of the formula
        crop, without = sheet.formula_crop(image, dict(stacked, number=None))
        self.assertFalse(without)
        self.assertGreater(crop.shape[1], 370)


class MarginNumbers(unittest.TestCase):
    def test_the_number_beside_a_tall_fraction_joins_its_row(self):
        number = row(70, 115, 100, 165)
        fraction = dict(row(272, 108, 459, 248), stacked=True, points=row(290, 110, 440, 175)['points'] + row(280, 180, 450, 240)['points'])
        other = row(220, 260, 760, 320)
        rows = sheet.with_margin_numbers([fraction, number, other])
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]['first'], number['points'])
        self.assertEqual(len(rows[0]['points']), 12)
        crop, without = sheet.formula_crop(page(), dict(rows[0], number='1'))
        self.assertTrue(without)

    def test_a_line_of_words_left_of_nothing_is_left_alone(self):
        rows = [row(70, 115, 100, 165), row(150, 110, 800, 170)]
        self.assertEqual(len(sheet.with_margin_numbers(rows)), 2)


class ReadFormulas(unittest.TestCase):
    class Reader:
        def __init__(self, answers):
            self.answers, self.asked = answers, 0

        def read(self, crops, max_new_tokens=0, formula=False):
            if not formula:   # the second, plain reading of a row that failed as a formula
                return self.plain[:len(crops)]
            self.asked += len(crops)
            return self.answers[:len(crops)]

        plain = [('', 0.0)]

    def test_a_line_that_reads_like_a_formula_is_read_as_one(self):
        rows = [dict(row(150, 100, 600, 160), text='3. x^2 + 3x = 10', conf=0.9, number='3'), dict(row(150, 200, 900, 260), text='Society is a web', conf=0.95)]
        reader = self.Reader([(r'\[3. x^{2}+3x=10\]', 0.93)])
        sheet.read_formulas(page(), rows, [], reader)
        self.assertEqual(reader.asked, 1)
        self.assertEqual(rows[0]['latex'], 'x^{2}+3x=10')
        self.assertNotIn('latex', rows[1])

    def test_a_sure_plain_reading_that_is_a_whole_formula_is_not_read_twice(self):
        rows = [dict(row(150, 100, 600, 160), text=r'2. \(a+\frac{1}{2}\geq\frac{1}{2}\)', conf=0.98, number='2')]
        reader = self.Reader([])
        sheet.read_formulas(page(), rows, [], reader)
        self.assertEqual(reader.asked, 0)
        self.assertEqual(rows[0]['latex'], r'a+\frac{1}{2}\geq\frac{1}{2}')

    def test_of_two_whole_formula_readings_the_surer_one_is_kept(self):
        plain = r'\(\frac{9}{13}<\frac{17}{24}\)'
        rows = [dict(row(150, 100, 600, 200), text=plain, conf=0.95)]
        sheet.read_formulas(page(), rows, [], self.Reader([(r'\frac{9}{13} \times \frac{17}{24}', 0.9)]))
        self.assertEqual(rows[0]['latex'], r'\frac{9}{13}<\frac{17}{24}')
        rows = [dict(row(150, 100, 600, 200), text=plain, conf=0.9)]
        sheet.read_formulas(page(), rows, [], self.Reader([(r'\frac{9}{13}\leq\frac{17}{24}', 0.96)]))
        self.assertEqual(rows[0]['latex'], r'\frac{9}{13}\leq\frac{17}{24}')

    def test_a_row_much_taller_than_a_line_is_tried_as_a_formula(self):
        lines = [dict(row(150, 100 + 80 * i, 900, 160 + 80 * i), text='words of the answer here', conf=0.95) for i in range(3)]
        tall = dict(row(180, 400, 320, 520), text='(int)', conf=0.66)
        sheet.read_formulas(page(), lines + [tall], [], self.Reader([(r'(\int e^{t})', 0.9)]))
        self.assertEqual(tall['latex'], r'(\int e^{t})')
        self.assertFalse(any('latex' in l for l in lines))

    def test_a_short_unsure_line_becomes_a_formula_only_when_the_formula_is_read_without_doubt(self):
        short = dict(row(180, 400, 320, 460), text='(int)', conf=0.66)
        sheet.read_formulas(page(), [short], [], self.Reader([(r'(\int e^{t})', 0.93)]))
        self.assertEqual(short['latex'], r'(\int e^{t})')
        doubtful = dict(row(180, 400, 320, 460), text='garbled', conf=0.66)
        sheet.read_formulas(page(), [doubtful], [], self.Reader([(r'\alpha \beta', 0.7)]))
        self.assertNotIn('latex', doubtful)
        # a long unsure line is a line of words in handwriting the reader knows badly: it is not tried at all
        long_line, reader = dict(row(150, 400, 1000, 460), text='garbled words', conf=0.5), self.Reader([])
        sheet.read_formulas(page(), [long_line], [], reader)
        self.assertEqual(reader.asked, 0)

    def test_a_formula_of_pieces_that_cannot_be_read_is_kept_as_a_picture(self):
        rows = [dict(row(300, 100, 520, 240), stacked=True, text='', conf=None)]
        sheet.read_formulas(page(), rows, [], self.Reader([(r'\frac{1}{2', 0.4)]))
        self.assertTrue(rows[0]['cut'])
        self.assertNotIn('latex', rows[0])

    def test_a_line_of_words_joined_to_a_small_piece_by_mistake_is_read_as_words(self):
        rows = [dict(row(100, 100, 600, 180), stacked=True, text='', conf=None)]
        reader = self.Reader([(r'	ext{there exist an invertible matrix such that}', 0.9)])
        reader.plain = [('there exist an invertible matrix such that', 0.93)]
        sheet.read_formulas(page(), rows, [], reader)
        self.assertNotIn('cut', rows[0])
        self.assertNotIn('latex', rows[0])
        self.assertEqual(rows[0]['text'], 'there exist an invertible matrix such that')

    def test_words_the_layout_model_took_for_a_formula_stay_words(self):
        rows = [dict(row(150, 100, 900, 160), text='The definition of an', conf=0.95)]
        region = {'kind': 'formula', 'box': [140, 95, 910, 165], 'score': 0.4}
        sheet.read_formulas(page(), rows, [region], self.Reader([(r'\text{The definition of an}', 0.9)]))
        self.assertNotIn('latex', rows[0])
        self.assertNotIn('cut', rows[0])


if __name__ == '__main__':
    unittest.main()
