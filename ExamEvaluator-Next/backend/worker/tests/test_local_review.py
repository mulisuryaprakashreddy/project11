"""No network, personal documents or installed Ollama needed for these tests."""

import unittest
from unittest.mock import patch

from PIL import Image

import handwriting as hw
import suggestions as ai


def anchor(tag, x=10, y=20, **more):
    return dict(tag=tag, box=[x, y, x + 30, y + 15], reason=[], **more)


def region(tag, page, rect):
    return dict(
        tag=tag,
        label=tag,
        rect=rect,
        page=page,
        review=[] if tag else ["Possible continuation or unlabelled work"],
    )


class Numbers(unittest.TestCase):
    def test_skip_without_support(self):
        hits = [anchor("5"), anchor("", y=70, digits={}), anchor("7", y=120)]
        self.assertEqual(
            [a["tag"] for a in hw.resolve_numbers(hits, 25, ())], ["5", "7"]
        )

    def test_consistent_weak_digits(self):
        hits = [
            anchor("30"),
            anchor("", y=70, digits={"31": [0.59, 0.56], "3": [0.42]}),
            anchor("32", y=120),
        ]
        result = hw.resolve_numbers(hits, 25, ())
        self.assertEqual(result[1]["tag"], "31")
        self.assertIn("Verify isolated number", result[1]["reason"])

    def test_strong_out_of_sequence(self):
        hits = [anchor("12"), anchor("14", y=70), anchor("13", y=120)]
        self.assertEqual(
            [g["tag"] for g in hw.resolve_numbers(hits, 25, ())], ["12", "14", "13"]
        )

    def test_list_item(self):
        hits = [anchor("18"), anchor("3", x=25, y=56), anchor("19", y=120)]
        self.assertEqual(
            [g["tag"] for g in hw.resolve_numbers(hits, 25, {"3"})], ["18", "19"]
        )

    def test_explicit_repeated_answer(self):
        hits = [
            anchor("18"),
            anchor("3", x=25, y=56, explicit=True),
            anchor("19", y=120),
        ]
        self.assertEqual(
            [g["tag"] for g in hw.resolve_numbers(hits, 25, {"3"})], ["18", "3", "19"]
        )

    def test_orientation(self):
        def lines(a, b):
            return [dict(box=[75, 60, 680, 110], reads=[(a, 0.95), (b, 0.91)])]

        self.assertGreater(
            hw.orientation_score(lines("Q4", "4."), 780),
            hw.orientation_score(lines("", "9"), 780),
        )

    def test_link_on_evidence_only(self):
        prev = region("6", 1, [0.04, 0.68, 0.87, 0.92])
        lead = region("", 2, [0.12, 0.05, 0.9, 0.22])
        p = dict(
            w=1000,
            h=1000,
            lines=[
                dict(box=[130, y, 800, y + 30], reads=[("words", 0.7)])
                for y in (65, 130)
            ],
        )
        hw.link_continuation([prev], [lead, region("9", 2, [0.02, 0.3, 0.8, 0.8])], p)
        self.assertEqual(lead["tag"], "")
        hw.link_continuation([prev], [lead, region("7", 2, [0.02, 0.3, 0.8, 0.8])], p)
        self.assertEqual(lead["tag"], "6")
        self.assertTrue(lead["review"])

    def test_do_not_attach_unnumbered_drawing(self):
        lead = region("", 2, [0.12, 0.05, 0.9, 0.22])
        hw.link_continuation(
            [region("4", 1, [0.04, 0.68, 0.87, 0.92])],
            [lead, region("5", 2, [0.02, 0.3, 0.8, 0.8])],
            dict(w=1000, h=1000, lines=[]),
        )
        self.assertEqual(lead["tag"], "")


