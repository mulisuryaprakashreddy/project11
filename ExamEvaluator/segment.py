"""Question identifiers, layout and conservative image segmentation."""

import re
import unicodedata as ud
from collections import Counter
import numpy as np
from vision import foreground

SECTION = re.compile(
    r"(?:^|\s)(?:section|part|sec\.?)\s*[-–:]?\s*\(?([a-z]|[ivx]{1,5}|\d{1,2})\)?(?=\W|$)",
    re.I,
)
ROOT = re.compile(
    r"^(?P<pre>(?:q(?:ues(?:tion)?s?)?|answers?|ans|solutions?|sol|प्रश्न|उत्तर)\s*\.?\s*(?:no\.?)?\s*[.:#-]?\s*)?(?P<open>[\[(]?)\s*(?P<n>\d{1,3})(?!\d)(?P<end>[\])]?)",
    re.I,
)
PART = re.compile(
    r"^\s*(?:[.(\[]\s*([a-z]|[ivx]{1,5}|\d{1,2})\s*[)\]]?|([a-z]|[ivx]{1,5})\s*\))(?=$|[^a-z0-9])",
    re.I,
)
SUB = re.compile(r"^\s*(?:\(([a-z]|[ivx]{1,5})\)|([a-z]|[ivx]{1,5})[.)])(?=\s|$)", re.I)
MARK = re.compile(
    r"(?:\[|\()\s*(\d{1,3}(?:\.\d{1,2})?)\s*(?:marks?|pts?|points?)?\s*[\])]\s*$|\b(\d{1,3})\s*(?:marks?|pts?|points?)\b",
    re.I,
)
SHORT = re.compile(
    r"(?<![\w.])(?:Q\.?\s*)?([0-9]{1,3}(?:\([a-z]\))?)\s*[-–—:.=)]\s*\(?([a-h])\)?(?=\s|,|;|$)",
    re.I,
)


def norm(t):
    return "".join(
        str(ud.decimal(c)) if c.isdecimal() else c for c in ud.normalize("NFKC", t)
    ).strip()


def parse(text, role="q", parent=""):
    """Return a section-free ID and its evidence class. Weak numbers need review."""
    t = norm(text).strip(" |•")
    # Keep nested labels but do not promote a decimal or a mark annotation.
    t = re.sub(r"^(\d+)\.\s+([a-z]\))", r"\1 \2", t, flags=re.I)
    m = ROOT.match(t)
    if not m:
        if re.match(r"^(?:q|ans)\.?\s*$", t, re.I):
            return None
        sub = SUB.match(t)
        if not sub:
            return None
        part = (sub[1] or sub[2]).lower()
        if not parent:
            return part, "part only"
        parts = parent.split("/")
        nested = (
            len(parts) > 1
            and re.fullmatch("[ivx]+", part)
            and (len(parts) > 2 or not re.fullmatch("[ivx]+", parts[1]))
        )
        anchor = parts[:2] if nested else parts[:1]
        return "/".join(anchor + [part]), "subpart"
    num = int(m["n"])
    if num == 0:
        return None
    tail = t[m.end() :]
    prefix = bool(m["pre"])
    delim = bool(m["end"])
    if not prefix and not delim and re.match(r"^\.\d", tail):
        return None
    parts = [str(num)]
    for _ in range(3):
        part = PART.match(tail)
        if not part:
            break
        if (part[1] or part[2]).isdigit() and not re.search(r"[)\]]", part[0]):
            break
        # "1. A long question" is not subpart A.
        if part[0].lstrip().startswith(".") and re.match(r"^\.\s", part[0].lstrip()):
            break
        parts.append((part[1] or part[2]).lower())
        tail = tail[part.end() :]
    if len(parts) == 1 and not prefix and not delim:
        if re.match(
            r"^\s*(?:[+×÷=/%^]|[xX]\s*[+=]|marks?\b|cm\b|kg\b|mm\b|m[l]?\b)", tail, re.I
        ):
            return None
        if tail and not re.match(r"^[.\s:–—-]", tail):
            return None
        if tail.startswith("-") and re.match(r"^-\s*\d", tail):
            return None
    if prefix or len(parts) > 1 or delim or tail.startswith((".", ":", "–", "—", "-")):
        style = "explicit" if prefix else "numbered"
    else:
        if role == "s" and tail.strip():
            return None
        style = "bare"
    return "/".join(parts), style


def repeated(pages):
    counts = Counter()
    for p in pages:
        counts.update({finger(l, p) for l in p["lines"] if on_edge(l, p)})
    return {f for f, n in counts.items() if n >= 2 and n >= len(pages) * 0.55}


