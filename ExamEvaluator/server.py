"""Local-only HTTP interface. No model loading in the web process."""

import csv
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import webbrowser
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path

import pypdfium2 as pdf
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageDraw
from starlette.background import BackgroundTask
from starlette.middleware.trustedhost import TrustedHostMiddleware

import suggestions
import teacher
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


def read(p):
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
    require((d / "state.json").exists(), "Still processing", 409)
    return read(d / "state.json")


def valid_page(d, role, n):
    require(
        role in ("q", "k", "s") and 1 <= n <= len(state(d)["pages"][role]),
        "Unknown page",
        404,
    )


def watch(proc, d):
    proc.wait()
    with lock:
        if (
            not (d / "state.json").exists()
            and read(d / "progress.json")["status"] != "failed"
        ):
            write(
                d / "progress.json",
                {
                    "status": "failed",
                    "error": "Analysis stopped. Check setup or retry without AI.",
                },
            )
        active.pop(d.name, None)


@asynccontextmanager
async def lifespan(app):
    yield
    suggestions.local_model.stop()
    with lock:
        for child in active.values():
            child.terminate()


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


app.post("/api/login")(teacher.login)
app.post("/api/logout")(teacher.logout)


@app.get("/api/session")
def session(request: Request):
    return {"authenticated": teacher.authorized(request)}


@app.middleware("http")
async def protect(request, call_next):
    if request.method not in ("GET", "HEAD"):
        if request.headers.get("x-exam") != "local" or request.headers.get(
            "sec-fetch-site", "same-origin"
        ) not in ("same-origin", "none"):
            return JSONResponse({"detail": "Local requests only"}, 403)
        if request.headers.get("origin") and request.headers[
            "origin"
        ] != "http://" + request.headers.get("host", ""):
            return JSONResponse({"detail": "Local requests only"}, 403)
        length = request.headers.get("content-length", "")
        if not length.isdigit() or int(length) > (
            3 * LIMIT + 100000 if request.url.path == "/api/jobs" else 6000000
        ):
            return JSONResponse({"detail": "Request too large or missing length"}, 413)
    if request.url.path.startswith("/api/") and request.url.path not in (
            "/api/session", "/api/login", "/api/logout") and not teacher.authorized(request):
        return JSONResponse({"detail":"Please sign in again."},401)
    r = await call_next(request)
    r.headers.update(
        {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'",
        }
    )
    return r


@app.get("/")
def home():
    return FileResponse(ROOT / "static" / "index.html")


app.mount("/static", StaticFiles(directory=ROOT / "static"))


@app.get("/api/jobs")
def history():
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
                    "status": status,
                }
            )
    return result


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


@app.post("/api/jobs")
async def create(request: Request):
    async with request.form(max_files=3, max_fields=24, max_part_size=8192) as form:
        opts = {
            k: str(form.get(k, "")) for k in ["name", "mode", "qcols", "kcols", "scols"]
        }
        opts.update(
            question_count=parse_count(form.get("question_count", "")),
            straighten=form.get("straighten") == "on",
            force_ocr=form.get("force_ocr") == "on",
            native_student=form.get("native_student") == "on",
        )
        opts["classroom"] = {k: str(form.get(k,"")).strip()[:120]
                             for k in ("institution","className","section","student")}
        opts["subject"] = str(form.get("subject","general"))
        require(opts["subject"] in suggestions.GUIDES)
        require(opts["mode"] in ("balanced", "detail", "manual"))
        opts["name"] = opts["name"].strip()[:90] or time.strftime(
            "Paper %Y-%m-%d %H-%M"
        )
        with lock:
            require(
                not active and not advising.locked(),
                "An evaluation or local suggestion is running. Wait for it to finish.",
                409,
            )
            template = form.get("reuse", "")
            src = job(template) if template else None
            d = DATA / uuid.uuid4().hex[:16]
            d.mkdir()
            try:
                if src:
                    reuse(src, d)
                for role in "s" if src else "qks":
                    file = form.get(role)
                    if role == "s" and not src and not getattr(file, "filename", None):
                        continue
                    require(
                        getattr(file, "size", 0) and file.size <= LIMIT,
                        "Select each PDF (maximum 60 MiB each).",
                    )
                    path = d / (role + ".pdf")
                    with path.open("wb") as fp:
                        shutil.copyfileobj(file.file, fp, 512 * 1024)
                    validate_pdf(path)
                write(d / "options.json", opts)
                write(
                    d / "progress.json",
                    {"status": "running", "stage": "Starting local worker"},
                )
                env = dict(os.environ)
                with (d / "worker.log").open("w", encoding="utf8") as log:
                    process = subprocess.Popen(
                        [sys.executable, str(ROOT / "engine.py"), str(d)],
                        cwd=ROOT,
                        env=env,
                        stdout=log,
                        stderr=log,
                    )
                active[d.name] = process
                threading.Thread(target=watch, args=(process, d), daemon=True).start()
            except Exception:
                shutil.rmtree(d, ignore_errors=True)
                raise
            return {"id": d.name}


