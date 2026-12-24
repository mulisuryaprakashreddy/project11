"""Optional check for a paper numbered 1 through N. Never create or renumber rows."""
import re

def plan(rows, total):
    original = [row["key"] for row in rows]
    if not total:
        return original, None
    parents = {}
    for key in original:
        section, tag = key.split("/", 1)
        parent = tag.split("/", 1)[0]
        if not re.fullmatch(r"[1-9][0-9]{0,2}", parent) or (
            parent in parents and parents[parent] != section
        ):
            return original, dict(total=total, active=False,
                note="The paper uses nonnumeric labels or restarts numbering. Using the printed labels.")
        parents[parent] = section
    valid = {str(n) for n in range(1, total + 1)}
    missing = sorted(valid - parents.keys(), key=int)
    outside = sorted(parents.keys() - valid, key=int)
    # Retain exact section/subpart keys. Missing numbers help locate handwriting
    # but cannot receive a score until an actual exam row exists.
    keys = [k for k in original if k.split("/")[1] in valid]
    keys.extend("MAIN/" + n for n in missing)
    return keys, dict(total=total, active=True, missing=missing, outside=outside)


def match_student(answers, rows, info, match):
    if any(g.get('_ballots') for g in answers):
        from number_match import compare_readers
        compare_readers(answers, rows, info)
    if not info or not info["active"]:
        match(answers, rows)
        return
    if any(g.get("_votes") for g in answers):
        from number_match import resolve
        resolve(answers, rows, info["total"])
    allowed = []
    for g in answers:
        tag = g.get("tag", "")
        parent = tag.split("/", 1)[0] if tag else ""
        if parent.isdecimal() and not 1 <= int(parent) <= info["total"]:
            g["row"] = None
            g["review"].append("Outside the entered question range")
        else:
            allowed.append(g)
    match(allowed, rows)
