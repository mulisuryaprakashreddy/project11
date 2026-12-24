"""Native-PDF page segmentation. Coordinates are in the exact raster used for display.

Locate the question number gutter(s) before interpreting numbers as labels.
Cut in the space between items or along ruling, never at a label's baseline.
"""

import re
from collections import Counter
from statistics import median
from uuid import uuid4

import cv2
import numpy as np

import patterns
from segment import SHORT, headers, norm, parse, runs, trim

TITLE = re.compile(
    r"^(?:.{1,55}\s[/|]\s*)?(?:section|part|sec\.)\s*[-:.]?\s*\(?([a-z]|[ivxlcdm]+|\d+)\)?(?=$|[\s.:–-])",
    re.IGNORECASE,
)
INSTRUCTION = re.compile(
    r"^(?:fill (?:in )?(?:the )?blanks?(?: (?:with|using) (?:one|a|the|two|appropriate|suitable|correct|missing)(?: (?:appropriate|suitable|correct|missing))? words?)?|(?:state |write |mark )?true (?:or|/) false|multiple[- ]choice questions?|short answer questions?|very short answer questions?|long answer questions?|choose (?:the )?correct (?:answer|option)s?)\s*[:.–-]?$",
    re.IGNORECASE,
)
PAGE = re.compile(
    r"(?:^|\s)(?:page\s*)?\d+\s*(?:/|of)\s*\d+\s*$|^page\s*\d+[. ]*$", re.IGNORECASE
)
POINT = re.compile(
    r"^\[?\s*(\d{1,3}(?:\.\d{1,2})?)\s*(?:marks?|points?|pts?)?\s*\]?$", re.IGNORECASE
)
LABEL = re.compile(
    r"^(?P<prefix>(?:(?:q(?:ues(?:tion)?)?|answers?|ans|sol(?:ution)?|प्रश्न|उत्तर)\s*\.?\s*(?:no\.?)?\s*[:#–-]?\s*))?(?P<opening>\(?)\s*(?P<num>\d{1,3})(?!\d)(?P<tail>.*)$",
    re.IGNORECASE,
)
ALTERNATIVE = re.compile(
    r"^\s*[-–—(]*\s*(?:or|either|alternatively|अथवा|या)\s*[-–—)]*\s*$", re.IGNORECASE
)


def extras(page, w, h):
    # Native objects complement the raster, including image-only equations.
    left, top, _, _ = page.bbox

    def coords(o):
        return [
            round((o["x0"] - left) * w / page.width),
            round((o["top"] - top) * h / page.height),
            round((o["x1"] - left) * w / page.width),
            round((o["bottom"] - top) * h / page.height),
        ]

    pictures = [
        coords(o)
        for o in page.images
        if 0 < o["height"] < 0.73 * page.height and o["width"] < 0.96 * page.width
    ]
    edges = [
        coords(o)
        for o in page.edges
        if o["width"] > 0.05 * page.width and o["height"] < 0.004 * page.height
    ]
    return pictures, edges


def text(line):
    return norm(line["reads"][0][0])


def candidate(t, role, known):
    """Parse a root first. A key's choice letter or rubric step is not a new ID."""
    if t.startswith("["):
        return None
    m = LABEL.match(t)
    if not m or not int(m["num"]):
        return None
    num = str(int(m["num"]))
    tail = m["tail"]
    pref = bool(m["prefix"])
    if not pref and re.match(r"^\.\d", tail):
        return None
    if not pref and re.match(
        r"^\s*(?:[+×÷=/%^−±⋅·*<>≤≥≈]|[-–]\s*\d|\b(?:cm|mm|marks?|kg|pts?)\b)",
        tail,
        re.IGNORECASE,
    ):
        return None
    if not pref and tail and not re.match(r"^[.\s:–—)(-]", tail):
        return None
    parsed = parse(t, role)
    tag = parsed[0] if parsed else num
    if role == "q" and re.search(r"\(a\).*\(b\)", tail, re.IGNORECASE):
        tag = num
    if role == "k":
        variants = {k for k in known if k == num or k.startswith(num + "/")}
        if num in variants and tag not in variants:
            tag = num
        if num not in variants:
            # Keys also print forms such as "3. (b) ..." for question 3(b).
            part = re.match(r"^\s*[.):–-]?\s*\(([a-z]|[ivx]+)\)", tail, re.IGNORECASE)
            if part and num + "/" + part[1].lower() in variants:
                tag = num + "/" + part[1].lower()
    style = (
        "explicit"
        if pref
        else "numbered"
        if tail.startswith((".", ")", "–", ":", "-", "(", "—")) or tag != num
        else "bare"
    )
    return tag, style


