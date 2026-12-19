"""Extraction worker. The backend starts one process per job.

  python ai/worker.py paper --out DIR QUESTION_PAPER ANSWER_KEY
  python ai/worker.py sheet --out DIR [--reader paddleocr-vl|none] [--finder auto|layout|image] FILE...
  python ai/worker.py models

Page images are written into DIR. One JSON document is printed on stdout.
Progress goes to stderr, one line each:  PROGRESS {"percent": 40, "stage": "..."}
A failure prints {"error": "..."} on stdout and exits with status 1.
"""
import argparse
import contextlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))


def progress(percent, stage):
    print('PROGRESS ' + json.dumps({'percent': round(percent), 'stage': stage}), file=sys.stderr, flush=True)


def paper(args):
    from ingest import ingest
    out = Path(args.out)
    qp = ingest(args.files[0], out / 'qp', 'Question paper', lambda f, s: progress(3 + 45 * f, s))
    key = ingest(args.files[1], out / 'key', 'Answer key', lambda f, s: progress(50 + 45 * f, s))
    return {'qp': qp, 'key': key}


def sheet(args):
    from sheet import read_sheet
    return read_sheet(args.files, args.out, args.reader, args.finder, lambda f, s: progress(100 * f, s))


def models(args):
    from model_registry import MODELS, PURPOSE, installed
    return [{'id': name, 'installed': installed(name), 'purpose': PURPOSE[name]} for name in ['line-detector', *MODELS]]


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest='command', required=True)
    p = sub.add_parser('paper'); p.add_argument('--out', required=True); p.add_argument('files', nargs=2)
    s = sub.add_parser('sheet'); s.add_argument('--out', required=True)
    s.add_argument('--reader', default='none', choices=['paddleocr-vl', 'none'])
    s.add_argument('--finder', default='auto', choices=['auto', 'layout', 'image'])
    s.add_argument('files', nargs='+')
    sub.add_parser('models')
    args = parser.parse_args()
    try:
        # model libraries print to stdout; keep stdout for the one JSON result
        with contextlib.redirect_stdout(sys.stderr):
            result = {'paper': paper, 'sheet': sheet, 'models': models}[args.command](args)
        if isinstance(result, dict):
            import psutil
            memory = psutil.Process().memory_info()
            result['peakMemoryMb'] = round(getattr(memory, 'peak_wset', memory.rss) / 1048576)
        sys.stdout.write(json.dumps(result, ensure_ascii=False))
    except Exception as error:   # the message is shown to the teacher
        sys.stdout.write(json.dumps({'error': str(error) or type(error).__name__}))
        sys.exit(1)
