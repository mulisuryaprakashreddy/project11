"""Synthetic student PDF regression study. Run from ExamEvaluator on Windows."""
import argparse
import json
import os
from pathlib import Path
import random
import tempfile
import time

import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw, ImageFont

import engine
import server

FONTS = ("segoepr", "Inkfree", "BRADHITC", "segoesc", "LHANDW")
TEXT = [
    ("x + 6 = 14", "x = 14 - 6", "x = 8"),
    ("The river floods", "when rain falls", "on saturated soil."),
    ("2H2 + O2", "gives 2H2O", "Mass is conserved."),
    ("A metaphor", "compares things", "without using like."),
    ("Force = m x a", "3 x 4 = 12 N", "to the east"),
    ("Trade increased", "as railways linked", "ports and towns."),
    ("Roots absorb", "water and salts", "from the soil."),
    ("Area = b x h / 2", "base = 6 cm", "height = 5 cm"),
]
W, H = 1400, 1980


def generate(seed, case, folder):
    rng = random.Random(seed * 100 + case)
    dual = case % 4 == 2
    ruled = case % 3 == 1
    tight = case % 4 == 3
    face = Path(os.environ["WINDIR"]) / "Fonts" / (FONTS[case % len(FONTS)] + ".ttf")
    count = 8 if dual else 6
    tags = [str(i + 1) for i in range(count)]
    if case in (5, 11, 15):
        tags = ["1/a", "1/b", "2/a", "2/b", "3/a", "3/b"]
    if case == 8:
        tags = list("ABCDEF")
    if case == 9:
        tags = ["I", "II", "III", "IV", "V", "VI"]
    if case in (10, 13, 16):
        tags = [str(i+11) for i in range(count)]
    rng.shuffle(tags)
    paper = Image.new("RGB", (W, H), (253, 252, 247))
    if ruled:
        pen = ImageDraw.Draw(paper)
        for y in range(88, H, 74):
            pen.line((0, y, W, y), (187, 209, 231), 2)
        pen.line((145, 0, 145, H), (240, 174, 181), 2)
    truth = np.zeros((H, W), np.uint8)
    for j, (tag, lines) in enumerate(zip(tags, rng.sample(TEXT, count)), 1):
        col, row = divmod(j-1, 4 if dual else count)
        x = (40 if dual else 72) + col * 700 + rng.randint(-8, 8)
        y = 98 + row * (430 if dual else 220 if tight else 302)
        size = rng.randint(38, 43) if dual else rng.randint(48, 55)
        font = ImageFont.truetype(str(face), size)
        layer = Image.new("L", (W, H))
        draw = ImageDraw.Draw(layer)
        marker = tag.replace("/", "(") + ")" if "/" in tag else (
            ("Q" + tag + ".") if case in (0, 3, 6) else tag + rng.choice((")", ".")))
        if case >= 10:
            marker = {
                10: "("+tag+")", 11: tag.replace("/", "")+")",
                12: "Ans. "+tag, 13: tag+")", 14: tag+".",
                15: tag.replace("/", ".")+")", 16: "Q."+tag,
                17: "["+tag+"]",
            }[case]
            x += rng.randint(-15, 28)
        draw.text((x, y), marker, font=font, fill=255)
        for k, line in enumerate(lines):
            dx = x + (110 if dual else 215) + rng.randint(-8, 8)
            dy = y + k * (68 if tight else 78) + rng.randint(-4, 4)
            for word in line.split():
                draw.text((dx, dy + rng.randint(-3, 3)), word, font=font, fill=255)
                dx += round(font.getlength(word)) + rng.randint(12, 21)
        if lines == TEXT[-1] and not dual:
            draw.line([(950,y+165),(1150,y+165),(950,y+30),(950,y+165)],255,4)
        mask = np.asarray(layer)
        assert not np.any((mask > 100) & (truth > 0))
        truth[mask > 100] = j
        paper.paste((118, 117, 115) if case == 7 else (33, 47, 121), mask=layer)
    yy, xx = np.indices((H,W), dtype=np.float32)
    yy += 3*np.sin(xx/83 + yy/29) + (xx-W/2)*rng.uniform(-.025,.025)
    xx += 2*np.sin(yy/36)
    raster = cv.remap(np.asarray(paper), xx, yy, cv.INTER_LINEAR, borderMode=cv.BORDER_REPLICATE)
    truth = cv.remap(truth, xx, yy, cv.INTER_NEAREST)
    upright = Image.fromarray(raster)
    (upright.rotate(180) if case == 4 else upright).save(folder/"s.pdf", resolution=160, quality=93)
    return tags, raster, truth


