"""Builds the made-up test set used by scripts/benchmark.ts: for each language a question paper, an answer key
(both as a digital PDF and as a "scan": pictures of the pages with no text layer) and three student sheets.

  .venv/Scripts/python test/bench/make_test_set.py

The student sheets are drawn with handwriting-style fonts, then tilted, blurred and speckled like a phone scan.
They are tidier than real handwriting, so reading scores on them are an upper limit, not a forecast.
What each student "wrote" is saved in truth.json, so every score can be computed exactly.
"""
import json
import random
from pathlib import Path

import cv2
import numpy as np
import pymupdf

HERE = Path(__file__).resolve().parent
FONTS = pymupdf.Archive(str(HERE / 'fonts'))
OUT = HERE / 'set'
W, H = 595, 842

# A paper is a list of sections; each question is (number, kind, marks, text, extra).
PAPERS = {
    'en': {
        'title': 'GENERAL SCIENCE', 'print_font': 'Mandali', 'hand_fonts': ['Caveat', 'IndieFlower', 'PatrickHand'],
        'sections': [
            ('A', [
                (1, 'mcq', 1, 'The unit of electric current is the _____.', (['volt', 'ampere', 'ohm', 'watt'], 1)),
                (2, 'mcq', 1, 'Which gas do green plants take in during photosynthesis?', (['oxygen', 'nitrogen', 'carbon dioxide', 'hydrogen'], 2)),
                (3, 'mcq', 1, 'The centre of an atom is called the _____.', (['nucleus', 'electron', 'shell', 'orbit'], 0)),
                (4, 'mcq', 1, 'Water boils at _____ degrees Celsius at sea level.', (['50', '90', '100', '120'], 2)),
            ]),
            ('B', [
                (5, 'written', 2, 'State Ohm\'s law.', ['The current through a conductor is directly proportional to the voltage across it.', 'The temperature must stay constant.']),
                (6, 'written', 2, 'What is evaporation?', ['Evaporation is the change of a liquid into vapour from its surface.', 'It happens below the boiling point.']),
                (7, 'written', 3, 'Write three uses of roots for a plant.', ['Roots hold the plant firmly in the soil.', 'Roots absorb water from the soil.', 'Roots absorb dissolved minerals.']),
            ]),
            ('C', [
                (8, 'tf', 2, 'State True or False :', [('Sound travels faster in air than in steel.', False), ('The Sun is a star.', True)]),
                (9, 'diagram', 3, 'Draw a neat labelled diagram of a simple electric circuit.', ['Battery shown.', 'Bulb shown.', 'Wires joined in a closed loop.']),
                (10, 'written', 4, 'Explain the water cycle in four steps.', ['Water evaporates from seas and rivers.', 'The vapour rises and cools to form clouds.', 'Water falls back as rain.', 'Rain water flows back to the sea.']),
            ]),
        ],
        'true': 'True', 'false': 'False',
    },
    'hi': {
        'title': 'SAMANYA VIGYAN', 'print_font': 'NotoDeva', 'hand_fonts': ['Kalam', 'Kalam', 'Kalam'],
        'sections': [
            ('A', [
                (1, 'mcq', 1, 'विद्युत धारा का मात्रक _____ है।', (['वोल्ट', 'ऐम्पियर', 'ओम', 'वाट'], 1)),
                (2, 'mcq', 1, 'प्रकाश संश्लेषण में हरे पौधे कौन सी गैस लेते हैं?', (['ऑक्सीजन', 'नाइट्रोजन', 'कार्बन डाइऑक्साइड', 'हाइड्रोजन'], 2)),
                (3, 'mcq', 1, 'परमाणु के केंद्र को _____ कहते हैं।', (['नाभिक', 'इलेक्ट्रॉन', 'कोश', 'कक्षा'], 0)),
                (4, 'mcq', 1, 'समुद्र तल पर जल _____ डिग्री सेल्सियस पर उबलता है।', (['50', '90', '100', '120'], 2)),
            ]),
            ('B', [
                (5, 'written', 2, 'ओम का नियम लिखिए।', ['किसी चालक में धारा उसके सिरों के विभवांतर के समानुपाती होती है।', 'ताप स्थिर रहना चाहिए।']),
                (6, 'written', 2, 'वाष्पीकरण क्या है?', ['द्रव का अपनी सतह से वाष्प में बदलना वाष्पीकरण है।', 'यह क्वथनांक से नीचे होता है।']),
                (7, 'written', 3, 'पौधे के लिए जड़ों के तीन उपयोग लिखिए।', ['जड़ें पौधे को मिट्टी में जमाए रखती हैं।', 'जड़ें मिट्टी से जल सोखती हैं।', 'जड़ें घुले हुए खनिज सोखती हैं।']),
            ]),
            ('C', [
                (8, 'tf', 2, 'State True or False :', [('ध्वनि स्टील की अपेक्षा वायु में तेज चलती है।', False), ('सूर्य एक तारा है।', True)]),
                (9, 'diagram', 3, 'सरल विद्युत परिपथ का नामांकित चित्र बनाइए।', ['बैटरी दिखाई गई है।', 'बल्ब दिखाया गया है।', 'तार बंद परिपथ में जुड़े हैं।']),
                (10, 'written', 4, 'जल चक्र को चार चरणों में समझाइए।', ['समुद्र और नदियों से जल वाष्पित होता है।', 'वाष्प ऊपर उठकर ठंडी होती है और बादल बनते हैं।', 'जल वर्षा के रूप में वापस गिरता है।', 'वर्षा का जल बहकर समुद्र में लौट जाता है।']),
            ]),
        ],
        'true': 'सत्य', 'false': 'असत्य',
    },
    'te': {
        'title': 'SAMANYA SASTRAM', 'print_font': 'NotoTelu', 'hand_fonts': ['Mandali', 'Mandali', 'Mandali'],
        'sections': [
            ('A', [
                (1, 'mcq', 1, 'విద్యుత్ ప్రవాహానికి ప్రమాణం _____.', (['వోల్టు', 'ఆంపియర్', 'ఓమ్', 'వాట్'], 1)),
                (2, 'mcq', 1, 'కిరణజన్య సంయోగక్రియలో మొక్కలు ఏ వాయువును తీసుకుంటాయి?', (['ఆక్సిజన్', 'నైట్రోజన్', 'కార్బన్ డయాక్సైడ్', 'హైడ్రోజన్'], 2)),
                (3, 'mcq', 1, 'పరమాణువు మధ్య భాగాన్ని _____ అంటారు.', (['కేంద్రకం', 'ఎలక్ట్రాన్', 'కర్పరం', 'కక్ష్య'], 0)),
                (4, 'mcq', 1, 'సముద్ర మట్టం వద్ద నీరు _____ డిగ్రీల సెల్సియస్ వద్ద మరుగుతుంది.', (['50', '90', '100', '120'], 2)),
            ]),
            ('B', [
                (5, 'written', 2, 'ఓమ్ నియమాన్ని రాయండి.', ['వాహకంలో ప్రవాహం దాని చివరల మధ్య వోల్టేజికి అనులోమానుపాతంలో ఉంటుంది.', 'ఉష్ణోగ్రత స్థిరంగా ఉండాలి.']),
                (6, 'written', 2, 'బాష్పీభవనం అంటే ఏమిటి?', ['ద్రవం తన ఉపరితలం నుండి ఆవిరిగా మారడమే బాష్పీభవనం.', 'ఇది మరిగే స్థానం కంటే తక్కువ వద్ద జరుగుతుంది.']),
                (7, 'written', 3, 'మొక్కకు వేర్ల వల్ల కలిగే మూడు ఉపయోగాలు రాయండి.', ['వేర్లు మొక్కను నేలలో గట్టిగా నిలుపుతాయి.', 'వేర్లు నేల నుండి నీటిని పీల్చుకుంటాయి.', 'వేర్లు కరిగిన ఖనిజాలను పీల్చుకుంటాయి.']),
            ]),
            ('C', [
                (8, 'tf', 2, 'State True or False :', [('ధ్వని ఉక్కులో కంటే గాలిలో వేగంగా ప్రయాణిస్తుంది.', False), ('సూర్యుడు ఒక నక్షత్రం.', True)]),
                (9, 'diagram', 3, 'సరళ విద్యుత్ వలయం పటం గీసి భాగాలు గుర్తించండి.', ['బ్యాటరీ చూపబడింది.', 'బల్బు చూపబడింది.', 'తీగలు మూసిన వలయంగా కలపబడ్డాయి.']),
                (10, 'written', 4, 'నీటి చక్రాన్ని నాలుగు దశల్లో వివరించండి.', ['సముద్రాలు, నదుల నుండి నీరు ఆవిరవుతుంది.', 'ఆవిరి పైకి లేచి చల్లబడి మేఘాలు ఏర్పడతాయి.', 'నీరు వర్షంగా తిరిగి పడుతుంది.', 'వర్షపు నీరు ప్రవహించి సముద్రంలో కలుస్తుంది.']),
            ]),
        ],
        'true': 'సత్యం', 'false': 'అసత్యం',
    },
}
CSS = ''.join(f"@font-face {{font-family: {n}; src: url({f});}} " for n, f in [
    ('Caveat', 'Caveat.ttf'), ('IndieFlower', 'IndieFlower.ttf'), ('PatrickHand', 'PatrickHand.ttf'), ('Kalam', 'Kalam.ttf'),
    ('Mandali', 'Mandali.ttf'), ('NotoDeva', 'NotoSansDevanagari.ttf'), ('NotoTelu', 'NotoSansTelugu.ttf')])


