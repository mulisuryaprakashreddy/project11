"""Infer label conventions from a document's repeated text and geometry.

No subject dictionary or external inference. Ambiguous material stays available
for inspection. The caller retains the unmodified PDF text for display.
"""

import re
from collections import defaultdict

from segment import norm, parse

# Accept a Unicode word (or short multi-word phrase) before a numbered label.
# Recurrence is required. Words are deliberately not treated as a translation.
PREFIX = re.compile(
    r"^([^\W\d_][^\d\W_]*(?:[ ]+[^\W\d_]+){0,2})[ .:#–-]+(\d{1,3})([.)：:–—-](?!\d)|\([a-z]\)|$)(.*)$",
    re.IGNORECASE,
)
LETTER = re.compile(r"^([A-Z])[.):](?:\s|$)")
ROMAN = re.compile(r"^(?:[\[(]?)([ivxlcdm]+)(?:[\]).:：](?:\s|$)|$)", re.IGNORECASE)
VALID = re.compile(r"M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$")
VALUES = dict(zip("IVXLCDM", [1, 5, 10, 50, 100, 500, 1000]))


def ordinal(label):
    tag = label.split("/")[0].upper()
    if tag.isdigit():
        return int(tag)
    if not tag or not VALID.fullmatch(tag):
        return None
    total = prior = 0
    for ch in reversed(tag):
        v = VALUES[ch]
        total += v if v >= prior else -v
        prior = v
    return total


def evidence(items, known):
    # Multiple aligned lines with different numbers, supported by either
    # a neighbouring number or a recognized set in the question paper.
    ids = {item[0] for item in items}
    if len(ids) < 2:
        return False
    positions = [x for _, x in items]
    if (
        not any(abs(a - b) < 0.035 for a, b in zip(positions, positions[1:]))
        and len(items) < 4
    ):
        return False
    nums = {ordinal(t) for t in ids}
    return any(n + 1 in nums for n in nums if n is not None) or ids.issubset(known)


def learn(pages, expected):
    known = {k.split("/", 1)[-1].split("/")[0] for k in expected}
    family = defaultdict(list)
    romans = []
    letters = set()
    for p in pages:
        if p.get("photo"):
            continue
        for line in p["lines"]:
            t = norm(line["reads"][0][0])
            x = line["box"][0] / p["w"]
            if x > 0.77:
                continue
            m = PREFIX.match(t)
            if (
                m
                and int(m[2])
                and m[1].casefold()
                not in {"section", "part", "page", "fig", "figure", "table", "chapter"}
            ):
                family[m[1].casefold()].append((str(int(m[2])), x))
            letter = LETTER.match(t)
            if letter and (
                letter[1] in known
                or re.search(r"\[\d+(?:[.,]\d+)?(?: marks?)?\]$", t, re.IGNORECASE)
                or any(
                    abs(peer["box"][1] - line["box"][1])
                    < 0.6 * (line["box"][3] - line["box"][1])
                    and peer["box"][0] > line["box"][2]
                    and re.fullmatch(r"\[\d+(?:[.,]\d+)?\]", norm(peer["reads"][0][0]))
                    for peer in p["lines"]
                )
            ):
                letters.add(letter[1])
            m = ROMAN.match(t)
            if m and ordinal(m[1]) is not None:
                romans.append((m[1].upper(), x))
    # A lone I, V or X cannot establish an alphabetic series. Use the
    # document-wide key set when the current page holds only a single item.
    if known and all(re.fullmatch("[A-Z]", key) for key in known):
        letters.update(known)
    if not any(chr(ord(c) + 1) in letters for c in letters):
        letters.clear()
    return (
        {name for name, items in family.items() if evidence(items, known)},
        evidence(romans, known),
        letters,
    )


def alternate(t, conventions, known):
    words, roman_family, letters = conventions
    letter = LETTER.match(t)
    if letter and letter[1] in letters:
        return letter[1], "alphabetic"
    m = ROMAN.match(t)
    if m and (roman_family or m[1].upper() in known) and ordinal(m[1]) is not None:
        return m[1].upper(), "roman"
    m = PREFIX.match(t)
    if m and m[1].casefold() in words and int(m[2]):
        tag = str(int(m[2]))
        parsed = parse("Q" + m[2] + m[3] + m[4])
        if parsed and (not known or parsed[0] in known):
            tag = parsed[0]
        return tag, "inferred"
    return None


def choose(starts, known):
    # Repeated printed numeric labels take priority over internal Roman
    # steps. If roman labels are primary, ignore loose numeric marks.
    roots = [a for a in starts if a["style"] in ("numbered", "explicit")]
    inferred = [a for a in starts if a["style"] == "inferred"]
    roman = [a for a in starts if a["style"] == "roman"]
    alphabet = [a for a in starts if a["style"] == "alphabetic"]
    if alphabet and not roots and not inferred:
        return alphabet
    if roots:
        starts = [
            a
            for a in starts
            if a["style"] not in ("roman", "inferred", "alphabetic")
            or a["tag"] in known
            or (a["style"] == "inferred" and len(inferred) > len(roots))
        ]
    elif inferred or roman:
        primary = "inferred" if len(inferred) > len(roman) else "roman"
        starts = [a for a in starts if a["style"] == primary]
    # A bare number in the body of a labelled solution is especially
    # unreliable when an explicit label for the same number already exists.
    strong = {a["tag"] for a in starts if a["style"] != "bare"}
    return [a for a in starts if a["style"] != "bare" or a["tag"] not in strong]


# Explicit scores have priority over unqualified bracketed numbers.
SCORE = re.compile(
    r"(?<![\w.])(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:marks?|points?|pts?|puntos?|pontos?)\b",
    re.IGNORECASE,
)
BRACKET = re.compile(r"\[\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*\]\s*$")
PAREN = re.compile(r"\(\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*\)\s*$")


