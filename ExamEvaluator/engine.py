"""Single-process, sequential document analysis. Model state dies with the job."""

import json
import os
import sys
import time
import traceback
import uuid
from pathlib import Path

import cv2
import pdfplumber
import psutil
import pypdfium2 as pdf

import digital
import handwriting
import patterns
import question_count
import readers
import segment
import vision


def write(path, value):
    tmp = path.with_suffix(".part")
    tmp.write_text(
        json.dumps(value, ensure_ascii=False, allow_nan=False), encoding="utf8"
    )
    os.replace(tmp, path)


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def identifier():
    return uuid.uuid4().hex[:12]


def use_model(action, default, notes):
    try:
        return action()
    except Exception as error:
        print("Model stage:", type(error).__name__, file=sys.stderr, flush=True)
        notes.append("A model was unavailable. Check this page manually or run setup.")
        return default


def analyze_page(image, native, role, options):
    mode = options.get("mode", "balanced")
    ai = mode != "manual"
    notes = []
    layout = []
    A = 0
    h, w = image.shape[:2]
    lines = vision.native_lines(native)
    photo = role == "s" or not lines or sum(len(l["reads"][0][0]) for l in lines) < 12
    if role == "s" and len(native) > 2 and options.get("native_student"):
        photo = False
    if options.get("force_ocr") and role != "s":
        photo = True
    if photo and ai:
        if options.get("straighten", True):
            angle, conf = use_model(
                lambda: readers.orientation(vision.scaled(image, 1000)), (0, 0), notes
            )
            if angle and conf >= 0.82:
                A = angle
            elif angle:
                notes.append("Check orientation")
            original = image
            image = vision.align(image, A, notes)
            if role == "s":
                image = handwriting.level(image, notes)
            h, w = image.shape[:2]

        def scan(view):
            return use_model(
                lambda: vision.scan(
                    view, dual=True, detail=mode == "detail", prefixes=role == "s"
                ),
                [],
                notes,
            )

        lines = scan(image)
        if role == "s" and A == 180:
            # The document classifier can confidently invert unfamiliar
            # scripts. Compare the number gutter in both orientations.
            upright_notes = []
            upright = handwriting.level(
                vision.align(original, 0, upright_notes), upright_notes
            )
            upright_lines = scan(upright)
            a = handwriting.orientation_score(lines, w)
            b = handwriting.orientation_score(upright_lines, upright.shape[1])
            if b > a + 0.5 or (a < 0.9 and b >= a):
                image, lines, A = upright, upright_lines, 0
                h, w = image.shape[:2]
                notes = upright_notes + [
                    "Check orientation. Kept original direction after comparing both number margins."
                ]
            else:
                notes.append("Verify the 180 degree rotation against Original.")
        if role == "s" and options.get("straighten", True):
            del original
        if not lines:
            notes.append("No readable text. Inspect the original.")
        g = cv2.cvtColor(vision.scaled(image, 1100), cv2.COLOR_BGR2GRAY)
        if cv2.Laplacian(g, cv2.CV_64F).var() < 18:
            notes.append("Low detail or blur")
    if ai and photo and role != "s":
        small = vision.scaled(image, 1280)
        results = use_model(lambda: readers.layout(small), [], notes)
        for label, coords, score in results:
            scale = [w / small.shape[1], h / small.shape[0]] * 2
            layout.append((label, [round(a * b) for a, b in zip(coords, scale)], score))
    return image, dict(
        lines=lines,
        layout=layout,
        w=w,
        h=h,
        photo=photo,
        notes=list(dict.fromkeys(notes)),
        angle=A,
    )


def process(folder, role, opts, expected, report):
    doc = pdf.PdfDocument(folder / (role + ".pdf"))
    pages = []
    source = None
    try:
        if role != "s" or opts.get("native_student"):
            try:
                source = pdfplumber.open(folder / (role + ".pdf"))
            except Exception:
                pass
        for idx in range(len(doc)):
            report(role, idx + 1, len(doc), "Reading page")
            im = vision.render(doc, idx)
            native = []
            pictures, edges = [], []
            if source is not None:
                try:
                    native = vision.native(source.pages[idx], im.shape[1], im.shape[0])
                    pictures, edges = digital.extras(
                        source.pages[idx], im.shape[1], im.shape[0]
                    )
                except Exception:
                    pass
                finally:
                    if idx < len(source.pages):
                        source.pages[idx].close()
            result, meta = analyze_page(im, native, role, opts)
            meta["page"] = idx + 1
            meta.update(pictures=pictures, edges=edges)
            vision.save(folder / f"{role}{idx + 1}.png", result)
            pages.append(meta)
            del im, result
    finally:
        doc.close()
        if source is not None:
            source.close()
    if role == "q" and pages and not pages[0]["photo"]:
        pages[0]["declarations"] = digital.declarations(pages[0]["lines"])
    repeated = segment.repeated(pages)
    section = ""
    parent = ""
    all_regions = []
    conventions = patterns.learn(pages, expected) if role in ("q", "k") else None
    previous = []
    for p in pages:
        page = p["page"]
        report(role, page, len(pages), "Locating crop edges")
        im = vision.load(folder / f"{role}{page}.png")
        mode = opts.get(role + "cols", "auto")
        if role in ("q", "k") and not p["photo"]:
            regs, section = digital.split(
                p, im, role, section, expected, repeated, mode, conventions
            )
            if previous:
                patterns.link(previous, regs, pages[page - 2], p)
            previous = regs
        elif role == "s" and p["photo"] and opts.get("mode") != "manual":
            previous = []
            try:
                if opts.get("_number_range"):
                    p["_number_range"] = opts["_number_range"]
                regs, section = handwriting.segment_page(
                    p,
                    im,
                    section,
                    expected,
                    repeated,
                    mode,
                    opts.get("mode") == "detail",
                    {g["tag"] for g in all_regions if g["tag"]},
                )
                if all_regions and all_regions[-1]["page"] == page - 1:
                    handwriting.link_continuation(all_regions, regs, p)
            except Exception:
                traceback.print_exc()
                p["notes"].append(
                    "Could not verify handwritten boundaries. Review the full page."
                )
                regs = [
                    handwriting.crop_record(
                        p, [0, 0, p["w"], p["h"]], issues=["Inspect this page"]
                    )
                ]
        else:
            previous = []
            regs, section, parent = segment.segment(
                p, im, role, section, parent, expected, repeated, mode
            )
        p.pop("_number_range", None)
        all_regions.extend(regs)
        del im
    return [
        {
            k: v
            for k, v in p.items()
            if k not in ("lines", "layout", "pictures", "edges")
        }
        for p in pages
    ], all_regions


