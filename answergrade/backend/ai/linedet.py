"""Finds the lines of text on a page with PaddleOCR's PP-OCRv6 text detector (ONNX, CPU). It does not read them.

The settings are PaddleOCR's own for this model: the short side scaled to 736 px, pixels above 0.3 count as text,
boxes whose mean score is under 0.5 are dropped, and each box is grown by area x 1.6 / perimeter on every side
(the detector marks only the core of each letter).
"""
import os

import cv2
import numpy as np

from model_registry import model_path

LIMIT_SIDE = 736
THRESH, BOX_THRESH, UNCLIP, MIN_SIZE = 0.3, 0.5, 1.6, 3
THREADS = min(6, os.cpu_count() or 1)
_session = None


def _load():
    global _session
    if _session is None:
        import onnxruntime as ort
        options = ort.SessionOptions()
        options.intra_op_num_threads = THREADS
        options.inter_op_num_threads = 1
        path = os.path.join(model_path('line-detector'), 'PP-OCRv6_det_small.onnx')
        _session = ort.InferenceSession(path, options, providers=['CPUExecutionProvider'])
    return _session


def _prepare(image_bgr):
    h, w = image_bgr.shape[:2]
    ratio = LIMIT_SIDE / min(h, w) if min(h, w) < LIMIT_SIDE else 1.0
    rh, rw = max(32, int(round(h * ratio / 32) * 32)), max(32, int(round(w * ratio / 32) * 32))
    resized = cv2.resize(image_bgr, (rw, rh)).astype(np.float32) / 255.0
    return ((resized - 0.5) / 0.5).transpose(2, 0, 1)[None].astype(np.float32)


def _rect(contour):
    """The smallest rotated rectangle around the contour, and its short side."""
    rect = cv2.minAreaRect(contour)
    return rect, min(rect[1])


def find(image_bgr):
    """[{'box': [x0, y0, x1, y1], 'points': four corners, 'score'}] in pixels of the given image, top to bottom."""
    session = _load()
    h, w = image_bgr.shape[:2]
    prob = session.run(None, {session.get_inputs()[0].name: _prepare(image_bgr)})[0][0, 0]
    mask = cv2.dilate((prob > THRESH).astype(np.uint8), np.ones((2, 2), np.uint8))
    contours, _ = cv2.findContours(mask * 255, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    mh, mw = prob.shape
    found = []
    for contour in contours[:1000]:
        rect, short = _rect(contour)
        if short < MIN_SIZE:
            continue
        points = cv2.boxPoints(rect)
        fill = np.zeros_like(mask)
        cv2.fillPoly(fill, [points.astype(np.int32)], 1)
        score = float(cv2.mean(prob, fill)[0])
        if score < BOX_THRESH:
            continue
        (cx, cy), (rw, rh), angle = rect
        grow = rw * rh * UNCLIP / max(1e-6, 2 * (rw + rh))
        rw, rh = rw + 2 * grow, rh + 2 * grow
        if min(rw, rh) < MIN_SIZE + 2:
            continue
        points = cv2.boxPoints(((cx, cy), (rw, rh), angle))
        xs = np.clip(points[:, 0] / mw * w, 0, w)
        ys = np.clip(points[:, 1] / mh * h, 0, h)
        # 'points' are the four corners of the tilted line; 'box' the upright rectangle around them (for cut-outs)
        found.append({'box': [float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max())], 'score': score,
                      'points': [[float(x), float(y)] for x, y in zip(xs, ys)]})
    return sorted(found, key=lambda f: (round(f['box'][1] / 10), f['box'][0]))


def straighten(image_bgr, points, pad=0.0):
    """The line inside the tilted box, cut out and turned level (as PaddleOCR crops a detected line).
    The upright rectangle around a sloping line would take in parts of the lines above and below. The detector
    already grows each box around the letters, so no further margin is added by default."""
    pts = np.array(points, dtype=np.float32)
    rect = cv2.minAreaRect(pts)
    (cx, cy), (w, h), angle = rect
    if w < h:                       # make the long side the width
        w, h, angle = h, w, angle + 90
    h_pad = h * (1 + 2 * pad)
    corners = cv2.boxPoints(((cx, cy), (w + h * 2 * pad, h_pad), angle)).astype(np.float32)
    # order: top-left, top-right, bottom-right, bottom-left
    s, d = corners.sum(1), np.diff(corners, axis=1).ravel()
    ordered = np.array([corners[s.argmin()], corners[d.argmin()], corners[s.argmax()], corners[d.argmax()]], dtype=np.float32)
    width, height = int(round(w + h * 2 * pad)), int(round(h_pad))
    target = np.array([[0, 0], [width, 0], [width, height], [0, height]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(ordered, target)
    return cv2.warpPerspective(image_bgr, matrix, (max(8, width), max(8, height)), borderMode=cv2.BORDER_REPLICATE)


def tilt(found):
    """How far the page is turned, in degrees (positive: lines climb to the left), from the long lines found on it.
    The median of the lines, so a slanted heading or a drawing does not move it; 0 when no long line was found."""
    angles = []
    for f in found:
        pts = np.array(f['points'], dtype=np.float32)
        a, b = pts[1] - pts[0], pts[2] - pts[1]
        la, lb = float(np.hypot(*a)), float(np.hypot(*b))
        edge, length, height = (a, la, lb) if la >= lb else (b, lb, la)
        if length < 4 * max(height, 1.0):
            continue
        if edge[0] < 0:
            edge = -edge
        angles.append(float(np.degrees(np.arctan2(edge[1], edge[0]))))
    return float(np.median(angles)) if len(angles) >= 3 else 0.0


def level(image_bgr, max_turn=10.0):
    """The page turned level, as a scanner's deskew does, and the lines found on it.

    A scan turned by one degree moves the right end of a line by about a line height compared with its left end;
    the marks printed at the right of a question then fall in with the line above or below. Turning the page
    level first keeps every line together. Pages turned by less than 0.15 degrees, or by more than `max_turn`
    (that is a page on its side, not a crooked scan), are left as they are.
    """
    found = find(image_bgr)
    angle = tilt(found)
    if abs(angle) < 0.15 or abs(angle) > max_turn:
        return image_bgr, found, 0.0
    h, w = image_bgr.shape[:2]
    turn = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    levelled = cv2.warpAffine(image_bgr, turn, (w, h), flags=cv2.INTER_CUBIC, borderValue=(255, 255, 255))
    return levelled, find(levelled), angle
