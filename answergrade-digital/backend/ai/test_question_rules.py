"""python -m unittest test_question_rules      (no models needed)

One test per case of the rule book (question_rules.py), named by the case."""
import unittest

from question_rules import decide, lookalikes, marker, paper_of, read_line


def rows(*items):
    """'7.' what was read at the margin | '>7.' the same well inside the page | '~7.' a little right of the
    margin | '-' a line of words | '?' a narrow word that could not be read | '^7.' at the top of a new page |
    '|7.' at the top of the right-hand column | 'X...' crossed out | 'H...' a heading or page number |
    '7=12 cm' read as "7" and, two words wide, as "7 12 cm" (what follows the number)."""
    out, page, col = [], 0, 0
    for it in items:
        x, extra = 0.0, {}
        if it.startswith('X'):
            it, extra = it[1:], {'crossed': True}
        elif it.startswith('H'):
            it, extra = it[1:], {'skip': 'heading'}
        if it.startswith('^'):
            it, page, col = it[1:], page + 1, 0
        elif it.startswith('|'):
            it, col = it[1:], 1
        if it.startswith('>'):
            it, x = it[1:], 0.3
        elif it.startswith('~'):
            it, x = it[1:], 0.09
        if '=' in it and not it.startswith('='):
            it, wide = it.split('=', 1)
            extra.update(wide_text=f'{it} {wide}', wide_conf=0.9)
        if it == '-':
            row = {'anchor': 'the', 'conf': 0.9, 'shaped': False}
        elif it == '?':
            row = {'anchor': '', 'conf': 0.2, 'shaped': True}
        else:
            row = {'anchor': it, 'conf': 0.9, 'shaped': len(it) <= 4}
        out.append(dict(row, page=page, col=col, x=x, **extra))
    return out


def keys(items, paper):
    return [d['key'] for d in decide(rows(*items), paper_of(paper))]


def starts(items, paper):
    return [d['key'] for d in decide(rows(*items), paper_of(paper)) if d['starts']]


def notes(items, paper):
    return [d['note'] for d in decide(rows(*items), paper_of(paper))]


class A_HowTheNumberIsWritten(unittest.TestCase):
    def test_A1_A2_A4_A5_A7_every_form_is_the_number(self):
        for text in ('7.', '7)', '7:', '7,', '7 -', '(7)', 'Q7', 'Q.7', 'Q-7', 'Q no 7', 'Qn 7', 'Que 7:', 'Ques. 7', 'Question 7',
                     'Ans 7', 'Ans. 7)', 'Answer 7:', 'Sol 7', 'Soln. 7', 'Solution 7', '७.', '౭.'):
            self.assertEqual((marker(text, True) or {}).get('n'), 7, text)
            self.assertEqual(starts(['1.', '-', text, '-'], 9), ['1', '7'], text)

    def test_A3_a_bare_number_counts_at_the_margin_where_it_fits(self):
        self.assertEqual(keys(['1.', '2', '-', '3.'], 5), ['1', '2', '2', '3'])
        self.assertIsNone(notes(['1.', '2', '-', '3.'], 5)[1])                  # the reader often drops the full stop: no alarm
        self.assertEqual(notes(['1.', '3', '-', '4.'], 5)[1], 'not sure this answer starts here')
        self.assertEqual(keys(['1', '2', '3', '-', '4', '5'], 5), ['1', '2', '3', '3', '4', '5'])
        self.assertEqual(starts(['1.', '~2', '3.'], 5), ['1', '2', '3'])        # a little right of the margin still counts
        self.assertEqual(starts(['1.', '>2', '3.'], 5), ['1', '3'])             # inside the page it does not
        self.assertIsNone(marker('1947', False))                                # a wide word of digits

    def test_A8_a_digit_read_as_a_letter(self):
        self.assertEqual(read_line({'anchor': 'l.', 'conf': 0.9, 'shaped': True, 'x': 0}, set())['n'], 1)
        self.assertEqual(marker('q.', True)['n'], 9)
        self.assertEqual(keys(['4.', '-', 'S.', '-', '6.'], 8), ['4', '4', '5', '5', '6'])
        self.assertEqual(starts(['4.', 'S.', '5.', '6.'], 8), ['4', '5', '6'])  # the real 5 is there: "S." starts nothing
        self.assertEqual(keys(['3.', '4.', 'S.', '-'], 5), ['3', '4', '5', '5'])       # the last answer of the sheet
        self.assertEqual(starts(['1.', '2.', 'S.', '-'], 5), ['1', '2'])                # 5 does not follow 2: a word

    def test_A9_digits_written_apart_are_read_together(self):
        r = rows('10.', '1', '12.')
        r[1].update(ext='11.', ext_conf=0.9)
        d = decide(r, paper_of(25))
        self.assertEqual([x['key'] for x in d], ['10', '11', '12'])
        self.assertIsNone(d[1]['note'])

    def test_A10_the_number_stuck_to_the_first_word(self):
        self.assertEqual(marker('16.Society', False)['n'], 16)


