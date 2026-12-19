"""Step 1 for a question paper or answer key: the file -> positioned lines, drawn rules, picture boxes, page images.

Nothing is interpreted here. Text is copied exactly as the file (or the reading model) gives it.
Coordinates are PDF points with the origin at the top left of the page.

  digital PDF  -> text layer (no model)
  scanned PDF, PNG, JPEG -> PP-OCRv6 detector finds the lines, PaddleOCR-VL reads them (any script)
  DOCX         -> paragraphs and tables in document order (no pages, so no page images)
"""
import re
import unicodedata
import zipfile
from pathlib import Path


import cv2

import ocr

LEGACY_INDIC_FONTS = re.compile(r'SHREE|DEV7|DEV0|KRUTI|DVB-?TT|CHANAKYA|APS-?DV|WALKMAN|SHUSHA|AKRUTI|SAMARTH', re.I)
MAX_PAGES = 30
RENDER_LONG_SIDE = 1700   # pixels; enough for OCR and for sharp cut-outs on screen
# A picture is unpacked whole into memory before it is drawn: 60 million pixels is about 180 MB, and covers
# an A4 page scanned at 600 dpi. Anything larger is a mistake or an attack, and would stall the one job queue.
MAX_PIXELS = 60_000_000
MAX_DOCX_BYTES = 300 * 1024 * 1024   # a Word file is a zip; this is its size once unpacked


def check_size(page):
    """Refuses a page that holds a picture too large to unpack. The sizes come from the file's headers; nothing is decoded."""
    for info in page.get_image_info():
        if info['width'] * info['height'] > MAX_PIXELS:
            raise ValueError(f"A picture in this file is too large ({info['width']} x {info['height']} pixels). "
                             'Scan at 300 dpi and upload again.')


def broken_chars(text):
    """Characters that only appear when a font has no proper Unicode mapping."""
    count = 0
    for ch in text:
        cat = unicodedata.category(ch)
        if ch == '�' or cat in {'Co', 'Cs', 'Cn'} or (cat == 'Cc' and not ch.isspace()):
            count += 1
    return count


def usable_pdf_text(text):
    """True when a page's text layer can be trusted.

    A few broken characters are tolerated: a bilingual paper often has one or two lines in an old non-Unicode
    font, and those lines are flagged one by one later. A page that is mostly broken goes to OCR instead.
    """
    if not text.strip() or re.search(r'\(cid:\d+\)', text):
        return False
    visible = sum(not ch.isspace() for ch in text)
    # Indian-script PDFs often carry a wrong character map: the page looks right but the text layer
    # mixes accented Latin letters into the words ("ǅुत धारा का माİक"). Such a page must be read from its picture.
    indic = sum(0x0900 <= ord(ch) <= 0x0D7F for ch in text)
    stray = sum(0x00C0 <= ord(ch) <= 0x036F and ch not in '×÷' for ch in text)
    if indic >= 10 and stray > 0.01 * indic:
        return False
    return sum(ch.isalnum() for ch in text) >= 3 and broken_chars(text) <= 0.03 * visible


def group_lines(items, tolerance):
    """Items that share a baseline become one line, left to right. items: {x, y (baseline), w, h, str, score?}."""
    items = sorted(items, key=lambda i: (i['y'], i['x']))
    rows = []
    for it in items:
        if rows and abs(rows[-1]['y'] - it['y']) < tolerance(rows[-1], it):
            rows[-1]['items'].append(it)
        else:
            rows.append({'y': it['y'], 'items': [it]})
    lines = []
    for row in rows:
        its = sorted(row['items'], key=lambda i: i['x'])
        x0, x1 = min(i['x'] for i in its), max(i['x'] + i['w'] for i in its)
        top, bottom = min(i['y'] - i['h'] for i in its), max(i['y'] for i in its)
        line = {
            'bbox': [round(x0, 1), round(top, 1), round(x1, 1), round(bottom, 1)],
            'items': [{'x': round(i['x'], 1), 'w': round(i['w'], 1), 'str': i['str']} for i in its],
            'text': re.sub(r'\s+', ' ', ' '.join(i['str'] for i in its)).strip(),
        }
        scores = [i['score'] for i in its if 'score' in i]
        if scores:
            line['confidence'] = round(min(scores), 3)
        if broken_chars(line['text']):
            line['broken'] = True
        lines.append(line)
    return lines


def text_layer(page):
    words = page.get_text('words')
    items = [{'x': w[0], 'y': w[3], 'w': w[2] - w[0], 'h': w[3] - w[1], 'str': w[4]} for w in words if w[4].strip()]
    return group_lines(items, lambda row, it: 3)


