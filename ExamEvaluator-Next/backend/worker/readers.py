"""CPU adapters for the five locally converted ONNX models, batch size one."""

import hashlib
import json
import math
import os
from functools import lru_cache
from pathlib import Path

for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[key] = "1"

import cv2
import numpy as np

cv2.setNumThreads(2)
ROOT = Path(__file__).resolve().parent
manifest = json.loads((ROOT / "models.json").read_text(encoding="utf-8"))
NAMES = {
    "angle": "PP-LCNet_x1_0_doc_ori",
    "layout": "PP-DocLayout-S",
    "lines": "PP-OCRv5_mobile_det",
    "english": "en_PP-OCRv5_mobile_rec",
    "multi": "PP-OCRv5_mobile_rec",
}


def verify(name):
    folder = ROOT / "models" / name
    for f, digest in manifest[name].items():
        path = folder / f
        if (
            not path.is_file()
            or hashlib.sha256(path.read_bytes()).hexdigest() != digest
        ):
            raise ValueError(f"{name} failed verification. Extract the full ZIP again.")
    return folder


@lru_cache(None)
def model(role):
    import onnxruntime as ort

    folder = verify(NAMES[role])
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = 2
    opt.inter_op_num_threads = 1
    opt.add_session_config_entry("session.intra_op.allow_spinning", "0")
    opt.log_severity_level = 3
    return ort.InferenceSession(
        str(folder / "model.onnx"), sess_options=opt, providers=["CPUExecutionProvider"]
    )


@lru_cache(None)
def labels(role):
    path = ROOT / "models" / NAMES[role] / "labels.json"
    return json.loads(path.read_text(encoding="utf-8"))


def normalized(image):
    image = cv2.cvtColor(image, cv2.COLOR_BGR2RGB).astype(np.float32)
    image /= 255.0
    image -= np.array([0.485, 0.456, 0.406], dtype=np.float32)
    image /= np.array([0.229, 0.224, 0.225], dtype=np.float32)
    return np.ascontiguousarray(image.transpose(2, 0, 1)[None])


def orientation(image):
    h, w = image.shape[:2]
    scale = 256 / min(h, w)
    thumb = cv2.resize(image, (round(scale * w), round(scale * h)))
    y, x = (thumb.shape[0] - 224) // 2, (thumb.shape[1] - 224) // 2
    probs = model("angle").run(
        None, {"x": normalized(thumb[y : y + 224, x : x + 224])}
    )[0][0]
    return int(probs.argmax()) * 90, float(probs.max())


def layout(image):
    h, w = image.shape[:2]
    resized = cv2.resize(image, (480, 480), interpolation=cv2.INTER_CUBIC)
    boxes, counts = model("layout").run(
        None,
        {
            "image": normalized(resized),
            "scale_factor": np.float32([[480 / h, 480 / w]]),
        },
    )
    names = labels("layout")
    return [
        (names[int(num)], [int(v) for v in rect], round(float(conf), 2))
        for num, conf, *rect in boxes[: int(counts[0])]
        if 0 <= num < len(names) and conf >= 0.35
    ]


def detect(image, limit=1472):
    """Threshold the text map, score local regions and undo the map resize."""
    h, w = image.shape[:2]
    scale = min(1.0, limit / max(w, h))
    size = tuple(max(32, round(scale * a / 32) * 32) for a in (w, h))
    view = cv2.resize(image, size)
    scores = model("lines").run(None, {"x": normalized(view)})[0][0, 0]
    mh, mw = scores.shape
    contours, _ = cv2.findContours(
        (scores > 0.30).astype("uint8"), cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE
    )
    output = []
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:1000]:
        center, (a, b), angle = cv2.minAreaRect(contour)
        if min(a, b) < 3:
            continue
        vertices = cv2.boxPoints((center, (a, b), angle))
        x, y, rw, rh = cv2.boundingRect(vertices)
        x1, y1 = max(0, x), max(0, y)
        patch = scores[y1 : y + rh, x1 : x + rw]
        if not patch.size:
            continue
        area = np.zeros(patch.shape, dtype="uint8")
        cv2.fillPoly(area, [np.rint(vertices - [x1, y1]).astype("int32")], 1)
        if cv2.mean(patch, mask=area)[0] < 0.36:
            continue
        # Expand from the core of the text to include ascenders and brackets.
        pad = 1.5 * a * b / (2 * (a + b))
        corners = cv2.boxPoints((center, (a + 2 * pad, b + 2 * pad), angle))
        left, top = corners.min(0)
        right, bottom = corners.max(0)
        output.append(
            (
                max(0, round(float(left) * w / mw)),
                max(0, round(float(top) * h / mh)),
                min(w, math.ceil(float(right) * w / mw) + 1),
                min(h, math.ceil(float(bottom) * h / mh) + 1),
            )
        )
    return sorted(output, key=lambda rect: (rect[1], rect[0]))


def _probabilities(image, kind):
    """CTC scores and vocabulary for one image strip."""
    h, w = image.shape[:2]
    width = max(1, min(960, math.ceil(48 * w / h)))
    line = cv2.resize(image, (width, 48))
    tensor = np.zeros((1, 3, 48, max(320, width)), dtype=np.float32)
    tensor[0, :, :, :width] = (
        line[:, :, ::-1].transpose(2, 0, 1).astype(np.float32) / 127.5 - 1
    )
    prob = model(kind).run(None, {"x": tensor})[0][0]
    vocab = labels(kind)
    if len(vocab) != prob.shape[-1]:
        raise ValueError("Incorrect OCR vocabulary")
    return prob, vocab


def read(image, kind):
    """Decode the CTC sequence, treating blanks as separators of repeated digits."""
    prob, vocab = _probabilities(image, kind)
    ids = prob.argmax(1)
    keep = (ids != 0) & np.r_[True, ids[1:] != ids[:-1]]
    if not keep.any():
        return "", 0.0
    text = "".join(vocab[i] for i in ids[keep]).strip()
    return text, round(float(prob[keep, ids[keep]].mean()), 3)


@lru_cache(None)
def numeric_indices(kind):
    vocab = labels(kind)
    return np.array([0] + [vocab.index(c) for c in "0123456789."])


def number(image, kind):
    """Second opinion on *isolated* pen strokes. Preserve the original
    softmax values so weak digit guesses cannot gain artificial certainty.
    """
    prob, vocab = _probabilities(image, kind)
    allowed = numeric_indices(kind)
    ids = allowed[prob[:, allowed].argmax(1)]
    keep = (ids != 0) & np.r_[True, ids[1:] != ids[:-1]]
    digits = "".join(vocab[i] for i in ids[keep]).rstrip(".")
    if not digits.isdigit() or len(digits) > 3 or digits.startswith("0"):
        return "", 0.0
    return digits, round(float(prob[keep, ids[keep]].mean()), 3)


def smoke():
    for name in NAMES.values():
        verify(name)
    page = np.full((768, 540, 3), 255, np.uint8)
    cv2.putText(
        page,
        "Q2(a) Solve for x.",
        (18, 90),
        cv2.FONT_HERSHEY_SIMPLEX,
        1.3,
        (0, 0, 0),
        2,
    )
    print("Orientation:", orientation(page), "Layout:", len(layout(page)))
    boxes = detect(page)
    tokens = [read(page[46:106, :142], kind) for kind in ("english", "multi")]
    print("Lines:", len(boxes), "Label reads:", tokens)
    if not boxes or any(t != "Q2(a)" for t, _ in tokens):
        raise RuntimeError("OCR check failed on the reference label")
    print("All five local CPU models executed.")


if __name__ == "__main__":
    smoke()
