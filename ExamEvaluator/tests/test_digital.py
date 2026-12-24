"""Synthetic boundary checks use unrelated numbering, subjects and dimensions."""

import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np

import digital
import engine
import readers
import vision

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"


def line(x, y, text, width=180):
    return {"box": [x, y, x + width, y + 22], "reads": [(text, 1.0)], "via": "pdf"}


def capture(lines, role="q", known=(), pictures=(), rules=(), page=1):
    p = {"page": page, "lines": lines, "pictures": pictures, "w": 1000, "h": 1350}
    im = np.full((1350, 1000, 3), 255, np.uint8)
    for x, y, r, b in [l["box"] for l in lines] + list(pictures):
        cv2.rectangle(im, (x, y + 2), (r - 1, b - 3), (30, 30, 30), -1)
    for y in rules:
        for x, r in [(70, 530), (530, 768), (768, 943)]:
            cv2.line(im, (x, y), (r, y), (80, 80, 80), 2)
    regs, _ = digital.split(p, im, role, "", known, set(), "auto")
    return regs


class Digital(unittest.TestCase):
    def test_choice_lanes_marks_and_either_or(self):
        lines = [
            line(90, 50, "SECTION C"),
            line(90, 120, "41. Identify a liquid."),
            line(90, 185, "(A) Ice"),
            line(350, 185, "(B) Oil"),
            line(640, 185, "(C) Gas"),
            line(90, 302, "42. (a) Draw a cell."),
            line(445, 450, "OR"),
            line(90, 505, "(b) Draw a leaf."),
            line(90, 770, "43. Name two mammals."),
        ]
        lines.extend(
            line(906, y, t, 14) for y, t in [(120, "2"), (302, "5"), (770, "3")]
        )
        out = capture(lines)
        self.assertEqual([g["label"] for g in out], ["C/41", "C/42", "C/43"])
        self.assertEqual([g["maximum"] for g in out], [2, 5, 3])
        self.assertGreater(out[0]["rect"][3] * 1350, 205)
        self.assertGreater(out[1]["rect"][3] * 1350, 525)
        for a, b in zip(out, out[1:]):
            self.assertLessEqual(a["rect"][3], b["rect"][1])

    def test_inline_object_starts_above_the_number(self):
        lines = [
            line(62, 95, "31) Identify the molecule."),
            line(62, 314, "32.", 29),
            line(99, 287, "Label", 56),
            line(62, 405, "33. Write its formula."),
        ]
        out = capture(lines, pictures=[[165, 267, 340, 333]])
        self.assertEqual(len(out), 3)
        self.assertLess(out[1]["rect"][1] * 1350, 267)
        self.assertGreater(out[1]["rect"][3] * 1350, 333)
        self.assertLess(out[0]["rect"][3] * 1350, 267)

    def test_ruled_rubric(self):
        lines = [
            line(80, 110, "61. Result [2]"),
            line(86, 156, "(i) procedure"),
            line(310, 156, "[1]"),
            line(800, 110, "3", 16),
            line(80, 355, "62.", 35),
            line(150, 301, "(i) Diagram"),
            line(90, 400, "(ii) Label [2]"),
            line(830, 303, "1+2", 55),
            line(80, 567, "63. (D)"),
        ]
        out = capture(lines, "k", ["C/61", "C/62", "C/63"], rules=[80, 260, 497, 625])
        self.assertEqual([g["tag"] for g in out], ["61", "62", "63"])
        self.assertTrue(260 < out[1]["rect"][1] * 1350 < 301)
        self.assertTrue(420 < out[1]["rect"][3] * 1350 < 497)

    def test_graphic_straddling_two_columns_is_retained(self):
        lines = [
            line(50, 105, "Q6. Observe."),
            line(550, 105, "Q8. Explain."),
            line(50, 570, "Q7. Draw."),
            line(550, 570, "Q9. Compute."),
        ]
        out = capture(lines, pictures=[[300, 230, 670, 380]])
        copies = [g for g in out if not g["tag"]]
        self.assertEqual(len(copies), 1)
        self.assertLess(copies[0]["rect"][0], 0.3)
        self.assertGreater(copies[0]["rect"][2], 0.67)

    def test_compact_choices(self):
        native = vision.native_lines(
            [
                (45, 65, 87, 85, "7-A,"),
                (98, 65, 162, 85, "8-C,"),
                (176, 65, 246, 85, "9-D"),
            ]
        )
        for lines in [
            native,
            [line(40, 100, "7-A"), line(362, 100, "8-C"), line(851, 100, "9-D", 60)],
        ]:
            out = capture(lines, "k", ["B/7", "B/8", "B/9"])
            self.assertEqual([g["tag"] for g in out], ["7", "8", "9"])
            self.assertTrue(all(g["review"] for g in out))
            self.assertLessEqual(out[0]["rect"][2], out[1]["rect"][0])

    def test_declarations_flag_inconsistencies(self):
        info = digital.declarations(
            [
                line(50, 50, "This paper contains 9 questions."),
                line(50, 105, "Total marks 18"),
            ]
        )
        self.assertEqual(
            len(digital.check_rows([{"key": "A/1", "maximum": 2}], info)), 2
        )

    def test_unnumbered_and_shared_material_visible(self):
        for lines in [
            [line(88, 200, "Discuss the premise.")],
            [
                line(88, 200, "Read the following passage:"),
                line(88, 680, "Q3. Explain the title."),
            ],
        ]:
            out = capture(lines)
            self.assertFalse(out[0]["tag"])
            self.assertTrue(out[0]["review"])
            self.assertLess(out[0]["rect"][1] * 1350, 202)

    def test_two_column_pdf_and_section_reset_without_student_or_ocr(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(
                readers, "model", side_effect=AssertionError("Unexpected inference")
            ) as model,
        ):
            d = Path(tmp)
            for i, r in enumerate("qk", 1):
                shutil.copyfile(
                    next((EXAMPLES / "two-columns").glob(f"0{i}*.pdf")),
                    d / (r + ".pdf"),
                )
            engine.write(d / "options.json", {"name": "Pair", "mode": "balanced"})
            engine.run(d)
            data = json.loads((d / "state.json").read_text())
            self.assertEqual(data["pages"]["s"], [])
            self.assertEqual(
                [r["label"] for r in data["rows"]],
                ["A/1", "A/2", "A/3", "A/4", "A/5/a", "A/5/b", "B/1", "B/2"],
            )
            for row in data["rows"]:
                self.assertEqual(
                    [g["role"] for g in data["regions"] if g["row"] == row["id"]],
                    ["q", "k"],
                )
            self.assertEqual(len(data["regions"]), 16)
            model.assert_not_called()