def drawn(page):
    """Thin rules (table borders) and vector pictures drawn on a PDF page."""
    rules, picture_marks = [], []
    width, height = page.rect.width, page.rect.height

    def rule(x0, y0, x1, y1):
        w, h = abs(x1 - x0), abs(y1 - y0)
        if h < 2.5 and w > 6:
            rules.append({'bbox': [min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)], 'orientation': 'h'})
        elif w < 2.5 and h > 6:
            rules.append({'bbox': [min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)], 'orientation': 'v'})
        else:
            return False
        return True

    for d in page.get_drawings():
        for item in d['items']:
            kind = item[0]
            if kind == 'l':
                (a, b) = item[1], item[2]
                if not rule(a.x, a.y, b.x, b.y):
                    picture_marks.append((min(a.x, b.x), min(a.y, b.y), max(a.x, b.x), max(a.y, b.y)))   # a slanted line
            elif kind == 're':
                r = item[1]
                if not rule(r.x0, r.y0, r.x1, r.y1) and d.get('type') in ('s', 'fs') and r.width < width * 0.97:
                    # an outlined box: its four edges are rules (tables drawn cell by cell)
                    rule(r.x0, r.y0, r.x1, r.y0); rule(r.x0, r.y1, r.x1, r.y1)
                    rule(r.x0, r.y0, r.x0, r.y1); rule(r.x1, r.y0, r.x1, r.y1)
            elif kind in ('c', 'qu'):
                r = d['rect']
                picture_marks.append((r.x0, r.y0, r.x1, r.y1))
    pictures = []
    if picture_marks:
        # Curves and slanted lines mean a diagram. Each cluster of drawings that contains some is one picture.
        for c in page.cluster_drawings(x_tolerance=12, y_tolerance=12):
            inside = [m for m in picture_marks if m[0] >= c.x0 - 1 and m[1] >= c.y0 - 1 and m[2] <= c.x1 + 1 and m[3] <= c.y1 + 1]
            if len(inside) >= 2 and c.width > 30 and c.height > 30 and c.width * c.height < width * height * 0.7:
                pictures.append({'bbox': [c.x0, c.y0, c.x1, c.y1], 'name': 'drawing'})
    for info in page.get_image_info():
        b = info['bbox']
        if (b[2] - b[0]) > 12 and (b[3] - b[1]) > 12:
            pictures.append({'bbox': list(b), 'name': 'image'})
    for r in rules:
        r['bbox'] = [round(v, 1) for v in r['bbox']]
    for p in pictures:
        p['bbox'] = [round(v, 1) for v in p['bbox']]
    return rules, pictures


def read_printed(image, report=lambda done, total: None):
    """Every text line of a scanned page, in pixels: ([{'box': [x0, y0, x1, y1], 'text', 'score'}], the page).

    The page is turned level first (linedet.level), and the levelled page is returned: the positions are on it.

    The PP-OCRv6 detector finds where the text is; each piece is cut out level and read by PaddleOCR-VL, which
    reads printed text in 111 languages with one model: no reader per script to choose, and the Latin digits
    of question numbers and marks come out right on Hindi or Telugu pages as well. Each detected piece stays a
    piece of its own: the marks printed at the right end of a line must stay apart from the question.
    """
    import linedet
    import reader as vl
    image, found, _ = linedet.level(image)
    if not found:
        return [], image
    crops = [linedet.straighten(image, f['points']) for f in found]
    out = []
    for f, (text, conf) in zip(found, vl.read(crops, max_new_tokens=120, on_line=lambda k: report(k, len(crops)))):
        if text.strip():
            out.append({'box': [float(v) for v in f['box']], 'text': text.strip(), 'score': float(conf)})
    return out, image


def ocr_lines(found, scale):
    items = []
    for l in found:
        x0, y0, x1, y1 = [v / scale for v in l['box']]
        items.append({'x': x0, 'y': y1, 'w': x1 - x0, 'h': y1 - y0, 'str': l['text'], 'score': l['score']})
    return group_lines(items, lambda row, it: 0.5 * min(row['items'][0]['h'], it['h']))