class B_Parts(unittest.TestCase):
    def test_B1_number_and_part_together(self):
        self.assertEqual((marker('7a', True)['n'], marker('7a', True)['part']), (7, 'a'))
        self.assertEqual(marker('7. (b)', False)['part'], 'b')
        self.assertEqual(keys(['3a)', '-', '3b)', '4(a)', '4. (b)'], ['3a', '3b', '4a', '4b']), ['3a', '3a', '3b', '4a', '4b'])

    def test_B2_a_part_alone_goes_under_the_question_above(self):
        paper = ['1', '2a', '2b', '2c', '3']
        self.assertEqual(keys(['1.', '2. (a)', '-', '(b)', '-', '~(c)', '3.'], paper), ['1', '2a', '2a', '2b', '2b', '2c', '3'])
        self.assertEqual(keys(['1.', '2.', '(i)', '-', 'ii)', '3.'], ['1', '2i', '2ii', '3']), ['1', '2i', '2i', '2i', '2ii', '3'])

    def test_B3_a_number_alone_starts_the_first_part(self):
        self.assertEqual(keys(['1.', '2.', '-', 'b)', '3.'], ['1', '2a', '2b', '3']), ['1', '2a', '2a', '2b', '3'])
        self.assertEqual(keys(['23.', '24.', '25.'], ['23', '24a', '25']), ['23', '24a', '25'])

    def test_B4_the_letter_of_an_option_starts_nothing(self):
        self.assertEqual(starts(['1.', '(a)', '(b)', '2.'], 2), ['1', '2'])
        self.assertEqual(starts(['1. (B)', '2. (C)'], 2), ['1', '2'])

    def test_B5_algebra_is_not_a_part(self):
        self.assertEqual(starts(['1.', '2a', '2.'], 3), ['1', '2'])


