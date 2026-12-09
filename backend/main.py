if not __package__:
    import sys
    import types
    from pathlib import Path

    _pkg = types.ModuleType("backend")
    _pkg.__path__ = [str(Path(__file__).resolve().parent)]
    sys.modules["backend"] = _pkg
    __package__ = "backend"

import asyncio, hashlib, json, os, time
from collections import Counter
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, Depends, HTTPException, Request, Response, Query
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import select, func, update, delete
from .db import DATA, engine, tx, state, cases, evidence, members, audit, sessions
from sqlalchemy import Integer
from .model import seed, N, WARM
from .investigation import (
    initialize,
    snapshot,
    consolidate,
    advance,
    queue,
    detail,
    tx_record,
    explanation,
)
from .governance import DEMO, lock, login, record, session_actor, verify
from .copilot import ask
from .projection import replicate, publish
from .topology import neighborhood

_booted = False


def ensure_ready():
    global _booted
    if _booted:
        return
    with lock:
        if _booted:
            return
        seed()
        with engine.begin() as con:
            initialize(con)
        _booted = True


async def worker():
    while True:
        await asyncio.sleep(1)

        def tick():
            with lock, engine.begin() as con:
                advanced = advance(con)
            if advanced:
                publish(*advanced)

        await asyncio.to_thread(tick)


@asynccontextmanager
async def lifespan(app):
    ensure_ready()
    if os.getenv("VERCEL"):
        yield
        return
    graph_job = asyncio.create_task(replicate()) if os.getenv("NEO4J_URI") else None
    job = asyncio.create_task(worker())
    yield
    if graph_job:
        graph_job.cancel()
        with suppress(asyncio.CancelledError):
            await graph_job
    job.cancel()
    with suppress(asyncio.CancelledError):
        await job


app = FastAPI(title="AU Sentinel", version="1.0", lifespan=lifespan)


@app.middleware("http")
async def controls(req, call):
    if req.method == "POST" and req.headers.get("x-sentinel-client") != "console":
        from fastapi.responses import JSONResponse

        return JSONResponse({"detail": "Expected same-origin console request"}, 403)
    if not _booted and req.url.path != "/api/environment":
        await asyncio.to_thread(ensure_ready)
    res = await call(req)
    res.headers.update(
        {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "same-origin",
        }
    )
    return res


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Credentials(Strict):
    role: Literal["admin", "analyst", "reviewer"]
    password: str = Field(max_length=256)


class Control(Strict):
    action: Literal["start", "pause", "reset", "speed"]
    speed: Literal[1, 4, 16] = 1


class Decision(Strict):
    action: Literal["Annotate", "Review", "Escalate", "Dismiss", "Approve", "Reject"]
    reason: str = Field(min_length=5, max_length=1200)


class Question(Strict):
    case_id: int = Field(gt=0)
    question: str = Field(min_length=3, max_length=500)


def who(req: Request):
    with engine.connect() as con:
        actor = session_actor(con, req.cookies.get("sentinel", ""))
    if not actor:
        raise HTTPException(401, "Sign in to the investigation console")
    return actor


@app.get("/api/environment")
def environment():
    return {"demo": DEMO}


@app.post("/api/login")
def signin(data: Credentials, req: Request, res: Response):
    with lock, engine.begin() as con:
        token = login(
            con, data.role, data.password, req.client.host if req.client else "local"
        )
    res.set_cookie(
        "sentinel",
        token,
        max_age=28800,
        httponly=True,
        samesite="strict",
        secure=os.getenv("COOKIE_SECURE", "0" if DEMO else "1") == "1",
    )
    return {"role": data.role}


@app.get("/api/me")
def me(actor=Depends(who)):
    return {"role": actor}


@app.post("/api/logout")
def logout(req: Request, res: Response, actor=Depends(who)):
    with lock, engine.begin() as con:
        con.execute(
            delete(sessions).where(
                sessions.c.digest
                == hashlib.sha256(req.cookies["sentinel"].encode()).hexdigest()
            )
        )
        record(con, actor, "Session closed", 0, "Signed out")
    res.delete_cookie("sentinel")
    return {"ok": True}


