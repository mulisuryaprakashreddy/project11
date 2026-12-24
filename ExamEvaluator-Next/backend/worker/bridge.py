"""Private line-delimited JSON interface. No untrusted paths or function names."""
import base64
import contextlib
import json
import sys
import traceback
from pathlib import Path
import server as ops

def dispatch(req):
    op, i = req["op"], req["id"]
    ops.snapshots = {r["id"]:r for r in req.get("records", [])}
    folder = ops.job(i)
    if op == "prepare":
        for role in req["roles"]:
            ops.validate_pdf(folder / (role + ".pdf"))
        if req.get("parent"):
            ops.reuse(ops.job(req["parent"]), folder)
        return True
    if op == "edit":
        return ops.edits(req["data"], ops.state(folder))
    if op == "advice":
        return ops.current_results(folder, ops.state(folder))
    if op == "suggest":
        return ops.suggest(i, req["rid"], req["data"])
    if op == "stamp":
        return ops.signature(ops.state(folder), req["rid"])
    if op == "crop":
        result = ops.crop(i, req["role"], req["page"], req["rect"], req["full"], req["rid"])
    elif op == "page":
        result = ops.sheet(i, req["role"], req["page"], req["original"])
    elif op == "marks":
        result = ops.marks(i)
    elif op == "class":
        result = ops.class_marks(i)
    elif op == "zip":
        result = ops.screenshots(i)
    else:
        raise ValueError("Unknown operation")
    if isinstance(result, ops.FileResponse):
        return {"file":str(result.path)}
    return {"bytes":base64.b64encode(result.body).decode("ascii")}

for line in sys.stdin:
    try:
        with contextlib.redirect_stdout(sys.stderr):
            reply = {"value":dispatch(json.loads(line))}
    except ops.HTTPException as exc:
        reply = {"error":exc.detail,"status":exc.status_code}
    except Exception:
        traceback.print_exc(file=sys.stderr)
        reply = {"error":"Document operation failed. Check the local log.","status":500}
    finally:
        ops.snapshots = {}
    print(json.dumps(reply,allow_nan=False),flush=True)
