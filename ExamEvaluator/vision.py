"""Rendering and analysis in a common, upright, pixel coordinate system."""

import math
import re
import cv2 as cv
import numpy as np
import readers


def save(path, img):
    cv.imencode(".png", img, [cv.IMWRITE_PNG_COMPRESSION, 2])[1].tofile(str(path))


def load(path):
    return cv.imdecode(np.fromfile(str(path), dtype=np.uint8), cv.IMREAD_COLOR)


def render(doc, index):
    page = doc[index]
    try:
        w, h = page.get_size()
        if not 1 < min(w, h) or max(w, h) > 15000 or max(w, h) > min(w, h) * 10:
            raise ValueError("Unusual PDF dimensions. Export a standard paper size.")
        bitmap = page.render(scale=min(2800 / max(w, h), 5))
        try:
            return bitmap.to_numpy().copy()
        finally:
            bitmap.close()
    finally:
        page.close()


def scaled(image, limit):
    h, w = image.shape[:2]
    s = min(1, limit / max(h, w))
    return (
        cv.resize(image, None, fx=s, fy=s, interpolation=cv.INTER_AREA)
        if s < 1
        else image
    )


def align(image, angle, notes):
    if angle:
        image = np.ascontiguousarray(np.rot90(image, angle // 90))
        notes.append(f"Orientation corrected {angle}° CCW")
    # A bright quadrilateral with dark surroundings can be a photographed paper.
    # Only warp high-coverage sheets and keep the unwarped original available.
    small = scaled(image, 1100)
    g = cv.cvtColor(small, cv.COLOR_BGR2GRAY)
    h, w = g.shape
    _, light = cv.threshold(
        cv.GaussianBlur(g, (11, 11), 0), 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU
    )
    outline = max(
        cv.findContours(light, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)[0],
        key=cv.contourArea,
        default=None,
    )
    if outline is not None and 0.65 < cv.contourArea(outline) / (w * h) < 0.96:
        poly = cv.approxPolyDP(outline, 0.017 * cv.arcLength(outline, True), True)
        if len(poly) == 4 and cv.isContourConvex(poly):
            p = poly.reshape(4, 2).astype(np.float32)
            ix = np.array(
                [
                    p.sum(1).argmin(),
                    (p[:, 0] - p[:, 1]).argmax(),
                    p.sum(1).argmax(),
                    (p[:, 0] - p[:, 1]).argmin(),
                ]
            )
            p = p[ix]
            if (
                len(set(ix)) == 4
                and np.max(np.abs(p / [w, h] - [[0, 0], [1, 0], [1, 1], [0, 1]])) < 0.22
            ):
                H, W = image.shape[:2]
                src = (p * [W / w, H / h]).astype("float32")
                a, b, c, d = src
                norm = np.linalg.norm
                W = int(max(norm(b - a), norm(c - d)))
                H = int(max(norm(a - d), norm(b - c)))
                pad = max(5, int(0.012 * W))
                dest = np.float32([[0, 0], [W, 0], [W, H], [0, H]]) + pad
                image = cv.warpPerspective(
                    image,
                    cv.getPerspectiveTransform(src, dest),
                    (W + 2 * pad, H + 2 * pad),
                    borderValue=(255, 255, 255),
                )
                notes.append(
                    "Perspective corrected. Check paper edges against original."
                )
                return image
    # Conservative estimate from repeated lines, not a single graph axis.
    lines = cv.HoughLinesP(
        cv.Canny(g, 60, 160),
        1,
        np.pi / 720,
        threshold=max(w // 12, 35),
        minLineLength=w * 0.18,
        maxLineGap=16,
    )
    if lines is not None:
        slopes = [
            math.degrees(math.atan2(y2 - y1, x2 - x1))
            for x1, y1, x2, y2 in lines[:, 0]
            if x2 > x1 and abs(y2 - y1) < 0.16 * (x2 - x1)
        ]
        if len(slopes) >= 6 and np.std(slopes) < 1.2 and abs(np.median(slopes)) > 0.45:
            turn = float(np.median(slopes))
            H, W = image.shape[:2]
            M = cv.getRotationMatrix2D((W / 2, H / 2), turn, 1)
            a, b = abs(M[0, 0]), abs(M[0, 1])
            nw, nh = int(W * a + H * b), int(H * a + W * b)
            M[:, 2] += [(nw - W) / 2, (nh - H) / 2]
            image = cv.warpAffine(image, M, (nw, nh), borderValue=(255, 255, 255))
            notes.append("Slight tilt corrected")
    return image


def enhance(image):
    g = cv.cvtColor(image, cv.COLOR_BGR2GRAY)
    # Division by a locally estimated background compensates for shadows.
    thumb = cv.resize(
        g,
        (max(1, g.shape[1] // 6), max(1, g.shape[0] // 6)),
        interpolation=cv.INTER_AREA,
    )
    bg = cv.GaussianBlur(cv.dilate(thumb, np.ones((9, 9), np.uint8)), (11, 11), 0)
    return cv.divide(g, cv.resize(bg, (g.shape[1], g.shape[0])), scale=255)


def foreground(image, photo):
    g = enhance(image) if photo else cv.cvtColor(image, cv.COLOR_BGR2GRAY)
    threshold = 215 if photo else 237
    mask = (g < threshold).astype(np.uint8)
    # Retain saturated inks. Ruling is suppressed only in the analysis mask.
    if photo:
        mask[(image.max(2).astype("int16") - image.min(2) > 52) & (g < 232)] = 1
        lines = cv.morphologyEx(
            mask, cv.MORPH_OPEN, np.ones((1, max(9, int(0.55 * g.shape[1]))), np.uint8)
        )
        if sum(np.diff(np.r_[0, (lines.sum(1) > 0).astype(int)]) == 1) > 5:
            mask[cv.dilate(lines, np.ones((3, 1), np.uint8)) > 0] = 0
        count, ids, stats, _ = cv.connectedComponentsWithStats(mask, 8)
        areas = stats[:, 4]
        keep = areas >= max(5, int(mask.size / 620000))
        keep[0] = False
        mask = keep[ids].astype(np.uint8)
    # Ignore only isolated long rules near page edges, never alter exported pixels.
    h, w = mask.shape
    if photo:
        # A continuous dark strip at the very edge is often the desk, not ink.
        for view in (mask, mask[::-1], mask.T, mask.T[::-1]):
            reach = max(4, int(len(view) * 0.035))
            indices = np.flatnonzero(view[:reach].mean(1) > 0.65)
            if len(indices) > 1 and indices[0] < 5:
                view[: int(indices[-1]) + 5] = 0
    candidates = np.flatnonzero(mask.sum(1) > 0.55 * w)
    for group in np.split(candidates, np.where(np.diff(candidates) > 2)[0] + 1):
        if not len(group) or len(group) > h * 0.004:
            continue
        start, end = group[0], group[-1] + 1
        if start < h * 0.16 or end > h * 0.88:
            gap = max(3, int(0.006 * h))
            low = max(0, start - 4)
            high = min(h, end + 4)
            if (
                mask[max(0, low - gap) : low].sum() < 8
                and mask[high : high + gap].sum() < 8
            ):
                mask[low:high] = 0
    return mask


def native(page, w, h):
    if page is None:
        return []
    x0, top, _, _ = page.bbox
    sx = w / page.width
    sy = h / page.height
    if abs(sx / sy - 1) > 0.012:
        return []
    out = []
    for item in page.extract_words(
        x_tolerance=2, y_tolerance=3, keep_blank_chars=False
    ):
        t = item["text"].strip()
        if not t or "(cid:" in t:
            continue
        x = max(0, round((item["x0"] - x0) * sx))
        y = max(0, round((item["top"] - top) * sy))
        r = min(w, round((item["x1"] - x0) * sx))
        b = min(h, round((item["bottom"] - top) * sy))
        if r > x and b > y:
            out.append((x, y, r, b, t))
    return out


def group_words(words):
    """Baseline clusters. Keep large horizontal gaps distinct for table keys."""
    groups = []
    for item in sorted(words, key=lambda a: (a[1] + a[3], a[0])):
        x, y, r, b, t = item
        match = None
        for bucket in reversed(groups[-8:]):
            _, a, _, z, _ = bucket[0]
            if min(z, b) - max(a, y) > 0.46 * min(z - a, b - y) and abs(
                y + b - a - z
            ) < 1.25 * max(z - a, b - y):
                match = bucket
                break
        if match is None:
            groups.append([item])
        else:
            match.append(item)
    return [sorted(g) for g in groups]


def native_lines(words):
    result = []
    for group in group_words(words):
        pieces = []
        for word in group:
            x, y, r, b, t = word
            if pieces and x - pieces[-1][-1][2] <= max(8, 1.3 * (b - y)):
                pieces[-1].append(word)
            else:
                pieces.append([word])
        for piece in pieces:
            x = min(v[0] for v in piece)
            y = min(v[1] for v in piece)
            r = max(v[2] for v in piece)
            b = max(v[3] for v in piece)
            result.append(
                dict(
                    box=[x, y, r, b],
                    reads=[(" ".join(v[4] for v in piece), 1.0)],
                    via="pdf",
                    words=piece,
                )
            )
    return result


def scan(image, dual=True, detail=False, prefixes=False):
    H, W = image.shape[:2]
    view = scaled(image, 2150 if detail else 1640)
    g = enhance(view)
    clean = cv.cvtColor(g, cv.COLOR_GRAY2BGR)
    boxes = readers.detect(clean, 1920 if detail else 1472)
    if len(boxes) < 2 or detail:
        for other in readers.detect(view, 1472):
            x, y, r, b = other
            if not any(
                abs((a + c) - (x + r)) < 0.8 * max(c - a, r - x)
                and abs((k + z) - (y + b)) < 0.8 * max(z - k, b - y)
                for a, k, c, z in boxes
            ):
                boxes.append(other)
    h, w = g.shape
    result = []
    for x, y, r, b in sorted(boxes, key=lambda v: (v[1], v[0])):
        height = b - y
        if height < 7 or r - x < 4:
            continue
        # Exclude right-hand prose, but look for possible second-column starts.
        if x > w * 0.36 and not w * 0.44 < x < w * 0.76 and r - x > height * 3:
            continue
        if prefixes and y < h * 0.90 and x > w * 0.34 and not w * 0.43 < x < w * 0.72:
            continue
        y1 = max(0, y - int(height * 0.07))
        y2 = min(h, b + int(height * 0.07))
        x1 = max(0, x - int(height * 0.08))
        x2 = min(
            w,
            r + int(height * 0.09),
            x + round(height * (4 if prefixes and h * 0.12 < y < h * 0.90 else 10)),
        )
        part = view[y1:y2, x1:x2]
        first = readers.read(part, "english")
        reads = [first]
        if dual or first[1] < 0.86 or re.search(r"[0-9(]", first[0][:7]):
            reads.append(readers.read(clean[y1:y2, x1:x2], "multi"))
        if detail and (r - x) > 3 * height and x < 0.33 * w:
            reads.append(
                readers.read(view[y1:y2, x1 : min(w, x + 3 * height)], "multi")
            )
        box = [round(x * W / w), round(y * H / h), round(r * W / w), round(b * H / h)]
        result.append(dict(box=box, reads=reads, via="ocr"))
    return result