def horizontal_rules(p, mask, x, r, line_height):
    """Join adjacent cell borders and recognize repeated raster separators."""
    width = r - x
    band = mask[:, x:r].sum(axis=1) > 0.61 * width
    for a, b, c, e in p.get("edges", []):
        if min(c, r) - max(a, x) > 0.61 * width:
            band[max(0, b) : max(b + 1, e)] = True
    return [
        (int(a), int(b)) for a, b in runs(band) if b - a < max(5, 0.32 * line_height)
    ]


def compact_entries(line, matches, em):
    """Find printed boundaries from word boxes, including variable-width digits."""
    t = text(line)
    x, y, r, b = line["box"]
    words = line.get("words", [])
    offsets = {}
    offset = 0
    for u, v, s, e, word in words:
        offsets[offset] = u
        offset += len(norm(word)) + 1
    boundaries = [x]
    for m in matches[1:]:
        cut = offsets.get(m.start(), x + round((r - x) * m.start() / len(t)))
        prev = max(
            [s for u, v, s, e, word in words if s <= cut] + [cut - int(em * 0.25)]
        )
        boundaries.append(max(x, min(r, round((cut + prev) / 2))))
    boundaries.append(r)
    for m, lft, rgt in zip(matches, boundaries, boundaries[1:]):
        if lft >= rgt:
            continue
        key = parse("Q" + m[1], "k")
        if key:
            yield {
                "box": [lft, y, rgt, b],
                "tag": key[0],
                "read": m[0],
                "reason": ["Check compact cells"],
            }


def declarations(lines):
    # Use explicit exam metadata as a sanity check, never to invent rows.
    t = " ".join(text(l) for l in lines)
    total = re.search(
        r"\b(?:maximum|max\.?|total)\s+(?:marks|points)\s*[:=–-]?\s*(\d{1,4}(?:\.\d+)?)\b",
        t,
        re.IGNORECASE,
    )
    count = re.search(
        r"\b(?:paper (?:has|contains)|there are|consists of)\s+(\d{1,3})\s+questions\b",
        t,
        re.IGNORECASE,
    )
    return {
        "count": int(count[1]) if count else None,
        "total": float(total[1]) if total else None,
    }


def check_rows(rows, info):
    notes = []
    n = info.get("count")
    total = info.get("total")
    roots = {tuple(row["key"].split("/")[:2]) for row in rows}
    if n and len(roots) != n:
        notes.append(
            f"Paper mentions {n} questions. Found {len(roots)} main numbers. Check the pages."
        )
    if total and rows and all(r["maximum"] is not None for r in rows):
        found = sum(r["maximum"] for r in rows)
        if abs(found - total) > 0.005:
            notes.append(
                f"Paper states {total:g} marks. Detected maxima add to {found:g}. Check choices and marks."
            )
    return notes


