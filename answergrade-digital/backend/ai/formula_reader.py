"""Reads one handwritten formula per picture into LaTeX with TexTeller (OleehyO/TexTeller, Apache 2.0).

TexTeller is a small model that knows only formulas: fractions, roots, powers, integrals, limits, matrices.
On 7 December 2026 it was measured against the reader of words (PaddleOCR-VL with its formula task) on the same
handwritten formulas: 97% of school formulas right in every sign against 56%, in under 2 seconds instead of 13.
It reads ONE formula: several lines of working in one picture come out wrong, so the lines are cut apart first.

The weights are in backend/ai/model-storage-digital/texteller (TEXTELLER_DIR). The model is an ordinary
VisionEncoderDecoderModel, so the texteller package is not needed; the picture is prepared here as that package does.
"""
import os
from pathlib import Path

import numpy as np
import torch

DIR = Path(os.environ.get('TEXTELLER_DIR') or Path(__file__).resolve().parent / 'model-storage-digital' / 'texteller')
SIDE = 448                       # the model sees a 448 x 448 grey picture
MEAN, STD = 0.9545467, 0.15394445
THREADS = min(6, os.cpu_count() or 1)

_loaded = None


def available():
    return (DIR / 'model.safetensors').is_file()


def _load():
    global _loaded
    if _loaded is None:
        from transformers import RobertaTokenizerFast, VisionEncoderDecoderModel
        torch.set_num_threads(THREADS)
        _loaded = (RobertaTokenizerFast.from_pretrained(str(DIR)), VisionEncoderDecoderModel.from_pretrained(str(DIR)).eval())
    return _loaded


def _trimmed(rgb):
    """The picture without its empty border (the colour of most corners is the paper)."""
    import cv2
    corners = [tuple(int(v) for v in rgb[y, x]) for y, x in ((0, 0), (0, -1), (-1, 0), (-1, -1))]
    paper = np.array(max(set(corners), key=corners.count), np.uint8)
    diff = cv2.cvtColor(cv2.absdiff(rgb, np.full_like(rgb, paper)), cv2.COLOR_BGR2GRAY)
    x, y, w, h = cv2.boundingRect((diff > 15).astype(np.uint8))
    return rgb[y:y + h, x:x + w] if w and h else rgb


def _prepared(image_bgr):
    import cv2
    rgb = np.ascontiguousarray(image_bgr[:, :, ::-1])
    if rgb.mean() < 100:         # white writing on black: the model was taught on dark writing on light paper
        rgb = 255 - rgb
    rgb = _trimmed(rgb)
    gray = torch.from_numpy(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)).float()[None, None]
    h, w = gray.shape[2:]
    # the shorter side to 447, but the longer never above 448: in practice the longer side becomes 448
    scale = (SIDE - 1) / min(h, w)
    if max(h, w) * scale > SIDE:
        scale = SIDE / max(h, w)
    nh, nw = max(1, min(SIDE, round(h * scale))), max(1, min(SIDE, round(w * scale)))
    gray = torch.nn.functional.interpolate(gray, size=(nh, nw), mode='bicubic', antialias=True, align_corners=False).clamp(0, 255).round()
    gray = (gray / 255 - MEAN) / STD
    out = torch.zeros(1, SIDE, SIDE)
    out[0, :nh, :nw] = gray[0, 0]
    return out


@torch.inference_mode()
def read(crops_bgr, max_new_tokens=300, batch=4):
    """[(LaTeX, confidence 0..1)] for pictures of one formula each (OpenCV, BGR)."""
    tokenizer, model = _load()
    out = []
    for start in range(0, len(crops_bgr), batch):
        group = crops_bgr[start:start + batch]
        pixels = torch.stack([_prepared(c) for c in group])
        # use_cache: the model's own settings switch it off, and every new sign then costs a pass over all the
        # signs before it (4.4 s a formula instead of 1.2 s, with the same reading)
        gen = model.generate(pixels, max_new_tokens=max_new_tokens, num_beams=1, do_sample=False, use_cache=True,
                             pad_token_id=tokenizer.pad_token_id, eos_token_id=tokenizer.eos_token_id, bos_token_id=tokenizer.bos_token_id,
                             output_scores=True, return_dict_in_generate=True)
        new = gen.sequences[:, gen.sequences.shape[1] - len(gen.scores):]
        probs = torch.stack([s.softmax(-1).max(-1).values for s in gen.scores], dim=1)
        for row in range(len(group)):
            keep = (new[row] != tokenizer.pad_token_id) & (new[row] != tokenizer.eos_token_id)
            text = tokenizer.decode(gen.sequences[row], skip_special_tokens=True).strip()
            out.append((' '.join(text.split()), float(probs[row][keep].mean()) if bool(keep.any()) else 0.0))
    return out