def register(raster, aligned, truth):
    # Map the independent ink annotations to the app's corrected page.
    sift = cv.SIFT_create(nfeatures=2200)
    a, b = [sift.detectAndCompute(cv.cvtColor(im, cv.COLOR_RGB2GRAY), None)
            for im in (raster, cv.resize(aligned, (W,H)))]
    pairs = [(a[0][m.queryIdx].pt, b[0][m.trainIdx].pt)
             for m,n in cv.BFMatcher().knnMatch(a[1], b[1], k=2) if m.distance < .7*n.distance]
    src, dst = np.float32(pairs).transpose(1,0,2)
    mat, valid = cv.estimateAffine2D(src.copy(), dst.copy())
    assert valid.sum() > 50, "Check registration manually"
    mat *= np.array([[aligned.shape[1]/W], [aligned.shape[0]/H]])
    return Image.fromarray(cv.warpAffine(truth, mat, aligned.shape[1::-1], flags=cv.INTER_NEAREST))


def study(root, case, seed):
    folder = root / f"page-{case:02}"
    folder.mkdir(parents=True, exist_ok=True)
    tags, raster, truth = generate(seed, case, folder)
    keys = ["MAIN/"+tag for tag in sorted(tags)]
    start = time.monotonic()
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        work = Path(tmp)
        (work/"s.pdf").write_bytes((folder/"s.pdf").read_bytes())
        pages, regs = engine.process(work, "s", {"mode":"balanced"}, keys, lambda *a: None)
        page = Image.open(work/"s1.png").convert("RGB")
    elapsed = time.monotonic()-start
    engine.match(regs, [dict(key=k, id=k[5:]) for k in keys])
    expected = register(raster, np.asarray(page), truth)
    total = np.bincount(np.asarray(expected).ravel(), minlength=len(tags)+1)
    scores = {}
    for i,reg in enumerate(regs):
        box = server.pixel_box(reg["rect"], *page.size)
        patch = server.crop_pixels(page, box, reg.get("edges"))
        patch.save(folder/f"crop-{i:02}.png")
        ink = np.asarray(server.crop_pixels(expected, box, reg.get("edges")))
        counts = np.bincount(ink.ravel(), minlength=256)[1:len(tags)+1]
        if reg["row"] in tags:
            idx = tags.index(reg["row"])
            recall = counts[idx]/max(total[idx+1],1)
            purity = counts[idx]/max(counts.sum(),1)
            scores.setdefault(reg["row"], []).append([float(recall),float(purity)])
    passed = [t for t,values in scores.items() if len(values)==1 and min(values[0])>=.99]
    result = dict(tags=tags, passed=passed, scores=scores, regions=regs, pages=pages, seconds=elapsed)
    (folder/"results.json").write_text(json.dumps(result,indent=2), encoding="utf8")
    print(case, len(passed), "/", len(tags), tags, [r["row"] for r in regs], round(elapsed,1), flush=True)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--cases", nargs="+", type=int, default=range(18))
    args = parser.parse_args()
    results = [study(args.output, i, args.seed) for i in args.cases]
    print("Passed", sum(len(r["passed"]) for r in results), "/", sum(len(r["tags"]) for r in results))