def ingest_pages(path, out_dir, label, report):
    import pymupdf
    out_dir.mkdir(parents=True, exist_ok=True)
    pages, warnings, methods, script = [], [], [], None
    with pymupdf.open(path) as doc:
        if doc.needs_pass:
            raise ValueError('Password-protected PDFs are not supported.')
        if len(doc) > MAX_PAGES:
            raise ValueError(f'Each document must have at most {MAX_PAGES} pages.')
        fonts = sorted({f[3] for page in doc for f in page.get_fonts()}) if doc.is_pdf else []
        for index, page in enumerate(doc):
            number = index + 1
            report(index / len(doc), f'{label}: page {number} of {len(doc)}')
            width, height = page.rect.width, page.rect.height
            scale = min(3, RENDER_LONG_SIDE / max(width, height))
            check_size(page)
            pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB, alpha=False)
            pix.save(out_dir / f'page-{number}.png')
            text = page.get_text('text') if doc.is_pdf else ''
            image_area = sum((r['bbox'][2] - r['bbox'][0]) * (r['bbox'][3] - r['bbox'][1]) for r in page.get_image_info())
            native = usable_pdf_text(text) and image_area <= width * height * 0.45
            methods.append('pdf-text' if native else 'ocr')
            if native:
                lines = text_layer(page)
                rules, pictures = drawn(page)
            else:
                image = ocr.to_bgr(pix)
                found, image = read_printed(image, lambda k, n: report((index + k / max(1, n)) / len(doc), f'{label}: page {number} of {len(doc)} · line {k} of {n}'))
                # the page the teacher sees is the levelled one, so cut-outs line up with what was read
                cv2.imwrite(str(out_dir / f'page-{number}.png'), image)
                seen = ocr.script_of(' '.join(l['text'] for l in found))
                if seen != 'latin' or script is None:
                    script = seen   # an Indian script, once seen, is what the document is filed under
                lines = ocr_lines(found, scale)
                rules, pictures = [], figure_boxes(image, found, scale)
                if not lines:
                    warnings.append(f'{label}, page {number}: no readable text. Check the original.')
            pages.append({'page': number, 'width': round(width, 1), 'height': round(height, 1), 'method': methods[-1],
                          'lines': lines, 'rules': rules, 'images': pictures})
    scanned = [i + 1 for i, m in enumerate(methods) if m == 'ocr']
    method = 'ocr' if len(scanned) * 2 > len(methods) else 'pdf-text'
    if scanned:
        where = 'every page' if len(scanned) == len(methods) else 'page ' + ', '.join(map(str, scanned))
        warnings.append(f'{label}: {where} was read with OCR. Check numbers, marks and spellings against the original.')
    return {
        'kind': 'pdf', 'method': method, 'script': script if scanned else None, 'pageCount': len(pages), 'pages': pages, 'sim': False,
        'fontNames': fonts, 'legacyFonts': [f for f in fonts if LEGACY_INDIC_FONTS.search(f)], 'warnings': warnings,
    }


