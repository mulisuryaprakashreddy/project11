"""CPU-only shape check for separated numeric prefixes. No page or answer data."""
from functools import lru_cache
from pathlib import Path
import hashlib

import cv2 as cv
import numpy as np

MODEL = Path(__file__).with_name("digit_shapes.npz")
DIGEST = "771ed374028036e17a60946360b97c2ee244df6b7c322788ca16892f75bcbee1"
HOG = cv.HOGDescriptor((32,32),(16,16),(8,8),(8,8),9)


def features(ink):
    x,y,w,h = cv.boundingRect(ink)
    if min(h,w) < 1:
        raise ValueError("Empty digit")
    scale = 26/max(h,w)
    tw,th = max(1, round(w*scale)), max(1, round(h*scale))
    tile = np.zeros((32,32),np.uint8)
    u,v = (32-tw)//2,(32-th)//2
    tile[v:v+th,u:u+tw] = cv.resize(ink[y:y+h,x:x+w]*255,(tw,th),interpolation=cv.INTER_AREA)
    tile = cv.GaussianBlur(tile,(3,3),.7)
    result = np.r_[HOG.compute(tile).ravel(),cv.resize(tile,(8,8),interpolation=cv.INTER_AREA).ravel()/400]
    return (result/max(np.linalg.norm(result),1e-7)).astype(np.float32)


@lru_cache(None)
def model():
    if not MODEL.is_file() or hashlib.sha256(MODEL.read_bytes()).hexdigest()!=DIGEST:
        return None
    with np.load(MODEL,allow_pickle=False) as data:
        return data["features"].astype(np.float32),data["digits"]


def classify(ink):
    samples,labels = model()
    similarities = cv.gemm(samples,features(ink).reshape(-1,1),1,None,0).ravel()
    top = np.argpartition(similarities,-9)[-9:]
    counts = np.bincount(labels[top],minlength=10)
    digit = int(counts.argmax())
    return str(digit), int(counts[digit]), float(similarities[top].max())




def prefix(mask, box, right):
    """Read separated digit strokes before an isolated dot or right bracket."""
    if model() is None:
        return None
    x,y,_,b = box
    height = b-y
    if height < 12:
        return None
    block = mask[y:b,x:min(right,x+4*height)]
    active = (block.sum(0)>0).astype(np.int8)
    changes = np.diff(np.r_[0,active,0])
    runs = list(zip(np.where(changes>0)[0], np.where(changes<0)[0]))
    parts = []
    for a,c in runs:
        if parts and a-parts[-1][1] > .52*height:
            break
        u,v,w,h = cv.boundingRect(block[:,a:c])
        if w*h > .008*height**2:
            parts.append((int(a),int(c),v,h))
    if not 2 <= len(parts) <= 4:
        return None
    a,c,v,h = parts[-1]
    if block.shape[1]-c < .25*height:
        return None
    if h <= .38*height and c-a < .42*height and v >= .45*height:
        mark = "."
    elif h >= .7*height and c-a <= .47*height:
        mark = ")"
    else:
        return None
    glyphs = []
    for left,end,top,size in parts[:-1]:
        if size < .52*height or end-left > 1.45*size:
            return None
        glyphs.append(classify(block[:,left:end]))
    text = "".join(g[0] for g in glyphs)
    if text.startswith("0"):
        return None
    return text,mark,min(g[1] for g in glyphs),min(g[2] for g in glyphs),x+c