def score(entry, lines, top, bottom, left, right, em, column, point):
    x, y, _, _ = entry["box"]
    candidates = []
    prev = None

    def value(m):
        return float(m[1].replace(",", "."))

    for line in lines:
        u, v, s, t = line["box"]
        if not left <= u < right or not top <= (v + t) / 2 < bottom:
            continue
        raw = norm(line["reads"][0][0])
        # Join a unit wrapped onto the next line only inside this lane and box.
        joined = raw
        if (
            prev
            and 0 < v - prev[0] < 2.4 * em
            and re.search(r"[\[(]\s*\d+(?:[.,]\d+)?\s*$", prev[1])
        ):
            joined = prev[1] + " " + raw
        prev = v, raw
        m = SCORE.search(joined)
        if m and (
            m.start() > 0
            and joined[m.start() - 1] in "[("
            or re.search(
                r"(?:marks?|points?|pts?|puntos?|pontos?)\s*[\])]?\s*$",
                joined,
                re.IGNORECASE,
            )
        ):
            candidates.append((4, value(m)))
        elif (m := BRACKET.search(raw)) and (
            m.start() or u > left + 0.55 * (right - left)
        ):
            # Exclude indexing expressions such as data[3] in code.
            if not m.start() or not raw[m.start() - 1].isalnum():
                candidates.append((3, value(m)))
        elif (
            column
            and abs(s - column) < em * 0.85
            and (m := point.fullmatch(raw))
            and u > x + em
            and abs(v - y) < 2 * em
        ):
            candidates.append((2, value(m)))
        elif (m := PAREN.search(raw)) and (
            u > left + 0.65 * (right - left)
            or (m.start() and raw[m.start() - 1].isspace() and v - y < 1.8 * em)
        ):
            candidates.append((1, value(m)))
    if not candidates:
        return None
    best = max(candidates)[0]
    vals = {v for priority, v in candidates if priority == best}
    if len(vals) > 1:
        entry["reason"].append("Check multiple possible maxima")
        return None
    return vals.pop()


CONTINUED = re.compile(
    r"\b(?:continu(?:e[ds]?|ing|ation)|turn over|next page|overleaf|suite|fortsetzung|continúa)\b",
    re.IGNORECASE,
)


def link(previous, current, prevpage, curpage):
    """Only propose a cross-page link when the neighbouring labels and
    page-break evidence agree. Do not silently attach an unrelated passage."""
    if (
        not previous
        or not current
        or not current[0].get("lead")
        or curpage["page"] != prevpage["page"] + 1
    ):
        return
    tail = next((g for g in reversed(previous) if g["tag"]), None)
    following = next((g for g in current if g["tag"]), None)
    if not tail or not following:
        return
    a, b = ordinal(tail["tag"]), ordinal(following["tag"])
    if (
        not a
        or b != a + 1
        or tail["label"].split("/")[:-1] != following["label"].split("/")[:-1]
    ):
        return
    pre = current[0]
    if pre["lead"] != "possible" or pre["rect"][1] > 0.32:
        return
    start = tail["rect"][1] * prevpage["h"]
    end = tail["rect"][3] * prevpage["h"]
    tail_text = " ".join(
        norm(l["reads"][0][0]) for l in prevpage["lines"] if start <= l["box"][1] <= end
    )
    explicit = CONTINUED.search(tail_text[-180:]) or CONTINUED.search(pre["read"][:90])
    if not explicit:
        return
    pre.update(
        tag=tail["tag"],
        label=tail["label"],
        review=["Check continuation from previous page"],
    )


def matrix_cells(lines, known, em, w):
    """Recognize an ID row over an aligned answer-letter row in a compact key.
    Require three distinct known labels, one answer per column and whitespace
    between columns. Text in other table shapes is left to standard analysis."""
    if len(known) < 3:
        return [], set()
    bands = []
    for l in lines:
        words = l.get("words") or [(*l["box"], norm(l["reads"][0][0]))]
        for x, y, r, b, t in words:
            if not bands or abs((b + y) / 2 - bands[-1][0]) > 0.5 * em:
                bands.append(((b + y) / 2, []))
            bands[-1][1].append((x, y, r, b, norm(t), id(l)))
    result = []
    seen = set()
    for (y, up), (z, down) in zip(bands, bands[1:]):
        if not 0.7 * em < z - y < 5 * em:
            continue
        ids = sorted([a for a in up if a[4].isdecimal() and a[4].lstrip("0") in known])
        opts = sorted(
            [a for a in down if re.fullmatch(r"\(?[A-H]\)?", a[4], re.IGNORECASE)]
        )
        if (
            len(ids) < 3
            or len(set(i[4] for i in ids)) != len(ids)
            or len(ids) != len(opts)
        ):
            continue
        if any(abs(i[0] + i[2] - o[0] - o[2]) > 2 * em for i, o in zip(ids, opts)):
            continue
        if any(
            min(j[0], p[0]) - max(i[2], o[2]) < 0.55 * em
            for i, o, j, p in zip(ids, opts, ids[1:], opts[1:])
        ):
            continue
        for i, o in zip(ids, opts):
            x = max(0, min(i[0], o[0]) - round(0.22 * em))
            r = min(w, max(i[2], o[2]) + round(0.22 * em))
            result.append(
                dict(
                    box=[x, i[1], r, o[3]],
                    tag=i[4].lstrip("0"),
                    read=i[4] + " " + o[4],
                    reason=["Check vertical key cell"],
                )
            )
            seen.update([i[5], o[5]])
    return result, seen