class C_NumbersThatAreNotQuestions(unittest.TestCase):
    def test_C1_working(self):
        for text in ('2x', '3x=', 'x=3', '3+52', '3.5', '(1/2)²', 'Adding', 'a is', '= 34', 'and'):
            self.assertIsNone(marker(text, True), text)
        self.assertEqual(starts(['1.', '2=cm long', '-', '3.'], 5), ['1', '3'])
        self.assertEqual(starts(['1.', '2=+ 3 = 5', '3.'], 5), ['1', '3'])
        self.assertEqual(starts(['6.', '7 -=3 = 4', '8.'], 9), ['6', '8'])
        self.assertEqual(starts(['6.', '7 -=The heart', '8.'], 9), ['6', '7', '8'])
        self.assertEqual(starts(['1.', '2=The heart', '3.'], 5), ['1', '2', '3'])

    def test_C2_a_number_the_paper_does_not_have(self):
        self.assertEqual(starts(['1.', '26.', '2.'], 25), ['1', '2'])
        self.assertEqual(starts(['1.', '0.', '2.'], 25), ['1', '2'])

    def test_C3_the_points_of_a_list(self):
        self.assertEqual(starts(['21.', '22.', '1.', '2.', '23.'], 25), ['21', '22', '23'])
        self.assertEqual(starts(['1.', '-', '1.', '2.', '3.', '2.', '3.'], 3), ['1', '2', '3'])
        self.assertEqual(keys(['1.', '-', '1.', '2.', '3.', '2.', '3.'], 3), ['1', '1', '1', '1', '1', '2', '3'])
        self.assertEqual(starts(['4.', '5.', '1.', '2.', '3.', '6.'], 6), ['4', '5', '6'])     # 1-3 never answered
        # the list in answer 2 ends at its "3.": the "3." and "4." after it are questions
        self.assertEqual(keys(['1.', '2.', '1.', '2.', '3.', '3.', '-', '4.', '5.'], 5), ['1', '2', '2', '2', '2', '3', '3', '4', '5'])

    def test_C3_questions_answered_at_the_end_are_not_a_list(self):
        self.assertEqual(starts(['16.', '-', '17.', '-', '18.', '1.', '2.', '3.', '4.', '5.'], 18), ['16', '17', '18', '1', '2', '3', '4', '5'])

    def test_C4_points_whose_first_was_not_read(self):
        self.assertEqual(starts(['1.', '2.', '-', '2.', '3.', '-', '3.', '4.'], 4), ['1', '2', '3', '4'])
        self.assertEqual(keys(['1.', '2.', '-', '2.', '3.', '-', '3.', '4.'], 4), ['1', '2', '2', '2', '2', '2', '3', '4'])

    def test_C5_a_number_written_again_stays_in_the_answer(self):
        d = decide(rows('3.', '-', '4.', '-', '3.', '-', '5.'), paper_of(5))
        self.assertEqual([x['key'] for x in d], ['3', '3', '4', '4', '4', '4', '5'])
        self.assertIn('written again', d[4]['note'])

    def test_C6_a_number_inside_the_page(self):
        self.assertEqual(starts(['4.', '>(1)', '>(2)', '>5', '>5.', '6.'], 8), ['4', '6'])
        self.assertEqual(starts(['23.', '-', '^~24.', '-', '25.'], 25), ['23', '24', '25'])

    def test_C7_a_word_before_the_number(self):
        for text in ('Step 1:', 'Case 2:', 'Fig. 3', 'Table 1', 'Eq. 2', 'Page 3', 'No. 5'):
            self.assertIsNone(marker(text, False), text)


