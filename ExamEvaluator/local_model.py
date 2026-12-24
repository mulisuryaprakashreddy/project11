"""Single local vision worker for Paperbench. No external providers."""
import atexit
import http.client
import json
from pathlib import Path
import secrets
import socket
import subprocess
import time

ROOT = Path(__file__).resolve().parent / "local_ai"
worker = None
token = secrets.token_urlsafe(32)
port = None


def stop():
    global worker
    if worker and worker.poll() is None:
        worker.terminate()
        try:
            worker.wait(5)
        except subprocess.TimeoutExpired:
            worker.kill()
    worker = None


atexit.register(stop)


def start():
    global worker, port
    if worker and worker.poll() is None:
        return
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    args = [str(ROOT / "cpu/llama-server.exe"), "-m", "4b-instruct-model.gguf",
            "--mmproj", "4b-instruct-projector.gguf", "--offline", "--host", "127.0.0.1",
            "--port", str(port), "--api-key", token, "-t", "6", "-tb", "6", "-np", "1",
            "-c", "4096", "-ngl", "0", "--jinja", "--no-warmup", "--cache-ram", "0"]
    worker = subprocess.Popen(args, cwd=ROOT, stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    for _ in range(240):
        if worker.poll() is not None:
            break
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
        try:
            conn.request("GET", "/health", headers={"Authorization":"Bearer "+token})
            if conn.getresponse().status == 200:
                return
        except OSError:
            pass
        finally:
            conn.close()
        time.sleep(.25)
    stop()
    raise RuntimeError("Local vision model could not start. Check the model files and free memory.")


def chat(body, timeout):
    start()
    messages = []
    for msg in body["messages"]:
        if "images" not in msg:
            messages.append(msg)
            continue
        content = [dict(type="image_url",image_url={"url":"data:image/png;base64,"+im})
                   for im in msg["images"]]
        content.append(dict(type="text", text=msg["content"]))
        messages.append(dict(role=msg["role"],content=content))
    payload = dict(messages=messages,temperature=0,seed=42,max_tokens=body["options"]["num_predict"],
                   response_format=dict(type="json_schema",json_schema=dict(name="evaluation",schema=body["format"])))
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request("POST","/v1/chat/completions",json.dumps(payload),
                     {"Authorization":"Bearer "+token, "Content-Type":"application/json"})
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError("Local vision model could not process these crops.")
        result = json.loads(response.read())["choices"][0]
        return dict(message=result["message"],done_reason=result["finish_reason"])
    finally:
        conn.close()
