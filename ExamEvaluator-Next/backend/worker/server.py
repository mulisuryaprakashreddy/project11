"""Document operations called through private pipes by Nest. No HTTP listener."""

import csv
import io
import json
import math
import os
import re
import shutil
import tempfile
import threading
import zipfile
from pathlib import Path

import pypdfium2 as pdf
from fastapi import HTTPException
from fastapi.responses import FileResponse, Response
from PIL import Image, ImageDraw
from starlette.background import BackgroundTask

import suggestions
import hashlib

ROOT = Path(__file__).resolve().parent
DATA = Path(os.getenv("EXAM_DATA", str(ROOT / "data"))).resolve()
DATA.mkdir(parents=True, exist_ok=True)
lock = threading.RLock()
pdf_lock = threading.Lock()
image_lock = threading.Semaphore(2)
active = {}
advising = threading.Lock()
LIMIT = 60 * 1024 * 1024


# One request at a time per worker. Mutable evaluation data comes from Prisma.
snapshots = {}

def read(p):
    entry = snapshots.get(p.parent.name)
    if entry and p.name in ("state.json","options.json","advice.json"):
        return entry[p.stem]

    return json.loads(p.read_text(encoding="utf8"))


def write(p, obj):
    tmp = p.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(obj, ensure_ascii=False, allow_nan=False), encoding="utf8"
    )
    os.replace(tmp, p)


def require(condition, detail="Invalid data", status=400):
    if not condition:
        raise HTTPException(status, detail)


def job(j):
    require(
        re.fullmatch("[a-f0-9]{16}", j) and (DATA / j).is_dir(),
        "Unknown evaluation",
        404,
    )
    return DATA / j


def state(d):
    if d.name in snapshots:
        return snapshots[d.name]["state"]
    require((d / "state.json").exists(), "Still processing", 409)
    return read(d / "state.json")


def valid_page(d, role, n):
    require(
        role in ("q", "k", "s") and 1 <= n <= len(state(d)["pages"][role]),
        "Unknown page",
        404,
    )


def history():
    if snapshots:
        return [dict(id=i, exam_id=e["examId"], status=e["status"],
                     classroom=e["options"].get("classroom", {})) for i,e in snapshots.items()]
    result = []
    with lock:
        for d in sorted(DATA.iterdir(), key=lambda f: f.stat().st_mtime, reverse=True):
            if (
                not re.fullmatch("[a-f0-9]{16}", d.name)
                or not (d / "options.json").exists()
            ):
                continue
            status = (
                "running"
                if d.name in active
                else ("ready" if (d / "state.json").exists() else "failed")
            )
            options = read(d / "options.json")
            result.append(
                {
                    "id": d.name,
                    "name": options["name"],
                    "question_count": options.get("question_count"),
                    "exam_id": options.get("exam_id"),
                    "classroom": options.get("classroom", {}),
                    "has_student": (d / "s.pdf").exists(),
                    "status": status,
                }
            )
    return result


def totals(rows):
    marked = [r["score"] for r in rows if r["score"] is not None]
    caps = [r["maximum"] for r in rows if r["maximum"] is not None]
    return dict(earned=round(sum(marked), 2), marked=len(marked), count=len(rows),
                maximum=round(sum(caps), 2) if len(caps) == len(rows) else None,
                recheck=any(r.get("recheck") for r in rows))


def students_for(exam_id):
    return [entry for entry in history() if entry["exam_id"] == exam_id]


def students(j: str):
    with lock:
        job(j)
        entries = students_for(j)
        for item in entries:
            if item["status"] == "ready":
                item["totals"] = totals(state(job(item["id"]))["rows"])
        return sorted(entries, key=lambda e: e["classroom"].get("roll","").casefold())


def student_options(src, opts):
    parent = read(src / "options.json")
    info = opts["classroom"]
    name, roll = info["student"], info["roll"]
    require(name and roll, "Enter the student name and roll number.")
    require(not any(entry["status"] != "failed" and
                    entry["classroom"].get("roll", "").casefold() == roll.casefold()
                    for entry in students_for(src.name)),
            "That roll number already exists for this exam.", 409)
    require(not (src / "s.pdf").exists(), "Choose a question paper and key first.")
    return dict(parent, exam_id=src.name, name=parent["name"] + " / " + name,
                classroom=dict(parent.get("classroom", {}), student=name, roll=roll))


