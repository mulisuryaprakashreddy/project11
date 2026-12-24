"""Local, single teacher sign-in. Sessions end on server restart."""
from pathlib import Path
import hashlib
import hmac
import secrets
import threading
import time

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

FILE = Path(__file__).with_name(".teacher")
COOKIE = "paperbench_teacher"
sessions = {}
attempts = []
guard = threading.Lock()


def derive(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1,
                          maxmem=64*1024*1024)


def authorized(request):
    with guard:
        return sessions.get(request.cookies.get(COOKIE), 0) > time.monotonic()


def login(data: dict, request: Request):
    with guard:
        now = time.monotonic()
        attempts[:] = [t for t in attempts if now - t < 60]
        if len(attempts) >= 8:
            raise HTTPException(429, "Too many attempts. Try again in one minute.")
        password = data.get("password")
        salt, expected = FILE.read_bytes().split(b"\n", 1)
        if (not isinstance(password, str) or len(password)>200 or
                not hmac.compare_digest(derive(password,bytes.fromhex(salt.decode())),expected)
                or data.get("username") != "teacher"):
            attempts.append(now)
            raise HTTPException(401,"Incorrect username or password.")
        attempts.clear()
        for key, until in list(sessions.items()):
            if until <= now:
                del sessions[key]
        sessions.pop(request.cookies.get(COOKIE),None)
        token = secrets.token_urlsafe(32)
        sessions[token] = now + 28800
    response = JSONResponse({"ok":True})
    response.set_cookie(COOKIE,token,httponly=True,samesite="strict",max_age=28800)
    return response


def logout(request: Request):
    with guard:
        sessions.pop(request.cookies.get(COOKIE),None)
    response = JSONResponse({"ok":True})
    response.delete_cookie(COOKIE)
    return response


if __name__ == "__main__":
    password = secrets.token_urlsafe(12)
    salt = secrets.token_bytes(16)
    with FILE.open("xb") as f:
        f.write(salt.hex().encode()+b"\n"+derive(password,salt))
    print(password)