def put(page, rect, text, font, size, colour='#000', align='left', extra=''):
    html = f'<div style="font-family:{font};font-size:{size}px;color:{colour};text-align:{align};line-height:1.25;{extra}">{text}</div>'
    page.insert_htmlbox(pymupdf.Rect(*rect), html, css=CSS, archive=FONTS)


def paper_pdfs(lang, spec, folder):
    """qp.pdf and key.pdf: numbered questions on the left, marks in the right margin, as most boards print them."""
    font = spec['print_font']
    qp, key = pymupdf.open(), pymupdf.open()
    page, kpage = qp.new_page(width=W, height=H), key.new_page(width=W, height=H)
    put(page, (60, 40, W - 60, 62), spec['title'], 'Mandali', 15, align='center', extra='font-weight:bold;')
    put(page, (60, 64, W - 60, 82), 'Time : 1 Hour ] [ Maximum Marks : 20', 'Mandali', 11, align='center')
    put(kpage, (60, 40, W - 60, 62), spec['title'] + ' - MARKING SCHEME', 'Mandali', 13, align='center')
    y, ky = 96, 80
    for code, questions in spec['sections']:
        put(page, (60, y, W - 60, y + 18), f'SECTION {code}', 'Mandali', 12, align='center', extra='font-weight:bold;')
        y += 26
        for number, kind, marks, text, extra in questions:
            put(page, (50, y, 74, y + 18), f'{number}.', 'Mandali', 11)
            put(page, (74, y, 500, y + 34), text, font, 11)
            put(page, (520, y, 550, y + 18), '1×2=2' if kind == 'tf' else str(marks), 'Mandali', 11)
            y += 20 if len(text) < 70 else 36
            put(kpage, (50, ky, 74, ky + 18), f'{number}.', 'Mandali', 11)
            if kind == 'mcq':
                options, correct = extra
                for row in range(2):
                    put(page, (88, y, 290, y + 18), f'({"ABCD"[row * 2]}) {options[row * 2]}', font, 11)
                    put(page, (300, y, 510, y + 18), f'({"ABCD"[row * 2 + 1]}) {options[row * 2 + 1]}', font, 11)
                    y += 19
                put(kpage, (74, ky, 300, ky + 18), f'({"ABCD"[correct]})', 'Mandali', 11)
                put(kpage, (520, ky, 550, ky + 18), '1', 'Mandali', 11)
                ky += 20
            elif kind == 'tf':
                for i, (statement, answer) in enumerate(extra):
                    put(page, (88, y, 510, y + 18), f'({"ab"[i]}) {statement}', font, 11)
                    y += 19
                    put(kpage, (74, ky, 300, ky + 18), f'({"ab"[i]}) {"True" if answer else "False"}', 'Mandali', 11)
                    if i == len(extra) - 1:
                        put(kpage, (470, ky, 550, ky + 18), '1×2 &nbsp;&nbsp; 2', 'Mandali', 11)
                    ky += 20
            else:
                for i, point in enumerate(extra):
                    put(kpage, (74, ky, 460, ky + 34), f'({["i", "ii", "iii", "iv"][i]}) {point}', font, 11)
                    if i == len(extra) - 1:
                        put(kpage, (470, ky, 550, ky + 18), f'1×{len(extra)} &nbsp;&nbsp; {marks}', 'Mandali', 11)
                    ky += 20 if len(point) < 62 else 36
            y += 8
            ky += 6
    for name, doc in (('qp', qp), ('key', key)):
        doc.subset_fonts()
        doc.save(folder / f'{name}.pdf', garbage=4, deflate=True)
    # the same two papers as scans: pictures only, tilted a little
    for name, doc in (('qp', qp), ('key', key)):
        scan = pymupdf.open()
        for p in doc:
            image = scan_look(pix_to_image(p.get_pixmap(dpi=170)), random.Random(name + lang), tilt=0.5, speckle=3)
            ok, data = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, 80])
            sp = scan.new_page(width=W, height=H)
            sp.insert_image(sp.rect, stream=data.tobytes())
        scan.save(folder / f'{name}-scan.pdf')


