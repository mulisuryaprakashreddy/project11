"""Locate handwritten answers on the student's rendered sheet.

Ink masks inform the geometry only. Screenshots always use the color image.
"""

import math
import re
from collections import Counter
from statistics import median
from uuid import uuid4

import cv2 as cv
import numpy as np

import readers
import digit_reader
import number_match
import crop_ink
import segment
import vision


def ink_mask(im):
    """Local contrast handles camera shading. Keep thin strokes as well as dots."""
    h, w = im.shape[:2]
    gray = cv.cvtColor(im, cv.COLOR_BGR2GRAY)
    radius = max(5, round(w * 0.013))
    # Closing estimates nearby paper color. Differences separate darker
    # writing from slow brightness changes, even on warm or grey paper.
    background = cv.morphologyEx(
        gray, cv.MORPH_CLOSE, np.ones((radius * 2 + 1,) * 2, np.uint8)
    )
    delta = cv.subtract(background, gray)
    color = cv.subtract(im[:, :, 0], im[:, :, 2])
    blue = cv.subtract(color, cv.erode(color, np.ones((radius * 2 + 1,) * 2, np.uint8)))
    metric = cv.max(delta, blue)
    # Hysteresis: retain weak pixels when connected to ink.
    weak = (metric >= 13).astype(np.uint8)
    n, labels, stats, _ = cv.connectedComponentsWithStats(weak, 8)
    # On ruled sheets a colored margin can connect an entire notebook grid
    # to the writing. Separate high-contrast strokes before filtering borders.
    big = stats[1:][(stats[1:, 2] > 0.68 * w) & (stats[1:, 3] > 0.45 * h)]
    if len(big):
        threshold, _ = cv.threshold(metric, 0, 255, cv.THRESH_OTSU)
        if threshold > 20:
            weak = (metric >= threshold).astype(np.uint8)
        # A diagram touching a rule can still belong to the same
        # component as the page border. Separate ink from rules within
        # the foreground before the border filter sees that component.
        split, _ = cv.threshold(metric[weak != 0], 0, 255, cv.THRESH_OTSU)
        if split > max(20, threshold):
            core = (metric > split).astype(np.uint8)
            if core.sum() > 0.12 * weak.sum():
                weak *= cv.dilate(core, np.ones((3, 3), np.uint8))
        n, labels, stats, _ = cv.connectedComponentsWithStats(weak, 8)
    peaks = np.bincount(labels[metric > 28], minlength=n)
    x, y, a, b, s = stats.T
    keep = (s >= max(4, round(w * h * 0.000004))) & (peaks >= 2)
    outside = (
        (x < 0.065 * w) | (x + a > 0.935 * w) | (y < h * 0.05) | (y + b > 0.95 * h)
    )
    keep &= ~(outside & ((a > 0.65 * w) | (b > 0.32 * h)))
    keep &= ~(((x < 0.10 * w) | (x + a > 0.9 * w)) & (a < 0.035 * w) & (b > 0.12 * h))
    keep &= ~(
        ((x <= 0.005 * w) | (x + a >= w * 0.995)) & ((b > 0.073 * h) | (a < 0.036 * w))
    )
    keep &= ~(((y <= 0.006 * h) | (y + b >= 0.994 * h)) & (b < 0.04 * h))
    # Ignore dark edge objects in the analysis only when they touch the
    # camera border. Full original and transformed pages are retained.
    keep[0] = False
    mask = keep[labels].astype(np.uint8)
    # Repeated notebook rules can join unrelated letters. Never erase from output.
    rules = cv.morphologyEx(
        mask, cv.MORPH_OPEN, np.ones((1, max(12, int(w * 0.44))), np.uint8)
    )
    if len(list(segment.runs(rules.sum(1) > 0))) >= 5:
        mask[cv.dilate(rules, np.ones((3, 1), np.uint8)) != 0] = 0
    # Thin ornamental separators beside page headers and page numbers.
    for start, end in runs(mask.sum(1) > w * 0.19, 2):
        if (end < 0.16 * h or start > 0.89 * h) and end - start < 0.009 * h:
            band = mask[max(0, start - 2) : end + 2]
            long = cv.morphologyEx(
                band, cv.MORPH_OPEN, np.ones((1, max(15, round(0.1 * w))), np.uint8)
            )
            band[cv.dilate(long, np.ones((5, 1), np.uint8)) > 0] = 0
    # Camera shadows and show-through can join the ruling and writing
    # into one edge-to-edge component. If filtering it removed most of a
    # substantial blue-ink signal, recover strokes by local contrast.
    # Require dark centres so pale blue notebook lines cannot seed ink.
    pen = (color > 15) & (delta > 45)
    centres = pen & (delta > 82)
    count = np.count_nonzero(centres)
    if (
        0.002 * h * w < count < 0.15 * h * w
        and np.count_nonzero(mask[centres]) < count / 3
    ):
        radius = max(1, round(w * 0.003))
        near = cv.dilate(pen.astype(np.uint8), np.ones((2 * radius + 1,) * 2, np.uint8))
        # Include black annotations and disconnected dark punctuation.
        recovered = ((near > 0) & (delta > 25)) | (delta > 82)
        if recovered.sum() < 0.25 * h * w:
            mask = recovered.astype(np.uint8)
    return mask


def slope(mask):
    """Find the common baseline direction via ink projection. No assumed angle."""
    h, w = mask.shape
    yy, xx = np.nonzero(mask)
    if len(yy) < 250:
        return 0.0
    xx = xx.astype(np.float32)

    def energy(d):
        proj = np.bincount(
            (yy + d * xx + w * 0.23).astype(np.int32), minlength=h + int(w * 0.46)
        )
        smooth = np.convolve(proj, [0.2, 0.3, 0.3, 0.2], "same")
        return np.sum(smooth**2)

    base = energy(0.0)
    score, d = max(
        (energy(k * 0.005) / (1 + abs(k) * 0.0009), k * 0.005) for k in range(-36, 37)
    )
    return d if abs(d) >= 0.022 and score > 1.055 * base else 0.0


def shift(im, d, fill=255):
    h, w = im.shape[:2]
    offset = math.ceil(max(0, -w * d))
    return cv.warpAffine(
        im,
        np.array([[1.0, 0, 0], [d, 1.0, offset]], np.float32),
        (w, h + math.ceil(w * abs(d))),
        borderValue=(fill,) * 3,
    )


def level(image, notes):
    view = vision.scaled(image, 1400)
    mask = ink_mask(view)
    d = slope(mask)
    if d:
        notes.append(
            f"Writing levelled by {math.degrees(math.atan(d)):.1f}°. Check against Original."
        )
        image = shift(image, d)
    return image


# Read only the beginning of a possible label. In particular, a multiple
# choice letter has no power to create a subpart absent from the exam.
PREFIX = re.compile(
    r"^(?P<q>(?:Q(?:ues(?:tion)?)?|Ans(?:wer)?|Sol(?:ution)?)\s*[.:#-]?\s*)?[\[(]?(?P<number>\d{1,3})(?!\d)(?P<rest>.*)$",
    re.I,
)


