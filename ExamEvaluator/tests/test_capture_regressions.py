"""Handwriting regressions independent of study PDFs, fonts and local models."""
import unittest
from unittest.mock import patch

import cv2
import numpy as np
import handwriting as hw


class CaptureRegressions(unittest.TestCase):
    def test_crossed_duplicate_needs_stroke_and_confirmation(self):
        def run(crossed, confirmed):
            m = np.zeros((600, 400), np.uint8)
            if crossed:
                m[198:202, 61:118] = 1
            items = [
                dict(tag=tag, box=[60,y,120,y+40], reason=[], colour_tags=reads)
                for tag, y, reads in [
                    ("27",100,[]), ("28",180,[]),
                    ("28",320,["28"] * (2 if confirmed else 1)),
                ]
            ]
            return hw.check_crossed_starts(items, m, 40)
        self.assertEqual(len(run(False, True)), 3)
        self.assertEqual(len(run(True, False)), 3)
        retained = run(True, True)
        self.assertEqual([g["box"][1] for g in retained], [100, 320])
        self.assertTrue(all(g["reason"] for g in retained))

    def test_sloped_gap_keeps_far_end_of_line(self):
        mask = np.zeros((600, 800), np.uint8)
        for x in range(80, 750, 40):
            for y in (220, 300, 380):
                top = y - round(.15*(x-80))
                mask[top:top+35, x:x+24] = 1
        _, _, path, unsafe = hw.separator(mask, 0, 800, [80,300,104,335], 160, 40)
        self.assertFalse(unsafe)
        self.assertTrue(path)
        edge = hw.envelope(path, 0, 800)
        for x in range(80, 750, 40):
            self.assertLess(edge[x], 300-round(.15*(x-80)))
            self.assertGreater(edge[x], 255-round(.15*(x-80)))

    def test_edge_filter_requires_photographic_background(self):
        im = np.full((800, 600, 3), 200, np.uint8)
        m = np.zeros((800,600), np.uint8)
        m[90:220, 530:556] = 1
        m[300:338, 130:340] = 1
        im[300:338, 130:340] = (111, 33, 25)
        self.assertTrue(np.array_equal(m, hw.suppress_surroundings(im, m.copy(), 30)))
        im[:300, 520:] = (50, 90, 140)
        result = hw.suppress_surroundings(im, m.copy(), 30)
        self.assertFalse(result[:, 530:].any())
        self.assertTrue(result[300:338, 130:340].all())

    def test_dotted_subpart_needs_matching_exam_id(self):
        self.assertEqual(hw.label("17d. River", {"17/d"}), ("17/d", "printed"))
        self.assertIsNone(hw.label("17d.", {"17/a", "17"}))
        self.assertIsNone(hw.label("17d.5", {"17/d"}))
        self.assertIsNone(hw.label("17d + 3", {"17/d"}))
        reads = [("78.", .95), ("7B.", .89)]
        self.assertEqual(hw.evidence(reads, reads, {"7/b"})["tag"], "7/b")
        self.assertIn("Readers disagree", hw.evidence(reads, reads, {"7/b", "78"})["reason"])

    def test_join_faint_fragments_but_leave_dust_out(self):
        im = np.full((600, 450, 3), 190, np.uint8)
        raw = np.zeros(im.shape[:2], np.uint8)
        im[92:120, 46:50] = 112
        for y in range(92, 120, 6):
            raw[y:y+3, 46:50] = 1
            raw[y:y+3, 260:264] = 1
        with patch.object(hw, "ink_mask", return_value=raw):
            result = hw.make_mask(im, 40)
        self.assertTrue(result[92:120, 46:50].all())
        self.assertFalse(result[:, 240:].any())

    def test_missing_line_box_requires_supported_digit(self):
        mask = np.zeros((800, 700), np.uint8)
        mask[130:160, 60:85] = mask[410:440, 60:85] = 1
        p = dict(lines=[dict(box=[55, 405, 90, 445], reads=[("9.", .98)]*2)])
        def locate(votes):
            with patch.object(hw, "read_strip", side_effect=[
                [("8.", .96), ("B", .6)], [("9.", .95)]*2
            ]), patch.object(hw, "digit_votes", return_value=votes):
                hits = hw.locate(p, mask, mask, {"8", "9"}, 0, 700, 0, 800, 40, False)
            return [item["tag"] for item in hits]
        self.assertEqual(locate({"8": [.65, .57]}), ["8", "9"])
        self.assertEqual(locate({}), ["9"])

    def test_compact_parts_need_delimiter_and_paper_support(self):
        for raw, expected in [("19c) response", "19/c"), ("8iv]", "8/iv")]:
            self.assertEqual(hw.label(raw, {expected}), (expected, "printed"))
            self.assertIsNone(hw.label(raw, {"20/a"}))
        for raw in ("19c", "19cm", "19c + 4", "19c)word"):
            self.assertIsNone(hw.label(raw, {"19/c"}))

    def test_stable_subpart_requires_parent_and_no_known_competitor(self):
        line = [("12.6)", .94)] * 2
        strip = [("12.b)", .95), ("12.6)", .96)]
        known = {"12/a", "12/b"}
        self.assertEqual(hw.retry_subpart(line, strip, strip, known)["tag"], "12/b")
        for bad in ("13.6)", "12.5", "12.c)", "12.6) text"):
            self.assertIsNone(hw.retry_subpart([(bad, .96)]*2, strip, strip, known))
        self.assertIsNone(hw.retry_subpart(line, strip, line, known))
        self.assertIsNone(hw.retry_subpart(line, strip, strip, known | {"12/6"}))

    def test_drifting_number_gutter(self):
        mask = np.zeros((850, 850), np.uint8)
        lines = []
        for n, x in enumerate([60, 92, 130], 1):
            y = n * 170
            mask[y:y+35, x+10:x+42] = 1
            lines.append(dict(box=[x,y,x+52,y+40], reads=[(f"{n})", .96)]*2))
        with patch.object(hw, "read_strip", return_value=[]):
            hits = hw.locate(dict(lines=lines), None, mask, set("123"), 0, 850,
                             0, 850, 40, False)
        self.assertEqual([a["tag"] for a in hits], list("123"))

    def test_retry_uses_exam_vocabulary_and_keeps_review_flag(self):
        mask = np.zeros((700, 700), np.uint8)
        mask[180:220, 70:155] = 1
        line = [("9.8)", .96)] * 2
        page = dict(lines=[dict(box=[65, 175, 160, 225], reads=line)])
        def run(known):
            with patch.object(hw, "digit_votes", return_value={}), patch.object(
                hw, "read_strip", side_effect=[line.copy(), [("9.d)", .98)] * 2]
            ) as reader:
                hits = hw.locate(page, mask, mask, known, 0, 700, 0, 700, 40, False)
                return hits, reader.call_count

        hits, calls = run({"9/d", "9/e"})
        self.assertEqual(calls, 2)
        self.assertEqual(hits[0]["tag"], "9/d")
        self.assertIn("Verify subpart label", hits[0]["reason"])
        self.assertEqual(run({"8/d", "8/e"}), ([], 1))
        self.assertEqual(run({"9/d", "9/8"})[1], 1)

    def test_grid_intersecting_drawing(self):
        im = np.full((900, 680, 3), 249, np.uint8)
        im[30::43] = (228, 201, 180)
        im[:, 86:88] = (177, 177, 236)
        cv2.circle(im, (475, 230), 92, (112, 112, 112), 3)
        before = im.copy()
        mask = hw.make_mask(im, 30)
        self.assertGreater(mask[130:330, 360:590].sum(), 1200)
        self.assertFalse(mask[:, 280:320].any())
        self.assertTrue(np.array_equal(im, before))

    def test_blue_strokes_survive_connected_notebook_rules(self):
        im = np.full((950, 700, 3), 185, np.uint8)
        for y in range(60, 900, 65):
            cv2.line(im, (0, y), (699, y + 5), (145,) * 3, 2)
        cv2.line(im, (60, 0), (60, 949), (145,) * 3, 2)
        for i in range(5):
            cv2.putText(im, f"{i + 1}.   Answer", (26, 145 + 130 * i),
                        cv2.FONT_HERSHEY_SIMPLEX, 1.6, (80, 35, 28), 3)
        before = im.copy()
        mask = hw.ink_mask(im)
        self.assertGreater(mask[im[:, :, 2] == 28].mean(), 0.95)
        self.assertFalse(mask[:, 500:].any())
        self.assertTrue(np.array_equal(im, before))

    def test_threshold_conflict_requires_both_models_and_consistent_colour(self):
        mask = np.zeros((750, 750), np.uint8)
        mask[180:220, 70:155] = 1
        main, rival, invalid = ("8(c)", .98), ("3(c)", .85), ("8(0)", .92)
        strip = [main, invalid, rival, invalid]

        def run(second, retry):
            page = dict(lines=[dict(box=[65, 175, 160, 225], reads=[main, second])])
            with patch.object(hw, "digit_votes", return_value={}), patch.object(
                hw, "read_strip", side_effect=[strip.copy(), retry]
            ):
                return hw.locate(page, mask, mask, {"8/c", "3/c"},
                                 0, 750, 0, 750, 40, False)[0]

        self.assertIn("Readers disagree", run(rival, [main]*4)["reason"])
        self.assertIn("Readers disagree", run(invalid, [main, invalid]*2)["reason"])
        resolved = run(invalid, [main]*4)
        self.assertEqual(resolved["tag"], "8/c")
        self.assertIn("Verify subpart label", resolved["reason"])
        self.assertNotIn("Readers disagree", resolved["reason"])

    def test_continuation_requires_same_parent_and_no_short_marker(self):
        def check(second, marker=None):
            prev = dict(tag="8/c", label="B/8/c", review=[], rect=[.1,.7,.8,.94])
            lead = dict(tag="", rect=[.1,.04,.9,.26],
                        review=["Possible continuation or unlabelled work"])
            nxt = dict(tag=second, label="B/"+second, review=[])
            lines = [dict(box=[200,y,810,y+35], reads=[("words",.95)])
                     for y in (80, 150)]
            if marker:
                lines.append(dict(box=[120,80,160,120], reads=[(marker,.94)]))
            hw.link_continuation([prev], [lead,nxt], dict(w=1000,h=1000,lines=lines))
            return lead["tag"]
        self.assertEqual(check("8/d"), "8/c")
        self.assertEqual(check("8/e"), "")
        self.assertEqual(check("9/d"), "")
        self.assertEqual(check("8/d", "2)"), "")
        self.assertEqual(check("8/d", "(b)"), "")
