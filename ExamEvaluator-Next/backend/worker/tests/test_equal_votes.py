import unittest
from unittest.mock import patch
import numpy as np
import engine
import handwriting
import number_match
import question_count


def answer(raw, labels, confidence=.95):
    return dict(tag=raw, label=raw, page=1, review=[], row=None,
                _ballots=[{t: confidence} if t else {} for t in labels])


def match(work, counted=True):
    rows = [dict(id=str(n), key=f"MAIN/{n}") for n in range(1, 26)]
    info = dict(active=True, total=25) if counted else None
    question_count.match_student(work, rows, info, engine.match)
    return [g['row'] for g in work]


class EqualVotes(unittest.TestCase):
    def test_wrong_unique_ocr_can_be_overturned(self):
        for counted in [False, True]:
            item = dict(tag='7', box=[2,2,9,10], reason=[], section='',
                        _known_numbers={'1','7'}, _ocr=[{'7':.99}]*2)
            page = dict(page=1,w=20,h=20,notes=[],_number_range=25 if counted else None)
            with patch.object(number_match,'label_ink',return_value=np.ones((8,8))), \
                 patch.object(number_match,'scores',return_value=[{'1':.94}]*3):
                number_match.collect(page,item,np.ones((20,20,3)))
            g=handwriting.crop_record(page,[0,0,20,20],item)
            self.assertEqual(match([g],counted),['1'])
            self.assertIn('7 -> 1',g['read'])
            self.assertTrue(g['review'])
            self.assertNotIn('_ballots',g)
            self.assertNotIn('_votes',g)

    def test_any_three_models_can_win(self):
        from itertools import combinations
        for ids in combinations(range(5),3):
            g=answer('6',['5' if n in ids else '6' for n in range(5)])
            self.assertEqual(match([g]),['5'])

    def test_repeated_views_count_only_once(self):
        votes=handwriting.ocr_ballots([('3.',.81),('7.',.9),('7.',.88)],
                                      [('3.',.87),('7.',.88)]*3,{'3','7'})
        self.assertEqual(votes,[{'3':.87},{'7':.9}])

    def test_tie_short_crop_and_low_confidence(self):
        for g in [answer('9','99118'),answer('23',['23','23','2','2','2']),
                  answer('7','77111',.53)]:
            original=g['tag']
            self.assertEqual(match([g]),[original])
            self.assertTrue(g['review'])

    def test_reserved_and_competing_targets(self):
        self.assertEqual(match([answer('3','33111'),answer('1','11111')]),['3','1'])
        self.assertEqual(match([answer('3','33111'),answer('2','22111')]),['3','2'])