def figure_boxes(image_bgr, text_lines, scale, min_share=0.012):
    """Pictures on a scanned page: large patches of ink that are not text lines. Boxes are returned in points."""
    import cv2
    import numpy as np
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    ink = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 35, 15)
    h, w = ink.shape
    # ruled notebook lines and page borders are not pictures
    long_h = cv2.morphologyEx(ink, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(40, w // 6), 1)))
    long_v = cv2.morphologyEx(ink, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(40, h // 6))))
    ink = cv2.subtract(ink, cv2.bitwise_or(long_h, long_v))
    heights = sorted(l['box'][3] - l['box'][1] for l in text_lines) or [h * 0.02]
    line_h = heights[len(heights) // 2]
    for l in text_lines:
        x0, y0, x1, y1 = [int(v) for v in l['box']]
        pad = int(line_h * 0.25)
        ink[max(0, y0 - pad):y1 + pad, max(0, x0 - pad):x1 + pad] = 0
    ink = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    k = max(9, int(line_h * 1.2))
    blob = cv2.dilate(ink, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
    count, _, stats, _ = cv2.connectedComponentsWithStats(blob, 8)
    boxes = []
    for i in range(1, count):
        x, y, bw, bh, _ = stats[i]
        if bw * bh < w * h * min_share or bh < line_h * 2.5 or bw < line_h * 2.5:
            continue
        if ink[y:y + bh, x:x + bw].mean() < 255 * 0.004:   # almost empty: a smudge or a stray rule
            continue
        pad = k // 2
        boxes.append({'bbox': [round(max(0, x + pad) / scale, 1), round(max(0, y + pad) / scale, 1),
                               round(min(w, x + bw - pad) / scale, 1), round(min(h, y + bh - pad) / scale, 1)], 'name': 'scan'})
    return boxes


def ingest_docx(path, out_dir, label):
    """Paragraphs and table rows in document order. Positions are made up (indent = list level) so later steps work unchanged."""
    import docx
    from docx.table import Table
    from docx.text.paragraph import Paragraph
    out_dir.mkdir(parents=True, exist_ok=True)
    # a few kilobytes of zip can unpack to gigabytes; the sizes are in the zip's directory
    with zipfile.ZipFile(path) as archive:
        if sum(member.file_size for member in archive.infolist()) > MAX_DOCX_BYTES:
            raise ValueError('This Word file is too large to read. Save it as a PDF and upload that.')
    document = docx.Document(str(path))
    lines, images, warnings = [], [], []
    counters, y = {}, 0
    generated_numbers = False

    def push(text, depth=0):
        nonlocal y
        text = text.strip()
        if not text:
            return
        y += 14
        x = depth * 24 + 40
        lines.append({'bbox': [x, y - 11, 560, y + 3], 'items': [{'x': x, 'w': 500, 'str': text}], 'text': text})

    def picture(rel_id, part):
        nonlocal y
        blob = part.related_parts[rel_id].blob
        number = len(images) + 1
        try:
            import pymupdf
            with pymupdf.open(stream=blob) as header:   # reads the size only
                too_large = any(i['width'] * i['height'] > MAX_PIXELS for i in header[0].get_image_info())
        except Exception:
            too_large = False   # not a picture MuPDF knows; the next step reports it
        if too_large:
            warnings.append(f'{label}: a picture is too large and was left out. Add it by hand.')
            return
        try:
            pix = pymupdf.Pixmap(blob)
            if pix.alpha or pix.colorspace is None or pix.colorspace.n != 3:
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            pix.save(out_dir / f'page-{number}.png')
        except Exception:
            warnings.append(f'{label}: a picture could not be read and was left out. Add it by hand.')
            return
        y += 120
        images.append({'bbox': [40, y - 110, 300, y], 'name': 'docx-image', 'imagePage': number})

    def paragraph(p, depth_base=0):
        nonlocal generated_numbers
        for blip in p._p.xpath('.//a:blip'):
            rel = blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
            if rel:
                picture(rel, p.part)
        text = p.text
        num = p._p.pPr.numPr if p._p.pPr is not None else None
        depth = depth_base
        if num is not None and num.numId is not None and text.strip():
            level = num.ilvl.val if num.ilvl is not None else 0
            key = (num.numId.val, level)
            counters[key] = counters.get(key, 0) + 1
            for other in [k for k in counters if k[0] == key[0] and k[1] > level]:
                del counters[other]
            n = counters[key]
            depth += level
            # Word keeps list numbers outside the text; write them back so the question keeps its number.
            if not re.match(r'^\s*(\(?[0-9a-zA-Z]{1,3}[.)]|Q\.?\s*\d)', text):
                prefix = f'{n}. ' if level == 0 else f'({chr(96 + n)}) ' if level == 1 and n <= 26 else f'({n}) '
                text = prefix + text
                generated_numbers = True
        push(text, depth)

    for child in document.element.body.iterchildren():
        if child.tag.endswith('}p'):
            paragraph(Paragraph(child, document))
        elif child.tag.endswith('}tbl'):
            for row in Table(child, document).rows:
                cells, seen = [], set()
                for cell in row.cells:
                    if id(cell._tc) in seen:   # merged cells repeat
                        continue
                    seen.add(id(cell._tc))
                    for blip in cell._tc.xpath('.//a:blip'):
                        rel = blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
                        if rel:
                            picture(rel, cell.part)
                    cells.append(' '.join(t.strip() for t in cell.text.splitlines() if t.strip()))
                cells = [c for c in cells]
                while cells and not cells[-1]:
                    cells.pop()
                if not any(cells):
                    continue
                # "Q.No | question | marks" layouts: the number gets its dot, the marks go behind a tab.
                marks = cells.pop() if len(cells) >= 2 and re.fullmatch(r'\d+(\.\d+)?', cells[-1]) else None
                if len(cells) >= 2 and re.fullmatch(r'(Q\.?\s*)?\d{1,3}', cells[0]):
                    cells[0] = re.sub(r'\D', '', cells[0]) + '.'
                text = ' '.join(c for c in cells if c)
                push(text + ('\t' + marks if marks else ''))
            y += 14
    if generated_numbers:
        warnings.append(f'{label}: question numbers came from Word automatic numbering. Check them against the printed paper.')
    page = {'page': 1, 'width': 600, 'height': y + 40, 'lines': lines, 'rules': [], 'images': images}
    return {'kind': 'docx', 'method': 'docx', 'script': None, 'pageCount': len(images), 'pages': [page], 'sim': True,
            'fontNames': [], 'legacyFonts': [], 'warnings': warnings}


def ingest(path, out_dir, label, report=lambda fraction, stage: None):
    path = Path(path)
    if zipfile.is_zipfile(path) and path.suffix.lower() == '.docx':
        report(0, f'{label}: reading the Word file')
        doc = ingest_docx(path, Path(out_dir), label)
    else:
        doc = ingest_pages(path, Path(out_dir), label, report)
    text = ' '.join(l['text'] for p in doc['pages'] for l in p['lines'])
    doc['language'] = ocr.LANGUAGE_OF_SCRIPT.get(ocr.script_of(text), 'en')
    return doc