@app.get("/api/jobs/{j}")
def status(j: str):
    with lock:
        d = job(j)
        if (d / "state.json").exists():
            # The worker writes state before its process finishes closing files.
            if j in active:
                return {"status": "running", "stage": "Finishing local analysis"}
            obj = state(d)
            opts = read(d / "options.json")
            return {"status": "ready", "state": obj, "classroom": opts.get("classroom", {}),
                    "subject":opts.get("subject","general"), "suggestions": current_results(d,obj)}
        progress = read(d / "progress.json")
        if j not in active and progress["status"] == "running":
            return {
                "status": "failed",
                "error": "Job interrupted. Please start a new evaluation.",
            }
        return progress


@app.delete("/api/jobs/{j}")
def remove(j: str):
    with lock:
        d = job(j)
        require(j not in active, "Analysis still running", 409)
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


@app.put("/api/jobs/{j}")
def update(j: str, data: dict):
    with lock:
        d = job(j)
        old = state(d)
        require(
            data.get("revision") == old["revision"],
            "This copy is out of date. Reopen the evaluation first.",
            409,
        )
        obj = edits(data, old)
        write(d / "state.json", obj)
        return {"revision": obj["revision"]}


def raster(im, limit=0):
    if limit and max(im.size) > limit:
        im.thumbnail((limit, limit), Image.Resampling.LANCZOS)
    binary = io.BytesIO()
    im.save(binary, format="PNG", compress_level=2)
    return Response(binary.getvalue(), media_type="image/png")


@app.get("/api/jobs/{j}/page/{role}/{n}")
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


@app.get("/api/jobs/{j}/crop/{role}/{n}")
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
    if not file.exists():
        return {}
    return {rid:r for rid,r in read(file).items() if r["signature"]==signature(obj,rid)}


@app.post("/api/jobs/{j}/suggest/{rid}")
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
            records = read(path) if path.exists() else {}
            records[rid] = dict(result, model=suggestions.MODEL, signature=stamp,subject=subject)
            write(path,records)
        return records[rid]
    except suggestions.Unavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    finally:
        advising.release()


@app.get("/api/jobs/{j}/screenshots.zip")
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


@app.get("/api/jobs/{j}/marks.csv")
def marks(j: str):
    obj = state(job(j))
    out = io.StringIO()
    writer = csv.writer(out)
    info = read(job(j)/"options.json").get("classroom",{})
    results = current_results(job(j), obj)
    writer.writerow(["Question", "Max", "Awarded", "Note", "Review", "Student pages",
                     "AI suggested", "AI reason", "Institution", "Class", "Section", "Student"])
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
                *[cell(info.get(k,"")) for k in ("institution","className","section","student")],
            ]
        )
    return Response(
        out.getvalue().encode("utf-8-sig"),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="marks.csv"'},
    )


if __name__ == "__main__":
    import uvicorn

    if "--no-browser" not in sys.argv:
        threading.Timer(1.6, lambda: webbrowser.open("http://127.0.0.1:8765")).start()
    uvicorn.run(app, host="127.0.0.1", port=8765, access_log=False)