class D_Order(unittest.TestCase):
    def test_D1_in_order(self):
        self.assertEqual(keys(['1.', '2.', '-', '3.', '-', '-'], 3), ['1', '2', '2', '3', '3', '3'])

    def test_D2_questions_left_out(self):
        self.assertEqual(keys(['1.', '2.', '4.', '-', '5.'], 5), ['1', '2', '4', '4', '5'])

    def test_D3_out_of_order_is_believed_and_noted(self):
        d = decide(rows('1.', '2.', '4.', '5.', '7.', '6.', '9.', '10.', '3.'), paper_of(10))
        self.assertEqual([x['key'] for x in d], ['1', '2', '4', '5', '7', '6', '9', '10', '3'])
        self.assertEqual([x['note'] for x in d][5], 'out of order')
        self.assertEqual([x['note'] for x in d][8], 'out of order')
        self.assertEqual(keys(['10.', '12.', '11.', '13.'], 25), ['10', '12', '11', '13'])

    def test_D4_two_lines_claim_one_number(self):
        self.assertEqual(keys(['1.', '-', '3.', '2.', '3.', '4.'], 4), ['1', '1', '1', '2', '3', '4'])

    def test_D5_a_bare_number_that_does_not_fit_starts_nothing(self):
        self.assertEqual(keys(['19.', '-', '2', '-', '20.', '-'], 25), ['19', '19', '19', '19', '20', '20'])
        self.assertEqual(starts(['5.', '6.', '3', '7.'], 9), ['5', '6', '7'])

    def test_D6_a_lookalike_is_repaired(self):
        self.assertIn(4, lookalikes(9))
        self.assertIn(16, lookalikes(6))
        d = decide(rows('3.', '9.', '5.', '6.'), paper_of(25))
        self.assertEqual([x['key'] for x in d], ['3', '4', '5', '6'])
        self.assertEqual(d[1]['note'], 'repaired from 9')
        self.assertEqual(keys(['1.', '7.', '3.', '-', '7.', '8.'], 8), ['1', '2', '3', '3', '7', '8'])
        self.assertEqual(keys(['1.', '7.', '3.', '4.'], 8), ['1', '2', '3', '4'])

    def test_D6_the_same_number_twice_beside_a_missing_one(self):
        self.assertEqual(keys(['23.', '-', '25.', '-', '25.', '-'], 25), ['23', '23', '24', '24', '25', '25'])
        self.assertEqual(keys(['23.', '24.', '-', '24.', '-'], 25), ['23', '24', '24', '25', '25'])

    def test_D6_half_a_number(self):
        self.assertEqual(keys(['9.', '10.', '1', '12.', '-'], 25), ['9', '10', '11', '12', '12'])
        self.assertEqual(keys(['21.', '22.', '-', '2', '-', '^24.'], 25), ['21', '22', '22', '23', '23', '24'])
        self.assertEqual(keys(['9.', '10.', '1', '12.', '-', '>2', '13.'], 25), ['9', '10', '11', '12', '12', '12', '13'])

    def test_D7_an_unread_number_fills_the_one_gap(self):
        d = decide(rows('8.', '?', '10.'), paper_of(25))
        self.assertEqual([x['key'] for x in d], ['8', '9', '10'])
        self.assertEqual(d[1]['note'], 'filled in')
        self.assertEqual(starts(['8.', '?', '11.'], 25), ['8', '11'])           # two questions missing: no guess
        self.assertEqual(starts(['8.', '?', '-'], 25), ['8'])                   # nothing below it: no guess

    def test_D8_the_first_number_unread(self):
        self.assertEqual(keys(['?', '-', '2.', '3.'], 5), ['1', '1', '2', '3'])


class E_AnswersThatGoOn(unittest.TestCase):
    def test_E1_over_the_page_and_the_column(self):
        self.assertEqual(keys(['5.', '-', '^-', '-', '6.'], 6), ['5', '5', '5', '5', '6'])
        self.assertEqual(keys(['1.', '-', '|-', '2.'], 2), ['1', '1', '1', '2'])

    def test_E2_E4_contd_adds_to_the_earlier_answer(self):
        d = decide(rows('5.', '-', '6.', '-', '5 contd.', '-', '7.'), paper_of(7))
        self.assertEqual([x['key'] for x in d], ['5', '5', '6', '6', '5', '5', '7'])
        self.assertEqual(d[4]['note'], 'continued')
        for text in ('Q5 contd', 'contd. 5', '5 continued', 'Ans 5 contd.'):
            self.assertEqual(keys(['5.', '6.', text, '-'], 7), ['5', '6', '5', '5'], text)

    def test_E2_contd_read_two_words_wide(self):
        self.assertEqual(keys(['3.', '4.', '5.', '-', '3=contd.', '-', '6.'], 6), ['3', '4', '5', '5', '3', '3', '6'])

    def test_E2_contd_of_an_answer_not_begun_starts_it(self):
        self.assertEqual(keys(['1.', '3 contd.', '-'], 3), ['1', '3', '3'])

    def test_E3_contd_without_a_number_goes_on(self):
        self.assertEqual(keys(['5.', '-', '^contd.', '-', '6.'], 6), ['5', '5', '5', '5', '6'])


