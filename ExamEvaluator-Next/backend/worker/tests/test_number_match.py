import unittest
from unittest.mock import patch
import numpy as np
import engine
import question_count
import number_match


def response(tag, dist, page=1):
    return dict(tag=tag, label=tag, review=[], page=page, row=None, _votes=[dist]*3)


def run(work, total=30):
    rows = [dict(key=f"MAIN/{i}",id=str(i)) for i in range(1,total+1)]
    question_count.match_student(work, rows, dict(total=total,active=True),engine.match)
    return [g["row"] for g in work]


class Conflicts(unittest.TestCase):
    def test_range_and_occupied(self):
        a=response("83",{"83":.44,"13":.32,"23":.24})
        b=response("13",{"13":.98},page=2)
        self.assertEqual(run([a,b]),["23","13"])
        self.assertIn("83 -> 23",a["read"])
        self.assertTrue(a["review"])

    def test_duplicate_order_independent(self):
        for reverse in [False,True]:
            weak=response("7",{"1":.45,"7":.55})
            sure=response("7",{"7":.99},page=2)
            run([sure,weak] if reverse else [weak,sure])
            self.assertEqual((weak["row"],sure["row"]),("1","7"))

    def test_no_gap_guess(self):
        a=response("83",{"83":.99})
        self.assertEqual(run([a],3),[None])
        self.assertTrue(a["review"])

    def test_no_overwrite(self):
        a=response("83",{"13":.5,"23":.5})
        self.assertEqual(run([a,response("13",{"13":1}),response("23",{"23":1})]),[None,"13","23"])

    def test_tied_alternatives(self):
        self.assertEqual(run([response("83",{"13":.45,"23":.45})]),[None])

    def test_competing_claims(self):
        strong=response("83",{"13":.97})
        weak=response("93",{"13":.61,"23":.36})
        self.assertEqual(run([weak,strong]),["23","13"])

    def test_one_reader_insufficient(self):
        a=response("87",{})
        a["_votes"][0]={"17":.99}
        self.assertEqual(run([a]),[None])

    def test_continuation(self):
        lead=response("7",{"7":.98})
        rest=response("7",{"1":.99},page=2)
        rest["review"]=["Verify continuation from preceding page"]
        self.assertEqual(run([lead,rest]),["7","7"])

    def test_subparts_untouched(self):
        a=response("2/a",{"1":.99})
        question_count.match_student([a],[dict(id="a",key="MAIN/2/a")],dict(active=True,total=2),engine.match)
        self.assertEqual(a["row"],"a")
        self.assertNotIn("_votes",a)

    def test_alternatives(self):
        p=np.zeros((2,10))
        p[0,[8,1,2]]=[.44,.32,.24]
        p[1,3]=.98
        self.assertEqual(number_match.alternatives(p),{"83":.44,"13":.32,"23":.24})


    def test_only_remaining_range_candidate_needs_review(self):
        a=response("83",{"83":.95})
        self.assertEqual(run([a,response("13",{"13":.98})]),["23","13"])
        self.assertIn("range-based suggestion",a["review"][0])
        self.assertIn("13, 23",a["read"])

    def test_low_confidence_owner_not_enough(self):
        a=response("83",{"83":.95})
        self.assertEqual(run([a,response("13",{"13":.42})]),[None,"13"])

    def test_two_candidates_cannot_take_same_empty_slot(self):
        a=response("83",{"83":1})
        b=response("93",{"93":1})
        self.assertEqual(run([a,b,response("13",{"13":1})]),[None,None,"13"])

    def test_strong_challenger_beats_disputed_existing_label(self):
        weak=response("13",{"13":.3,"23":.65})
        weak["review"]=["Check conflicting digit"]
        self.assertEqual(run([weak,response("83",{"13":.97})]),["23","13"])

    def test_wrong_section_never_reassigned(self):
        a=response("83",{"13":1})
        a["label"]="A/83"
        question_count.match_student([a],[dict(id="target",key="B/13")],dict(active=True,total=30),engine.match)
        self.assertIsNone(a["row"])

    def test_range_correction_does_not_call_models_again(self):
        a=response("83",{"83":1})
        with patch.object(number_match,'scores',side_effect=AssertionError):
            self.assertEqual(run([a,response("23",{"23":.99})]),["13","23"])