def on_edge(line, page):
    return line["box"][3] < 0.14 * page["h"] or line["box"][1] > 0.9 * page["h"]


def finger(line, page):
    t = norm(line["reads"][0][0]).lower()
    return re.sub("[^a-z0-9]+", "", t), round(line["box"][1] / page["h"] * 20)


def headers(p, repeat):
    top = 0
    bottom = p["h"]
    for l in p["lines"]:
        if not on_edge(l, p):
            continue
        t = norm(l["reads"][0][0])
        x, y, r, b = l["box"]
        if re.match(r"^(page\s*\d+|\d+\s*(?:of|/)\s*\d+)\s*$", t, re.I) or (
            finger(l, p) in repeat
            and len(t) > 3
            and not parse(t, "s")
            and not SECTION.search(t)
        ):
            if y > 0.85 * p["h"]:
                bottom = min(bottom, y)
            else:
                top = max(top, b)
    return top, bottom


def distance(a, b):
    return abs((a[1] + a[3]) - (b[1] + b[3])) / 2


def anchors(p, role, section, parent, expected, repeat):
    h, w = p["h"], p["w"]
    found = []
    sections = []
    order = sorted(p["lines"], key=lambda l: (l["box"][1], l["box"][0]))
    for l in order:
        x, y, r, b = l["box"]
        t = norm(l["reads"][0][0])
        sec = SECTION.search(t)
        if sec and (sec.start() < 3 or y < 0.13 * h):
            section = sec[1].upper()
            sections.append([y, section, b])
            parent = ""
            continue
        if on_edge(l, p) and finger(l, p) in repeat and not parse(t, role):
            continue
        if role == "k":
            short = list(SHORT.finditer(t))
            if len(short) > 1 or (short and short[0].group(0) == t):
                for j, m in enumerate(short):
                    idpart = parse("Q" + m[1], "k")[0]
                    left = round(x + (r - x) * m.start() / len(t))
                    right = round(
                        x
                        + (r - x)
                        * (short[j + 1].start() if j + 1 < len(short) else len(t))
                        / len(t)
                    )
                    found.append(
                        dict(
                            tag=idpart,
                            section=section,
                            box=[left, y, right, b],
                            reads=m[0],
                            style="compact",
                            reason=["Check compact key cell"],
                            max=None,
                        )
                    )
                continue
        if x > 0.79 * w:
            continue
        results = []
        for raw, confidence in l["reads"]:
            result = parse(raw, role, parent)
            if result:
                label, style = result
                matches = any(q.split("/", 1)[-1] == label for q in expected)
                results.append((matches, style == "explicit", confidence, label, style))
        if not results:
            continue
        matches, _, conf, tag, style = max(results)
        issues = []
        if style in ["part only", "subpart"]:
            if role == "q":
                if not parent or x > 0.38 * w:
                    continue
                # A run of short options can also be multiple choice, keep visible.
                if any(
                    abs(m["box"][1] - y) < (b - y) * 0.6 and m["style"] == "subpart"
                    for m in found
                ):
                    continue
            if not matches and role != "q" and style == "subpart":
                if not any(q.endswith("/" + tag.split("/")[-1]) for q in expected):
                    continue
            issues.append("Check part or option")
        if style == "bare":
            # A diagram stroke can be mistaken for a lone "1". Require corroboration
            # before changing the boundary of an otherwise unlabelled fragment.
            if (
                l["via"] == "ocr"
                and role == "s"
                and (conf < 0.83 or len([v for v in results if v[3] == tag]) < 2)
            ):
                continue
            if y > 0.92 * h or x > 0.32 * w and not 0.48 * w < x < 0.64 * w:
                continue
            if role != "q" and not matches:
                continue
            issues.append("Number without prefix")
        if (
            style != "explicit"
            and not matches
            and role == "s"
            and x > 0.25 * w
            and not 0.45 * w < x < 0.65 * w
        ):
            continue
        if style == "numbered" and role == "s" and not matches:
            issues.append("Unknown number")
        if role == "s" and style == "numbered" and x > 0.32 * w:
            issues.append("Check margin")
        if l["via"] == "ocr":
            if len({v[3] for v in results}) > 1:
                issues.append("Readers disagree")
            elif len(results) < 2:
                issues.append("One label read")
            if conf < 0.83:
                issues.append("Unclear label")
        # Prefer the full subpart over a preceding isolated parent if both are on one line.
        overlap = next(
            (
                a
                for a in found
                if distance(a["box"], l["box"]) < 0.45 * (b - y)
                and abs(a["box"][0] - x) < 0.09 * w
            ),
            None,
        )
        if overlap:
            if overlap["tag"] == tag:
                continue
            if style == "subpart" and tag.startswith(overlap["tag"] + "/"):
                overlap["tag"] = tag
                overlap["reads"] += " " + t[:12]
                parent = tag
                continue
            overlap["reason"].append("Adjacent labels")
            continue
        parent = tag
        maximum = None
        if role == "q":
            for u in order:
                ux, uy, ur, ub = u["box"]
                if ux < x - 3 or distance(l["box"], u["box"]) > 0.68 * max(
                    b - y, ub - uy
                ):
                    continue
                m = MARK.search(u["reads"][0][0])
                if (
                    m
                    and any(c.isdigit() for c in m[0])
                    and not (ux == x and m.start() == 0)
                ):
                    maximum = float(m[1] or m[2])
                    break
        found.append(
            dict(
                tag=tag,
                section=section,
                box=l["box"],
                reads=" · ".join(t[:36] for t, _ in l["reads"]),
                style=style,
                reason=issues,
                max=maximum,
            )
        )
    if role == "q":
        # Lines of short MC choices belong to the prompt. Preserve all pixels.
        retained = []
        for a in found:
            if a["style"] == "subpart":
                siblings = [
                    u
                    for u in found
                    if u["style"] == "subpart"
                    and u["section"] == a["section"]
                    and a["tag"].split("/")[0] == u["tag"].split("/")[0]
                ]
                if len(siblings) >= 3 and all(
                    len(u["reads"]) < 35 and u["max"] is None for u in siblings
                ):
                    if (
                        retained
                        and "Check options or parts" not in retained[-1]["reason"]
                    ):
                        retained[-1]["reason"].append("Check options or parts")
                    continue
            retained.append(a)
        found = retained
    return found, section, parent, sections