class Suggestion(unittest.TestCase):
    def setUp(self):
        self.images = {
            k: ai.panel([Image.new("RGB", (160, 50), col)])
            for k, col in zip("qks", ["white", "blue", "grey"])
        }

    def sample(self, score, subject="math", decline=False):
        outputs = [
            dict(reading="two", unclear=False),
            dict(expected="three", reason="different", abstain=decline, score=score),
        ]
        with (
            patch.object(ai, "check_model"),
            patch.object(ai, "ask", side_effect=outputs) as mock,
        ):
            result = ai.evaluate(self.images, 2, subject)
            self.assertEqual(mock.call_args_list[0].args[1], [self.images["s"]])
            return result

    def test_valid_zero(self):
        self.assertEqual(self.sample(0)["score"], 0)

    def test_partial(self):
        self.assertEqual(self.sample(1.5)["score"], 1.5)

    def test_boundaries(self):
        for value in [False, -0.1, 2.1, 1.234, float("nan"), "1"]:
            self.assertIsNone(self.sample(value)["score"])
        self.assertIsNone(self.sample(1, "choice")["score"])

    def test_abstain(self):
        self.assertIsNone(self.sample(1, decline=True)["score"])

    def test_unclear_is_not_zero(self):
        with (
            patch.object(ai, "check_model"),
            patch.object(ai, "ask", return_value=dict(reading="", unclear=True)) as ask,
        ):
            self.assertIsNone(ai.evaluate(self.images, 1, "language")["score"])
            self.assertEqual(ask.call_count, 1)

    def test_never_forward_to_remote(self):
        with patch.object(
            ai,
            "request",
            return_value=dict(remote_host="remote", capabilities=["vision"]),
        ) as req:
            with self.assertRaises(ai.Unavailable):
                ai.evaluate(self.images, 1, "science")
            self.assertEqual(req.call_count, 1)
            self.assertNotIn("images", req.call_args.args[1])

    def test_malformed_answer(self):
        with patch.object(
            ai, "request", return_value={"message": {"content": "not json"}}
        ):
            with self.assertRaises(ai.Unavailable):
                ai.ask("test", [], {}, 10)

    def test_teacher_reading_skips_initial_ocr(self):
        response = dict(expected="Any two", reason="Two items", abstain=False, score=2)
        with (
            patch.object(ai, "check_model"),
            patch.object(ai, "ask", return_value=response) as ask,
        ):
            result = ai.evaluate(self.images, 2, "general", verified="first and second")
        self.assertEqual(ask.call_count, 1)
        self.assertIn("first and second", ask.call_args.args[0])
        self.assertEqual(result["score"], 2)
        self.assertEqual(result["reading"], "first and second")

    def test_shared_heading(self):
        import digital

        self.assertTrue(
            digital.INSTRUCTION.fullmatch("Fill in the blanks with suitable words :")
        )
        self.assertFalse(
            digital.INSTRUCTION.fullmatch(
                "Fill in the blank with a word that means tree."
            )
        )

    def test_list_quota(self):
        q = "8. Name any three prime colours."
        k = "8. Any three: red, blue, green, cyan, yellow"
        self.assertEqual(ai.simple_list(q, k, "8. blue, green and red", 3)["score"], 3)
        self.assertIsNone(ai.simple_list(q, k, "blue and green", 3)["score"])
        self.assertIsNone(ai.simple_list(q, k, "blue, blue, red", 3)["score"])
        self.assertIsNone(ai.simple_list(q, k, "blue, green, gray", 3))
        self.assertIsNone(
            ai.simple_list(q.replace("Name", "Explain"), k, "red, blue, green", 3)
        )
        self.assertIsNone(
            ai.simple_list(q, k.replace("three", "four"), "red, blue, green", 3)
        )
        self.assertIsNone(ai.simple_list(q, k, "red, blue, yellow", 3))
        self.assertEqual(ai.quota("Write any 4 examples."), 4)

    def test_limits_prompt_for_nonliteral_questions(self):
        response = dict(expected="Any four", reason="Two ideas", abstain=False, score=2)
        with (
            patch.object(ai, "check_model"),
            patch.object(ai, "ask", return_value=response) as ask,
        ):
            ai.evaluate(
                self.images,
                4,
                "general",
                verified="Two ideas",
                question="Explain any four things.",
                key="Any four: A, B, C, D, E",
            )
            self.assertIn("Only 4 distinct valid points", ask.call_args.args[0])