@app.post("/api/replay")
def replay(data: Control, actor=Depends(who)):
    if actor == "reviewer":
        raise HTTPException(403, "Analyst or administrator required")
    with lock, engine.begin() as con:
        s = snapshot(con)
        if data.action == "reset":
            values = dict(
                epoch=s["epoch"] + 1, cursor=WARM, running=0, speed=1, latency=0
            )
            consolidate(con, values["epoch"], 78750, WARM)
        elif data.action == "speed":
            values = dict(speed=data.speed)
        else:
            if data.action == "start" and s["cursor"] == N:
                raise HTTPException(409, "Replay complete. Reset to begin again.")
            values = dict(running=int(data.action == "start"))
        con.execute(update(state).values(**values))
        record(con, actor, "Replay " + data.action, 0, json.dumps(values))
        return snapshot(con)


def live(con, cur, limit, flagged=False):
    stmt = select(tx).where(tx.c.id <= cur)
    if flagged:
        stmt = stmt.where(tx.c.flag == 1)
    return [
        tx_record(r)
        for r in con.execute(stmt.order_by(tx.c.id.desc()).limit(limit)).mappings()
    ]


@app.get("/api/dashboard")
def dashboard(actor=Depends(who)):
    if os.getenv("VERCEL"):
        with lock, engine.begin() as con:
            advance(con)
    with lock, engine.connect() as con:
        s = snapshot(con)
        q = queue(con, s)
        window = s["cursor"] - 720
        bucket = (tx.c.id - (window + 1)).self_group().op("/")(60).cast(Integer)
        trend = [
            dict(r)
            for r in con.execute(
                select(
                    bucket.label("bin"),
                    func.min(tx.c.ts).label("ts"),
                    func.sum(tx.c.paise).label("volume"),
                    func.sum(tx.c.flag).label("alerts"),
                )
                .where(tx.c.id > window, tx.c.id <= s["cursor"])
                .group_by(bucket)
                .order_by(bucket)
            ).mappings()
        ]
        examples = [detail(con, i["id"], s) for i in q[:3]]
        return dict(
            state=s,
            total=N,
            accounts=10000,
            flagged_accounts=con.scalar(
                select(func.count())
                .select_from(members)
                .where(members.c.epoch == s["epoch"])
            ),
            exposure=sum(r["exposure"] for r in q),
            networks=len(q),
            statuses=Counter(r["status"] for r in q),
            severity=Counter(r["severity"] for r in q),
            trend=trend,
            events=live(con, s["cursor"], 6),
            queue=q,
            topology=[neighborhood(con, e, s["cursor"]) for e in examples],
        )


@app.get("/api/events")
def events(
    flagged: bool = False,
    before: int = Query(default=N + 1, gt=0, le=N + 1),
    actor=Depends(who),
):
    with engine.connect() as con:
        return live(con, min(before - 1, snapshot(con)["cursor"]), 60, flagged)


@app.get("/api/cases/{cid}")
def get_case(cid: int, actor=Depends(who)):
    with lock, engine.connect() as con:
        return detail(con, cid, snapshot(con))


@app.get("/api/transactions/{tid}")
def transaction(tid: int, actor=Depends(who)):
    with engine.connect() as con:
        r = (
            con.execute(
                select(tx).where(tx.c.id == tid, tx.c.id <= snapshot(con)["cursor"])
            )
            .mappings()
            .first()
        )
        if not r:
            raise HTTPException(404, "Transaction outside replay")
        return dict(**tx_record(r), shap=explanation(tid))