def validate_pdf(path):
    with pdf_lock:
        try:
            with pdf.PdfDocument(path) as doc:
                require(0 < len(doc) <= 100, "Use a PDF with 1 to 100 pages.")
                for i in range(len(doc)):
                    w, h = doc.get_page_size(i)
                    require(
                        1 < min(w, h)
                        and max(w, h) < 15000
                        and max(w, h) < min(w, h) * 10,
                        "Unusual page dimensions",
                    )
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(400, "Cannot open PDF. Use an unencrypted, valid PDF.")


def reuse(src, d):
    old = state(src)
    template = {
        "rows": old["rows"],
        "pages": {k: old["pages"][k] for k in "qk"},
        "regions": [g for g in old["regions"] if g["role"] != "s"],
    }
    require(template["rows"], "Add questions before reusing an exam")
    for r in template["rows"]:
        r.update(score=None, comment="", recheck=False)
    for role in "qk":
        for file in [src / (role + ".pdf"), *src.glob(role + "[0-9]*.png")]:
            try:
                os.link(file, d / file.name)
            except OSError:
                shutil.copyfile(file, d / file.name)
    write(d / "template.json", template)


def parse_count(value):
    value = str(value).strip()
    if not value:
        return None
    require(re.fullmatch(r"[1-9][0-9]{0,2}", value),
            "Enter a whole number from 1 to 999 or leave the question count blank.")
    return int(value)


def remove(j: str):
    with lock:
        d = job(j)
        require(j not in active, "Analysis still running", 409)
        require(not students_for(j), "Remove linked student evaluations first.", 409)
        shutil.rmtree(d)
        return {"removed": True}


def valid_num(x, maximum=100000):
    return (
        type(x) in (int, float)
        and math.isfinite(x)
        and 0 <= x <= maximum
        and abs(x * 100 - round(x * 100)) < 1e-7
    )


def valid_id(i):
    return isinstance(i, str) and re.fullmatch("[a-f0-9]{12}", i)


def edits(data, old):
    rows = data.get("rows")
    regions = data.get("regions")
    require(
        isinstance(rows, list)
        and len(rows) <= 2500
        and isinstance(regions, list)
        and len(regions) <= 10000
    )
    seen = set()
    labels = set()
    rout = []
    for r in rows:
        require(isinstance(r, dict) and valid_id(r.get("id")) and r["id"] not in seen)
        label = r.get("label", "").strip()
        require(
            0 < len(label) <= 64 and label not in labels,
            "Each row needs a unique question label.",
        )
        labels.add(label)
        seen.add(r["id"])
        m = r.get("maximum")
        s = r.get("score")
        require(m is None or valid_num(m), "Check maximum marks.")
        require(
            s is None or valid_num(s, m if m is not None else 100000),
            "Marks must be between zero and the maximum, with at most two decimals.",
        )
        rout.append(
            dict(
                id=r["id"],
                label=label,
                key=str(r.get("key", "MAIN/" + label))[:120],
                maximum=m,
                score=s,
                comment=str(r.get("comment", ""))[:3000],
                recheck=bool(r.get("recheck")),
            )
        )
    ids = set()
    gout = []
    prior = {g["id"]: g for g in old["regions"] if g.get("edges")}
    for g in regions:
        require(isinstance(g, dict) and valid_id(g.get("id")) and g["id"] not in ids)
        ids.add(g["id"])
        role = g.get("role")
        n = g.get("page")
        row = g.get("row")
        require(
            role in ("q", "k", "s")
            and type(n) is int
            and 1 <= n <= len(old["pages"][role])
            and (row is None or row in seen)
        )
        b = g.get("rect")
        require(
            isinstance(b, list)
            and len(b) == 4
            and all(type(x) in (float, int) and 0 <= x <= 1 for x in b)
            and b[2] - b[0] > 0.001
            and b[3] - b[1] > 0.001,
            "Draw a larger box inside the page.",
        )
        gout.append(
            dict(
                id=g["id"],
                role=role,
                page=n,
                row=row,
                rect=b,
                checked=bool(g.get("checked")),
                review=[str(a)[:100] for a in g.get("review", [])[:10]],
                read=str(g.get("read", ""))[:200],
                instruction=str(g.get("instruction", ""))[:120],
                tag=str(g.get("tag", ""))[:64],
                label=str(g.get("label", ""))[:64],
            )
        )
        source = prior.get(g["id"])
        if (
            source
            and g.get("edges")
            and source["rect"] == b
            and source["role"] == role
            and source["page"] == n
        ):
            gout[-1]["edges"] = source["edges"]
    old.update(rows=rout, regions=gout, revision=old["revision"] + 1)
    return old