def read_starts(p, role, expected, conventions=None):
    if conventions is None:
        conventions = patterns.learn([p], expected)
    w, h = p["w"], p["h"]
    known = {k.split("/", 1)[-1] for k in expected}
    lines = sorted(p["lines"], key=lambda l: (l["box"][1], l["box"][0]))
    em = max(6, median([l["box"][3] - l["box"][1] for l in lines] or [h / 78]))
    starts = []
    headings = []
    alternatives = []
    compact, skip = (
        patterns.matrix_cells(lines, known, em, w) if role == "k" else ([], set())
    )
    for line in lines:
        if id(line) in skip:
            continue
        t = text(line)
        x, y, _r, b = line["box"]
        sec = TITLE.match(t)
        if sec and (not re.search(r"\bhas\b", t, re.IGNORECASE) and len(t) < 80):
            headings.append((y, b, sec[1].upper(), t, x))
            continue
        if INSTRUCTION.fullmatch(t):
            headings.append((y, b, None, t, x))
            continue
        if ALTERNATIVE.fullmatch(t):
            alternatives.append((x, y))
            continue
        if y > 0.88 * h and PAGE.search(t):
            continue
        if role == "k":
            matches = list(SHORT.finditer(t))
            if len(matches) > 1 and matches[0].start() == 0:
                compact.extend(compact_entries(line, matches, em))
                continue
        # Isolated cells across a compact key can sit at any x coordinate.
        # Group them before excluding the marginal column used for scores.
        if role == "k" and (cell := SHORT.fullmatch(t)):
            parsed = parse("Q" + cell[1], "k")
            if parsed:
                starts.append(
                    dict(
                        tag=parsed[0],
                        style="numbered",
                        box=line["box"],
                        read=t,
                        reason=[],
                    )
                )
                continue
        hit = candidate(t, role, known) or patterns.alternate(t, conventions, known)
        if not hit:
            continue
        tag, style = hit
        if (
            x > 0.83 * w
            and style != "explicit"
            and not (role == "k" and SHORT.fullmatch(t))
        ):
            continue
        if (
            style == "bare"
            and t.isdigit()
            and y < 0.14 * h
            and any(
                abs(v["box"][1] - y) < 0.55 * em
                and v["box"][2] < x
                and text(v) in ("/", "|", "–", "-")
                for v in lines
            )
        ):
            continue
        if style == "bare" and (x > 0.72 * w or y > 0.925 * h):
            continue
        if role == "k" and style == "bare" and known and tag not in known:
            continue
        # Headers like '12 questions in this part' are not numbered items.
        if style == "bare" and re.match(
            r"^\d+\s+(?:questions?|pages?|minutes?|hours?|points?)\b", t, re.IGNORECASE
        ):
            continue
        starts.append(
            {"tag": tag, "style": style, "box": line["box"], "read": t, "reason": []}
        )
    # A strip can also consist of separate, widely spaced pieces (e.g. a key
    # printed in a row of narrow cells). Keep each cell at its true position.
    if role == "k":
        singles = [a for a in starts if SHORT.fullmatch(a["read"])]
        for a in singles:
            if any(
                other != a and abs(other["box"][1] - a["box"][1]) < 0.45 * em
                for other in singles
            ):
                starts.remove(a)
                a["reason"].append("Check compact cells")
                compact.append(a)
    starts = patterns.choose(starts, known)
    for c in compact:
        c["section"] = next(
            (sec for y, b, sec, t, x in reversed(headings) if sec and y < c["box"][1]),
            "",
        )
    return lines, starts, headings, alternatives, compact, em


