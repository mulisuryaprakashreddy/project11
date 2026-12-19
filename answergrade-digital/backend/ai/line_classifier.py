"""The line classifier: a third look at every line of a sheet, beside the rule book and the best-path search.

A fine-tuned xlm-roberta-base (MIT licence), run with onnxruntime, says for every line what it is from the line
itself and the two lines above and below it:

    START_Q    a question number         START_SUB  a part "(b)"        CONT_Q  "3 contd."
    BODY       writing of an answer      NOISE      a heading, a page number, a name, a crossed-out line

It is given what the rule book is given, written out as words: for each line where it stands and what was read
at its start, e.g.  "col0 margin gaplarge clean narrow sure | Ans 3 (a):".

It never decides alone. splitter.py asks it only where the rule book and the search disagree, and what it says
is kept with the result so that a teacher can be shown the lines the three did not agree on.

    python train_classifier.py          trains and writes model-storage-digital/line-classifier/splitter_xlmr.onnx
"""
from pathlib import Path

import numpy as np

LABELS = ('START_Q', 'START_SUB', 'CONT_Q', 'BODY', 'NOISE')
HOME = Path(__file__).resolve().parent / 'model-storage-digital' / 'line-classifier'
MODEL = HOME / 'splitter_xlmr.onnx'
BASE = HOME / 'xlm-roberta-base'
MAX_TOKENS = 128
MARGIN, NEAR = 0.06, 0.12                      # as in question_rules.py


def line_words(row):
    """One line as the classifier reads it: where it stands, then what was read at its start."""
    if row is None:
        return 'none'
    x = float(row.get('x') or 0.0)
    gap = row.get('gap')
    conf = float(row.get('conf') or 0.0)
    text = (row.get('anchor') or '').strip()
    wide = row.get('wide_text')
    if wide and float(row.get('wide_conf') or 0.0) >= 0.5:
        text = wide.strip()                     # two words: what follows a bare number
    elif conf < 0.5 and (row.get('ink') or '').strip() and float(row.get('ink_conf') or 0.0) >= 0.5:
        text = row['ink'].strip()               # the second reading, where the first was unsure
        conf = float(row['ink_conf'])
    parts = [
        'col1' if row.get('col') else 'col0',
        'margin' if x <= MARGIN else 'near' if x <= NEAR else 'indent',
        # measured on real sheets: the boxes of two lines of one answer touch (0.0); before a new answer most
        # students leave 0.1 to 0.3 of a line height, a few leave more, some none
        'gapunknown' if gap is None else 'gaplarge' if gap >= 0.3 else 'gapmedium' if gap >= 0.08 else 'gapsmall',
        'strike' if row.get('crossed') else 'clean',
        'narrow' if row.get('shaped') else 'wide',
        'sure' if conf >= 0.5 else 'unsure',
        'heading' if row.get('skip') else 'line',
    ]
    return ' '.join(parts) + ' | ' + (text[:40] or 'nothing')


def window(rows, i):
    """The line with the two above and the two below it, across pages: a new page is marked."""
    def at(j):
        if not 0 <= j < len(rows):
            return 'none'
        words = line_words(rows[j])
        if j and rows[j].get('page') != rows[j - 1].get('page'):
            words = 'newpage ' + words
        return words
    return f'above2: {at(i - 2)} above1: {at(i - 1)} || this: {at(i)} || below1: {at(i + 1)} below2: {at(i + 2)}'


_session = None


def available():
    return MODEL.is_file() and (BASE / 'tokenizer.json').is_file()


def _load():
    global _session
    if _session is None:
        import onnxruntime as ort
        from tokenizers import Tokenizer
        tok = Tokenizer.from_file(str(BASE / 'tokenizer.json'))
        tok.enable_truncation(MAX_TOKENS)
        tok.enable_padding(pad_id=1, pad_token='<pad>')
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 4
        _session = (ort.InferenceSession(str(MODEL), opts, providers=['CPUExecutionProvider']), tok)
    return _session


def classify(rows, batch=32):
    """[{'label', 'conf', 'probs'}] for every line; a line marked as heading or page number, or crossed out, is
    NOISE without asking the model (the fast path)."""
    out = [None] * len(rows)
    ask = []
    for i, r in enumerate(rows):
        if r.get('skip') or r.get('crossed'):
            out[i] = {'label': 'NOISE', 'conf': 1.0, 'probs': [0.0, 0.0, 0.0, 0.0, 1.0]}
        else:
            ask.append(i)
    if ask:
        session, tok = _load()
        for a in range(0, len(ask), batch):
            idx = ask[a:a + batch]
            enc = tok.encode_batch([window(rows, i) for i in idx])
            ids = np.array([e.ids for e in enc], np.int64)
            mask = np.array([e.attention_mask for e in enc], np.int64)
            logits = session.run(None, {'input_ids': ids, 'attention_mask': mask})[0]
            e = np.exp(logits - logits.max(axis=1, keepdims=True))
            probs = e / e.sum(axis=1, keepdims=True)
            for i, p in zip(idx, probs):
                k = int(p.argmax())
                out[i] = {'label': LABELS[k], 'conf': round(float(p[k]), 3), 'probs': [round(float(v), 4) for v in p]}
    return out