class F_WhatBelongsToNoAnswer(unittest.TestCase):
    def test_F1_writing_before_the_first_number(self):
        self.assertEqual(keys(['-', '-', '1.', '-'], 3), [None, None, '1', '1'])

    def test_F2_F3_a_heading_or_page_number_does_not_end_the_answer(self):
        self.assertEqual(keys(['5.', '-', 'HSECTION', '-', '6.', 'H2'], 6), ['5', '5', None, '5', '6', None])
        self.assertEqual(starts(['5.', 'H6.', '-'], 6), ['5'])

    def test_F4_rough_work(self):
        self.assertEqual(keys(['1.', '-', 'Rough', '-', '-', '2.', '-'], 2), ['1', '1', None, None, None, '2', '2'])

    def test_F5_crossed_out_is_kept_apart_and_starts_nothing(self):
        d = decide(rows('2.', '-', 'X3.', 'X-', '3.', '-', 'X-', '-'), paper_of(4))
        self.assertEqual([x['key'] for x in d], ['2', '2', 'crossed-out', 'crossed-out', '3', '3', 'crossed-out', '3'])
        self.assertEqual([x['starts'] for x in d], [True, False, False, False, True, False, False, False])


class Reading(unittest.TestCase):
    def test_an_unsure_reading_counts_only_where_it_fits(self):
        r = rows('1.', '7.', '-', '3.')
        r[1]['conf'] = 0.3
        self.assertEqual([d['key'] for d in decide(r, paper_of(9)) if d['starts']], ['1', '2', '3'])      # a 7 that may be a 2, where 2 is missing
        r = rows('1.', '4.', '-', '3.')
        r[1]['conf'] = 0.3
        self.assertEqual([d['key'] for d in decide(r, paper_of(9)) if d['starts']], ['1', '3'])
        r = rows('1.', '2.', '-', '3.')
        r[1]['conf'] = 0.3
        self.assertEqual([d['key'] for d in decide(r, paper_of(9)) if d['starts']], ['1', '2', '3'])

    def test_what_a_line_says(self):
        leaves = {(1, ''), (2, 'a')}
        self.assertEqual(read_line({'anchor': '1.', 'conf': 0.9, 'shaped': True, 'x': 0}, leaves)['kind'], 'number')
        self.assertEqual(read_line({'anchor': '(a)', 'conf': 0.9, 'shaped': True, 'x': 0}, leaves)['kind'], 'part')
        self.assertEqual(read_line({'anchor': 'Rough', 'conf': 0.9, 'shaped': False, 'x': 0}, leaves)['kind'], 'rough')
        self.assertIsNone(read_line({'anchor': 'The', 'conf': 0.9, 'shaped': True, 'x': 0}, leaves))

    def test_the_paper(self):
        self.assertEqual([q['id'] for q in paper_of(['1', '2(a)', '2 (b)', 'Q3'])], ['1', '2a', '2b', '3'])
        self.assertEqual(len(paper_of(25)), 25)


