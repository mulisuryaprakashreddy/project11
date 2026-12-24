"""Three shape readers, one inference per label, followed by paper-wide matching."""
from collections import defaultdict
from itertools import groupby, product
import logging

import cv2 as cv
import numpy as np
import digit_reader
from number_lab import fusion, joint


def alternatives(rows):
    """Keep plausible digit substitutions. Do not renormalize after applying the exam range."""
    if not 1 <= len(rows) <= 3:
        return {}
    choices = [[(str(i), float(p[i])) for i in np.argsort(-p)[:3] if p[i] >= .025]
               for p in rows]
    return {''.join(k for k, _ in parts): min(p for _, p in parts)
            for parts in product(*choices) if parts[0][0] != '0'}


def softmax(x):
    z = np.exp(x - x.max(axis=-1, keepdims=True))
    return z / z.sum(axis=-1, keepdims=True)


def shape_probs(ink):
    samples, labels = digit_reader.model()
    feature = digit_reader.features(ink // 255).reshape(-1, 1)
    scores = cv.gemm(samples, feature, 1, None, 0).ravel()
    top = np.argpartition(scores, -9)[-9:]
    return np.bincount(labels[top], minlength=10) / 9


def scores(ink):
    from number_lab import recognize, sequence
    parts = recognize.split(ink)
    if not 1 <= len(parts) <= 3:
        return []
    x = np.stack([recognize.norm(p) for p in parts])[:, None].astype('float32') / 255
    digit = softmax(recognize.session().run(None, {'ink': x})[0])
    strip = sequence.strip(ink)[None, None].astype('float32') / 255
    frames = softmax(sequence.strings().run(None, {'ink': strip})[0][0, :, 0, :].T)
    # Collapse repeated CTC frames and ignore blank tokens.
    chars = []
    for n, group in groupby(frames, key=lambda f: int(f.argmax())):
        if n != 10:
            chars.append(max(group, key=lambda f: f[n])[:10])
    return [alternatives(digit), alternatives(chars),
            alternatives([shape_probs(p) for p in parts])]


def label_ink(image, text):
    """Use local contrast. Remove detached dots and tall enclosing brackets."""
    from number_lab.recognize import mask
    ink = mask(image)
    n, cc, stats, _ = cv.connectedComponentsWithStats(ink)
    h, w = ink.shape
    components = []
    for i in range(1, n):
        x, y, width, height, area = stats[i]
        if area < 3 or (height < .24*h and width < .3*h):
            ink[cc == i] = 0
        else:
            components.append((x, width, height, i))
    components.sort()
    if ')' in text and len(components) >= 2:
        right = components[-1]
        if (right[2] > .60*h and right[1] < .85*right[2]
                and any(.25*h < size < .83*right[2] for _,_,size,_ in components[:-1])):
            ink[cc == right[3]] = 0
            if '(' in text and len(components) >= 3:
                left = components[0]
                if left[1] < .75*left[2] and left[2] > .38*h:
                    ink[cc == left[3]] = 0
    # Stop at the space before answer text.
    end = None
    for x, width, height, i in components:
        if end is not None and x-end > .46*h:
            ink[:, x:] = 0
            break
        end = max(end or 0, x+width)
    if ink.any():
        x, y, w, h = cv.boundingRect(ink)
        ink = ink[y:y+h, x:x+w]
    return ink


def numeric_tokens(text):
    return {part.strip().rstrip('.):') for part in text.split('\xb7')
            if part.strip().rstrip('.):').isdecimal()}


def collect(page, item, img):
    if page.get('_number_disabled') or not item['tag'].isdecimal() or img is None:
        return
    x, y, right, bottom = item['box']
    pad = max(2, round((bottom-y)*.10))
    raw = item['tag']
    text = item.get('read','')
    hints = [t.strip() for t in text.split('\xb7') if t.strip().isdecimal()]
    extra = max([len(t)-len(raw) for t in hints if t.startswith(raw) and len(t)<=3] + [0])
    # Only extend the recognition window when OCR saw a longer numeric token.
    # Never change answer geometry or include an arbitrary next word.
    right += round(extra * 1.2 * (bottom-y))
    image = img[max(0,y-pad):bottom+pad, max(0,x-pad):right+pad]
    if not image.size:
        return
    try:
        ink = label_ink(image, item.get('read',''))
        if not ink.any():
            return
        votes = scores(ink)
        total = page.get('_number_range')
        if total:
            item['_votes'] = votes
        if item.get('_ocr') and len(votes) == 3 and item.get('_known_numbers'):
            item['_ballots'] = item['_ocr'] + votes
            return
        ranked = fusion.rank(votes)
        tag = fusion.best(ranked)
        known = item.get('_known_numbers')
        if (len(tag) > len(raw) and (tag.startswith(raw) or tag.endswith(raw))
                and (not total or int(tag) <= total)
                and (not known or tag in known)
                and (not extra or tag in hints)
                and not any(c in text for c in '()=+/%')
                and fusion.confidence(ranked) >= .96
                and all(fusion.best(v) == tag for v in votes)):
            item['tag'] = tag
            item.setdefault('reason', []).append(f'Verify complete number from {raw} to {tag}')
            item['read'] = (f'Number check {raw} -> {tag} | ' + text)[:200]
    except Exception:
        # A missing ONNX file must not discard a page of existing OCR results.
        logging.exception('Handwritten number comparison unavailable')
        page['_number_disabled'] = True
        page['notes'].append('Could not load the number readers. Verify number matches manually.')


def strength(votes, tag):
    return sum(v.get(tag, 0.) for v in votes) / 3


def eligible(g, tag, valid):
    section = g["label"].rpartition("/")[0]
    return (len(tag) == len(g["tag"]) and
            (not section or valid[tag].split("/")[0] in (section, "MAIN")))


def one_change(g, valid, total, votes):
    """Only for an invalid multi-digit reading corroborated by two readers."""
    raw = g["tag"]
    if len(raw) < 2 or int(raw) <= total:
        return set()
    if sum(max(v, key=v.get, default="") == raw for v in votes) < 2:
        return set()
    return {tag for tag in valid if eligible(g, tag, valid)
            and sum(a != b for a, b in zip(raw, tag)) == 1}


def resolve(answers, rows, total):
    """Reserve convincing originals first. Compare supported alternatives jointly."""
    valid = {r['key'].split('/', 1)[1]: r['key'] for r in rows
             if r['key'].split('/', 1)[1].isdecimal()
             and 1 <= int(r['key'].split('/', 1)[1]) <= total}
    groups = defaultdict(list)
    votes = {}
    for i, g in enumerate(answers):
        v = g.pop('_votes', [])
        if not g.get('tag','').isdecimal() or 'Verify continuation from preceding page' in g['review']:
            continue
        groups[g['tag']].append(i)
        votes[i] = v
    occupied, pending = set(), set()
    for tag, ids in groups.items():
        if tag not in valid:
            if not 1 <= int(tag) <= total:
                pending.update(ids)
            continue
        occupied.add(tag)
        if len(ids) == 1:
            continue
        ranked = sorted(((strength(votes[i], tag), i) for i in ids), reverse=True)
        best, winner = ranked[0]
        if best < .68 or best - ranked[1][0] < .20:
            # Do not pick the earlier page to break a tie. Strong repeated
            # labels may be legitimate continuations, handled by engine.match.
            pending.update(i for score, i in ranked if votes[i] and score < .60)
            continue
        for score, i in ranked[1:]:
            if votes[i] and score < .60:
                pending.add(i)
        if 'Readers disagree' in answers[winner]['review'] and best >= .85:
            answers[winner]['review'].remove('Readers disagree')
            answers[winner]['review'].append('Verify stronger duplicate label')

    # A very strong challenger may displace a weak, disputed single reading.
    # Never displace a confirmed or unmeasured answer on the basis of vacancy.
    for tag in sorted(occupied.copy()):
        ids = groups[tag]
        if len(ids) != 1:
            continue
        owner = ids[0]
        current = strength(votes[owner], tag)
        if not votes[owner] or current >= .55 or not answers[owner]['review']:
            continue
        challengers = [strength(votes[i],tag) for i in pending
                       if eligible(answers[i], tag, valid)]
        if challengers and max(challengers) >= .80:
            occupied.remove(tag)
            pending.add(owner)
    tokens = {i: numeric_tokens(answers[i].get('read', '')) for i in pending}
    context = {}
    for i in pending:
        g = answers[i]
        context[i] = one_change(g, valid, total, votes[i])
        if 'Readers disagree' not in g['review']:
            g['review'].append('Readers disagree')
        options = sorted(((strength(votes[i], t), t) for t in set().union(*votes[i])
                          if t in valid and eligible(g, t, valid)), reverse=True)
        if context[i] and not options:
            names = ", ".join(sorted(context[i], key=int)[:6])
            g['read'] = ('Range candidates ' + names + ' | ' + g.get('read',''))[:200]
        if options:
            names = ', '.join(t for _, t in options[:3])
            g['read'] = ('Candidates ' + names + ' | ' + g.get('read',''))[:200]
    claims = set()
    choices = defaultdict(dict)
    for i in pending:
        v, g = votes[i], answers[i]
        ranked = fusion.rank(v)
        top = fusion.best(ranked)
        confident = fusion.confidence(ranked) >= .96
        for tag in set().union(*v) & (valid.keys() - occupied):
            if not eligible(g, tag, valid):
                continue
            score = strength(v, tag)
            support = sum(dist.get(tag, 0.) >= .10 for dist in v)
            # The sequence model can recover joined digits that both split
            # readers lose. Require a separate matching OCR token as evidence.
            corroborated = (int(g['tag']) > total and confident and tag == top
                            and fusion.best(v[1]) == tag and v[1][tag] >= .80
                            and tag in tokens[i])
            if (support < 2 and not corroborated) or score < .20:
                continue
            if g['tag'] in valid and score + .15 < strength(v, g['tag']):
                continue
            claims.add(tag)
            # A calibrated winner can strengthen a supported reading. Preserve
            # the alternatives when the highest prediction is outside range.
            if confident and tag == top and sum(fusion.best(d)==tag for d in v) >= 2:
                score += .10 * (1 - score)
            choices[i][tag] = score
    for i, tag in joint.stable_claims(choices):
        g = answers[i]
        if tag != g['tag']:
            assign(g, tag, valid[tag])
        elif strength(votes[i], tag) >= .68:
            g['review'].remove('Readers disagree')
        occupied.add(tag)
        pending.remove(i)

    # One changed digit may leave exactly one slot after the other candidates
    # have been independently confirmed. This is a proposal, never a verified mark.
    inferred = defaultdict(list)
    for i in pending:
        options = context[i]
        free = options - occupied
        if len(options) < 2 or len(free) != 1:
            continue
        tag = next(iter(free))
        if tag in claims:
            continue
        if not all(len(groups[t]) == 1 and strength(votes[groups[t][0]], t) >= .80
                   for t in options - free):
            continue
        inferred[tag].append(i)
    for tag, ids in inferred.items():
        if len(ids) == 1:
            assign(answers[ids[0]], tag, valid[tag], inferred=True)


def assign(g, tag, key, inferred=False):
    old = g['tag']
    g['tag'] = tag
    g['label'] = tag if key.startswith('MAIN/') else key
    g['review'] = [r for r in g['review'] if r not in ('Readers disagree','Unknown answer number')]
    reason = 'Verify range-based suggestion' if inferred else 'Verify number change'
    g['review'].append(f'{reason} from {old} to {tag}')
    g['read'] = (f'Number check {old} -> {tag} | ' + g.get('read',''))[:200]



def tally(ballots):
    """One top choice per reader. Confidence breaks ties between equal counts."""
    groups = defaultdict(list)
    for dist in ballots:
        if not dist:
            continue
        tag = fusion.best(dist)
        if sum(p == dist[tag] for p in dist.values()) == 1:
            groups[tag].append(dist[tag])
    return sorted(((len(ps), sum(ps) / len(ps), tag) for tag, ps in groups.items()),
                  reverse=True)


def compare_readers(answers, rows, info):
    """Compare independent OCR and shape votes before reserving unique labels."""
    total = info['total'] if info and info.get('active') else None
    keys = defaultdict(list)
    for row in rows:
        section, tag = row['key'].split('/', 1)
        if tag.isdecimal() and (not total or 1 <= int(tag) <= total):
            keys[tag].append(row['key'])
    taken = {g.get('tag') for g in answers}
    proposals = defaultdict(list)
    for g in answers:
        ballots = g.pop('_ballots', None)
        raw = g.get('tag','')
        if not ballots or not raw.isdecimal() or 'Verify continuation from preceding page' in g['review']:
            continue
        ranked = tally(ballots)
        if not ranked:
            continue
        count, confidence, tag = ranked[0]
        if count >= 2 and len(ranked) > 1 and ranked[1][0] == count:
            g['review'].append('Verify split number vote')
            continue
        if tag == raw or len(keys[tag]) != 1:
            continue
        section = g['label'].rpartition('/')[0]
        if section and keys[tag][0].split('/')[0] not in (section, 'MAIN'):
            continue
        if len(keys[raw]) > 1 or (not section and keys[raw] and
                keys[raw][0].split('/')[0] != keys[tag][0].split('/')[0]):
            continue
        if count < 3:
            continue
        # All three digit models share a crop. If it clips the last digit,
        # agreement alone cannot establish that the full label was shorter.
        if len(tag) < len(raw):
            g['review'].append(f'Verify shorter number {tag}')
            continue
        if confidence < .70 or tag in taken or (
                len(raw) != len(tag) and any(c in g.get('read','') for c in '()=+/%')):
            g['review'].append(f'Verify competing number {tag}')
            continue
        proposals[tag].append((count, confidence, g))
    for tag, candidates in proposals.items():
        candidates.sort(key=lambda item: item[:2], reverse=True)
        count, confidence, winner = candidates[0]
        if len(candidates) > 1 and count == candidates[1][0] and confidence - candidates[1][1] < .12:
            winner = None
        for _, _, g in candidates:
            if g is winner:
                assign(g, tag, keys[tag][0])
            else:
                g['review'].append(f'Verify competing number {tag}')