def raster(im, limit=0):
    if limit and max(im.size) > limit:
        im.thumbnail((limit, limit), Image.Resampling.LANCZOS)
    binary = io.BytesIO()
    im.save(binary, format="PNG", compress_level=2)
    return Response(binary.getvalue(), media_type="image/png")


def sheet(j: str, role: str, n: int, original: bool = False):
    d = job(j)
    valid_page(d, role, n)
    if not original:
        return FileResponse(d / f"{role}{n}.png")
    with pdf_lock:
        with pdf.PdfDocument(d / (role + ".pdf")) as doc:
            page = doc[n - 1]
            bmp = page.render(scale=min(2800 / max(page.get_size()), 5))
            try:
                return raster(bmp.to_pil().convert("RGB"))
            finally:
                bmp.close()
                page.close()


def pixel_box(rect, w, h):
    # Saved automatic edges are normalized to seven decimal places. Snap
    # near-integers back to their exact pixel before rounding manual boxes
    # outwards, so exporting cannot add a one-pixel neighbor or table line.
    units = []
    for fraction, size in zip(rect, (w, h, w, h)):
        pixel = fraction * size
        units.append(round(pixel) if abs(pixel - round(pixel)) < 0.0005 else pixel)
    x, y, r, b = units
    return (
        max(0, min(w - 1, int(x))),
        max(0, min(h - 1, int(y))),
        max(int(x) + 1, math.ceil(r)) if x < w else w,
        max(int(y) + 1, math.ceil(b)) if y < h else h,
    )


def crop_pixels(image, box, edges=None):
    """Non-rectangular clipping follows a verified blank corridor only.
    The source raster remains intact. Editing any edge restores a plain box.
    """
    patch = image.crop(box)
    if not edges:
        return patch
    x, y, r, b = box
    w, h = image.size
    draw = ImageDraw.Draw(patch)
    for side, points in edges.items():
        path = [(round(u * w) - x, round(v * h) - y) for u, v in points]
        outer = -1 if side == "top" else patch.height
        draw.polygon([(path[0][0], outer), *path, (path[-1][0], outer)], fill="white")
    return patch


def crop(j: str, role: str, n: int, rect: str, full: bool = False, rid: str = ""):
    d = job(j)
    valid_page(d, role, n)
    try:
        x, y, r, b = map(float, rect.split(","))
    except ValueError:
        raise HTTPException(400, "Invalid crop")
    require(0 <= x < r <= 1 and 0 <= y < b <= 1)
    edges = None
    if rid:
        for g in state(d)["regions"]:
            if (
                g["id"] == rid
                and g["page"] == n
                and g["role"] == role
                and g["rect"] == [x, y, r, b]
            ):
                edges = g.get("edges")
                break
    with image_lock, Image.open(d / f"{role}{n}.png") as im:
        w, h = im.size
        return raster(
            crop_pixels(im, pixel_box((x, y, r, b), w, h), edges),
            0 if full else 950,
        )


def signature(obj, rid):
    row = next((r for r in obj["rows"] if r["id"] == rid), None)
    if not row:
        return None
    inputs = [row["maximum"], row["label"],
              [[g["role"],g["page"],g["rect"],g.get("edges"),g.get("instruction",""),
                g.get("checked",False),g.get("read","")] for g in obj["regions"] if g["row"]==rid]]
    # JS round-trips 1.0 as 1. Saving a mark must not invalidate unchanged crops.
    canonical = json.loads(json.dumps(inputs), parse_int=float)
    return hashlib.sha256(json.dumps(canonical,sort_keys=True).encode()).hexdigest()


def current_results(folder,obj):
    file = folder / "advice.json"
    if folder.name not in snapshots and not file.exists():
        return {}
    return {rid:r for rid,r in read(file).items() if r["signature"]==signature(obj,rid)}


