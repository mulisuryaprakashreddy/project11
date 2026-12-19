"""Stage 3 of the hybrid question splitter: the local Qwen model is asked about the doubtful lines only.

sequence.solve leaves a few lines where its second-best choice is close to its best ("does this line go on
with answer 8, or does it start question 9?"). For each of them the model sees the lines around it (where each
starts, the step down to it, what was read at its start and of the whole line), the questions in play, and two
or three choices; it answers with one letter. The code keeps the answer only if the sheet still adds up: the
chosen start is pinned and the whole sheet is solved again, so the model never moves any other line.

Also here, for comparison only: full_mapping, in which the model maps every line of the sheet by itself.

The model is the app's marking model (llama.cpp server, Qwen3.5-4B). `Server()` starts it on a port of its own
and stops it again; JUDGE_SERVER and JUDGE_MODEL come from the app's .env.
"""
import json
import os
import subprocess
import time
import urllib.request

import sequence

PORT = int(os.environ.get('ARBITER_PORT', '3042'))
URL = f'http://127.0.0.1:{PORT}'
SYSTEM = ('You help to split a student\'s handwritten exam answer sheet by question. The lines were found by a '
          'computer and read by OCR: readings can be wrong or garbled, and a handwritten number can be misread '
          '(4 as 9, 1 as 7, 24 as 25). Students write the question number at the left margin at the start of an '
          'answer; later lines of the same answer usually start further right or carry no number. A number well '
          'inside the page is usually part of a formula or a point of a list. Answer only with the JSON asked for.')


