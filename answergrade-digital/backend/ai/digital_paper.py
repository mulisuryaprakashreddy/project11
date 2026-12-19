"""A photographed or scanned answer sheet -> a clean "digital paper".

The handwriting is not redrawn and nothing is recognised: the pixels of the writing are the student's own.
What changes is everything round them: shadows, the colour of the paper, the desk, ink showing through from
the back and camera noise become plain white, and the writing is darkened evenly.

    python digital_paper.py <file or folder> [...] [--out DIR] [--gentle] [--no-deskew] [--no-compare]

  file      .pdf .png .jpg .jpeg .bmp .tif .tiff .webp
  --out     where the results go (default: out/ beside this file)
  --gentle  keep every faint mark (light pencil); shadows go, but show-through and specks may stay
  --no-deskew   do not turn the page to make the lines level
  --no-compare  do not write the before/after picture

Written per page: <name>-pN.png (the digital paper), <name>-pN-compare.jpg (before | after), and for a PDF
one <name>-digital.pdf with all its pages.
"""
import argparse
import sys
from pathlib import Path

import cv2
import numpy as np

IMAGES = {'.png', '.jpg', '.jpeg', '.bmp', '.tif', '.tiff', '.webp'}
LONGEST = 4000          # a page is never made larger than this on its long side


# ---------------------------------------------------------------- reading files

def _text_outside(page, box):
    """True when no printed text of the PDF page lies on the picture: none at all, or a header and footer only."""
    x0, y0, x1, y1 = box
    for block in page.get_text('blocks'):
        if not str(block[4]).strip():
            continue
        cx, cy = (block[0] + block[2]) / 2, (block[1] + block[3]) / 2
        if x0 < cx < x1 and y0 < cy < y1:
            return False
    return True


