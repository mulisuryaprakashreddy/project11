import unittest
from fastapi import HTTPException
import engine
import handwriting
import question_count
import server


def rows(*keys):
    return [dict(id=k, key=k) for k in keys]


def answer(tag):
    return dict(tag=tag, label=tag, row=None, review=[])


class QuestionCount(unittest.TestCase):
    def test_optional_validated(self):
        self.assertIsNone(server.parse_count(" "))
        self.assertEqual(server.parse_count(" 25 "), 25)
        self.assertEqual(server.parse_count("999"), 999)
        for value in ("0", "-3", "1.5", "1000", "12e1", "x"):
            with self.assertRaises(HTTPException):
                server.parse_count(value)

    def test_blank_preserves_printed_labels(self):
        keys, info = question_count.plan(rows("MAIN/7","MAIN/83"), None)
        self.assertEqual(keys, ["MAIN/7","MAIN/83"])
        self.assertIsNone(info)

    def test_range_changes_reader_candidates_without_inventing_row(self):
        paper = rows("MAIN/1", "MAIN/83", "MAIN/3")
        keys, info = question_count.plan(paper, 3)
        known = {key.split("/",1)[1] for key in keys}
        self.assertEqual(known, {"1","2","3"})
        self.assertEqual(info["outside"], ["83"])
        self.assertEqual(info["missing"], ["2"])
        self.assertIsNone(handwriting.label("83.",known))
        self.assertEqual(handwriting.label("2.",known)[0], "2")
        work = [answer("83"), answer("2"), answer("3"), answer("1")]
        question_count.match_student(work,paper,info,engine.match)
        self.assertEqual([a["row"] for a in work], [None,None,"MAIN/3","MAIN/1"])
        self.assertTrue(work[0]["review"] and work[1]["review"])

    def test_out_of_order_and_omissions(self):
        paper=rows("A/1","A/2","B/3")
        _,info=question_count.plan(paper,3)
        work=[answer("3"),answer("1")]
        question_count.match_student(work,paper,info,engine.match)
        self.assertEqual([a["row"] for a in work],["B/3","A/1"])

    def test_subparts(self):
        keys=["MAIN/1","MAIN/2/a","MAIN/2/b"]
        planned,info=question_count.plan(rows(*keys),2)
        self.assertEqual(keys,planned)
        self.assertFalse(info["missing"] or info["outside"])

    def test_restart_or_letters(self):
        for keys in (["A/1","B/1"],["MAIN/i","MAIN/ii"]):
            original,info=question_count.plan(rows(*keys),2)
            self.assertFalse(info["active"])
            self.assertEqual(original,keys)