class Server:
    """The llama.cpp server with the marking model, for the time of a `with` block."""

    def __enter__(self):
        self.child = None
        if not self.alive():
            self.child = subprocess.Popen(
                [os.environ['JUDGE_SERVER'], '-m', os.environ['JUDGE_MODEL'], '--host', '127.0.0.1', '--port', str(PORT),
                 '-t', os.environ.get('JUDGE_THREADS', '6'), '-c', '8192', '--jinja',
                 '--chat-template-kwargs', '{"enable_thinking":false}', '--no-webui'],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            for _ in range(120):
                if self.alive():
                    break
                time.sleep(1)
            else:
                raise RuntimeError('The model server did not start.')
        return self

    def __exit__(self, *_):
        if self.child:
            self.child.terminate()

    @staticmethod
    def alive():
        try:
            with urllib.request.urlopen(URL + '/health', timeout=2) as res:
                return res.status == 200
        except Exception:
            return False


def chat(user, schema, max_tokens):
    body = {'temperature': 0, 'max_tokens': max_tokens,
            'response_format': {'type': 'json_schema', 'json_schema': {'name': 'answer', 'schema': schema}},
            'messages': [{'role': 'system', 'content': SYSTEM}, {'role': 'user', 'content': user}]}
    request = urllib.request.Request(URL + '/v1/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=900) as res:
        return json.loads(json.loads(res.read())['choices'][0]['message']['content'])


def _line(line, belongs=None, mark=''):
    indent = round(100 * max(line['x'], 0))
    step = 'top of page' if line.get('gap') is None else f"{line['gap']:.1f}"
    text = (line.get('text') or '').replace('\n', ' ')[:60]
    tail = f' | now under: {belongs}' if belongs is not None else ''
    return f"{mark}line {line['id']} | page {line['page'] + 1} | indent {indent}% | step {step} | starts with: \"{line.get('anchor') or ''}\" | reads: \"{text}\"{tail}"


def _questions(paper, texts, ids):
    return '\n'.join(f"Q{q['id']}" + (f": {texts[q['id']][:90]}" if texts and texts.get(q['id']) else '') for q in paper if q['id'] in ids)


def ask(lines, paper, result, i, texts=None):
    """The model's choice for line i among the solver's best choices: ('start', question id) or ('keep',), or None."""
    options = []
    for kind, qid, _ in result[i]['options']:
        if kind == 'keep' and not any(o[0] == 'keep' for o in options):
            options.append(('keep', qid))
        elif kind == 'start' and len([o for o in options if o[0] == 'start']) < 2:
            options.append(('start', qid))
    if len(options) < 2:
        return None
    letters = 'ABC'[:len(options)]
    window = range(max(0, i - 4), min(len(lines), i + 4))
    ids = {o[1] for o in options if o[1]} | {result[j]['q'] for j in window if result[j]['q']}
    order = [q['id'] for q in paper]
    near = {q for q in order if any(abs(order.index(q) - order.index(k)) <= 1 for k in ids)}
    shown = '\n'.join(_line(lines[j], 'Q' + result[j]['q'] if result[j]['q'] else 'no question', '>> ' if j == i else '   ') for j in window)
    choices = '\n'.join(
        f"{letter}. line {lines[i]['id']} " + (f"goes on with the answer to Q{qid}" if kind == 'keep' and qid else
                                             'belongs to no question yet' if kind == 'keep' else f"is the first line of the answer to Q{qid}")
        for letter, (kind, qid) in zip(letters, options))
    user = (f"Questions of the paper near this place:\n{_questions(paper, texts, near)}\n\n"
            f"Lines of the sheet (indent: how far right of the margin the line starts; step: distance from the line above, 1.0 = usual):\n{shown}\n\n"
            f"The line marked >> is in doubt. Which is right?\n{choices}")
    schema = {'type': 'object', 'properties': {'choice': {'type': 'string', 'enum': list(letters)}}, 'required': ['choice'], 'additionalProperties': False}
    try:
        answer = chat(user, schema, 12)
        kind, qid = options[letters.index(answer['choice'])]
    except Exception:
        return None
    return ('start', qid) if kind == 'start' else ('keep',)


def arbitrate(lines, paper, result=None, texts=None, most=12):
    """sequence.solve, then the doubtful lines put to the model, then solved again with its answers pinned.
    Returns (result, {'asked', 'changed'})."""
    result = result or sequence.solve(lines, paper)
    index = {q['id']: k for k, q in enumerate(paper)}
    doubt = sorted(sequence.doubtful(result), key=lambda i: result[i]['doubt'])[:most]
    force = {}
    for i in sorted(doubt):
        answer = ask(lines, paper, result, i, texts)
        if answer:
            force[i] = ('start', index[answer[1]]) if answer[0] == 'start' else ('keep',)
    if not force:
        return result, {'asked': len(doubt), 'changed': 0}
    again = sequence.solve(lines, paper, force=force)
    if again is None:                       # the answers contradict each other: the surest ones are kept, one fewer each time
        for i in sorted(force, key=lambda i: -result[i]['doubt']):
            force.pop(i)
            again = sequence.solve(lines, paper, force=force) if force else result
            if again is not None:
                break
    if any(r['q'] is None for r, before in zip(again, result) if before['q'] is not None):
        return result, {'asked': len(doubt), 'changed': 0}        # the answers do not add up: the solver's own result stands
    return again, {'asked': len(doubt), 'changed': sum(a['q'] != b['q'] for a, b in zip(again, result))}


def full_mapping(lines, paper, texts=None):
    """For comparison: the model maps the whole sheet by itself. It names the first line of every answer; each
    line then belongs to the answer that started last. Returns one {'q', 'starts'} per line."""
    ids = [q['id'] for q in paper]
    shown = '\n'.join(_line(line) for line in lines)
    user = (f"Questions of the paper, in order:\n{_questions(paper, texts, set(ids))}\n\n"
            f"All lines of the sheet, in the order they were written (indent: how far right of the margin the line starts; "
            f"step: distance from the line above, 1.0 = usual):\n{shown}\n\n"
            "For every answer on the sheet give the line it starts on and its question. A question the student did not "
            "answer is left out. Answers may be out of order, may go on over a page, and may be taken up again later "
            "(\"contd\"): then give that line as another start of the same question.")
    schema = {'type': 'object', 'additionalProperties': False, 'required': ['starts'], 'properties': {'starts': {
        'type': 'array', 'maxItems': len(lines), 'items': {'type': 'object', 'additionalProperties': False, 'required': ['line', 'q'],
                                                         'properties': {'line': {'type': 'integer'}, 'q': {'type': 'string', 'enum': ids}}}}}}
    try:
        answer = chat(user, schema, 40 + 16 * min(len(lines), 2 * len(ids)))
    except Exception:
        answer = {'starts': []}
    by_id = {line['id']: k for k, line in enumerate(lines)}
    start = {by_id[s['line']]: s['q'] for s in answer.get('starts', []) if s.get('line') in by_id}
    out, current = [], None
    for k in range(len(lines)):
        if k in start:
            current = start[k]
        out.append({'q': current, 'starts': k in start})
    return out