def load_pages(path):
    """[(name, image_bgr)] for an image or every page of a PDF, at the resolution of the scan inside it."""
    path = Path(path)
    if path.suffix.lower() == '.pdf':
        import pymupdf
        pages = []
        with pymupdf.open(str(path)) as doc:
            for number, page in enumerate(doc, 1):
                zoom = 200 / 72
                scans = [i for i in page.get_image_info() if i['bbox'][2] > i['bbox'][0]]
                if scans:       # a scanned page: one pixel of the scan to one pixel here
                    zoom = max(i['width'] / (i['bbox'][2] - i['bbox'][0]) for i in scans)
                zoom = max(1.0, min(zoom, LONGEST / max(page.rect.width, page.rect.height)))
                pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csRGB, alpha=False)
                rgb = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3)
                if len(scans) == 1 and _text_outside(page, scans[0]['bbox']):
                    # a photograph placed on a larger white page: the photograph only (a printed header or
                    # footer around it goes too; with it left in, the desk in the photograph does not reach
                    # the edge of the picture and is kept as if it were writing)
                    x0, y0, x1, y1 = [int(round(v * zoom)) for v in scans[0]['bbox']]
                    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(pix.width, x1), min(pix.height, y1)
                    if (x1 - x0) * (y1 - y0) > 0.4 * pix.width * pix.height:
                        rgb = rgb[y0:y1, x0:x1]
                pages.append((f'{path.stem}-p{number}', rgb[:, :, ::-1].copy()))
        return pages
    image = cv2.imdecode(np.fromfile(str(path), np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f'not an image this can open: {path.name}')
    return [(path.stem, image)]


def save(path, image):
    ok, data = cv2.imencode(Path(path).suffix, image)
    if not ok:
        raise ValueError(f'could not write {path}')
    data.tofile(str(path))


# ---------------------------------------------------------------- the paper under the writing

def _odd(n):
    n = int(round(n))
    return n if n % 2 else n + 1


def _background(image):
    """The page with the writing wiped off: its light, shadows and colour. Small (long side 1000)."""
    h, w = image.shape[:2]
    scale = min(1.0, 1000 / max(h, w))
    small = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else image
    k = _odd(max(15, 0.04 * max(small.shape[:2])))      # wider than any pen stroke
    closed = cv2.morphologyEx(small, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    smooth = cv2.medianBlur(closed, _odd(k // 2))        # a median keeps the edge of the sheet an edge
    return cv2.GaussianBlur(smooth, (0, 0), 1.5)


def _not_paper(image, shape):
    """What is clearly not the sheet (desk, dark corners) and reaches the edge of the picture. Small mask."""
    small = cv2.resize(image, (shape[1], shape[0]), interpolation=cv2.INTER_AREA)
    # a median wipes the writing and, unlike the background above, keeps a thin strip of desk at the edge
    hsv = cv2.cvtColor(cv2.medianBlur(small, _odd(0.03 * max(shape))), cv2.COLOR_BGR2HSV)
    sat, val = hsv[:, :, 1].astype(np.float32), hsv[:, :, 2].astype(np.float32)
    light = float(np.percentile(val, 90))
    paper_sat = float(np.median(sat[val > 0.7 * light])) if (val > 0.7 * light).any() else 0.0
    other = ((sat > paper_sat + 70) | (val < 0.35 * light)).astype(np.uint8)
    k = _odd(0.012 * max(other.shape))
    other = cv2.morphologyEx(other, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(other, connectivity=8)
    h, w = other.shape
    keep = np.zeros(count, bool)
    for i in range(1, count):
        x, y, bw, bh, area = stats[i]
        at_edge = x == 0 or y == 0 or x + bw == w or y + bh == h
        keep[i] = at_edge and area > 0.003 * h * w
    mask = keep[labels]
    if mask.mean() > 0.75:      # nearly everything "not paper": the guess is wrong, trust nothing
        return np.zeros_like(mask)
    return mask


def _corners(not_paper):
    """The four corners of the sheet when the whole sheet lies inside the picture, else None. Small scale."""
    h, w = not_paper.shape
    edge = np.concatenate([not_paper[0], not_paper[-1], not_paper[:, 0], not_paper[:, -1]])
    if edge.mean() < 0.97:      # the sheet runs out of the picture somewhere
        return None
    sheet = (~not_paper).astype(np.uint8)
    contours, _ = cv2.findContours(sheet, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None
    contour = max(contours, key=cv2.contourArea)
    area = cv2.contourArea(contour)
    if area < 0.2 * h * w:
        return None
    hull = cv2.convexHull(contour)
    quad = None
    for eps in (0.02, 0.03, 0.05):
        approx = cv2.approxPolyDP(hull, eps * cv2.arcLength(hull, True), True)
        if len(approx) == 4:
            quad = approx.reshape(4, 2).astype(np.float32)
            break
    if quad is None or area / max(cv2.contourArea(quad), 1.0) < 0.93:
        return None
    quad = quad.mean(axis=0) + (quad - quad.mean(axis=0)) * 1.02    # a little wide: never cut into the writing
    by_sum, by_diff = quad.sum(axis=1), quad[:, 0] - quad[:, 1]
    return np.array([quad[by_sum.argmin()], quad[by_diff.argmax()], quad[by_sum.argmax()], quad[by_diff.argmin()]],
                    np.float32)     # top-left, top-right, bottom-right, bottom-left


def _flatten_sheet(image, corners):
    """The sheet seen straight from above."""
    tl, tr, br, bl = corners
    width = int(round(max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl))))
    height = int(round(max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr))))
    shrink = min(1.0, LONGEST / max(width, height))
    width, height = max(8, int(width * shrink)), max(8, int(height * shrink))
    target = np.array([[0, 0], [width, 0], [width, height], [0, height]], np.float32)
    matrix = cv2.getPerspectiveTransform(corners, target)
    return cv2.warpPerspective(image, matrix, (width, height), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


# ---------------------------------------------------------------- the writing

def _writing(weak, strong, sharp, smallest, reach):
    """Which faint pixels are writing: those that hang together with firm ink or with a crisp edge.

    Ink showing through from the back and shadows are faint AND soft; a light pen stroke (a minus sign, a dot)
    is faint but crisp. So a piece is kept when it has firm pixels or enough crisp ones.
    """
    count, labels, stats, _ = cv2.connectedComponentsWithStats(weak.astype(np.uint8), connectivity=8)
    firm = np.bincount(labels[strong], minlength=count)
    crisp = np.bincount(labels[sharp], minlength=count)
    area = stats[:, cv2.CC_STAT_AREA]
    keep = ((firm >= 2) | (crisp >= 4)) & (area >= smallest)
    # a long thin line that hugs the edge of the picture is the edge of the sheet or its shadow, not writing
    h, w = weak.shape
    band = 0.04
    x, y = stats[:, cv2.CC_STAT_LEFT], stats[:, cv2.CC_STAT_TOP]
    bw, bh = stats[:, cv2.CC_STAT_WIDTH], stats[:, cv2.CC_STAT_HEIGHT]
    r, b = x + bw, y + bh
    side = (((x == 0) & (r < band * w)) | ((r == w) & (x > (1 - band) * w))) & (bh >= 6 * bw)
    top = (((y == 0) & (b < band * h)) | ((b == h) & (y > (1 - band) * h))) & (bw >= 6 * bh)
    keep &= ~(side | top)
    keep[0] = False
    # a speck far from all writing is dirt; the same speck beside a word is a dot or a comma
    speck = keep & (area < 10 * smallest)
    if speck.any() and (keep & ~speck).any():
        body = (keep & ~speck)[labels].astype(np.uint8)
        k = _odd(2 * reach)
        near = cv2.dilate(body, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))) > 0
        touched = np.bincount(labels[near], minlength=count) > 0
        keep &= ~speck | touched
    return keep[labels]


def _ruling(dark, low, pen):
    """The printed lines of ruled paper: long straight runs, level or upright, of marks paler than the pen.
    dark: how dark each pixel is against its paper; low: the faintest mark that counts; pen: marks at least this
    dark are the student's ink. Level lines count only when there are three or more (one or two are an
    underline or a table); an upright line (the margin) only on a page that has the level ones."""
    h, w = dark.shape
    mark = (dark > low).astype(np.uint8)
    pale = dark < pen

    def printed(level):
        side = w if level else h
        n = max(40, int(0.08 * side))
        # one pixel of give across the line lets a slightly sloping line count as one run
        thick = cv2.dilate(mark, cv2.getStructuringElement(cv2.MORPH_RECT, (1, 3) if level else (3, 1)))
        runs = cv2.morphologyEx(thick, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (n, 1) if level else (1, n)))
        runs = cv2.dilate(runs, np.ones((3, 3), np.uint8)) > 0
        count, labels, stats, _ = cv2.connectedComponentsWithStats(runs.astype(np.uint8), connectivity=8)
        total = np.bincount(labels[mark > 0], minlength=count).astype(np.float64)
        faint = np.bincount(labels[runs & pale & (mark > 0)], minlength=count).astype(np.float64)
        length = stats[:, cv2.CC_STAT_WIDTH if level else cv2.CC_STAT_HEIGHT]
        # print is pale along its whole run; a pen stroke that long is dark all the way
        is_print = (faint >= 0.7 * np.maximum(total, 1)) & (length >= 0.3 * side)
        is_print[0] = False
        return int(is_print.sum()), is_print[labels]

    lines, level_mask = printed(True)
    if lines < 3:
        return np.zeros((h, w), bool)
    out = level_mask & pale
    _, upright = printed(False)
    if upright.any():
        # where the margin line crosses a ruled line the print is darker: the whole strip goes, but for the pen
        strip = cv2.dilate(upright.any(axis=0).astype(np.uint8)[None, :], np.ones((1, 3), np.uint8))[0] > 0
        out |= strip[None, :] & (dark < 1.3 * pen)
    # a stroke that crosses a printed line (the loop of a "g" or "y", a Hindi or Telugu sign under the line) is
    # kept even where it is no darker than the print: a pixel of the line with writing just above it and just
    # below it is part of a letter
    other = ((mark > 0) & ~out).astype(np.uint8)
    reach = 5
    above = cv2.dilate(other, np.ones((reach + 1, 1), np.uint8), anchor=(0, reach)) > 0
    below = cv2.dilate(other, np.ones((reach + 1, 1), np.uint8), anchor=(0, 0)) > 0
    out &= ~(above & below)
    return out