class PatternTests(unittest.TestCase):
    def test_other_numbering_language(self):
        lines = [
            line(61, 90, "Aufgabe 52. Bestimme den Wert."),
            line(61, 120, "Begründe die Antwort."),
            line(61, 152, "Teilaufgabe [2.5"),
            line(61, 184, "points]"),
            line(61, 400, "Aufgabe 53. Zeichne. [4]"),
        ]
        regs = capture(lines)
        self.assertEqual(
            [(g["tag"], g["maximum"]) for g in regs], [("52", 2.5), ("53", 4)]
        )

    def test_equation_does_not_steal_id(self):
        lines = [
            line(42, 130, "Ans. 9"),
            line(42, 182, "9 − q = 0"),
            line(42, 280, "Ans. 10"),
            line(42, 318, "9 ± r"),
            line(42, 364, "9 × s"),
        ]
        self.assertEqual(
            [g["tag"] for g in capture(lines, "k", ["A/9", "A/10"])], ["9", "10"]
        )

    def test_single_letter_inside_roman_series(self):
        labels = ["XII", "X", "IX", "XI"]
        regs = capture(
            [line(60, 150 + n * 200, s + ") Response") for n, s in enumerate(labels)],
            "k",
            ["A/" + s for s in labels],
        )
        self.assertEqual([g["tag"] for g in regs], labels)

    def test_primary_letters_and_choice_lists(self):
        labels = ["C", "D", "E"]
        regs = capture(
            [
                line(60, 160 + n * 150, t + ". Define this term. [2]")
                for n, t in enumerate(labels)
            ]
        )
        self.assertEqual([g["tag"] for g in regs], labels)
        self.assertEqual(
            len(
                capture(
                    [
                        line(60, 110, "Q8. Select one"),
                        line(60, 250, "A. A verb"),
                        line(60, 335, "B. A noun"),
                    ]
                )
            ),
            1,
        )

    def test_step_numbers_stay_with_parent(self):
        lines = [
            line(60, 100, "Question 8. Explain"),
            line(65, 190, "(i) Identify"),
            line(65, 280, "(ii) Apply"),
            line(65, 370, "(iii) Evaluate"),
        ]
        self.assertEqual([g["tag"] for g in capture(lines)], ["8"])

    def test_wide_answer_strip(self):
        ids = ["12", "13", "14", "15", "16"]
        regs = capture(
            [
                line(x, 300, t + " – C", 62)
                for x, t in zip([48, 273, 493, 708, 898], ids)
            ],
            "k",
            ["B/" + k for k in ids],
        )
        self.assertEqual([g["tag"] for g in regs], ids)

    def test_vertical_answers_require_alignment(self):
        import patterns

        labels = ["11", "23", "46"]
        lines = [line(140 + i * 260, 156, t, 38) for i, t in enumerate(labels)]
        lines.extend(
            line(150 + i * 260, 200, t, 20) for i, t in enumerate(["B", "A", "D"])
        )
        regs = capture(lines, "k", ["B/" + k for k in labels])
        self.assertEqual([g["tag"] for g in regs], labels)
        self.assertTrue(
            all(g["rect"][1] < 156 / 1350 and g["rect"][3] > 222 / 1350 for g in regs)
        )
        cells, _ = patterns.matrix_cells(lines[:-1], set(labels), 22, 1000)
        self.assertEqual(cells, [])

    def test_only_link_corroborated_page_breaks(self):
        import patterns

        prev = {"tag": "16", "label": "B/16", "rect": [0.04, 0.64, 0.92, 0.93]}
        old = {"page": 1, "h": 1350, "lines": [line(42, 1030, "Continue overleaf")]}
        new = {"page": 2}
        lead = {
            "tag": "",
            "lead": "possible",
            "read": "Show working.",
            "rect": [0.1, 0.12, 0.9, 0.22],
        }
        for label in ["C/17", "B/18"]:
            patterns.link([prev], [lead, {"tag": label[2:], "label": label}], old, new)
            self.assertFalse(lead["tag"])
        patterns.link([prev], [lead, dict(label="B/17", tag="17")], old, new)
        self.assertEqual(lead["label"], "B/16")
        self.assertTrue(lead["review"])

    def test_ambiguous_marks_left_for_review(self):
        regs = capture(
            [line(50, 110, "Q7. Sketch [2 marks]"), line(50, 280, "Label it [4 marks]")]
        )
        self.assertIsNone(regs[0]["maximum"])
        self.assertTrue(regs[0]["review"])