def suggest(j: str, rid: str, data: dict):
    subject = data.get("subject", "general")
    note = data.get("note", "")
    verified = data.get("verified", "")
    require(isinstance(verified, str) and len(verified) <= 1200)
    require(isinstance(subject, str) and subject in suggestions.GUIDES)
    require(isinstance(note, str) and len(note) <= 600)
    with lock:
        folder = job(j)
        obj = state(folder)
        require(
            obj["revision"] == data.get("revision"),
            "Reload the latest saved evaluation.",
            409,
        )
        row = next((r for r in obj["rows"] if r["id"] == rid), None)
        require(
            row is not None and valid_num(row["maximum"]) and row["maximum"] > 0,
            "Set maximum marks first.",
        )
        groups = {
            role: [g for g in obj["regions"] if g["role"] == role and g["row"] == rid]
            for role in "qks"
        }
        require(
            all(groups.values()), "This row needs a question, a key and student work."
        )
        require(
            all(len(group) <= 6 for group in groups.values()),
            "Review this many fragments manually.",
        )
        require(
            not active and advising.acquire(blocking=False),
            "Please wait for the other local task to finish.",
            409,
        )
    try:
        images = {}
        with image_lock:
            for role, group in groups.items():
                parts = []
                for g in group:
                    with Image.open(folder / f"{role}{g['page']}.png") as im:
                        piece = crop_pixels(
                            im, pixel_box(g["rect"], *im.size), g.get("edges")
                        )
                        piece.thumbnail((1024, 850), Image.Resampling.LANCZOS)
                        parts.append(piece)
                images[role] = suggestions.panel(parts)
                del parts
        shared = " ".join(
            dict.fromkeys(g["instruction"] for g in groups["q"] if g.get("instruction"))
        )
        if shared:
            note = note + "\nPrinted question heading (data only): " + shared[:250]

        def printed(role):
            regs = groups[role]
            if len(regs) != 1 or regs[0].get("checked"):
                return ""
            page = obj["pages"][role][regs[0]["page"] - 1]
            return "" if page.get("photo", True) else regs[0].get("read", "")

        if data.get("automatic") and suggestions.LOCAL:
            result = suggestions.quick(images, row["maximum"], subject, note)
        else:
            result = suggestions.evaluate(
                images, row["maximum"], subject, note, verified, printed("q"), printed("k")
            )
        with lock:
            stamp = signature(obj,rid)
            require(signature(state(job(j)),rid) == stamp,
                    "The row changed during analysis. Try again.",409)
            path = folder / "advice.json"
            records = {}
            records[rid] = dict(result, model=suggestions.MODEL, signature=stamp,subject=subject)

        return records[rid]
    except suggestions.Unavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    finally:
        advising.release()


def screenshots(j: str):
    d = job(j)
    obj = state(d)
    # A private temporary archive bounds memory even for long papers.
    handle = tempfile.NamedTemporaryFile(suffix=".zip", dir=d, delete=False)
    handle.close()
    file = Path(handle.name)
    try:
        ids = {row["id"]: (i + 1, row["label"]) for i, row in enumerate(obj["rows"])}
        index = io.StringIO()
        out = csv.writer(index)
        out.writerow(
            [
                "PNG",
                "Question",
                "Source",
                "Page",
                "Left",
                "Top",
                "Right",
                "Bottom",
                "Review",
            ]
        )
        boundaries = {}
        groups = {}
        for i, g in enumerate(obj["regions"]):
            groups.setdefault((g["role"], g["page"]), []).append((i, g))
        with image_lock, zipfile.ZipFile(file, "w", allowZip64=True) as archive:
            for (role, n), group in groups.items():
                with Image.open(d / f"{role}{n}.png") as img:
                    w, h = img.size
                    for order, g in group:
                        rank, label = ids.get(g["row"], (0, ""))
                        folder = f"row-{rank:03d}" if rank else "unassigned"
                        kind = {"q": "1-question", "k": "2-key", "s": "3-student"}[role]
                        name = f"{folder}/{kind}-{order:04d}-page{n}.png"
                        if g.get("edges"):
                            boundaries[name] = {
                                k: g[k] for k in ("page", "rect", "edges")
                            }
                        box = pixel_box(g["rect"], w, h)
                        with archive.open(name, "w") as fp:
                            crop_pixels(img, box, g.get("edges")).save(
                                fp, format="PNG", compress_level=2
                            )
                        out.writerow(
                            [
                                name,
                                cell(label),
                                role,
                                n,
                                *box,
                                "" if g["checked"] else cell(", ".join(g["review"])),
                            ]
                        )
            if boundaries:
                archive.writestr("boundaries.json", json.dumps(boundaries, indent=2))
            archive.writestr("index.csv", index.getvalue().encode("utf-8-sig"))
        return FileResponse(
            file,
            filename="screenshots.zip",
            background=BackgroundTask(file.unlink, missing_ok=True),
        )
    except Exception:
        file.unlink(missing_ok=True)
        raise