def label(raw, known, isolated=False):
    t = segment.norm(raw).strip(" $|•")
    # Alphabetic and Roman starts require a matching key from the paper.
    # Do not turn a word, pronoun or a formula variable into an answer ID.
    alpha = {k for k in known if re.fullmatch(r"[A-Za-z]|[IVXLCDMivxlcdm]{2,12}", k)}
    if alpha:
        marker = re.fullmatch(
            r"(?:(?:Ans(?:wer)?|Q)\.?\s*)?[(\[]?([A-Za-z1|]{1,12})\s*([.):\]]?)(.*)",
            t,
            re.I,
        )
        if marker:
            token, mark, suffix = marker.groups()
            key = token.upper()
            roman = all(re.fullmatch("[IVXLCDM]+", k.upper()) for k in alpha)
            if roman and not any(k.isdecimal() for k in known):
                key = (
                    token.replace("l", "I").upper().replace("1", "I").replace("|", "I")
                )
            options = [k for k in alpha if k.upper() == key]
            if len(options) == 1 and (mark or (isolated and not suffix)):
                return options[0], "printed" if mark else "bare"
    # A vertical stroke is ambiguous. Normalise only in a numeric context.
    t = re.sub(r"^(Q\.?\s*)[lI](?=\s|[.():]|$)", r"\g<1>1", t, flags=re.I)
    if isolated and re.fullmatch(r"[\dIl]+[.)]?", t) and any(c.isdigit() for c in t):
        t = t.replace("l", "1").replace("I", "1")
    m = PREFIX.match(t)
    if not m:
        return None
    num = str(int(m["number"]))
    if num == "0":
        return None
    rest = m["rest"]
    # Compact subparts need a closing delimiter and an exact exam ID.
    # A trailing variable in an expression is insufficient evidence.
    compact = re.match(r"^([a-z]|[ivx]{2,5})[.)\]](?=\s|$)", rest, re.I)
    if compact:
        sub = num + "/" + compact[1].lower()
        if sub in known:
            return sub, "prefix" if m["q"] else "printed"
    marked = bool(m["q"]) or rest.startswith((".", ")", ":", "]", "("))
    if (
        not marked
        and rest
        and (not rest.startswith(" ") or re.match(r"^\s*[+−=×÷/<>%°-]", rest))
    ):
        return None
    if not m["q"] and re.match(r"^\s*\b(?:cm|mm|kg|km|ml|marks?)\b", rest, re.I):
        return None
    parsed = segment.parse(t, "s")
    part = re.match(r"^\s*[.:]?\s*\(([a-z]|[ivx]+)\)", rest, re.I)
    if parsed and parsed[0] in known:
        tag = parsed[0]
    elif part and num + "/" + part[1].lower() in known:
        tag = num + "/" + part[1].lower()
    else:
        tag = num
    if known and tag not in known:
        return None
    decimal = bool(re.match(r"^\.\d", rest))
    return tag, (
        "prefix"
        if m["q"]
        else "decimal"
        if decimal
        else "printed"
        if marked
        else "bare"
    )


def runs(bits, bridge=0):
    spans = []
    for a, b in segment.runs(bits):
        if spans and a - spans[-1][1] <= bridge:
            spans[-1][1] = int(b)
        else:
            spans.append([int(a), int(b)])
    return spans


def reduce_noise(mask, em):
    # Ignore isolated dust without dropping punctuation or small nearby marks.
    n, ids, stats, _ = cv.connectedComponentsWithStats(mask, 8)
    x, y, a, b, s = stats.T
    strong = (s > 0.033 * em * em) | (np.maximum(a, b) > 0.39 * em)
    strong[0] = False
    seed = strong[ids].astype(np.uint8)
    size = max(3, round(1.8 * em))
    near = cv.dilate(seed, np.ones((size, size), np.uint8))
    return mask * near


