import unittest
from unittest.mock import patch
import numpy as np

import number_match
from number_lab.joint import stable_claims


class NumberEvidence(unittest.TestCase):
    def test_joint_assignment_and_abstention(self):
        options = {0: {'4': .61, '6': .57}, 1: {'4': .60}, 2: {'2': .46, '8': .45}}
        self.assertEqual(dict(stable_claims(options)), {1: '4', 0: '6'})
        self.assertEqual(dict(stable_claims({0: {'4': .8}, 1: {'4': .8}})), {})

    def test_recognition_only(self):
        for known, total, text, expected in [
            (set(), None, '3', '35'), ({'3'}, None, '3', '3'),
            (set(), 20, '3', '3'), (set(), None, '3)', '3')]:
            item = dict(box=[2,2,9,10], tag='3', read=text, _known_numbers=known)
            with patch.object(number_match, 'label_ink', return_value=np.ones((8,8))), \
                 patch.object(number_match, 'scores', return_value=[{'35': .99}]*3):
                number_match.collect(dict(_number_range=total), item, np.ones((15,15,3)))
            self.assertEqual(item['tag'], expected)
            self.assertEqual(item['box'], [2,2,9,10])
            self.assertEqual('_votes' in item, bool(total))

    def test_joined_digits_require_ocr(self):
        for text, expected in [('42.', '42'), ('12. \xb7 42.', '12')]:
            g = dict(tag='42', label='42', review=[], read=text,
                     _votes=[{'2': .85}, {'12': .99}, {'1': .76}])
            number_match.resolve([g], [dict(key='MAIN/12')], 20)
            self.assertEqual(g['tag'], expected)
            self.assertTrue(g['review'])