def cell(t):
    return "'" + t if t.lstrip().startswith(("=", "+", "-", "@")) else t


def class_marks(j: str):
    """One row per student, with separate columns for each question label."""
    with lock:
        folder = job(j)
        exam = state(folder)
        opts = read(folder / "options.json")
        entries = students_for(j)
        if exam["pages"]["s"]:
            entries = [dict(id=j, classroom=opts.get("classroom", {}), status="ready")]
        entries.sort(key=lambda e: e["classroom"].get("roll", "").casefold())
        labels = dict.fromkeys(r["label"] for r in exam["rows"])
        records = []
        for entry in entries:
            info = entry["classroom"]
            identity = [cell(opts["name"])] + [
                cell(info.get(k,"")) for k in ("institution","className","section","roll","student")
            ]
            status = entry["status"]
            if status != "ready":
                records.append((identity + [status] + [None]*5, {}))
                continue
            student = job(entry["id"])
            obj = state(student)
            scores = totals(obj["rows"])
            suggestions_by_id = current_results(student, obj)
            if scores["recheck"]:
                status = "Recheck"
            elif not scores["marked"]:
                status = "Unmarked"
            elif scores["marked"] < scores["count"] or scores["maximum"] is None:
                status = "Partial"
            else:
                status = "Complete"
            answers = {}
            for row in obj["rows"]:
                label = row["label"]
                labels[label] = None
                result = suggestions_by_id.get(row["id"])
                ai = None if result is None else result["score"]
                if result is not None and ai is None:
                    ai = "Teacher review"
                answers[label] = [row["score"], row["maximum"], ai, cell(row["comment"])]
            records.append((identity + [status, scores["earned"] if scores["marked"] else None,
                            scores["maximum"], scores["marked"], scores["count"],
                            sum(r["score"] is not None for r in suggestions_by_id.values())], answers))
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Exam", "Institution", "Class", "Section", "Roll number", "Student",
                     "Status", "Awarded total", "Maximum", "Questions marked", "Questions",
                     "AI scores available"] +
                    [f"Q{label} {field}" for label in labels
                     for field in ("awarded", "maximum", "AI suggested", "remarks")])
    for values, answers in records:
        writer.writerow(values + [v for label in labels for v in answers.get(label, [None]*4)])
    return Response(out.getvalue().encode("utf-8-sig"), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="class-marks.csv"'})


def marks(j: str):
    obj = state(job(j))
    out = io.StringIO()
    writer = csv.writer(out)
    info = read(job(j)/"options.json").get("classroom",{})
    results = current_results(job(j), obj)
    writer.writerow(["Question", "Max", "Awarded", "Note", "Review", "Student pages",
                     "AI suggested", "AI reason", "Institution", "Class", "Section", "Student", "Roll number"])
    for row in obj["rows"]:
        assigned = [a for a in obj["regions"] if a["row"] == row["id"]]
        pages = [str(a["page"]) for a in assigned if a["role"] == "s"]
        issues = []
        if obj["pages"]["s"] and not pages:
            issues.append("No match")
        if any(not a["checked"] and a["review"] for a in assigned):
            issues.append("Check crops")
        if row["recheck"]:
            issues.append("Recheck grade")
        if row["score"] is None:
            issues.append("Ungraded")
        if row["id"] in results and results[row["id"]]["score"] is None:
            issues.append("AI requested teacher review")
        writer.writerow(
            [
                cell(row["label"]),
                row["maximum"],
                row["score"],
                cell(row["comment"]),
                ", ".join(issues),
                ", ".join(pages),
                results.get(row["id"],{}).get("score"),
                cell(results.get(row["id"],{}).get("reason","")),
                *[cell(info.get(k,"")) for k in ("institution","className","section","student","roll")],
            ]
        )
    return Response(
        out.getvalue().encode("utf-8-sig"),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="marks.csv"'},
    )