@app.post("/api/cases/{cid}/decision")
def decision(cid: int, data: Decision, actor=Depends(who)):
    with lock, engine.begin() as con:
        row = con.execute(
            select(cases).where(
                cases.c.id == cid,
                cases.c.epoch == snapshot(con)["epoch"],
                cases.c.merged == 0,
            )
        ).first()
        if not row:
            raise HTTPException(404, "Unknown current case")
        action = data.action
        values = {}
        if action in ("Approve", "Reject"):
            if actor not in ("reviewer", "admin") or row.requester == actor:
                raise HTTPException(403, "Independent reviewer required")
            if row.status != "Awaiting approval":
                raise HTTPException(409, "No proposal awaiting approval")
            values = dict(
                status=row.proposal if action == "Approve" else "In review",
                proposal="",
                requester="",
                closed=time.time() if action == "Approve" else 0.0,
            )
        elif action != "Annotate":
            if actor == "reviewer":
                raise HTTPException(403, "Analyst or administrator required")
            if row.status not in ("Open", "In review"):
                raise HTTPException(409, "Case is no longer open for proposal")
            values = (
                dict(status="In review")
                if action == "Review"
                else dict(
                    status="Awaiting approval",
                    requester=actor,
                    proposal="Escalated" if action == "Escalate" else "Dismissed",
                )
            )
        if values:
            con.execute(update(cases).where(cases.c.id == cid).values(**values))
        record(con, actor, action, cid, data.reason)
    return {"recorded": True}


@app.get("/api/cases/{cid}/report")
def report(cid: int, actor=Depends(who)):
    with lock, engine.begin() as con:
        c = detail(con, cid, snapshot(con))
        record(
            con, actor, "Report exported", cid, "Structured JSON investigation dossier"
        )
    return Response(
        json.dumps(
            {
                "scope": "Synthetic investigation; indicators require human review. Exposure is potential.",
                **c,
            },
            indent=2,
        ),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="AU-Sentinel-case-{cid}.json"'
        },
    )


@app.post("/api/copilot")
def copilot(data: Question, actor=Depends(who)):
    with lock, engine.connect() as con:
        c = detail(con, data.case_id, snapshot(con))
    result = ask(data.question, c)
    with lock, engine.begin() as con:
        record(
            con,
            actor,
            "Evidence retrieval",
            data.case_id,
            f"{result['mode']} · {len(result['items'])} references",
        )
    return result


@app.get("/api/evaluation")
def evaluation(actor=Depends(who)):
    with lock, engine.connect() as con:
        s = snapshot(con)
        rows = con.execute(
            select(evidence.c.case_id, tx.c.ring)
            .join(tx, tx.c.id == evidence.c.txid)
            .where(evidence.c.epoch == s["epoch"])
        ).all()
        # Pairwise precision/recall among detected planted alerts. Benign alerts have no shared ground-truth group.
        choose = lambda n: n * (n - 1) // 2
        grouped = Counter(c for c, r in rows)
        predicted = sum(choose(n) for n in grouped.values())
        correct = sum(choose(n) for n in Counter((c, r) for c, r in rows if r).values())
        actual = sum(choose(n) for n in Counter(r for _, r in rows if r).values())
        closed = con.scalar(
            select(func.avg(cases.c.closed - cases.c.opened)).where(
                cases.c.closed > 0, cases.c.epoch == s["epoch"]
            )
        )
        tests = DATA / "checks.json"
        if not tests.exists():
            tests = Path(__file__).resolve().parents[1] / "data" / "checks.json"
        return dict(
            **json.loads((DATA / "experiment.json").read_text()),
            pair_precision=correct / predicted if predicted else None,
            pair_recall=correct / actual if actual else None,
            reduction=1 - len(grouped) / len(rows) if rows else None,
            latency=s["latency"] or None,
            workflow_seconds=closed,
            checks=json.loads(tests.read_text()) if tests.exists() else None,
        )


@app.get("/api/audit")
def logs(actor=Depends(who)):
    with lock, engine.connect() as con:
        rows = con.execute(select(audit).order_by(audit.c.id)).all()
        return dict(
            valid=verify(rows),
            total=len(rows),
            events=[dict(r._mapping) for r in rows[-150:][::-1]],
        )
