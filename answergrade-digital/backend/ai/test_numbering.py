"""python -m unittest test_numbering      (no models needed)"""
import unittest

from numbering import lookalikes, number_rows


def rows(*items):
    """'7' a number read in the margin | '?' a number-shaped first word not read | '-' a line of words |
    '>3' a number read on an indented line | '~3' a number read on a line a little right of the margin."""
    out = []
    for it in items:
        if it == '-':
            out.append({'read': None, 'margin': True, 'shaped': False})
        elif it == '?':
            out.append({'read': None, 'margin': True, 'shaped': True})
        elif it.startswith('~'):
            out.append({'read': int(it[1:]), 'margin': False, 'near': True, 'shaped': True})
        elif it.startswith('>'):
            out.append({'read': int(it[1:]), 'margin': False, 'shaped': True})
        else:
            out.append({'read': int(it), 'margin': True, 'shaped': True})
    return out


def questions(result):
    return [r['question'] for r in result]


def started(result):
    return [r['question'] for r in result if r['starts']]


class Numbering(unittest.TestCase):
    def test_numbers_in_order_are_taken_as_read(self):
        result = number_rows(rows('1', '2', '-', '3'))
        self.assertEqual(questions(result), [1, 2, 2, 3])
        self.assertTrue(all(r['note'] == '' for r in result))

    def test_a_four_read_as_nine_is_repaired(self):
        result = number_rows(rows('2', '3', '9', '5'))
        self.assertEqual(started(result), [2, 3, 4, 5])
        self.assertEqual(result[2]['note'], 'repaired from 9')

    def test_a_number_used_twice_is_repaired(self):
        result = number_rows(rows('15', '16', '11', '18'))        # 17 read as 11
        self.assertEqual(started(result), [15, 16, 17, 18])

    def test_the_same_number_twice_and_the_first_is_wrong(self):
        result = number_rows(rows('23', '-', '25', '-', '25', '-'), total=25)     # 24 read as 25
        self.assertEqual(questions(result), [23, 23, 24, 24, 25, 25])
        self.assertEqual(result[2]['note'], 'repaired from 25')

    def test_the_same_number_twice_and_the_second_is_wrong(self):
        result = number_rows(rows('7', '8', '8', '10'))                           # 9 read as 8
        self.assertEqual(started(result), [7, 8, 9, 10])

    def test_a_lost_first_digit_is_put_back(self):
        result = number_rows(rows('15', '6', '17'))
        self.assertEqual(started(result), [15, 16, 17])
        self.assertEqual(result[1]['note'], 'repaired from 6')

    def test_twelve_written_before_eleven_is_believed(self):
        result = number_rows(rows('9', '10', '12', '11', '13'))
        self.assertEqual(started(result), [9, 10, 12, 11, 13])
        self.assertIn('out of order', [r['note'] for r in result])

    def test_the_points_of_a_list_stay_inside_their_answer(self):
        result = number_rows(rows('21', '22', '1', '2', '-', '23'))
        self.assertEqual(questions(result), [21, 22, 22, 22, 22, 23])
        self.assertEqual(result[2]['note'], 'point of a list')

    def test_a_number_on_an_indented_line_is_not_a_question(self):
        result = number_rows(rows('7', '>20', '8'))
        self.assertEqual(questions(result), [7, 7, 8])

    def test_a_number_that_was_not_read_is_filled_in_when_exactly_one_is_missing(self):
        result = number_rows(rows('4', '?', '6'))
        self.assertEqual(started(result), [4, 5, 6])
        self.assertEqual(result[1]['note'], 'filled in')

    def test_nothing_is_filled_in_when_the_student_may_have_skipped_questions(self):
        result = number_rows(rows('4', '?', '8'))
        self.assertEqual(started(result), [4, 8])

    def test_writing_above_question_two_is_question_one(self):
        result = number_rows(rows('-', '-', '2', '3'))
        self.assertEqual(questions(result), [1, 1, 2, 3])
        self.assertEqual(result[0]['note'], 'filled in')

    def test_lines_at_the_top_of_a_later_page_continue_the_last_question(self):
        result = number_rows(rows('-', '-', '24', '25'), before=23)
        self.assertEqual(questions(result), [23, 23, 24, 25])
        self.assertFalse(result[0]['starts'])

    def test_a_number_beyond_the_paper_is_not_a_question(self):
        result = number_rows(rows('23', '24', '2020', '25'), total=25)
        self.assertEqual(started(result), [23, 24, 25])

    def test_the_last_question_read_as_a_number_the_paper_does_not_have(self):
        result = number_rows(rows('1', '2', '3', '-', '5', '-'), total=4)
        self.assertEqual(questions(result), [1, 2, 3, 3, 4, 4])
        self.assertEqual(result[4]['note'], 'repaired from 5')

    def test_a_number_the_paper_does_not_have_is_left_alone_when_two_questions_are_open(self):
        result = number_rows(rows('1', '2', '6', '-'), total=4)   # 6 looks like neither 3 nor 4
        self.assertEqual(started(result), [1, 2])

    def test_a_missing_number_written_a_little_right_of_the_margin_starts_its_question(self):
        self.assertEqual(started(number_rows(rows('8', '-', '~9', '10'), total=25)), [8, 9, 10])

    def test_a_missing_number_right_of_the_margin_read_as_the_next_one_is_repaired(self):
        result = number_rows(rows('23', '-', '~25', '-', '25', '-'), total=25)    # "24." on a new page read as "25"
        self.assertEqual(questions(result), [23, 23, 24, 24, 25, 25])
        self.assertEqual(result[2]['note'], 'repaired from 25')

    def test_a_number_right_of_the_margin_starts_nothing_when_no_number_is_missing(self):
        self.assertEqual(started(number_rows(rows('22', '23', '~1', '~24', '24'), total=25)), [22, 23, 24])

    def test_a_number_far_from_the_margin_never_starts_a_question(self):
        self.assertEqual(started(number_rows(rows('8', '>9', '10'), total=25)), [8, 10])

    def test_a_point_of_a_list_right_of_the_margin_is_not_the_missing_question(self):
        self.assertEqual(started(number_rows(rows('21', '22', '~1', '~2', '24'), total=25)), [21, 22, 24])

    def test_lookalikes(self):
        self.assertIn(4, lookalikes(9))
        self.assertIn(16, lookalikes(6))
        self.assertIn(17, lookalikes(11))


if __name__ == '__main__':
    unittest.main()
