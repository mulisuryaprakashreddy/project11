"""python -m unittest test_sequence      (no models needed)"""
import unittest

from sequence import marker, paper_of, solve


def lines(*items):
    """'7.' what was read at the margin | '>7.' the same well inside the page | '~7.' a little right of the
    margin | '-' a line of words | '?' a narrow word that could not be read | '^7.' at the top of a new page |
    a trailing '!' a wider step down from the line above."""
    out, page = [], 0
    for it in items:
        gap = 1.0
        if it.endswith('!'):
            it, gap = it[:-1], 1.6
        x = 0.0
        if it.startswith('>'):
            it, x = it[1:], 0.3
        elif it.startswith('~'):
            it, x = it[1:], 0.09
        elif it.startswith('^'):
            it, page, gap = it[1:], page + 1, None
        if it == '-':
            line = {'anchor': 'the', 'conf': 0.9, 'shaped': False}
        elif it == '?':
            line = {'anchor': '', 'conf': 0.2, 'shaped': True}
        else:
            line = {'anchor': it, 'conf': 0.9, 'shaped': len(it) <= 4}
        out.append(dict(line, id=len(out), page=page, x=x, gap=gap, margin=x <= 0.06, near=x <= 0.12))
    return out


def qs(result):
    return [r['q'] for r in result]


def starts(result):
    return [r['q'] for r in result if r['starts']]


class Markers(unittest.TestCase):
    def test_forms_of_a_question_number(self):
        for text in ('7.', '7)', '(7)', '7', 'Q7', 'Q.7', 'Q 7.', 'Ans 7', 'Ans. 7)', 'Que 7:', '७.', '౭.'):
            self.assertEqual((marker(text, True) or {}).get('n'), 7, text)

    def test_parts(self):
        self.assertEqual((marker('7a', True)['n'], marker('7a', True)['part']), (7, 'a'))
        self.assertEqual((marker('7. (b)', False)['n'], marker('7. (b)', False)['part']), (7, 'b'))
        self.assertEqual((marker('(ii)', True)['n'], marker('(ii)', True)['part']), (None, 'ii'))
        self.assertEqual(marker('b)', True)['part'], 'b')

    def test_continued(self):
        self.assertTrue(marker('Q7 contd', False)['contd'])
        self.assertEqual(marker('7 contd.', False)['n'], 7)

    def test_formulas_and_words_are_not_markers(self):
        for text in ('2x', '3x=', 'x=3', '3+52', '3.5', '(1/2)²', 'Adding', 'a is', '= 34', 'and'):
            self.assertIsNone(marker(text, True), text)

    def test_a_wide_word_of_digits_needs_a_full_stop(self):
        self.assertIsNone(marker('1947 was', False))
        self.assertEqual(marker('16. Society', False)['n'], 16)