def build_rows(qs):
    rows = []
    seen = {}
    for q in qs:
        tag = q["tag"]
        if not tag:
            continue
        key = q["label"] if q["label"] != tag else "MAIN/" + tag
        # A repeated label can be a continuation, not an extra graded question.
        if key in seen:
            if not q.get("lead"):
                q["review"].append("Repeated question ID")
            q["row"] = seen[key]
            continue
        ref = identifier()
        rows.append(
            dict(
                id=ref,
                label=q["label"],
                key=key,
                maximum=q["maximum"],
                score=None,
                comment="",
                recheck=False,
            )
        )
        q["row"] = seen[key] = ref
    return rows


def match(regions, rows):
    previous = {}
    for reg in regions:
        tag = reg["tag"]
        if not tag:
            continue
        label = reg["label"]
        full = label != tag
        pool = [row for row in rows if row["key"].split("/", 1)[1] == tag]
        if full:
            exact = [row for row in pool if row["key"] == label]
            if exact:
                pool = exact
            elif len(pool) == 1 and pool[0]["key"].startswith("MAIN/"):
                reg["review"].append("Check section")
            else:
                pool = []
        if len(pool) != 1:
            reg["review"].append("Ambiguous number" if pool else "No exact question ID")
            continue
        if "Readers disagree" in reg["review"]:
            continue
        rid = pool[0]["id"]
        reg["row"] = rid
        if rid in previous:
            reg["review"].append("Repeated answer or continuation")
            previous[rid]["review"].append("Multiple fragments")
        previous[rid] = reg


def run(folder):
    opts = read(folder / "options.json")
    start = time.monotonic()
    peak = 0

    def report(role, num, total, stage):
        nonlocal peak
        peak = max(peak, int(psutil.Process().memory_info().rss / 2**20))
        write(
            folder / "progress.json",
            dict(
                status="running", role=role, page=num, total=total, stage=stage, mb=peak
            ),
        )
        print(role, num, total, stage, peak, flush=True)

    data = dict(
        revision=0, rows=[], regions=[], pages={}, mode=opts["mode"], name=opts["name"]
    )
    if (folder / "template.json").exists():
        old = read(folder / "template.json")
        data["pages"] = old["pages"]
        data["regions"] = old["regions"]
        data["rows"] = old["rows"]
    else:
        pages, qs = process(folder, "q", opts, [], report)
        data["rows"] = build_rows(qs)
        if pages:
            pages[0]["notes"].extend(
                digital.check_rows(data["rows"], pages[0].get("declarations", {}))
            )
        data["regions"] = qs
        data["pages"]["q"] = pages
        kp, keys = process(folder, "k", opts, [r["key"] for r in data["rows"]], report)
        match(keys, data["rows"])
        data["regions"].extend(keys)
        data["pages"]["k"] = kp
    student_keys, count_info = question_count.plan(data["rows"], opts.get("question_count"))
    if count_info:
        data["count_check"] = count_info
    if count_info and count_info["active"] and opts["mode"] != "manual":
        opts["_number_range"] = count_info["total"]
    sp, answers = [], []
    if (folder / "s.pdf").exists():
        sp, answers = process(
            folder, "s", opts, student_keys, report
        )
    question_count.match_student(answers, data["rows"], count_info, match)
    data["regions"].extend(answers)
    data["pages"]["s"] = sp
    data.update(seconds=round(time.monotonic() - start, 1), sampled_mb=peak)
    write(folder / "initial.json", data)
    write(folder / "state.json", data)
    write(folder / "progress.json", dict(status="ready"))


if __name__ == "__main__":
    folder = Path(sys.argv[1]).resolve()
    try:
        run(folder)
    except Exception as exc:
        traceback.print_exc()
        write(
            folder / "progress.json",
            dict(
                status="failed",
                error=type(exc).__name__
                + " during analysis. Check PDF pages, free disk space and the setup check. Try manual mode.",
            ),
        )
        sys.exit(1)