def pix_to_image(pix):
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3][:, :, ::-1].copy()


def scan_look(image, rng, tilt=1.2, speckle=6):
    """Tilt, uneven light, blur and noise, as a phone photo or a cheap scanner gives."""
    h, w = image.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), rng.uniform(-tilt, tilt), 1.0)
    image = cv2.warpAffine(image, m, (w, h), borderValue=(250, 250, 250))
    shade = np.linspace(1.0, rng.uniform(0.9, 0.97), w, dtype=np.float32)[None, :, None]
    image = np.clip(image.astype(np.float32) * shade, 0, 255)
    image = cv2.GaussianBlur(image, (3, 3), 0.7)
    noise = np.random.default_rng(rng.randrange(1 << 30)).normal(0, speckle, image.shape)
    return np.clip(image + noise, 0, 255).astype(np.uint8)


def circuit(page, x, y, colour):
    """A hand-drawn-looking circuit: a loop of wire, a battery and a bulb."""
    shape = page.new_shape()
    shape.draw_squiggle((x, y), (x + 200, y), breadth=1.2); shape.draw_squiggle((x + 200, y), (x + 200, y + 90), breadth=1.2)
    shape.draw_squiggle((x + 200, y + 90), (x, y + 90), breadth=1.2); shape.draw_squiggle((x, y + 90), (x, y), breadth=1.2)
    shape.finish(color=colour, width=1.6)
    shape.draw_circle((x + 100, y), 16); shape.finish(color=colour, width=1.6, fill=(1, 1, 1))
    shape.draw_line((x + 90, y - 10), (x + 110, y + 10)); shape.draw_line((x + 110, y - 10), (x + 90, y + 10)); shape.finish(color=colour, width=1.4)
    shape.draw_line((x + 90, y + 78), (x + 90, y + 102)); shape.draw_line((x + 104, y + 84), (x + 104, y + 96)); shape.finish(color=colour, width=2)
    shape.commit()