def _without_edge_colour(keep, even, firm, band=0.06):
    """Drops what lies along the edge of the picture and is of another colour than the ink: a corner of the
    desk. Only the colour counts, not how dark it is: a word written at the edge, in shadow, stays."""
    if not firm.any():
        return keep
    def tint(colour):                       # the colour without its brightness
        return colour - colour.mean()
    ink = tint(np.median(even[firm], axis=0))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(keep.astype(np.uint8), connectivity=8)
    h, w = keep.shape
    x, y = stats[:, cv2.CC_STAT_LEFT], stats[:, cv2.CC_STAT_TOP]
    r, b = x + stats[:, cv2.CC_STAT_WIDTH], y + stats[:, cv2.CC_STAT_HEIGHT]
    along = (r < band * w) | (x > (1 - band) * w) | (b < band * h) | (y > (1 - band) * h)
    along[0] = False
    drop = np.zeros(count, bool)
    for c in np.flatnonzero(along):
        t = tint(even[labels == c].mean(axis=0))
        strength, ink_strength = float(np.linalg.norm(t)), float(np.linalg.norm(ink))
        if ink_strength < 0.06:             # black or grey ink: anything clearly coloured is not it
            drop[c] = strength > 0.2
        else:
            drop[c] = strength > 0.12 and float(t @ ink) / (strength * ink_strength) < 0.2
    return keep & ~drop[labels]


