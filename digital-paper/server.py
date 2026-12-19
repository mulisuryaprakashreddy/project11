"""A page in the browser to try the converter: choose a scan, see before and after.

    python server.py            then open http://127.0.0.1:8010

Runs on this computer only; nothing is sent anywhere. Every result is also saved in out/uploads.
"""
import base64
import json
import re
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

import cv2

import digital_paper as dp

HERE = Path(__file__).resolve().parent
OUT = HERE / 'out' / 'uploads'
PORT = 8010
LARGEST = 60 * 1024 * 1024

PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Digital paper</title>
<style>
 body{font-family:system-ui,Segoe UI,sans-serif;margin:24px;background:#f4f4f2;color:#222}
 h1{font-size:20px;margin:0 0 4px} p{margin:4px 0 14px;color:#555}
 .bar{display:flex;gap:16px;align-items:center;flex-wrap:wrap;background:#fff;padding:12px 14px;border-radius:8px;border:1px solid #ddd}
 button{padding:8px 16px;border:0;border-radius:6px;background:#1f5fbf;color:#fff;font-size:14px;cursor:pointer}
 button:disabled{background:#999}
 .pair{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:18px}
 .pair figure{margin:0;background:#fff;border:1px solid #ddd;border-radius:8px;padding:8px}
 .pair img{width:100%;display:block} figcaption{font-size:13px;color:#555;margin-bottom:6px}
 #note{margin-top:12px;font-size:14px}
</style></head><body>
<h1>Scanned sheet to digital paper</h1>
<p>Choose a photo, a scan or a PDF of a handwritten sheet. The handwriting stays as written; the paper becomes clean white.</p>
<div class="bar">
 <input type="file" id="file" accept=".pdf,.png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp">
 <label><input type="checkbox" id="gentle"> Keep very faint marks (light pencil)</label>
 <label><input type="checkbox" id="level" checked> Make the lines level</label>
 <button id="go">Convert</button>
</div>
<div id="note"></div><div id="pages"></div>
<script>
const go = document.getElementById('go'), note = document.getElementById('note'), pages = document.getElementById('pages');
go.onclick = async () => {
  const f = document.getElementById('file').files[0];
  if (!f) { note.textContent = 'Choose a file first.'; return; }
  go.disabled = true; note.textContent = 'Converting ' + f.name + ' ...'; pages.innerHTML = '';
  try {
    const q = '?gentle=' + (document.getElementById('gentle').checked ? 1 : 0) + '&level=' + (document.getElementById('level').checked ? 1 : 0);
    const r = await fetch('/convert' + q, {method: 'POST', headers: {'X-Name': encodeURIComponent(f.name)}, body: f});
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'failed');
    note.textContent = data.pages.length + ' page(s) in ' + data.seconds + ' s. Saved in ' + data.folder;
    for (const p of data.pages) {
      const d = document.createElement('div'); d.className = 'pair';
      d.innerHTML = '<figure><figcaption>' + p.name + ': as uploaded</figcaption><img src="' + p.before + '"></figure>' +
                    '<figure><figcaption>digital paper' + (p.turned ? ' (turned ' + p.turned + ' degrees)' : '') +
                    (p.flattened ? ' (sheet straightened)' : '') + '</figcaption><img src="' + p.after + '"></figure>';
      pages.appendChild(d);
    }
  } catch (e) { note.textContent = 'Could not convert: ' + e.message; }
  go.disabled = false;
};
</script></body></html>"""


def data_url(image, kind):
    ok, data = cv2.imencode('.' + kind, image, [cv2.IMWRITE_JPEG_QUALITY, 85] if kind == 'jpg' else [])
    mime = 'image/jpeg' if kind == 'jpg' else 'image/png'
    return f'data:{mime};base64,' + base64.b64encode(data.tobytes()).decode('ascii')


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, body, kind):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split('?')[0] == '/':
            self._send(200, PAGE.encode('utf8'), 'text/html; charset=utf-8')
        else:
            self._send(404, b'not found', 'text/plain')

    def do_POST(self):
        import time
        if not self.path.startswith('/convert'):
            return self._send(404, b'not found', 'text/plain')
        try:
            size = int(self.headers.get('Content-Length', 0))
            if not 0 < size <= LARGEST:
                raise ValueError('the file is empty or larger than 60 MB')
            name = re.sub(r'[^\w.\- ]', '_', Path(unquote(self.headers.get('X-Name', 'upload.png'))).name) or 'upload.png'
            if Path(name).suffix.lower() not in dp.IMAGES | {'.pdf'}:
                raise ValueError('use a PDF or an image (png, jpg, bmp, tif, webp)')
            body = self.rfile.read(size)
            gentle, level = 'gentle=1' in self.path, 'level=0' not in self.path
            started = time.time()
            with tempfile.TemporaryDirectory() as folder:
                source = Path(folder) / name
                source.write_bytes(body)
                done = dp.convert_file(source, OUT, gentle=gentle, deskew=level, report=lambda *_: None)
            pages = [{'name': n, 'before': data_url(before, 'jpg'), 'after': data_url(after, 'png'),
                      'turned': info['turned'], 'flattened': info['flattened']} for n, before, after, info in done]
            reply = {'pages': pages, 'seconds': round(time.time() - started, 1), 'folder': str(OUT)}
            self._send(200, json.dumps(reply).encode('utf8'), 'application/json')
        except Exception as error:
            self._send(400, json.dumps({'error': str(error)}).encode('utf8'), 'application/json')

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else PORT
    print(f'open http://127.0.0.1:{port}   (Ctrl+C to stop)')
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