def lanes(p, starts, lines, mode, em):
    w = p["w"]
    if mode == "one":
        return [(0, w)]
    if mode == "two":
        return [(0, w // 2), (w // 2, w)]
    # A recurring band of question starts with a real text gutter is a column.
    # A right-aligned list of bare marks cannot by itself create a second column.
    strong = [a for a in starts if a["style"] != "bare"]
    left = [a for a in strong if a["box"][0] < w * 0.33]
    right = [a for a in strong if w * 0.41 < a["box"][0] < w * 0.74]
    if not left or not right:
        return [(0, w)]
    main_x = median([a["box"][0] for a in right])
    right = [a for a in right if abs(a["box"][0] - main_x) < 0.07 * w]
    if not right:
        return [(0, w)]
    sx = min(a["box"][0] for a in right)
    # Require parallel items or multiple distinct labels in each band.
    if min(len(left), len(right)) == 1 and not any(
        abs(l["box"][1] - a["box"][1]) < em for l in left for a in right
    ):
        return [(0, w)]
    crossings = [
        l
        for l in lines
        if l["box"][0] < sx - em * 2
        and l["box"][2] > sx + em * 0.3
        and l["box"][1] > min(a["box"][1] for a in left + right)
    ]
    if len(crossings) > max(1, len(right) * 0.2):
        return [(0, w)]
    seam = max(int(sx - 1.25 * em), int(0.39 * w))
    return [(0, seam), (seam, w)]


def filter_lane(candidates, left, right, em, role, expected):
    # Keep the common left edge, while allowing prefixed starts further in.
    group = sorted(
        [a for a in candidates if left <= a["box"][0] < right],
        key=lambda a: a["box"][1],
    )
    if not group:
        return []
    width = right - left
    strong = [a for a in group if a["style"] != "bare"]
    margin = min(a["box"][0] for a in strong or group)
    bins = Counter(round(a["box"][0] / em) for a in strong)
    selected = []
    for a in group:
        x, y, _r, _b = a["box"]
        if a["style"] == "bare":
            if x > margin + 1.4 * em or x - left > width * 0.28:
                continue
            if strong and not expected and a["read"].isdigit() and len(strong) > 1:
                continue
            a["reason"].append("Check number without prefix")
        elif (
            a["style"] != "explicit"
            and x > margin + 2.0 * em
            and bins[round(x / em)] < 2
        ):
            continue
        if x - left > 0.54 * width and a["style"] != "explicit":
            continue
        if selected:
            prev = selected[-1]
            if abs(y - prev["box"][1]) < 0.7 * em:
                if x > prev["box"][0] and a["style"] != "explicit":
                    continue
                if x < prev["box"][0] and prev["style"] != "explicit":
                    selected[-1] = a
                    continue
                prev["reason"].append("Check adjacent labels")
                continue
        selected.append(a)
    return selected


def boundaries(group, lines, p, mask, left, right, em, top, end, headings, role):
    rules = horizontal_rules(p, mask, left, right, em)
    # Classify as ruled only if separators actually lie between consecutive IDs.
    centers = [(a["box"][1] + a["box"][3]) / 2 for a in group]
    separated = sum(
        any(y < u < v < z for u, v in rules) for y, z in zip(centers, centers[1:])
    )
    ruled = len(rules) >= 2 and separated >= max(1, 0.6 * (len(group) - 1))
    density = mask[:, left:right].sum(1)
    # Do not let a fraction's horizontal bar split numerator from denominator.
    protected = np.zeros(p["h"], bool)
    for u, v, s, t in p.get("pictures", []):
        if (
            s > left
            and u < right
            and s - u < right - left
            and 0 < t - v < p["h"] * 0.65
        ):
            protected[max(0, v) : t] = True
    clear = (density <= max(1, 0.001 * (right - left))) & ~protected
    gaps = [(int(a), int(b)) for a, b in runs(clear) if b - a >= max(2, 0.06 * em)]
    starts = []
    ends = []
    for i, a in enumerate(group):
        x, y, r, _b = a["box"]
        floor = top if not i else group[i - 1]["box"][3]
        ceiling = centers[i]
        # A label is sometimes vertically centered or baseline-aligned under a
        # tall inline object. Find another object on this start line.
        start_y = y
        for ux, uy, ur, ub in p.get("pictures", []):
            if (
                x <= ux < right
                and uy < y
                and ub >= y - 0.24 * em
                and uy >= floor
                and y - uy < 2.8 * em
            ):
                start_y = min(start_y, uy)
        if len(a["read"]) < 12:
            for l in lines:
                ux, uy, _ur, ub = l["box"]
                if (
                    r - 0.1 * em <= ux < min(right, r + 2 * em)
                    and floor < uy < y
                    and y - ub <= 0.6 * em
                    and y - uy < 1.7 * em
                ):
                    start_y = min(start_y, uy)
        between = [(u, v) for u, v in rules if floor - 0.25 * em <= u < v < ceiling]
        if between and ruled:
            stop, start = between[-1]
        else:
            choices = [
                (u, v)
                for u, v in gaps
                if v > floor and u <= start_y + 0.13 * em and v <= start_y + 0.43 * em
            ]
            if choices:
                u, v = choices[-1]
                if v < start_y - 2.8 * em:
                    a["reason"].append("Check wide leading gap")
                start = stop = round(max((u + v) / 2, v - 0.45 * em))
            elif not i and y <= top + em:
                start = stop = top
            else:
                start = stop = max(floor, round(start_y - 0.10 * em))
                a["reason"].append("Check cut at ink")
                if i:
                    group[i - 1]["reason"].append("Check bottom edge")
        if i:
            for dy, db, section, title, hx in headings:
                if floor < dy < start and (left <= hx < right or section):
                    stop = min(stop, round(dy - 0.12 * em))
            ends.append(max(floor, stop))
        starts.append(max(top, start))
    last = end
    if ruled and group:
        endings = [
            u for u, v in rules if u > group[-1]["box"][3] - 0.10 * em and u < end
        ]
        if endings:
            # A thin line inside a long solution is insufficient to truncate it.
            if density[endings[-1] + int(em * 0.4) : end].sum() < em:
                last = endings[-1]
    ends.append(last)
    return list(zip(starts, ends))


def region(p, role, box, entry=None, reasons=(), sec=""):
    label = entry["tag"] if entry else ""
    return {
        "instruction": entry.get("instruction", "") if entry else "",
        "id": uuid4().hex[:12],
        "role": role,
        "page": p["page"],
        "rect": [round(float(v) / d, 7) for v, d in zip(box, [p["w"], p["h"]] * 2)],
        "label": ((sec + "/" if sec else "") + label) if label else "",
        "tag": label,
        "maximum": entry.get("maximum") if entry else None,
        "read": entry["read"][:180] if entry else "",
        "row": None,
        "review": list(
            dict.fromkeys((entry["reason"] if entry else []) + list(reasons))
        ),
        "checked": False,
    }


def split(p, img, role, section, expected, repeat, mode, conventions=None):
    lines, starts, headings, alternatives, compact, em = read_starts(
        p, role, expected, conventions
    )
    w, h = p["w"], p["h"]
    mask = (cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) < 241).astype("uint8")
    top, bottom = headers(p, repeat)
    for l in lines:
        x, y, r, b = l["box"]
        if y > 0.87 * h and PAGE.search(text(l)):
            bottom = min(bottom, round(y - 0.18 * em))
    # A footer separator above a page number can be much higher than the
    # number itself. Leave it out only if it is isolated by blank space.
    if 0.88 * h < bottom < h:
        for a, b in reversed(horizontal_rules(p, mask, 0, w, em)):
            if (
                0.875 * h < a < b < bottom
                and mask[b + 3 : bottom].sum() < em
                and mask[max(0, a - int(0.4 * em)) : a - 2].sum() < em
            ):
                bottom = a - 2
                break
    pad = round(max(4, 0.42 * em))
    fragments = []
    for item in compact:
        x, y, r, b = item["box"]
        fragments.append(
            region(
                p,
                role,
                [x, max(0, y - 3), r, min(h, b + 3)],
                item,
                sec=item.get("section") or section,
            )
        )
    columns = lanes(p, starts, lines, mode, em)
    for left, right in columns:
        group = filter_lane(starts, left, right, em, role, expected)
        if not group:
            continue
        # Section is determined at the item's own position, not from preamble text.
        # An explicit 'OR' joining alternatives of the same number is a single unit.
        retained = []
        for i, a in enumerate(group):
            x, y, r, b = a["box"]
            next_y = group[i + 1]["box"][1] if i + 1 < len(group) else bottom
            base = a["tag"].split("/")[0]
            is_alt = any(
                left <= ax < right and y < ay < next_y for ax, ay in alternatives
            )
            if is_alt:
                a["tag"] = base
            if retained and retained[-1].get("alt") and retained[-1]["tag"] == base:
                retained[-1]["alt"] = is_alt
                continue
            a["alt"] = is_alt
            retained.append(a)
        group = retained
        for prev, a in zip(group, group[1:]):
            if a["style"] == "alphabetic" or prev["style"] == "alphabetic":
                continue
            n = patterns.ordinal(a["tag"])
            m = patterns.ordinal(prev["tag"])
            if (
                role == "q"
                and n not in (m, m + 1)
                and not any(
                    prev["box"][1] < dy < a["box"][1] and sec
                    for dy, _, sec, _, _ in headings
                )
            ):
                a["reason"].append("Check numbering gap")
        top = min(top, group[0]["box"][1])
        bottom = max(bottom, group[-1]["box"][3])
        bounds = boundaries(
            group, lines, p, mask, left, right, em, top, bottom, headings, role
        )
        # Evidence for a recurring right-aligned score column, independent of ID length.
        digits = [
            l["box"][2]
            for l in lines
            if left + 0.72 * (right - left) < l["box"][0] < right
            and POINT.fullmatch(text(l))
        ]
        col = None
        if digits:
            anchor = Counter(round(s / em) for s in digits).most_common(1)[0][0] * em
            cluster = [s for s in digits if abs(s - anchor) < em]
            if len(cluster) >= max(2, len(group) * 0.45):
                col = median(cluster)
        if not fragments or len(columns) > 1:
            # Retain potentially substantive leading material for review, without
            # creating a fictitious row for an exam masthead or column headings.
            first = bounds[0][0]
            # On subsequent pages keep the text below the running header.
            # A rule must precede the first label and have text above it.
            separators = [
                b
                for a, b in horizontal_rules(p, mask, left, right, em)
                if 0.045 * h < a < min(0.22 * h, first - 0.25 * em)
                and any(l["box"][3] < a for l in lines)
            ]
            body_top = max(top, separators[0] + 2) if separators else top
            lead = [
                l
                for l in lines
                if body_top <= l["box"][1] < first - 0.4 * em
                and left <= l["box"][0] < right
                and not TITLE.match(text(l))
                and not INSTRUCTION.fullmatch(text(l))
            ]
            last_heading = max(
                [v for _, v, _, _, _ in headings if v < first] + [body_top]
            )
            continuation = p["page"] > 1 and any(
                l["box"][1] > last_heading + 0.1 * em for l in lead
            )
            shared = any(
                re.search(
                    r"\b(?:passage|case study|following (?:text|graph|diagram|table|data|extract)|questions?\s+\d+\s*[-–])\b",
                    text(l),
                    re.IGNORECASE,
                )
                for l in lead
            )
            if role == "q" and len(lead) >= 3 and sum(len(text(l)) for l in lead) > 180:
                shared = shared or any(
                    re.search(
                        r"\b(?:extracts?|sources?|passage|case study|questions?\s+\d+\s*[-–])\b",
                        text(l),
                        re.IGNORECASE,
                    )
                    for l in lines
                    if l["box"][1] < first
                )
            graphic = any(
                x >= left
                and x < right
                and y >= last_heading
                and b < first
                and b - y > em * 2
                for x, y, r, b in p.get("pictures", [])
            )
            if continuation or (shared and lead) or graphic:
                pre = trim(mask, [left, last_heading, right, first], pad)
                if pre:
                    pre_item = region(
                        p, role, pre, reasons=["Shared material or continuation"]
                    )
                    pre_item["lead"] = "shared" if shared else "possible"
                    pre_item["read"] = " ".join(text(l) for l in lead)[:180]
                    fragments.append(pre_item)
        for i, (entry, (start, end)) in enumerate(zip(group, bounds)):
            x, y, r, b = entry["box"]
            if start >= end or end < b - 0.45 * em:
                start = min(y, start)
                end = max(end, b)
                entry["reason"].append("Check close rows")
            for dy, db, sec, title, hx in headings:
                if dy < y and (
                    len(columns) == 1 or left <= hx < right or dy < group[0]["box"][1]
                ):
                    if sec:
                        section = sec
                        entry["instruction"] = ""
                    elif role == "q":
                        entry["instruction"] = title.rstrip(" :")
            if role == "q":
                entry["maximum"] = patterns.score(
                    entry, lines, start, end, left, right, em, col, POINT
                )
            box = trim(mask, [left, start, right, end], pad, entry["box"])
            if box:
                fragments.append(region(p, role, box, entry, sec=section))
    # If a column or a split point would sever an image, preserve its complete
    # bounds as a separate unassigned crop. It may be a shared illustration.
    for x, y, r, b in p.get("pictures", []):
        if min(r - x, b - y) < 0.32 * em or b <= top or y >= bottom:
            continue
        if not (0 <= x < r <= w and 0 <= y < b <= h) or not fragments:
            continue
        covered = False
        affected = []
        for fragment in fragments:
            u, v, s, t = [round(a * d) for a, d in zip(fragment["rect"], [w, h, w, h])]
            if u <= x + 1 and v <= y + 1 and s >= r - 1 and t >= b - 1:
                covered = True
                break
            if min(s, r) > max(u, x) + 1 and min(t, b) > max(v, y) + 1:
                affected.append(fragment)
        if not covered and (affected or (r - x > em and b - y > em)):
            for item in affected:
                msg = "Check graphic at crop edge"
                if msg not in item["review"]:
                    item["review"].append(msg)
            box = [max(0, x - pad), max(0, y - pad), min(w, r + pad), min(h, b + pad)]
            fragments.append(
                region(p, role, box, reasons=["Check unassigned illustration"])
            )
    if not fragments:
        # Use the normal manual-review path for pages with no confident IDs.
        box = trim(mask, [0, top, w, bottom], pad) or [0, 0, w, h]
        fragments.append(
            region(p, role, box, reasons=["No reliable number. Inspect this page."])
        )
    # Preserve explanatory material printed after a compact grid. It may
    # describe several cells, so it must not be silently assigned to one.
    if compact and not starts:
        end_grid = max(a["box"][3] for a in compact)
        below = [
            l
            for l in lines
            if end_grid + 0.6 * em < l["box"][1] < bottom - 0.6 * em
            and not PAGE.search(text(l))
        ]
        if below and sum(len(text(l)) for l in below) > 24:
            start_notes = max(end_grid + 1, min(l["box"][1] for l in below) - pad)
            extra = trim(mask, [0, start_notes, w, bottom], pad)
            if extra:
                fragments.append(
                    region(
                        p,
                        role,
                        extra,
                        reasons=["Additional text below the answer grid"],
                    )
                )
        section = compact[-1].get("section") or section
    return fragments, section