class More(unittest.TestCase):
    """Cases found by probing after the first twenty sheets."""

    def test_A3_a_sheet_written_without_any_full_stop(self):
        self.assertEqual(starts(['1', '-', '2', '-', '3', '-', '4', '-', '5', '-'], 5), ['1', '2', '3', '4', '5'])

    def test_A4_A5_the_word_before_the_number_in_hindi_and_telugu(self):
        for text in ('प्र. ७', 'प्रश्न 7', 'प्रश्न संख्या 7', 'उत्तर ७', 'उत्तर-7', 'उ. 7', 'हल 7', 'ప్ర. ౭', 'ప్రశ్న 7', 'జవాబు ౭', 'జ. 7', 'సమాధానం 7'):
            self.assertEqual((marker(text, False) or {}).get('n'), 7, text)
            self.assertEqual(starts(['1.', '-', text, '-'], 9), ['1', '7'], text)
        for text in ('उसने', 'प्रकाश', 'జనం', 'उत्तर', 'ప్రశ్న'):              # words, and the word without a number
            self.assertIsNone((marker(text, False) or {}).get('n'), text)

    def test_A4_A5_as_the_reader_misreads_them(self):
        for text in ('An5 7:', 'Ans7:', 'Qus 7', 'Q.No-7:', '07.', 'O7.', '#7', '7,', '7..', '7 .'):
            self.assertEqual(starts(['1.', '-', text, '-'], 9), ['1', '7'], text)

    def test_A2_A6_square_brackets_and_printed_circles(self):
        for text in ('[7]', '7]', '⑦', '⑦.', '⑺', '⒎'):
            self.assertEqual(starts(['1.', '-', text, '-'], 9), ['1', '7'], text)
        self.assertEqual(starts(['⑩', '-', '⑪', '-', '⑫', '-'], 12), ['10', '11', '12'])

    def test_E2_every_way_of_writing_continued(self):
        for text in ('2 contd.', '2 contd', '2 cont.', '2 continued', '2 continuation', "2 cont'd", '2 ctd', '(2 continued)', 'Q.2 (cont.)',
                     'Ans 2 contd', 'contd. 2', '2 क्रमशः'):
            self.assertEqual(keys(['1.', '-', '2.', '-', '3.', '-', f'2={text.split(" ", 1)[1]}' if text[0] == '2' and ' ' in text else text, '-'], 5)[-2:], ['2', '2'], text)

    def test_A7_devanagari_digits(self):
        self.assertEqual(starts(['१.', '-', '२.', '-', '३.', '-'], 5), ['1', '2', '3'])

    def test_A8_eleven_read_as_two_letters(self):
        self.assertEqual(starts(['9.', '-', '10.', '-', 'ii.', '-', '12.', '-'], 12), ['9', '10', '11', '12'])

    def test_C1_times_decimals_thousands_fractions_dates(self):
        for text in ('2:30', '2.30', '3.5', '2,000', '2/3', '2x', '2%', '2nd', '2+3', '5cm', '12/3/26', '-3', '1947'):
            self.assertEqual(starts(['1.', '-', text, '-', '4.', '-'], 30), ['1', '4'], text)
        for text in ('2: the', '2, the', '2.the'):
            self.assertEqual(starts(['1.', '-', text, '-', '4.', '-'], 30), ['1', '2', '4'], text)

    def test_B5_a_part_the_paper_does_not_have(self):
        paper = ['23', '24a', '25']
        self.assertEqual(starts(['23.', '-', '24.', '-', '25(a).', '-'], paper), ['23', '24a', '25'])           # a real sheet
        self.assertEqual(starts(['23.', '-', '24(a)', '-', '25 (b)', '-'], paper), ['23', '24a', '25'])
        self.assertEqual(starts(['23.', '-', '24.', '-', '25a', '-'], paper), ['23', '24a'])                   # "25a + 3b" is algebra
        self.assertEqual(starts(['23.', '-', '24.', '-', '25(x)', '-'], paper), ['23', '24a'])                 # 25 times x

    def test_C1_an_answer_that_begins_with_x_squared(self):
        self.assertEqual(starts(['21=Mean =', '-', '22=x2-7', '-', '23.', '-'], 25), ['21', '22', '23'])        # the real maths sheet
        self.assertEqual(starts(['21.', '-', '7=x 3 = 21', '-', '23.', '-'], 25), ['21', '23'])                  # 7 times 3
        self.assertEqual(starts(['21.', '-', '22=x 3 = 66', '-', '22.', '-'], 25), ['21', '22'])                 # 22 is written below
        self.assertEqual(keys(['21.', '-', '22=x 3 = 66', '-', '22.', '-'], 25), ['21', '21', '21', '21', '22', '22'])

    def test_C3_points_written_another_way_than_the_questions(self):
        sheet = ['9)', '-', '10)', '1.', '2.', '-', '1)', '-', '2)', '-']                        # 9 and 10 first; "1." "2." are points
        self.assertEqual(keys(sheet, 10), ['9', '9', '10', '10', '10', '10', '1', '1', '2', '2'])
        sheet = ['1)', '1.', '2.', '3)', '-', '4)', '-']                                         # "3)" is not the third point
        self.assertEqual(keys(sheet, 5), ['1', '1', '1', '3', '3', '4', '4'])
        sheet = ['Q4', '1.', '2.', '3.', '4.', 'Q5', '-', 'Q6']
        self.assertEqual(keys(sheet, 6), ['4', '4', '4', '4', '4', '5', '5', '6'])

    def test_C3_points_that_run_on_into_the_next_answers(self):
        sheet = ['1.', '-', '2.', '-', '3.', '1.', '2.', '3.', '4.', '-', '-', '5.', '-']        # three points under 3, then 4 and 5
        self.assertEqual(keys(sheet, 6), ['1', '1', '2', '2', '3', '3', '3', '3', '4', '4', '4', '5', '5'])
        self.assertEqual(notes(sheet, 6)[8], 'not sure this answer starts here')

    def test_C3_points_past_the_question_stay_points_when_the_answers_come_later(self):
        sheet = ['1.', '-', '2.', '1.', '2.', '3.', '4.', '3.', '-', '4.', '-', '5.', '-']
        self.assertEqual(keys(sheet, 6), ['1', '1', '2', '2', '2', '2', '2', '3', '3', '4', '4', '5', '5'])
        sheet = ['1.', '-', '2.', '1.', '2.', '3.', '4.', '5.', '3.', '-', '5.', '-', '6.']      # 4 left out: point 4 is not answer 4
        self.assertEqual(starts(sheet, 6), ['1', '2', '3', '5', '6'])

    def test_C3_two_lists_on_one_sheet(self):
        sheet = ['1.', '-', '2.', '-', '3.', '1.', '2.', '3.', '4.', '-', '5.', '-', '6.', '-', '7.', '1.', '2.', '3.', '4.', '-', '8.', '-']
        self.assertEqual(starts(sheet, 8), ['1', '2', '3', '4', '5', '6', '7', '8'])
        self.assertEqual(keys(sheet, 8)[14:20], ['7'] * 6)

    def test_C6_a_little_inside_counts_in_the_run_far_inside_never(self):
        self.assertEqual(starts(['1.', '-', '~2.', '-', '3.', '-'], 5), ['1', '2', '3'])
        self.assertEqual(starts(['1.', '-', '>2.', '-', '3.', '-'], 5), ['1', '3'])

    def test_D3_a_whole_section_answered_first(self):
        sheet = ['6.', '-', '7.', '-', '8.', '-', '1.', '-', '2.', '-', '3.', '-']
        self.assertEqual(starts(sheet, 8), ['6', '7', '8', '1', '2', '3'])
        self.assertEqual(notes(sheet, 8)[6], 'out of order')

    def test_D6_the_next_number_written_twice(self):
        sheet = ['22.', '-', '23.', '-', '25.', '-', '25.', '-']
        self.assertEqual(starts(sheet, 25), ['22', '23', '24', '25'])
        self.assertEqual(notes(sheet, 25)[4], 'repaired from 25')

    def test_D7_two_unread_numbers_for_two_missing_questions(self):
        self.assertEqual(starts(['1.', '-', '?', '-', '?', '-', '4.', '-'], 5), ['1', '2', '3', '4'])

    def test_D7_never_a_guess(self):
        self.assertEqual(starts(['1.', '-', '2.', '-', '?', '-'], 5), ['1', '2'])                 # at the end of the sheet
        self.assertEqual(starts(['1.', '-', '?', '-', '4.', '-'], 5), ['1', '4'])                 # one line, two questions missing

    def test_nothing_to_find(self):
        self.assertEqual(keys(['-', '-', '-'], 5), [None, None, None])
        self.assertEqual(keys([], 5), [])
        self.assertEqual(keys(['?', '-', '?', '-'], 3), [None] * 4)
        self.assertEqual(starts(['3.', '-'], 5), ['3'])


if __name__ == '__main__':
    unittest.main()
