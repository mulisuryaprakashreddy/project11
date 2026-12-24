"""Fast offline regressions for geometry, matching and the bundled PDF pair."""

from pathlib import Path
import tempfile
import unittest
import shutil
import numpy as np
import cv2
import engine
import readers
import segment

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"


def line(x, y, t):
    return dict(box=[x, y, x + 120, y + 24], reads=[(t, 0.99)], via="pdf")


def metadata(lines):
    return dict(page=1, lines=lines, layout=[], w=900, h=1200, photo=False)


class Capture(unittest.TestCase):
    def test_files(self):
        for name in readers.NAMES.values():
            readers.verify(name)

    def test_parse(self):
        for raw, key in [
            ("Q. No. 5", "5"),
            ("Q. 02 (a) (ii)", "2/a/ii"),
            ("1. A poet", "1"),
            ("Ans. 2(b)", "2/b"),
            ("Q10.", "10"),
            ("③", "3"),
            ("२(a)", "2/a"),
            ("उत्तर ४", "4"),
            ("2. a) Part", "2/a"),
        ]:
            self.assertEqual(segment.parse(raw)[0], key)
        for s in [
            "2x + 3",
            "3.14",
            "2H2 + O2",
            "2/3",
            "2 cm",
            "Page 1",
            "2025",
            "[2 marks]",
            "1 + 2",
        ]:
            self.assertIsNone(segment.parse(s, "s"), s)

    def test_multiple_answers(self):
        q = [
            dict(label=tag, tag=tag.split("/", 1)[1], maximum=None, review=[])
            for tag in ["A/1", "A/2/a", "A/2/b", "A/3", "B/1"]
        ]
        rows = engine.build_rows(q)
        a = [
            dict(
                tag=tag.split("/", 1)[1] if tag.startswith("A") else tag,
                label=tag,
                row=None,
                review=[],
            )
            for tag in ["A/3", "", "1", "A/2/a", "A/2/a", "A/2"]
        ]
        engine.match(a, rows)
        self.assertEqual(a[0]["row"], rows[3]["id"])
        self.assertIsNone(a[1]["row"])
        self.assertIsNone(a[2]["row"])
        self.assertEqual(a[3]["row"], rows[1]["id"])
        self.assertTrue(a[4]["review"])
        self.assertIsNone(a[5]["row"])
        self.assertTrue(all(r["score"] is None for r in rows))

    def test_two_columns_and_picture(self):
        p = metadata(
            [
                line(40, 75, "Q1. Graph"),
                line(495, 75, "Q3. Draw"),
                line(40, 560, "Q2. Solve"),
                line(495, 560, "Q4. Write"),
            ]
        )
        im = np.full((1200, 900, 3), 255, np.uint8)
        cv2.rectangle(im, (48, 155), (420, 480), (45, 30, 20), 3)
        parts, *_ = segment.segment(p, im, "q", "", "", [], set(), "auto")
        self.assertEqual([g["label"] for g in parts], ["1", "2", "3", "4"])
        self.assertGreater(parts[0]["rect"][3], 480 / 1200)
        self.assertLess(parts[0]["rect"][2], 495 / 900)

    def test_unlabelled_sketch_retained(self):
        p = metadata([line(50, 650, "Q1. Solve")])
        im = np.full((1200, 900, 3), 255, np.uint8)
        cv2.circle(im, (325, 200), 110, (0, 0, 0), 3)
        regs, *_ = segment.segment(p, im, "s", "", "", ["A/1"], set(), "auto")
        self.assertEqual([g["tag"] for g in regs], ["", "1"])
        self.assertLess(regs[0]["rect"][3], regs[1]["rect"][1])

    def test_compact_key(self):
        p = metadata([line(40, 75, "1–C, 2–A, 3–D")])
        regs, *_ = segment.segment(
            p, np.full((1200, 900, 3), 255, np.uint8), "k", "", "", [], set(), "auto"
        )
        self.assertEqual([g["label"] for g in regs], ["1", "2", "3"])

    def test_single_uncertain_digit_is_not_a_boundary(self):
        stroke = line(90, 90, "1")
        stroke.update(via="ocr", reads=[("1", 0.56), ("/", 0.84)])
        p = metadata([stroke, line(40, 430, "Q1. Solve")])
        starts, *_ = segment.anchors(p, "s", "", "", ["A/1"], set())
        self.assertEqual([a["tag"] for a in starts], ["1"])
        self.assertEqual(starts[0]["box"][1], 430)

    def test_ambiguous_read(self):
        l = line(20, 100, "Q3.")
        l.update(via="ocr", reads=[("Q3.", 0.91), ("Q8.", 0.93)])
        p = metadata([l])
        regs, *_ = segment.segment(
            p,
            np.full((1200, 900, 3), 255, np.uint8),
            "s",
            "",
            "",
            ["A/3", "A/8"],
            set(),
            "auto",
        )
        engine.match(regs, [dict(key="A/3", id=1), dict(key="A/8", id=2)])
        self.assertIn("Readers disagree", regs[0]["review"])
        self.assertIsNone(regs[0]["row"])

    def test_choices_stay_together(self):
        p = metadata(
            [
                line(30, 100, "Q1. Pick one"),
                line(42, 180, "(a) East"),
                line(42, 240, "(b) West"),
                line(42, 300, "(c) North"),
                line(42, 380, "(d) South"),
            ]
        )
        a, *_ = segment.anchors(p, "q", "", "", [], set())
        self.assertEqual(len(a), 1)

    def test_original_pair(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            for i, r in enumerate("qk", 1):
                shutil.copyfile(next(EXAMPLES.glob(f"0{i}*.pdf")), d / (r + ".pdf"))
            _, q = engine.process(d, "q", {"mode": "manual"}, [], lambda *a: None)
            rows = engine.build_rows(q)
            _, k = engine.process(
                d, "k", {"mode": "manual"}, [r["key"] for r in rows], lambda *a: None
            )
            engine.match(k, rows)
            self.assertEqual(
                [r["label"] for r in rows], ["A/1", "A/2/a", "A/2/b", "A/3"]
            )
            self.assertEqual([r["maximum"] for r in rows], [2, 3, 2, 3])
            self.assertEqual(
                [g["row"] for g in k], [rows[i]["id"] for i in [1, 2, 0, 3]]
            )
            self.assertGreater(q[-1]["rect"][3], 0.84)
            self.assertLess(q[-1]["rect"][3], 0.91)


if __name__ == "__main__":
    unittest.main()