def _tilt(mask):
    """Degrees to turn the page so that its lines of writing are level (0 when there is no clear answer)."""
    h, w = mask.shape
    scale = min(1.0, 800 / max(h, w))
    small = cv2.resize(mask.astype(np.uint8) * 255, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    sh, sw = small.shape
    if (small > 0).mean() < 0.002:
        return 0.0

    def score(angle):
        m = cv2.getRotationMatrix2D((sw / 2, sh / 2), angle, 1.0)
        rows = cv2.warpAffine(small, m, (sw, sh)).sum(axis=1, dtype=np.float64)
        return float((np.diff(rows) ** 2).sum())

    coarse = max(np.arange(-10, 10.01, 0.5), key=score)
    best = max(np.arange(coarse - 0.5, coarse + 0.51, 0.1), key=score)
    if abs(best) < 0.4 or abs(best) > 9.9 or score(best) < 1.25 * score(0.0):
        return 0.0
    return float(best)


def _turn(image, angle):
    h, w = image.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    cos, sin = abs(m[0, 0]), abs(m[0, 1])
    nw, nh = int(round(h * sin + w * cos)), int(round(h * cos + w * sin))
    m[0, 2] += nw / 2 - w / 2
    m[1, 2] += nh / 2 - h / 2
    return cv2.warpAffine(image, m, (nw, nh), flags=cv2.INTER_CUBIC, borderValue=(255, 255, 255))


def convert(image_bgr, gentle=False, deskew=True):
    """(digital paper as BGR uint8, what was done to it)."""
    info = {'size': [int(image_bgr.shape[1]), int(image_bgr.shape[0])], 'flattened': False, 'cut_away': 0.0,
            'turned': 0.0, 'gentle': bool(gentle)}
    background = _background(image_bgr)
    not_paper = _not_paper(image_bgr, background.shape)
    corners = _corners(not_paper)
    if corners is not None:     # the whole sheet is in the picture: look at it from straight above
        scale = image_bgr.shape[0] / background.shape[0]
        image_bgr = _flatten_sheet(image_bgr, corners * scale)
        info['flattened'] = True
        background = _background(image_bgr)
        not_paper = _not_paper(image_bgr, background.shape)

    h, w = image_bgr.shape[:2]
    info['cut_away'] = round(float(not_paper.mean()), 4)
    if not_paper.any():         # a little more, so the edge of the sheet goes with the desk
        k = _odd(0.016 * max(not_paper.shape))
        not_paper = cv2.dilate(not_paper.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))) > 0
    page = cv2.resize((~not_paper).astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST) > 0

    paper = cv2.resize(background, (w, h), interpolation=cv2.INTER_LINEAR).astype(np.float32)
    even = np.clip(image_bgr.astype(np.float32) / np.maximum(paper, 12.0), 0.0, 1.0)   # the paper is now 1.0
    dark = (1.0 - even).max(axis=2)                     # how dark a pixel is against its own paper
    dark_s = cv2.GaussianBlur(dark, (0, 0), 0.7)
    dark_s[~page] = 0.0

    # how dark this student's writing is: everything else is measured against it
    levels = (np.clip(dark_s, 0, 1) * 255).astype(np.uint8)
    otsu, _ = cv2.threshold(levels[page] if page.any() else levels, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    written = dark_s > max(otsu / 255.0, 0.12)
    if written.mean() < 0.0002:                         # an empty page
        info.update(ink_darkness=0.0, ink_share=0.0)
        return np.full((h, w, 3), 255, np.uint8), info
    ink = float(np.percentile(dark_s[written], 75))
    low = float(np.clip(0.18 * ink, 0.07, 0.15))
    high = float(np.clip(0.45 * ink, 0.15, 0.40))

    # the printed lines of a ruled page (and its margin line) are paler than the pen: they are taken off the
    # paper here, before anything is judged by how it hangs together, so a letter that touches a line is not
    # lost with it. Ink that crosses a line is as dark as the pen and stays.
    ruling = _ruling(dark_s, low, 0.6 * ink)
    info['ruled'] = round(float(ruling.mean()), 4)
    if ruling.any():
        dark_s = dark_s.copy()
        dark_s[ruling] = 0.0

    if gentle:
        keep = dark_s > low
    else:
        # how crisp the edge of a firm stroke is on this page; show-through and shadows are far softer
        gx, gy = cv2.Sobel(dark_s, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(dark_s, cv2.CV_32F, 0, 1, ksize=3)
        edge = np.hypot(gx, gy) / 8.0
        firm_edge = edge[dark_s > high]
        crisp = 0.65 * float(np.percentile(firm_edge, 60)) if firm_edge.size else 1.0
        smallest = max(3, int(round(4 * (max(h, w) / 1600) ** 2)))
        keep = _writing(dark_s > low, dark_s > high, (edge > crisp) & (dark_s > low), smallest, 0.05 * max(h, w))
        info['crisp_edge'] = round(crisp, 3)

    if not gentle:
        keep = _without_edge_colour(keep, even, dark_s > high)
    alpha = cv2.dilate(keep.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float32)
    alpha = cv2.GaussianBlur(alpha, (0, 0), 0.8)[:, :, None]
    gain = float(np.clip(0.8 / ink, 1.0, 2.2))          # pale ink is darkened, dark ink is left alone
    stroke = np.clip(((1.0 - even) - low) * gain / (1.0 - low), 0.0, 1.0)   # at the faint limit: plain white
    out = ((1.0 - alpha * stroke) * 255.0).round().astype(np.uint8)

    info.update(ink_darkness=round(ink, 3), ink_share=round(float(keep.mean()), 4))
    if deskew:
        angle = _tilt(keep)
        if angle:
            out = _turn(out, angle)
            info['turned'] = round(angle, 2)
    return out, info


# ---------------------------------------------------------------- pictures to look at

def side_by_side(before, after, height=1400):
    def fit(img):
        s = height / img.shape[0]
        return cv2.resize(img, (max(1, int(img.shape[1] * s)), height), interpolation=cv2.INTER_AREA)
    a, b = fit(before), fit(after)
    gap = np.full((height, 16, 3), (60, 60, 200), np.uint8)
    return np.hstack([a, gap, b])


def write_pdf(path, images):
    import pymupdf
    doc = pymupdf.open()
    for image in images:
        ok, data = cv2.imencode('.png', image)
        h, w = image.shape[:2]
        scale = 595.0 / w                                   # A4 width in points
        page = doc.new_page(width=595, height=max(1.0, h * scale))
        page.insert_image(page.rect, stream=data.tobytes())
    doc.save(str(path), deflate=True)
    doc.close()


def convert_file(path, out_dir, gentle=False, deskew=True, compare=True, report=print):
    path, out_dir = Path(path), Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    done = []
    for name, image in load_pages(path):
        paper, info = convert(image, gentle=gentle, deskew=deskew)
        save(out_dir / f'{name}.png', paper)
        if compare:
            save(out_dir / f'{name}-compare.jpg', side_by_side(image, paper))
        report(f'{name}: {info}')
        done.append((name, image, paper, info))
    if path.suffix.lower() == '.pdf' and done:
        write_pdf(out_dir / f'{path.stem}-digital.pdf', [d[2] for d in done])
    return done


def main():
    parser = argparse.ArgumentParser(description='Scanned or photographed sheets -> clean digital paper.')
    parser.add_argument('inputs', nargs='+')
    parser.add_argument('--out', default=str(Path(__file__).resolve().parent / 'out'))
    parser.add_argument('--gentle', action='store_true')
    parser.add_argument('--no-deskew', action='store_true')
    parser.add_argument('--no-compare', action='store_true')
    args = parser.parse_args()
    files = []
    for item in args.inputs:
        p = Path(item)
        if p.is_dir():
            files += sorted(f for f in p.iterdir() if f.suffix.lower() in IMAGES | {'.pdf'})
        else:
            files.append(p)
    if not files:
        sys.exit('nothing to convert')
    for f in files:
        convert_file(f, args.out, gentle=args.gentle, deskew=not args.no_deskew, compare=not args.no_compare)
    print('written to', args.out)


if __name__ == '__main__':
    main()