LABELS = ['{n})', '{n}.', 'Q{n}.', '{n})']


def student_sheet(lang, spec, index, folder, rng):
    """One student's answers on ruled paper. Returns what was written, for truth.json."""
    font = spec['hand_fonts'][index]
    size = [19, 17, 18][index] if lang == 'en' else [17, 15, 16][index]
    ink = ['#1d3a8a', '#14235a', '#1a1a1a'][index]
    ink_rgb = [(0.11, 0.23, 0.54), (0.08, 0.14, 0.35), (0.1, 0.1, 0.1)][index]
    ability = [0.9, 0.7, 0.5][index]
    doc = pymupdf.open()
    truth = {'answers': {}, 'chosen': {}, 'tf': {}, 'drawings': [], 'crossed': [], 'unlabelled': []}
    state = {'page': None, 'y': 0}

    def new_page():
        page = doc.new_page(width=W, height=H)
        for ly in range(70, H - 30, 28):
            page.draw_line((30, ly), (W - 30, ly), color=(0.72, 0.8, 0.92), width=0.6)
        page.draw_line((62, 30), (62, H - 30), color=(0.92, 0.6, 0.6), width=0.7)
        state.update(page=page, y=70)

    def line(text, x=70, crossed=False):
        if state['y'] > H - 80:
            new_page()
        y = state['y']
        put(state['page'], (x + rng.uniform(-3, 5), y - size * 1.15, W - 34, y + 8), text, font, size + rng.uniform(-0.6, 0.6), ink,
            extra='text-decoration:line-through;' if crossed else '')
        state['y'] += 28

    new_page()
    wrap = 46 if lang == 'en' else 40
    for code, questions in spec['sections']:
        for number, kind, marks, text, extra in questions:
            label = LABELS[(index + number) % len(LABELS)].format(n=number)
            written = []
            if kind == 'mcq':
                options, correct = extra
                pick = correct if rng.random() < ability else (correct + 1 + rng.randrange(3)) % 4
                written = [f'({"ABCD"[pick]}) {options[pick]}']
                truth['chosen'][str(number)] = pick
            elif kind == 'tf':
                said = [(answer if rng.random() < ability else not answer) for _, answer in extra]
                written = [f'({"ab"[i]}) {spec["true"] if v else spec["false"]}' for i, v in enumerate(said)]
                truth['tf'][str(number)] = said
            elif kind == 'diagram':
                if state['y'] > H - 200:
                    new_page()
                line(label)
                circuit(state['page'], 150, state['y'] + 6, ink_rgb)
                truth['drawings'].append({'question': str(number), 'page': len(doc)})
                state['y'] += 140
                truth['answers'][str(number)] = []
                continue
            else:
                keep = [p for p in extra if rng.random() < ability + 0.15] or extra[:1]
                # the weakest student starts one answer wrongly and crosses it out
                if index == 2 and number == 6:
                    wrong = keep[0].split(' ')
                    line(label + ' ' + ' '.join(wrong[:4]), crossed=True)
                    truth['crossed'].append(str(number))
                    label = ''
                for point in keep:
                    words, row = point.split(' '), ''
                    for word in words:
                        if len(row) + len(word) + 1 > wrap:
                            written.append(row); row = word
                        else:
                            row = (row + ' ' + word).strip()
                    written.append(row)
            # one student forgets to number an answer
            if index == 1 and number == 7:
                label = ''
                truth['unlabelled'].append(str(number))
            for i, row in enumerate(written):
                line((label + ' ' + row).strip() if i == 0 else row, x=70 if i == 0 else 92)
            truth['answers'][str(number)] = written
            state['y'] += 10
    name = f'student-{index + 1}.pdf'
    scan = pymupdf.open()
    for p in doc:
        image = scan_look(pix_to_image(p.get_pixmap(dpi=150)), rng)
        ok, data = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, 78])
        sp = scan.new_page(width=W, height=H)
        sp.insert_image(sp.rect, stream=data.tobytes())
    scan.save(folder / name)
    truth.update(file=name, pages=len(scan), font=font)
    return truth


def main():
    for lang, spec in PAPERS.items():
        folder = OUT / lang
        folder.mkdir(parents=True, exist_ok=True)
        paper_pdfs(lang, spec, folder)
        rng = random.Random('sheets-' + lang)
        truth = {
            'language': lang,
            'questions': [{'number': str(n), 'kind': kind, 'marks': marks, 'text': text,
                           'key': extra[1] if kind == 'mcq' else [a for _, a in extra] if kind == 'tf' else extra,
                           'options': extra[0] if kind == 'mcq' else None,
                           'statements': [s for s, _ in extra] if kind == 'tf' else None}
                          for _, qs in spec['sections'] for n, kind, marks, text, extra in qs],
            'students': [student_sheet(lang, spec, i, folder, rng) for i in range(3)],
        }
        (folder / 'truth.json').write_text(json.dumps(truth, ensure_ascii=False, indent=1), encoding='utf8')
        print(lang, 'done:', [s['pages'] for s in truth['students']], 'pages per sheet')


if __name__ == '__main__':
    main()
