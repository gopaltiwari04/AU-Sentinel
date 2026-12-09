import hashlib
import hmac
import json
import os
import secrets
import time
from collections import defaultdict, deque
from threading import RLock
from fastapi import HTTPException
from sqlalchemy import select
from .db import DATA, audit, sessions

lock = RLock()
DEMO = os.getenv("DEMO_MODE", "1") == "1"
USERS = {}
for role in ("analyst", "reviewer", "admin"):
    password = os.getenv(role.upper() + "_PASSWORD") or (
        "Sentinel-" + role + "-2026!" if DEMO else ""
    )
    if len(password) < 12:
        raise RuntimeError("Configure strong credentials for each role.")
    USERS[role] = hashlib.scrypt(
        password.encode(), salt=("sentinel-" + role).encode(), n=16384, r=8, p=1
    )
secret = os.getenv("AUDIT_SECRET")
if not secret:
    if not DEMO:
        raise RuntimeError("Set a private AUDIT_SECRET in hosted mode.")
    path = DATA / ".audit-key"
    if not path.exists():
        path.write_text(secrets.token_hex(32))
    secret = path.read_text()
attempts = defaultdict(deque)


def login(con, role, pw, ip):
    recent = attempts[ip]
    now = time.time()
    while recent and recent[0] < now - 60:
        recent.popleft()
    if len(recent) >= 12:
        raise HTTPException(429, "Too many attempts. Try again in a minute.")
    digest = hashlib.scrypt(
        pw.encode(), salt=("sentinel-" + role).encode(), n=16384, r=8, p=1
    )
    if role not in USERS or not hmac.compare_digest(USERS[role], digest):
        recent.append(now)
        raise HTTPException(401, "Invalid credentials")
    token = secrets.token_urlsafe(32)
    con.execute(sessions.delete().where(sessions.c.expires <= now))
    con.execute(
        sessions.insert().values(
            digest=hashlib.sha256(token.encode()).hexdigest(),
            actor=role,
            expires=now + 28800,
        )
    )
    record(con, role, "Session opened", 0, "Password authentication")
    return token


def signature(fields):
    payload = json.dumps(fields, ensure_ascii=True, separators=(",", ":")).encode()
    return hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()


def record(con, actor, action, cid, detail):
    prev = (
        con.scalar(select(audit.c.digest).order_by(audit.c.id.desc()).limit(1))
        or "0" * 64
    )
    at = round(time.time(), 3)
    digest = signature([prev, at, actor, action, cid, detail])
    con.execute(
        audit.insert().values(
            at=at,
            actor=actor,
            action=action,
            case_id=cid,
            detail=detail,
            previous=prev,
            digest=digest,
        )
    )


def verify(rows):
    prev = "0" * 64
    for r in rows:
        if prev != r.previous or r.digest != signature(
            [prev, r.at, r.actor, r.action, r.case_id, r.detail]
        ):
            return False
        prev = r.digest
    return True