def columns(p, starts, mode):
    w, h = p["w"], p["h"]
    if mode == "one":
        return [(0, w)]
    if mode == "two":
        return [(0, w // 2), (w // 2, w)]
    left = [a for a in starts if a["box"][0] < w * 0.36]
    right = [a for a in starts if 0.44 * w < a["box"][0] < 0.75 * w]
    if not left or not right:
        return [(0, w)]
    seam = int(min(a["box"][0] for a in right) - w * 0.025)
    if seam < w * 0.39 or seam > w * 0.69:
        return [(0, w)]
    cross = [
        l
        for l in p["lines"]
        if 0.12 * h < l["box"][1] < 0.91 * h
        and l["box"][0] < seam - w * 0.03
        and l["box"][2] > seam + w * 0.02
    ]
    if len(cross) > 1:
        return [(0, w)]
    if len(right) > 1 or any(
        distance(a["box"], b["box"]) < 0.03 * h for a in left for b in right
    ):
        return [(0, seam), (seam, w)]
    return [(0, w)]


def runs(yes):
    delta = np.diff(np.r_[0, np.asarray(yes, dtype="int8"), 0])
    return zip(np.where(delta == 1)[0], np.where(delta == -1)[0])


def cut(mask, box, last, x, r, protect):
    """Find a nearby blank strip above the next label. Avoid horizontal ink cuts."""
    _, y, _, b = box
    height = b - y
    a = max(last, y - max(25, int(2.2 * height)))
    end = min(b, y + max(2, int(0.22 * height)))
    if end <= a:
        return y, True
    column = mask[a:end, x:r]
    clear = column.sum(axis=1) <= max(1, (r - x) * 0.0018)
    for name, (u, v, s, t), conf in protect:
        if (
            name in ("image", "figure", "table", "formula", "chart")
            and conf > 0.47
            and s > x
            and u < r
            and v < end
            and t > a
            and t - v < 0.5 * len(mask)
        ):
            clear[max(v - a, 0) : t - a] = False
    gaps = [
        (start + a, finish + a)
        for start, finish in runs(clear)
        if finish - start >= max(2, int(0.035 * height))
    ]
    if gaps:
        start, finish = max(gaps, key=lambda z: z[1])
        return int(max((start + finish) / 2, finish - 0.48 * height)), False
    return y, True


def trim(mask, box, pad, force=None):
    """Keep any significant ink including strokes not described by text boxes."""
    x, y, r, b = map(int, box)
    if b <= y or r <= x:
        return None
    a = mask[y:b, x:r]
    ys = np.flatnonzero(a.sum(1) >= 2)
    xs = np.flatnonzero(a.sum(0) >= 2)
    if not len(ys) or not len(xs):
        return list(box) if force else None
    u, v, s, t = x + xs[0], y + ys[0], x + xs[-1] + 1, y + ys[-1] + 1
    if force:
        u = min(u, force[0])
        v = min(v, force[1])
        s = max(s, force[2])
        t = max(t, force[3])
    return list(
        map(int, [max(x, u - pad), max(y, v - pad), min(r, s + pad), min(b, t + pad)])
    )


def segment(p, img, role, section, parent, expected, repeat, mode):
    import uuid

    w, h = p["w"], p["h"]
    starts, section, parent, sections = anchors(
        p, role, section, parent, expected, repeat
    )
    fragments = []

    def add(box, anchor, issues):
        if box is None or box[2] <= box[0] or box[3] <= box[1]:
            return
        info = anchor or {}
        tag = info.get("tag", "")
        sec = info.get("section", "")
        fragments.append(
            dict(
                id=uuid.uuid4().hex[:12],
                role=role,
                page=p["page"],
                rect=[round(v / d, 7) for v, d in zip(box, [w, h, w, h])],
                label=((sec + "/" if sec else "") + tag) if tag else "",
                tag=tag,
                maximum=info.get("max"),
                read=info.get("reads", ""),
                row=None,
                review=list(dict.fromkeys(info.get("reason", []) + issues)),
                checked=False,
            )
        )

    mask = foreground(img, p["photo"])
    pad = max(7, round(w * 0.012))
    # Repeated footers do not define content. Never trim away an actual anchor.
    top, bottom = headers(p, repeat)
    if starts:
        top = min(top, min(a["box"][1] for a in starts))
        bottom = max(bottom, max(a["box"][3] for a in starts))
    if role == "k":
        for a in starts:
            if a["style"] == "compact":
                x, y, r, b = a["box"]
                add([x, max(0, y - pad // 3), r, min(h, b + pad // 3)], a, [])
        if starts and all(a["style"] == "compact" for a in starts):
            # Keep material outside compact cells available as a visible candidate.
            extras = mask.copy()
            for a in starts:
                x, y, r, b = a["box"]
                extras[max(0, y - pad) : b + pad, max(0, x - pad) : r + pad] = 0
            residual = trim(extras, [0, top, w, bottom], pad)
            if residual is not None and extras[top:bottom].sum() > h * 0.3:
                add(residual, None, ["Check extra key material"])
            return fragments, section, parent
    starts = [a for a in starts if a["style"] != "compact"]
    cols = columns(p, starts, mode)
    for x, r in cols:
        group = sorted(
            [a for a in starts if x <= a["box"][0] < r], key=lambda a: a["box"][1]
        )
        borders = []
        last = top
        for a in group:
            y, unsafe = cut(mask, a["box"], last, x, r, p["layout"])
            if unsafe:
                a["reason"].append("Check top edge")
                if borders:
                    borders[-1][1]["reason"].append("Check bottom edge")
            borders.append((y, a))
            last = a["box"][3]
        edge = borders[0][0] if borders else bottom
        if edge > top:
            unlabelled = trim(mask, [x, top, r, edge], pad)
            if unlabelled:
                u, v, s, t = unlabelled
                # Ignore a section title only when it accounts for all pre-label ink.
                heading_only = any(
                    v >= yy - pad * 2 and t <= end + pad * 2 for yy, _, end in sections
                )
                # Avoid a thin page rule masquerading as a continuation.
                ink = mask[v:t, u:s]
                active = np.count_nonzero(ink.sum(1) > 2)
                if (
                    not heading_only
                    and active > max(6, h * 0.0035)
                    and (not borders or (edge - top) > 0.022 * h)
                ):
                    if role == "s" or p["page"] > 1 or not borders or edge > h * 0.28:
                        add(
                            unlabelled,
                            None,
                            [
                                "Possible continuation or unlabelled work"
                                if borders
                                else "No reliable label"
                            ],
                        )
        for i, (a, anchor) in enumerate(borders):
            b = bottom if i + 1 == len(borders) else borders[i + 1][0]
            if b - a < 3:
                add(anchor["box"], anchor, ["Overlapping starts"])
                continue
            issues = []
            if len(cols) > 1:
                issues.append("Check column boundary")
            boundaries = [
                yy for yy, _, end in sections if a < yy < b and yy > anchor["box"][3]
            ]
            if boundaries:
                b = min(boundaries)
                issues.append("Section change")
            if anchor["box"][3] > b:
                issues.append("Check overlapping work")
            region = trim(mask, [x, a, r, b], pad, anchor["box"])
            add(region, anchor, issues)
    if not fragments:
        add([0, 0, w, h], None, ["Inspect this page"])
    return fragments, section, parent