class Sequence(unittest.TestCase):
    def test_plain_order(self):
        r = solve(lines('1.', '2.', '-', '3.', '-', '-'), paper_of(3))
        self.assertEqual(qs(r), ['1', '2', '2', '3', '3', '3'])

    def test_a_misread_number_is_repaired_from_the_order(self):
        r = solve(lines('3.', '9.', '5.', '6.'), paper_of(25))
        self.assertEqual(qs(r), ['3', '4', '5', '6'])
        self.assertEqual(r[1]['note'], 'repaired from 9')

    def test_the_same_number_read_twice(self):
        r = solve(lines('23.', '-', '25.', '-', '25.', '-'), paper_of(25))      # "24." read as "25."
        self.assertEqual(qs(r), ['23', '23', '24', '24', '25', '25'])

    def test_a_list_inside_an_answer(self):
        r = solve(lines('21.', '22.', '1.', '2.', '23.'), paper_of(25))
        self.assertEqual(starts(r), ['21', '22', '23'])

    def test_one_question_out_of_order(self):
        r = solve(lines('10.', '12.', '11.', '13.'), paper_of(25))
        self.assertEqual(qs(r), ['10', '12', '11', '13'])

    def test_a_section_answered_first(self):
        r = solve(lines('16.', '-', '17.', '-', '18.', '1.', '2.', '3.', '4.', '5.'), paper_of(18))
        self.assertEqual(starts(r), ['16', '17', '18', '1', '2', '3', '4', '5'])

    def test_a_skipped_question(self):
        r = solve(lines('1.', '2.', '4.', '-', '5.'), paper_of(5))
        self.assertEqual(qs(r), ['1', '2', '4', '4', '5'])

    def test_an_equation_label_inside_the_page_starts_nothing(self):
        r = solve(lines('4.', '>(1)', '>(2)', '>5', '6.'), paper_of(8))
        self.assertEqual(starts(r), ['4', '6'])

    def test_a_number_a_little_right_of_the_margin_on_a_new_page(self):
        r = solve(lines('23.', '-', '^~24.', '-', '25.'), paper_of(25))
        self.assertEqual(starts(r), ['23', '24', '25'])

    def test_an_unread_number_fills_the_gap(self):
        r = solve(lines('8.', '?', '10.'), paper_of(25))
        self.assertEqual(qs(r), ['8', '9', '10'])
        self.assertEqual(r[1]['note'], 'filled in')

    def test_half_a_number_is_the_next_question(self):
        # "11" and "23" written as two strokes with air between them: only the first digit was read
        r = solve(lines('9.', '10.', '1', '12.', '-'), paper_of(25))
        self.assertEqual(qs(r), ['9', '10', '11', '12', '12'])
        r = solve(lines('21.', '22.', '-', '2!', '-', '^24.'), paper_of(25))
        self.assertEqual(qs(r), ['21', '22', '22', '23', '23', '24'])

    def test_half_a_number_inside_an_answer_starts_nothing_when_the_question_follows(self):
        r = solve(lines('19.', '-', '2', '-', '20.', '-'), paper_of(25))
        self.assertEqual(qs(r), ['19', '19', '19', '19', '20', '20'])

    def test_a_second_reading_with_all_digits_counts(self):
        ls = lines('10.', '1', '12.')
        ls[1].update(ext='11.', ext_conf=0.9)
        r = solve(ls, paper_of(25))
        self.assertEqual(qs(r), ['10', '11', '12'])
        self.assertEqual(r[1]['note'], '')

    def test_a_list_has_its_points_under_one_another(self):
        # "1" (half of 11) at the margin and a formula "2" well inside the page a few lines on are no list
        r = solve(lines('9.', '10.', '1', '12.', '-', '>2', '13.'), paper_of(25))
        self.assertEqual(qs(r), ['9', '10', '11', '12', '12', '12', '13'])

    def test_prefixes(self):
        r = solve(lines('Q1', '-', 'Q2', 'Ans 3', '-'), paper_of(3))
        self.assertEqual(qs(r), ['1', '1', '2', '3', '3'])

    def test_parts_of_a_question(self):
        paper = paper_of(['1', '2a', '2b', '2c', '3'])
        r = solve(lines('1.', '2. (a)', '-', '(b)', '-', '~(c)', '3.'), paper)
        self.assertEqual(qs(r), ['1', '2a', '2a', '2b', '2b', '2c', '3'])

    def test_a_number_alone_starts_the_first_part(self):
        paper = paper_of(['1', '2a', '2b', '3'])
        r = solve(lines('1.', '2.', '-', 'b)', '3.'), paper)
        self.assertEqual(qs(r), ['1', '2a', '2a', '2b', '3'])

    def test_a_bracketed_letter_in_a_question_without_parts_starts_nothing(self):
        r = solve(lines('1.', '(a)', '(b)', '2.'), paper_of(2))
        self.assertEqual(starts(r), ['1', '2'])

    def test_an_answer_continued_later(self):
        r = solve(lines('5.', '-', '6.', '-', '5 contd.', '-', '7.'), paper_of(7))
        self.assertEqual(qs(r), ['5', '5', '6', '6', '5', '5', '7'])
        self.assertEqual(r[4]['note'], 'continued')

    def test_a_continuation_over_a_page_keeps_its_question(self):
        r = solve(lines('5.', '-', '^-', '-', '6.'), paper_of(6))
        self.assertEqual(qs(r), ['5', '5', '5', '5', '6'])

    def test_a_doubtful_line_is_reported(self):
        r = solve(lines('8.', '-', '~10', '11.'), paper_of(25))               # a bare "10" right of the margin
        self.assertLess(r[2]['doubt'], 1.5)


if __name__ == '__main__':
    unittest.main()
