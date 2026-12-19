import sys, json, cv2, numpy as np
sys.path.insert(0, 'C:/Users/SuryaPrakash/pproject/answergrade-digital/backend/ai')
folder = sys.argv[1]
rows = json.load(open(f'{folder}/split-lines.json', encoding='utf8'))
pages = {}
usual = {}
for r in rows:
    usual.setdefault(r['page'], []).append(r['box'][3] - r['box'][1])
for k, r in enumerate(rows):
    if r['page'] not in pages:
        pages[r['page']] = cv2.imread(f"{folder}/page-{r['page'] + 1}.png")
    paper = pages[r['page']]
    x0, y0, x1, y1 = (int(round(v)) for v in r['box'])
    ink = (paper[y0:y1, x0:x1].min(axis=2) < 250).astype(np.uint8)
    cols, lines = np.flatnonzero(ink.any(axis=0)), np.flatnonzero(ink.any(axis=1))
    if not len(cols): continue
    wide, top, tall = int(cols[-1] - cols[0] + 1), int(lines[0]), int(lines[-1] - lines[0] + 1)
    found = cv2.HoughLinesP(ink * 255, 1, np.pi / 360, threshold=max(20, int(0.4 * wide)), minLineLength=int(0.5 * wide), maxLineGap=3)
    best = None
    for xa, ya, xb, yb in (found.reshape(-1, 4) if found is not None else []):
        if xb == xa or abs((yb - ya) / (xb - xa)) > 0.12: continue
        xs = np.arange(min(xa, xb), max(xa, xb) + 1)
        ys = (ya + (xs - xa) * (yb - ya) / (xb - xa)).round().astype(int)
        above = (ink[np.clip(ys - 6, 0, ink.shape[0] - 1), xs] > 0).mean(); below = (ink[np.clip(ys + 6, 0, ink.shape[0] - 1), xs] > 0).mean()
        m = (round(len(xs) / wide, 2), round(((ya + yb) / 2 - top) / max(tall, 1), 2), round(float(above), 2), round(float(below), 2))
        if best is None or m[0] > best[0]: best = m
    if best and (best[0] >= 0.6 or r.get('crossed')):
        print(k, 'p', r['page'], 'crossed' if r.get('crossed') else '', 'len/wide, height, above, below =', best, 'h/usual', round((y1 - y0) / np.median(usual[r['page']]), 2), repr(r.get('anchor')))