def columns(p, lines, known, mask, mode):
    w = p["w"]
    if mode == "one":
        return [(0, w)]
    if mode == "two":
        return [(0, w // 2), (w // 2, w)]

    def starts_in(a, b):
        return [
            l
            for l in lines
            if a * w <= l["box"][0] < b * w
            and any(
                (m := label(t, known)) and m[1] in ("prefix", "printed")
                for t, score in l["reads"]
                if score > 0.48
            )
        ]

    left = starts_in(0, 0.33)
    right = starts_in(0.43, 0.74)
    if not left or not right:
        return [(0, w)]
    sx = min(l["box"][0] for l in right)
    # A real second column needs a vertical whitespace gutter. A denominator
    # floating under the centre of a fraction is not another column.
    a = max(int(0.36 * w), sx - round(0.12 * w))
    b = sx + int(0.012 * w)
    if b <= a:
        return [(0, w)]
    colsum = mask[int(0.11 * p["h"]) : int(0.93 * p["h"]), a:b].sum(0)
    gaps = runs(colsum < 0.004 * p["h"])
    if not gaps:
        return [(0, w)]
    u, v = max(gaps, key=lambda g: g[1] - g[0])
    seam = min(sx, a + (u + v) // 2)
    if v - u < 0.015 * w or (
        len(right) < 2
        and not any(
            label(t, known) and label(t, known)[1] == "prefix"
            for t, _ in right[0]["reads"]
        )
    ):
        return [(0, w)]
    return [(0, seam), (seam, w)]


def read_strip(image, mask, box, em, detail):
    x, y, r, b = box
    pad = max(3, round(0.26 * em))
    a, c = max(0, x - pad), min(image.shape[1], r + pad)
    u, v = max(0, y - pad), min(image.shape[0], b + pad)
    patch = image[u:v, a:c]
    if patch.size == 0:
        return []
    reads = [readers.read(patch, k) for k in ("english", "multi")]
    if detail or reads[0][0] != reads[1][0] or min(s for _, s in reads) < 0.76:
        mono = cv.cvtColor(255 - mask[u:v, a:c] * 255, cv.COLOR_GRAY2BGR)
        reads.extend(readers.read(mono, k) for k in ("english", "multi"))
    return reads


def leading_box(mask, left, stop, a, b, em):
    # Cut at a vertical whitespace gap following the first group of strokes.
    spans = runs(mask[a:b, left:stop].sum(0) > 0)
    if not spans:
        return None
    x = spans[0][0]
    r = spans[0][1]
    for u, v in spans[1:]:
        if u - r > max(0.55 * em, 0.32 * (b - a)) or v - x > 2.6 * em:
            break
        r = v
    if r - x < 0.07 * em:
        return None
    return [left + x, a, left + r, b]


def ocr_ballots(line, strip, known):
    """Keep the strongest reading per OCR model, including repeated views."""
    result = [{}, {}]
    for is_strip, readings in ((False, line), (True, strip)):
        for i, (text, prob) in enumerate(readings):
            parsed = label(text, known, is_strip)
            if not parsed or not parsed[0].isdecimal() or prob < .42:
                continue
            # Extra line-prefix reads are multilingual. Strip reads alternate.
            model = i % 2 if is_strip else min(i, 1)
            tag = parsed[0]
            result[model][tag] = max(prob, result[model].get(tag, 0.))
    return result


def evidence(line, strip, known):
    votes = Counter()
    families = {}
    styles = {}
    confs = {}
    for source, reads in [("line", line), ("strip", strip)]:
        for index, (t, prob) in enumerate(reads):
            m = label(t, known, source == "strip")
            if not m or prob < 0.42:
                continue
            tag, style = m
            weight = {"prefix": 1.55, "printed": 1.1, "decimal": 0.6, "bare": 0.76}[
                style
            ]
            if source == "strip":
                weight *= 1.14
            if index >= 2:
                weight *= 0.6
            votes[tag] += prob * weight
            families.setdefault(tag, set()).add((source, index % 2))
            styles.setdefault(tag, set()).add(style)
            confs[tag] = max(prob, confs.get(tag, 0))
    if not votes:
        return None
    tag, score = votes.most_common(1)[0]
    second = votes.most_common()[1][1] if len(votes) > 1 else 0.0
    types = styles[tag]
    sources = families[tag]
    if types == {"decimal"}:
        return None
    marked = bool(types & {"prefix", "printed"})
    line_vote = any(kind == "line" for kind, _ in sources)
    both = len({n for _, n in sources}) > 1
    if not line_vote and not both:
        return None
    if not marked and not (both and score > 1.05):
        return None
    if not line_vote and confs[tag] < 0.72:
        return None
    if score < 0.83 and not ("prefix" in types and confs[tag] > 0.68):
        return None
    reason = []
    if second and (score < second * 1.5 or not both):
        reason.append("Readers disagree")
    elif second:
        reason.append("Check conflicting digit")
    if not both or not line_vote or confs[tag] < 0.80:
        reason.append("Verify handwritten label")
    if not marked or "decimal" in types:
        reason.append("Check numeric label")
    return dict(tag=tag, score=score, reason=reason, explicit="prefix" in types)


def retry_subpart(reads, strip, retry, known):
    """Require a stable exam ID and independent support for its parent."""
    hit = evidence(reads, strip + retry, known)
    if hit:
        return hit
    candidates = {
        m[0] for text, prob in reads + strip + retry
        if prob >= 0.42 and (m := label(text, known, True))
    }
    if len(candidates) != 1 or len(reads) < 2:
        return None
    tag = candidates.pop()
    if not re.fullmatch(r"\d+/[a-z]+", tag):
        return None
    parent = tag.split("/")[0]
    if parent in known:
        return None
    for t, prob in reads[:2]:
        other = re.fullmatch(parent + r"[.(\[](\d{1,2})[)\]]", segment.norm(t))
        if prob < 0.8 or not other or parent + "/" + other[1] in known:
            return None
    for pair in zip(strip[:2], retry[:2]):
        if all(prob >= 0.90 and label(t, known, True) == (tag, "printed")
               for t, prob in pair):
            return dict(tag=tag, score=sum(v for _, v in pair), reason=[], explicit=False)


def orientation_score(lines, w):
    # Give most weight to punctuated starts and agreement between readers.
    support = {}
    for line in lines:
        if line["box"][0] > 0.23 * w:
            continue
        scores = Counter()
        for raw, prob in line["reads"][:2]:
            m = label(raw, set())
            if not m or prob < 0.45:
                continue
            tag, style = m
            scores[tag] += prob * (1 if style in ("prefix", "printed") else 0.45)
        for key, val in scores.items():
            support[key] = max(support.get(key, 0), val)
    return sum(support.values())


def isolated_number(mask, left, right, a, b, em):
    """Look past the initial projection window for the end of the label.
    A curved page margin can move by more than one digit across a sheet.
    """
    spans = runs(mask[a:b, left:right].sum(0) > 0)
    if not spans:
        return None
    x, r = spans[0]
    for u, v in spans[1:]:
        if u - r > max(0.29 * em, 0.37 * (b - a)) or v - x > 2.3 * em:
            break
        r = v
    if not 0.09 * em < r - x < 2.32 * em or not 0.36 * em < b - a < 1.7 * em:
        return None
    return left + x, a, left + r, b


def digit_votes(img, mask, rect, em, known):
    x, y, r, b = rect
    pad = max(2, round(0.16 * em))
    color = img[max(0, y - pad) : b + pad, max(0, x - pad) : r + pad]
    gray = cv.cvtColor(img[y:b, x:r], cv.COLOR_BGR2GRAY)
    ink = 255 - mask[y:b, x:r] * 255
    tone = cv.normalize(gray, None, 0, 255, cv.NORM_MINMAX)
    views = [color]
    for pic in (ink, tone):
        border = cv.copyMakeBorder(
            pic, pad, pad, pad, pad, cv.BORDER_CONSTANT, value=255
        )
        views.append(cv.cvtColor(border, cv.COLOR_GRAY2BGR))
    votes = {}
    for view in views:
        for k in ("english", "multi"):
            t, v = readers.number(view, k)
            if t and v >= 0.28 and (not known or t in known):
                votes.setdefault(t, []).append(v)
    # A faint crease can become an extra stroke in a digit. Retry on
    # the darker core, trimming the blank border before recognition.
    if known and not any(len(v) >= 2 for v in votes.values()):
        paper = float(np.median(gray))
        contrast = paper - float(gray.min())
        if contrast >= 30:
            core = (gray < paper - 0.4 * contrast).astype(np.uint8)
            u, v, w, h = cv.boundingRect(core)
            if min(w, h) >= 3:
                margin = max(3, round(0.12 * em))
                patch = cv.copyMakeBorder(
                    core[v:v+h, u:u+w], margin, margin, margin, margin, cv.BORDER_CONSTANT
                )
                patch = cv.cvtColor(255 - 255 * patch, cv.COLOR_GRAY2BGR)
                for k in ("english", "multi"):
                    t, prob = readers.number(patch, k)
                    if t in known and prob >= 0.28:
                        votes.setdefault(t, []).append(prob)
    return votes


def resolve_numbers(items, em, seen):
    """Use order as a tie breaker, never to supply absent labels or pixels."""

    def key(it):
        return int(it["tag"]) if it and it.get("tag", "").isdigit() else None

    result = []
    for i, it in enumerate(items):
        prev = key(result[-1]) if result else None
        nxt = key(items[i + 1]) if i + 1 < len(items) else None
        options = it.pop("digits", {})
        if options:
            ranked = []
            for tag, vals in options.items():
                near = int(prev is not None and int(tag) == prev + 1) + int(
                    nxt is not None and int(tag) == nxt - 1
                )
                quality = sum(vals)
                if len(vals) < 2 or (max(vals) < 0.72 and not near):
                    continue
                if quality < 1.34 and not (near and quality >= 0.76):
                    continue
                ranked.append((quality + near * 0.85, tag, near))
            if ranked:
                ranked.sort(reverse=True)
                score, tag, near = ranked[0]
                clear = len(ranked) == 1 or score > ranked[1][0] + 0.48
                supported = near or (
                    max(options[tag]) >= 0.82 and sum(options[tag]) >= 2.1
                )
                if (
                    clear
                    and supported
                    and (
                        not it.get("tag")
                        or tag == it["tag"]
                        or (
                            near and (near == 2 or it["tag"] in seen) and it.get("weak")
                        )
                    )
                ):
                    it["read"] = ("Digit check " + tag + " · " + it.get("read", ""))[
                        :180
                    ]
                    it["tag"] = tag
                    it["reason"] = [r for r in it["reason"] if r != "Readers disagree"]
                    it["reason"].append("Verify isolated number")
        if not it.get("tag"):
            continue
        if result and key(it) and prev and key(it) < prev and not it.get("explicit"):
            prior = result[-1]
            indent = it["box"][0] - prior["box"][0]
            distance = it["box"][1] - prior["box"][1]
            smaller = (it["box"][2] - it["box"][0]) < 0.87 * (
                prior["box"][2] - prior["box"][0]
            )
            # Reused, indented list numbers underneath a larger heading are
            # especially common in long answers. Do not hide explicit Q labels.
            if (
                it["tag"] in seen
                and prev - key(it) > 2
                and indent > 0.22 * em
                and 0 < distance < 3.25 * em
                and (smaller or nxt == prev + 1)
                and (nxt is None or nxt in (prev + 1, key(it) + 1))
            ):
                prior["reason"].append("Check numbered list inside answer")
                continue
        result.append(it)
    return result


def verify_prefix(shape, hit, reads, strip, known):
    """A digit classifier may confirm OCR but cannot supply a missing row."""
    if not shape or (hit and (hit["explicit"] or not hit["tag"].isdigit())):
        return hit
    tag, mark, votes, similarity, _ = shape
    if tag not in known or votes < 7 or similarity < 0.72:
        return hit
    support = []
    for t, prob in list(reads) + list(strip):
        m = label(t, known, True)
        if m and m[0] == tag and m[1] in ("printed", "bare") and prob >= .55:
            support.append(prob)
    if not support:
        return hit
    if hit and hit["tag"] == tag and "Readers disagree" not in hit["reason"]:
        return hit
    if hit and hit["tag"] != tag and not tag.startswith(hit["tag"]):
        return hit
    if hit and "Readers disagree" in hit["reason"] and not any(
        (m := label(t, known, True)) and m[0] == tag and prob >= .65
        for t, prob in reads[:2]
    ):
        return hit
    if mark == ")" and not any(")" in segment.norm(t) for t, _ in strip):
        return hit
    return dict(tag=tag, score=sum(support), explicit=False,
                reason=["Verify digit shape against original"])


def truncated_number(reads, strip, known):
    """A short strip may end inside a punctuated multi-digit label."""
    if len(reads) < 2 or not strip:
        return None
    full = []
    for t, prob in reads[:2]:
        token = re.match(r"^\(?(\d{2,3})[.)](?!\d)", segment.norm(t))
        if not token or prob < .78 or token[1] not in known:
            return None
        full.append(token[1])
    if full[0] != full[1]:
        return None
    parts = [segment.norm(t) for t, prob in strip[:2] if prob >= .7]
    if parts and all(p.isdecimal() and len(p) < len(full[0]) and full[0].startswith(p)
                     for p in parts):
        return full[0]


def locate(p, img, mask, known, left, right, top, bottom, em, detail, seen=()):
    width = right - left
    lines = [
        l
        for l in p["lines"]
        if left <= l["box"][0] < left + 0.37 * width
        and top <= (l["box"][1] + l["box"][3]) / 2 < bottom
        and l["box"][3] - l["box"][1] > 0.55 * em
    ]
    votes = [
        l for l in lines if any(label(t, known) for t, v in l["reads"] if v > 0.48)
    ]
    starts = [l["box"][0] for l in votes or lines]
    if not starts:
        return []
    # Estimate the number gutter from this page. Full rows may be much
    # longer than the label, which is often a separate OCR box.
    margin = min(starts)
    if margin > left + 0.27 * width and not any(
        re.match(r"^(?:Q|Ans)", t, re.I) for l in votes for t, v in l["reads"]
    ):
        return []
    band_end = min(right, margin + round(min(0.14 * width, 1.95 * em)))
    limit = min(right, margin + round(min(0.21 * width, 3.1 * em)))
    # A sloping gutter can put only the tip of a digit inside the
    # initial band. Include compact OCR markers near the margin while
    # keeping the same outer bound used for prefix recognition.
    for line in votes:
        x, y, r, b = line["box"]
        if x <= margin + 2.1 * em and r - x <= min(3.5 * em, 2.5 * (b - y)):
            limit = max(limit, min(right, margin + round(0.21 * width), r))
            band_end = max(band_end, min(limit, r))
    spans = runs(mask[top:bottom, left:band_end].sum(1) > 0, round(0.14 * em))
    out = []
    for a, b in spans:
        a += top
        b += top
        if b - a < 0.29 * em or b - a > 3.5 * em:
            continue
        box = leading_box(mask, left, limit, a, b, em)
        if not box or box[0] > margin + max(0.09 * width, 2.1 * em):
            continue
        x, _, r, _ = box
        nearby = [
            l
            for l in lines
            if l["box"][0] < min(band_end, x + em * 0.78)
            and l["box"][2] >= x
            and l["box"][1] - 0.2 * em <= (a + b) / 2 <= l["box"][3] + 0.2 * em
        ]
        near = min(
            nearby,
            key=lambda l: abs(l["box"][0] - x) + abs(sum(l["box"][1::2]) - a - b) * 0.5,
            default=None,
        )
        reads = near["reads"] if near else []
        if any(segment.SECTION.search(t) for t, v in reads):
            continue
        if not reads and (len(out) > 100 or r - x > 2.5 * em):
            continue
        if not votes and not reads:
            continue
        raw = segment.norm(reads[0][0]) if reads else ""
        # Keep the full prefix as a veto on actual calculations. OCR may
        # concatenate a digit with the first letter of the response.
        if reads and not any(label(t, known) for t, v in reads):
            if re.match(r"^\d{1,3}\s*(?:[+−=×÷*/^%°-]|(?:cm|kg|mm|km)\b)", raw, re.I):
                continue
            if re.match(r"^[a-zA-Z]{3}", raw):
                continue
        shape = None
        if img is not None and known and x < margin + 1.8 * em:
            shape = digit_reader.prefix(mask, box, right)
            if shape and shape[0] in known and shape[2] >= 6 and shape[-1] > r:
                # The fixed gutter can end between digits. Re-read the
                # complete token only when the end punctuation is isolated.
                box = [x, a, shape[-1], b]
        strip = read_strip(img, mask, box, em, detail)
        longer = truncated_number(reads, strip, known)
        if longer and img is not None:
            wide = [x, a, min(right, max(box[2], x + round(3.2*(b-a)))), b]
            retry = read_strip(img, mask, wide, em, True)
            if any((m := label(t, known, True)) and m[0] == longer and prob >= .7
                   for t, prob in retry):
                strip = retry
        hit = evidence(reads, strip, known)
        hit = verify_prefix(shape, hit, reads, strip, known)
        # Preserve strong out-of-range markers for a later paper-wide comparison.
        # Never introduce a start from a bare number in a calculation.
        if not hit and p.get("_number_range") and x < margin + 1.8 * em:
            raw_hit = evidence(reads, strip, set())
            if raw_hit and raw_hit["tag"].isdecimal() and int(raw_hit["tag"]) > p["_number_range"]:
                punctuated = [t for t, prob in list(reads) + list(strip)
                              if prob >= .70 and re.match(
                                  r"^(?:Q[.]?\s*)?" + raw_hit["tag"] + r"[.)](?!\d)",
                                  segment.norm(t), re.I)]
                if len(punctuated) >= 2:
                    hit = raw_hit
                    hit["reason"].append("Unknown answer number")
        if (
            hit and "/" in hit["tag"] and "Readers disagree" in hit["reason"]
            and img is not None and len(strip) > 2
        ):
            # A thresholded view may distort a stroke. Never override a
            # conflict in the original colour readings. Require both OCR
            # models to support the same subpart across the combined views.
            primary = evidence(reads, strip[:2], known)
            if (
                primary and primary["tag"] == hit["tag"]
                and not any(
                    (m := label(t, known, True)) and m[0] != hit["tag"]
                    for t, v in reads + strip[:2] if v >= 0.42
                )
            ):
                retry = read_strip(img, mask, box, em * 1.65, True)
                combined = evidence(reads, strip + retry, known)
                if (
                    combined and combined["tag"] == hit["tag"]
                    and "Readers disagree" not in combined["reason"]
                ):
                    hit = combined
                    strip += retry
                    hit["reason"].append("Verify subpart label")
        if not hit and img is not None and len(reads) >= 2 and known:
            # A looped letter can look like a digit. Only re-examine an
            # isolated, closed marker when both line readers see the same
            # unsupported numeric suffix under a known subpart parent.
            tokens = [segment.norm(t) for t, prob in reads[:2] if prob >= 0.8]
            if len(tokens) == 2 and tokens[0] == tokens[1]:
                parts = re.fullmatch(r"(\d{1,3})[.(\[](\d{1,2})[)\]]", tokens[0])
                if (
                    parts and parts[1] not in known
                    and "/".join(parts.groups()) not in known
                    and any(k.startswith(parts[1] + "/") for k in known)
                ):
                    strip += read_strip(img, mask, box, em * 0.5, True)
                    hit = evidence(reads, strip, known)
                    if hit:
                        hit["reason"].append("Verify subpart label")
        if not hit and img is not None and any(
            prob >= 0.8 and (m := label(text, known, True)) and "/" in m[0]
            for text, prob in strip
        ):
            # A wider view may recover a clipped bracket or letter. Keep
            # the same reader indices so retries cannot manufacture a vote
            # from a second reader.
            retry = read_strip(img, mask, box, em * 1.65, True)
            hit = retry_subpart(reads, strip, retry, known)
            if hit:
                hit["reason"].append("Verify subpart label")
                strip += retry
        digits = {}
        # Retry only plausible margin candidates. Filtering by occurrence in
        # the digital paper is independent of language and answer contents.
        first = [label(t, known) for t, v in reads if v >= 0.42]
        weak = (
            not hit
            or "Readers disagree" in hit["reason"]
            or (
                not hit["explicit"]
                and not any(m and m[0] == hit["tag"] for m in first)
                and "Verify handwritten label" in hit["reason"]
            )
        )
        if hit and not hit["explicit"] and hit["tag"] in seen and hit["reason"]:
            weak = True
        # A faint isolated number can be too short for the line detector.
        # Allow a digit retry for an exact, punctuated exam marker only.
        isolated_vote = not hit and not near and known and any(
            prob >= 0.85 and re.fullmatch(r"\d{1,3}[.)]", segment.norm(text))
            and segment.norm(text)[:-1] in known
            for text, prob in strip[:2]
        )
        if (
            weak
            and (near or isolated_vote)
            and img is not None
            and not any(m and m[1] == "prefix" for m in first)
        ):
            tight = isolated_number(mask, left, min(right, x + round(3 * em)), a, b, em)
            if tight and (not hit or not hit["explicit"]):
                digits = digit_votes(img, mask, tight, em, known)
                # A long prefix can corroborate an uncertain digit even
                # when the reader confused adjacent writing with decimals.
                for t, prob in reads[:2]:
                    m = label(t, known)
                    if m and m[0] in digits and prob >= 0.45:
                        digits[m[0]].append(prob)
        if not hit:
            if not digits:
                continue
            hit = dict(tag="", score=0.1, reason=[], explicit=False)
        if not hit["explicit"] and x > margin + max(0.09 * width, 2.1 * em):
            continue
        hit.update(digits=digits, weak=weak, _ocr=ocr_ballots(reads, strip, known))
        if shape and shape[0] in known and shape[2] == 9 and shape[3] >= .84:
            hit["shape_vote"] = shape[0]
        hit["colour_tags"] = [
            m[0] for t, prob in strip[:2]
            if prob >= 0.7 and (m := label(t, known, True))
        ]
        hit.update(
            box=box,
            read=" · ".join(
                dict.fromkeys([v[:15] for v, s in strip + list(map(tuple, reads)) if v])
            )[:170],
        )
        if out and abs(out[-1]["box"][1] - a) < 0.8 * em:
            if out[-1]["score"] < hit["score"]:
                out[-1] = hit
            continue
        out.append(hit)
    # A joined underline or table border can defeat stroke grouping. Preserve
    # strongly labelled starts from OCR instead of losing the entire answer.
    for l in lines:
        x, y, r, b = l["box"]
        if any(
            a["box"][1] - 0.42 * em <= (y + b) / 2 <= a["box"][3] + 0.42 * em
            for a in out
        ):
            continue
        hit = evidence(l["reads"], [], known)
        if not hit and known:
            # A clear Q label outside the exam may be an OCR mistake or
            # extra work. Split it for review instead of merging it away.
            unknown = [
                m[0]
                for t, prob in l["reads"]
                if prob > 0.8
                and (m := label(t, set()))
                and m[1] == "prefix"
                and m[0] not in known
            ]
            if len(unknown) >= 2 and len(set(unknown)) == 1:
                hit = dict(
                    tag=unknown[0], explicit=True, reason=["Unknown answer number"]
                )
        if not hit:
            continue
        if not hit["explicit"]:
            # A stroke joined to the margin may hide an otherwise clear
            # printed marker. Require two agreeing prefixes and two
            # separate anchors in the same gutter. Do not promote bare
            # list digits, decimal values or duplicates.
            aligned = {
                a["tag"] for a in out if a["tag"] and abs(a["box"][0] - x) < 0.8 * em
            }
            confirmations = [
                label(t, known) for t, prob in l["reads"][:2] if prob >= 0.75
            ]
            if (
                hit["tag"] not in known
                or hit["tag"] in seen
                or any(a["tag"] == hit["tag"] for a in out)
                or len(aligned) < 2
                or confirmations != [(hit["tag"], "printed")] * 2
            ):
                continue
        hit.update(_ocr=ocr_ballots(l["reads"], [], known), box=[x, y, min(r, x + round(3 * em)), b], read=l["reads"][0][0][:35])
        hit["reason"].append("Check joined label")
        out.append(hit)
    resolved = resolve_numbers(sorted(out, key=lambda a: a["box"][1]), em, seen)
    for item in resolved:
        # Do not silently attach a second response to an existing row if
        # the stroke model contradicts the OCR. Retain the crop for review.
        tag = item["tag"]
        if (tag.isdecimal() and item.get("shape_vote", tag) != tag
                and not item.get("explicit")
                and (tag in seen or any(o is not item and o["tag"] == tag for o in resolved))
                and "Readers disagree" not in item["reason"]):
            item["reason"].append("Readers disagree")
    return check_crossed_starts(resolved, mask, em)


def check_crossed_starts(items, mask, em):
    """Keep work following a likely cancelled number with the preceding row.

    Only consider adjacent duplicates when the first lacks support from
    the colour crop and both readers confirm the second on that view.
    """
    result = []
    for i, item in enumerate(items):
        if result and i + 1 < len(items):
            prev, nxt = result[-1], items[i + 1]
            tag = item["tag"]
            x, y, r, b = item["box"]
            if (
                tag == nxt["tag"] and tag.isdecimal() and prev["tag"].isdecimal()
                and int(tag) == int(prev["tag"]) + 1
                and not item.get("explicit") and tag not in item.get("colour_tags", ())
                and nxt.get("colour_tags") == [tag, tag]
                and abs(x - nxt["box"][0]) < em
                and 0 < y - prev["box"][1] < 3 * em
                and 0 < nxt["box"][1] - y < 5 * em
            ):
                # A horizontal stroke spanning most of the middle of the
                # label is stronger evidence than two equal IDs alone.
                width = max(3, round((r - x) * 0.65))
                centre = mask[y + (b-y)//3:b - (b-y)//3, x:r]
                if centre.size and cv.morphologyEx(
                    centre, cv.MORPH_OPEN, np.ones((1, width), np.uint8),
                    borderType=cv.BORDER_CONSTANT, borderValue=0
                ).any():
                    prev["reason"].append("Check crossed-out number inside answer")
                    nxt["reason"].append("Verify start after crossed-out number")
                    continue
        result.append(item)
    return result


def em_size(p):
    w = p["w"]
    sizes = [
        l["box"][3] - l["box"][1]
        for l in p["lines"]
        if l["box"][3] - l["box"][1] > 0.022 * w and l["box"][0] < 0.34 * w
    ]
    return round(max(0.014 * w, min(0.051 * w, median(sizes or [w * 0.055]) * 0.55)))


def suppress_surroundings(view, m, em):
    """Remove large non-ink objects near the edges of blue-pen photos."""
    h, w = m.shape
    # Require a substantial saturated background at the perimeter, e.g.
    # a desk or fingers. On ordinary scans keep mixed ink and figures.
    surround = cv.subtract(view[:, :, 2], view[:, :, 0]) > 40
    surround[h//5:-h//5, w//5:-w//5] = False
    if np.count_nonzero(surround) < .004 * w * h:
        return m
    blue = (cv.subtract(view[:, :, 0], view[:, :, 2]) > 12) & (
        cv.subtract(view[:, :, 0], view[:, :, 1]) > 5
    )
    if np.count_nonzero(blue & (m > 0)) < max(0.001 * h * w, 0.15 * m.sum()):
        return m
    n, labels, stats, _ = cv.connectedComponentsWithStats(m)
    x, y, a, b, area = stats.T
    count = np.bincount(labels[blue], minlength=n)
    extent = np.maximum(a, b)
    edge = (x < .18*w) | (x+a > .82*w) | (y < .12*h) | (y+b > .88*h)
    neutral = count < .05*area
    large = edge & neutral & (extent > 2.6*em)
    large[0] = False
    if not large.any():
        return m
    # Protect small neutral strokes next to pen marks. A long fold or
    # angled page edge can pass very close to several labels.
    pen = count > .08*area
    pen[0] = False
    size = max(3, round(2.6*em))
    near = cv.dilate(pen[labels].astype(np.uint8), np.ones((size, size), np.uint8))
    isolated = np.bincount(labels[near > 0], minlength=n) == 0
    fringe = (y > .88*h) | (y+b < .14*h) | (x+a < .13*w) | (x > .78*w)
    remove = (large & ((extent > 3.5*em) | isolated)) | (fringe & neutral & isolated)
    m[remove[labels]] = 0
    return m


def restore_dark_strokes(view, mask, scale):
    """Find high-contrast characters lost when a ruling joined the page border."""
    h, w = mask.shape
    gray = cv.cvtColor(view, cv.COLOR_BGR2GRAY)
    size = max(11, round(.026*w) | 1)
    paper = cv.morphologyEx(gray, cv.MORPH_CLOSE, np.ones((size,size),np.uint8))
    contrast = cv.subtract(paper, gray)
    strong = (contrast > 82).astype(np.uint8)
    lost = (strong != 0) & (mask == 0)
    if lost.sum() < max(.001*h*w, .25*strong.sum()):
        return mask
    # Lost dark pixels alone can be desk clutter. Require a dense,
    # page-spanning grid or multiple long rules before restoring them.
    stats = cv.connectedComponentsWithStats((contrast > 12).astype(np.uint8))[2][1:]
    wide = stats[:, 2] > .85*w
    grid = wide & (stats[:, 3] > .5*h) & (stats[:, 4] > .035*h*w)
    if not grid.any() and np.count_nonzero(wide) < 5:
        return mask
    count, ids, stats, _ = cv.connectedComponentsWithStats(strong)
    x,y,a,b,area = stats.T
    missing = np.bincount(ids[lost], minlength=count)
    # Reject borders, long creases and isolated noise. Require multiple
    # separate, character-sized marks before changing the page mask.
    targets = ((missing > area*.6) & (area > .02*scale**2)
               & (b < 4*scale) & (a < 5*scale)
               & (x > .01*w) & (x+a < .99*w)
               & (y > .01*h) & (y+b < .99*h))
    if targets.sum() < 4:
        return mask
    return mask | targets[ids].astype(np.uint8)


def make_mask(img, em):
    view = vision.scaled(img, 1500)
    scale = em * view.shape[1] / img.shape[1]
    raw = ink_mask(view)
    raw = restore_dark_strokes(view, raw, scale)
    m = reduce_noise(raw, scale)
    # Thin strokes can break into several dust-sized pieces. Look for
    # connecting contrast around discarded fragments only, then apply
    # the same size test again. Leave intact labels and blank gaps alone.
    lost = raw - m
    if lost.any():
        radius = max(2, round(0.09 * scale))
        near = cv.dilate(lost, np.ones((2 * radius + 1,) * 2, np.uint8))
        gray = cv.cvtColor(view, cv.COLOR_BGR2GRAY)
        size = max(11, round(0.026 * view.shape[1]) | 1)
        paper = cv.morphologyEx(gray, cv.MORPH_CLOSE, np.ones((size, size), np.uint8))
        fragments = lost | (near & (cv.subtract(paper, gray) > 53))
        m |= reduce_noise(fragments, scale)
    # Faint rules, a coloured margin or a grid can form a single tall
    # component crossing many answer boundaries. A second estimate of the
    # stronger local contrast can separate it from writing. Restrict this
    # operation to pages with a long spine and strong remaining ink.
    h, w = m.shape
    if m.sum(axis=0).max() > h * 0.5 or np.any(
        cv.connectedComponentsWithStats(m)[2][1:, 3] > h * 0.35
    ):
        gray = cv.cvtColor(view, cv.COLOR_BGR2GRAY)
        size = max(9, round(0.026 * w) | 1)
        paper = cv.morphologyEx(gray, cv.MORPH_CLOSE, np.ones((size, size), np.uint8))
        delta = cv.subtract(paper, gray)
        threshold, _ = cv.threshold(delta, 0, 255, cv.THRESH_OTSU)
        high = (delta > max(24, threshold)).astype(np.uint8)
        core = m * high
        if threshold > 24 and core.sum() > max(0.001 * h * w, 0.18 * m.sum()):
            near = cv.dilate(core, np.ones((3, 3), np.uint8))
            m = reduce_noise(m * near, em * w / img.shape[1])
    # A desk or the edge of a sheet in a photo can form a U-shaped
    # border that crosses every horizontal gap. Require a page-sized,
    # sparse component with a completely hollow interior. Leave boxes
    # with attached writing or internal dividers alone.
    count, components, stats, _ = cv.connectedComponentsWithStats(m)
    # Some desk edges are disconnected. Require multiple long pieces
    # confined to the outer margins, on different sides. Never discard
    # a component that extends into the writing area in this pass.
    central = components[
        round(0.16 * h) : round(0.84 * h), round(0.18 * w) : round(0.82 * w)
    ]
    centre_ink = np.bincount(central.ravel(), minlength=count)
    pieces = {}
    for k in range(1, count):
        x, y, a, b, area = map(int, stats[k])
        if a >= 0.64 * w and b >= 0.62 * h and area <= 0.18 * a * b:
            dx, dy = round(0.12 * a), round(0.12 * b)
            if not np.any(components[y + dy : y + b - dy, x + dx : x + a - dx] == k):
                m[components == k] = 0
        if centre_ink[k] or area < 0.002 * w * h or max(a / w, b / h) < 0.25:
            continue
        if b / h >= 0.30 or a / w >= 0.25 and b / h < 0.08:
            pieces[k] = (x + a / 2 >= w / 2, y + b / 2 >= h / 2)
    if len(set(pieces.values())) >= 2 and any(stats[k, 3] >= 0.35 * h for k in pieces):
        m[np.isin(components, list(pieces))] = 0
    # A shear adds white wedges. The strong contrast along the exposed
    # paper border can look like an extra stroke at the end of an answer.
    h, w = m.shape
    white = (np.min(view, axis=2) > 252).astype(np.uint8)
    if 0.003 < white.mean() < 0.28 and (
        white[0].mean() > 0.25 or white[-1].mean() > 0.25
    ):
        inside = cv.distanceTransform(1 - white, cv.DIST_L2, 3)
        n, ids, stats, _ = cv.connectedComponentsWithStats(m)
        x, y, a, b, _ = stats.T
        edge = (y < 0.13 * h) | (y + b > 0.87 * h)
        near = np.bincount(ids[inside <= 3], minlength=n)
        far = np.bincount(ids[inside > max(7, int(w * 0.05))], minlength=n)
        artifact = edge & (near > 0) & (far == 0) & (b < h * 0.05)
        m[artifact[ids]] = 0
    m = suppress_surroundings(view, m, scale)
    return cv.resize(m, (img.shape[1], img.shape[0]), interpolation=cv.INTER_NEAREST)


def trace(mask, x, r, target, low, high, em, fine=False):
    """A least-cost separator through whitespace, constrained to one line.
    Return no path if it crosses ink. Use overlapping review crops instead.
    """
    low = max(2, low)
    high = min(high, mask.shape[0] - 2)
    if high - low < 6 or r - x < 16:
        return None
    step = max(2, int(em * 0.055))
    pad = max(2, int(0.10 * em))
    if fine:
        step, pad = 2, 2
    piece = mask[low:high, x:r]
    # Dilation protects faint edges and ensures no strokes pass undetected
    # between samples. Keep vertical resolution for thin gaps.
    padded = cv.dilate(piece, np.ones((2 * pad + 1, 2 * step + 1), np.uint8))
    cost = padded[:, ::step].astype(np.float32) * 2000
    height, width = cost.shape
    ys = np.arange(height)
    cost += ((ys[:, None] + low - target) / em) ** 2
    best = cost[:, 0].copy()
    parents = np.zeros((width, height), np.int8)
    speed = max(1, round(step * 0.7))
    for i in range(1, width):
        choices = []
        for d in range(-speed, speed + 1):
            row = np.roll(best, d)
            if d > 0:
                row[:d] = 1e8
            if d < 0:
                row[d:] = 1e8
            choices.append(row + abs(d) * 0.17)
        arr = np.array(choices)
        parents[i] = arr.argmin(0) - speed
        best = arr.min(0) + cost[:, i]
    j = int(best.argmin())
    if best[j] >= 1900:
        return None
    path = []
    for i in range(width - 1, -1, -1):
        path.append([x + i * step, low + j])
        j -= int(parents[i, j])
    path.reverse()
    if path[-1][0] < r:
        path.append([r, path[-1][1]])
    simple = cv.approxPolyDP(
        np.asarray(path, np.int32), max(1, pad * 0.18), False
    ).reshape(-1, 2)
    heights = np.rint(np.interp(np.arange(x, r), simple[:, 0], simple[:, 1])).astype(
        int
    )
    if any(np.any(mask[heights + dy, np.arange(x, r)]) for dy in range(-2, 3)):
        return None
    return simple.tolist()


def sloping_gap(mask, x, r, box, after, em):
    """Check for a straight blank lane parallel to nearby handwriting."""
    left, y, _, _ = box
    h = mask.shape[0]
    reach = round(max(5*em, .21*(r-x)))
    top = max(0, y-reach)
    window = mask[top:y+reach, x:r]
    # A single graphic or a stacked fraction is not enough evidence
    # for the direction of multiple handwritten baselines.
    components = cv.connectedComponentsWithStats(window)[2][1:]
    if np.count_nonzero(components[:, 4] >= .02 * em * em) < 8:
        return None
    d = slope(window)
    if abs(d) < .055:
        return None
    yy, xx = np.nonzero(window)
    if not len(xx) or np.ptp(xx) < .32*(r-x):
        return None
    projected = np.rint(yy + top + d*(xx+x-left)).astype(int)
    low = max(after, round(y - 1.65*em))
    high = y
    if high <= low:
        return None
    blank = np.ones(high-low, bool)
    active = projected[(projected >= low) & (projected < high)]
    blank[active-low] = False
    for u,v in reversed(runs(blank)):
        if v-u < max(7,.15*em) or low+v < y-.95*em:
            continue
        z = low + (u+v)//2
        path = [[k,round(z-d*(k-left))] for k in (x,r)]
        heights = envelope(path,x,r)
        if heights.min()<3 or heights.max()>=h-3:
            continue
        if not any(mask[heights+j,np.arange(x,r)].any() for j in range(-2,3)):
            return int(heights.max()+1),int(heights.min()),path,False
    return None


def separator(mask, x, r, box, after, em):
    # Return the end of one answer and start of the next. When tight ink
    # interleaves, the two bounding rectangles can overlap at a traced edge.
    _, y, _, b = box
    target = round(y - 0.46 * em)
    low = max(after, round(y - 1.55 * em), 2)
    high = min(mask.shape[0] - 3, round(y + 0.10 * em))
    if low < high:
        gaps = runs(mask[low:high, x:r].sum(1) == 0)
        good = [
            (u + low, v + low)
            for u, v in gaps
            if v - u >= max(3, 0.07 * em) and v + low >= y - 0.84 * em
        ]
        if good:
            u, v = good[-1]
            z = round((u + v) / 2)
            return z, z, None, False
        inclined = sloping_gap(mask, x, r, box, after, em)
        if inclined:
            return inclined
        path = trace(mask, x, r, target, low, high, em)
        if not path:
            path = trace(mask, x, r, target, low, high, em, fine=True)
        if path:
            ys = [v for _, v in path]
            return max(ys) + 1, min(ys), path, False
    # Prefer duplicated evidence over omitting writing in a crowded area.
    return max(after, y + round(0.22 * em)), max(0, low), None, True


def envelope(path, x, r):
    return np.rint(
        np.interp(np.arange(x, r), [u for u, v in path], [v for u, v in path])
    ).astype(int)


def strip_bounds(mask, x, y, r, b, upper, lower, pad):
    if y >= b or r <= x:
        return None
    block = mask[y:b, x:r]
    if upper or lower:
        block = block.copy()
        yy = np.arange(y, b)[:, None]
        if upper:
            block[yy < envelope(upper, x, r)] = 0
        if lower:
            block[yy >= envelope(lower, x, r)] = 0
    tight = segment.trim(block, [0, 0, r - x, b - y], pad)
    if not tight:
        return None
    u, v, s, t = tight
    return [x + u, y + v, x + s, y + t]


def crop_record(p, rect, entry=None, issues=(), upper=None, lower=None):
    anchor = entry or {}
    w, h = p["w"], p["h"]
    tag = anchor.get("tag", "")
    section = anchor.get("section", "")
    g = dict(
        id=uuid4().hex[:12],
        role="s",
        page=p["page"],
        tag=tag,
        label=(section + "/" if section and tag else "") + tag,
        maximum=None,
        read=anchor.get("read", ""),
        row=None,
        rect=[round(float(v) / d, 7) for v, d in zip(rect, [w, h, w, h])],
        review=list(dict.fromkeys(anchor.get("reason", []) + list(issues))),
        checked=False,
    )
    if anchor.get("_ballots"):
        g["_ballots"] = anchor["_ballots"]
    if anchor.get("_votes"):
        g["_votes"] = anchor["_votes"]
    if upper or lower:
        g["edges"] = {
            k: [[round(x / w, 7), round(y / h, 7)] for x, y in pts]
            for k, pts in [("top", upper), ("bottom", lower)]
            if pts
        }
        g["review"].append("Check curved crop edge")
    return g


def segment_page(p, img, section, expected, repeat, mode, detail=False, seen=()):
    w, h = p["w"], p["h"]
    known = {key.split("/", 1)[-1] for key in expected}
    em = em_size(p)
    mask = make_mask(img, em)
    top, bottom = segment.headers(p, repeat)
    headings = []
    for l in p["lines"]:
        t = segment.norm(l["reads"][0][0])
        x, y, r, b = l["box"]
        m = segment.SECTION.search(t)
        if m and (m.start() < 3 or y < h * 0.14):
            headings.append((y, b, m[1].upper()))
        if y > 0.91 * h and re.match(r"^page\s*\d+", t, re.I):
            bottom = min(bottom, y)
    if headings and min(u for u, v, s in headings) < h * 0.12:
        top = max(top, min(v for u, v, s in headings if u < h * 0.12))
    if bottom <= top:
        top, bottom = 0, h
    # Discard isolated border dust and dark slivers far below all text
    # from the analysis. Keep the source page intact for inspection.
    active = runs(mask[:bottom].sum(1) > 0, int(0.75 * em))
    if len(active) > 1:
        a, b = active[-1]
        if (
            a > 0.89 * h
            and a - active[-2][1] > 2.6 * em
            and not any(
                l["box"][1] > a - 0.4 * em and l["box"][1] < bottom for l in p["lines"]
            )
        ):
            if mask[a:b].sum() < em * em * 1.25:
                bottom = a - round(0.4 * em)
                p["notes"].append("Check isolated marks near the lower page edge.")
    # Trim a remote speck near an edge only if there is no text box
    # and a large vertical gap. Retain all source pixels for inspection.
    bands = runs(mask[top:bottom].sum(1) > 0, round(em * 0.5))
    if len(bands) > 1:
        cursor = bottom
        for a, b in bands[::-1]:
            a += top
            b += top
            if (
                a < 0.58 * h
                or mask[a:b].sum() > 0.35 * em * em
                or any(a < l["box"][3] and l["box"][1] < b for l in p["lines"])
            ):
                break
            cursor = a
        if (
            cursor < bottom
            and not mask[max(top, cursor - round(0.62 * em)) : cursor].any()
            and mask[cursor:bottom].sum() < 0.55 * em * em
        ):
            p["notes"].append("Inspect isolated marks below the final response.")
            bottom = cursor
    # Use the exam's labels as a vocabulary. Never supply missing labels
    # from answer order or from agreement with the official solution.
    cols = columns(p, p["lines"], known, mask, mode)
    # Keep label detection and boundary selection on the original mask.
    crop_mask = crop_ink.recover(img, mask, em) if img is not None else mask
    pad = max(6, int(0.43 * em))
    result = []
    for left, right in cols:
        group = locate(p, img, mask, known, left, right, top, bottom, em, detail, seen)
        if not group:
            loose = [left, 0, right, h]
            result.append(
                crop_record(p, loose, issues=["No reliable handwritten label"])
            )
            continue
        cuts = []
        prior = top
        for item in group:
            x, y, r, b = item["box"]
            end, start, curve, unsafe = separator(
                mask, left, right, item["box"], prior, em
            )
            if unsafe:
                item["reason"].append("Inspect crowded boundary")
                if cuts:
                    cuts[-1][0]["reason"].append("Inspect crowded boundary")
            for yy, bb, sec in headings:
                if yy < y:
                    section = sec
            item["section"] = section
            cuts.append((item, end, start, curve))
            prior = b
        first = cuts[0]
        lead = strip_bounds(mask, left, top, right, first[1], None, first[3], pad)
        if (
            lead
            and (
                lead[3] > 0.1 * h
                or lead[3] - lead[1] > 1.5 * em
                or any(
                    l["box"][1] < lead[3] and l["box"][3] < first[0]["box"][1]
                    for l in p["lines"]
                )
            )
            and lead[3] - lead[1] > em * 0.66
            and mask[lead[1] : lead[3], lead[0] : lead[2]].sum() > 0.10 * em * em
        ):
            result.append(
                crop_record(
                    p,
                    lead,
                    issues=["Possible continuation or unlabelled work"],
                    lower=first[3],
                )
            )
        for i, (item, _, start, upper) in enumerate(cuts):
            end = cuts[i + 1][1] if i + 1 < len(cuts) else bottom
            lower = cuts[i + 1][3] if i + 1 < len(cuts) else None
            for yy, bb, sec in headings:
                if item["box"][3] < yy < end:
                    end = yy
                    lower = None
                    item["reason"].append("Check section boundary")
            box = strip_bounds(crop_mask, left, start, right, end, upper, lower, pad)
            x, y, r, b = item["box"]
            if (
                not box
                or box[0] > x + 0.6 * em
                or box[1] > y + 0.6 * em
                or box[3] < b - 0.6 * em
            ):
                box = [left, min(start, y), right, min(h, max(end, b))]
                item["reason"].append("Check thin or faint strokes")
            if len(cols) > 1:
                item["reason"].append("Check column boundary")
            item["_known_numbers"] = known
            number_match.collect(p, item, img)
            result.append(crop_record(p, box, item, upper=upper, lower=lower))
    if not result:
        result = [crop_record(p, [0, 0, w, h], issues=["Inspect this page"])]
    return result, section


def link_continuation(previous, regs, p):
    """Propose a page-spanning answer only with consecutive IDs, a
    nearly full previous sheet, and multiple unnumbered text lines."""
    if not previous or len(regs) < 2:
        return
    last, lead, start = previous[-1], regs[0], regs[1]
    if "Possible continuation or unlabelled work" not in lead["review"]:
        return
    if last["label"].rpartition("/")[0] != start["label"].rpartition("/")[0]:
        return
    a, b = last["tag"], start["tag"]
    if a.isdigit() and b.isdigit():
        if int(b) != int(a) + 1:
            return
    elif not (
        re.fullmatch(r"\d+/[a-z]", a)
        and re.fullmatch(r"\d+/[a-z]", b)
        and a[:-1] == b[:-1]
        and ord(b[-1]) == ord(a[-1]) + 1
    ):
        return
    if "Readers disagree" in last["review"] + start["review"]:
        return
    if any("Check column boundary" in g["review"] for g in (last, start)):
        return
    x, y, r, b = lead["rect"]
    if y > 0.13 or b > 0.45 or r - x < 0.35 or last["rect"][3] < 0.87:
        return
    if last["rect"][2] - last["rect"][0] < 0.40:
        return
    prefix_lines = [
        l
        for l in p["lines"]
        if y < (l["box"][1] + l["box"][3]) / (2 * p["h"]) < b
    ]
    # A separate short marker can precede two long lines of unrelated work.
    if sum(l["box"][2] - l["box"][0] > 0.16 * p["w"] for l in prefix_lines) < 2 or any(
        label(t, set()) or re.match(r"^\(?[a-zA-Z]\)(?:\s|$)", segment.norm(t))
        for l in prefix_lines for t, v in l["reads"] if v > 0.55
    ):
        return
    lead.update(tag=last["tag"], label=last["label"])
    lead["review"] = ["Verify continuation from preceding page"]
    last["review"].append("Check continuation on next page")
