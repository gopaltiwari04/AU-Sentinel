import time
from functools import lru_cache
import networkx as nx
import numpy as np
from fastapi import HTTPException
from sqlalchemy import select, func, update
from .db import accounts, tx, state, cases, evidence, members, audit, DATA
from .governance import record
from .model import FEATURES, N, WARM
from .inference import score_batch


def snapshot(con):
    return dict(con.execute(select(state)).mappings().one())


def consolidate(con, epoch, lo, hi):
    links = dict(
        con.execute(
            select(members.c.account, members.c.case_id).where(members.c.epoch == epoch)
        ).all()
    )
    for r in con.execute(
        select(tx).where(tx.c.id > lo, tx.c.id <= hi, tx.c.flag == 1).order_by(tx.c.id)
    ):
        found = sorted({links[k] for k in (r.src, r.dst) if k in links})
        if found:
            cid = found[0]
            for old in found[1:]:
                for table in (members, evidence):
                    con.execute(
                        update(table).where(table.c.case_id == old).values(case_id=cid)
                    )
                con.execute(update(cases).where(cases.c.id == old).values(merged=cid))
                links.update({k: cid for k, v in links.items() if v == old})
                record(
                    con,
                    "engine",
                    "Cases merged",
                    cid,
                    f"Absorbed CASE-{old}; previous review history retained.",
                )
            # Material new evidence invalidates any pending or completed disposition.
            con.execute(
                update(cases)
                .where(
                    cases.c.id == cid,
                    cases.c.status.in_(["Escalated", "Dismissed", "Awaiting approval"]),
                )
                .values(status="In review", proposal="", requester="", closed=0.0)
            )
        else:
            cid = con.execute(
                cases.insert().values(
                    epoch=epoch,
                    status="Open",
                    opened=time.time(),
                    closed=0.0,
                    requester="",
                    proposal="",
                    merged=0,
                )
            ).inserted_primary_key[0]
        for acct in (r.src, r.dst):
            if acct not in links:
                con.execute(
                    members.insert().values(epoch=epoch, account=acct, case_id=cid)
                )
                links[acct] = cid
        con.execute(evidence.insert().values(epoch=epoch, txid=r.id, case_id=cid))


def initialize(con):
    if con.scalar(select(state.c.id)) is None:
        con.execute(
            state.insert().values(
                id=1, cursor=WARM, running=0, speed=1, epoch=1, latency=0
            )
        )
        consolidate(con, 1, 78750, WARM)
        record(
            con,
            "engine",
            "Ledger initialized",
            0,
            "Seed 2026 · chronological holdout replay",
        )


def advance(con):
    s = snapshot(con)
    if not s["running"]:
        return
    t = time.perf_counter()
    end = min(N, s["cursor"] + 25 * s["speed"])
    score_batch(con, s["cursor"], end)
    consolidate(con, s["epoch"], s["cursor"], end)
    ms = (time.perf_counter() - t) * 1000
    con.execute(update(state).values(cursor=end, running=int(end < N), latency=ms))
    return s["epoch"], end


def tx_record(r):
    return {
        k: r[k]
        for k in ("id", "src", "dst", "ts", "paise", "rail", "signal", "score", "flag")
    }


def queue(con, s):
    stmt = (
        select(
            cases.c.id,
            cases.c.status,
            cases.c.proposal,
            func.sum(tx.c.paise).label("exposure"),
            func.max(tx.c.score).label("risk"),
            func.max(tx.c.ts).label("latest"),
            func.count().label("alerts"),
            func.min(tx.c.src).label("anchor"),
        )
        .select_from(
            cases.join(evidence, evidence.c.case_id == cases.c.id).join(
                tx, tx.c.id == evidence.c.txid
            )
        )
        .where(cases.c.epoch == s["epoch"], cases.c.merged == 0)
        .group_by(cases.c.id, cases.c.status, cases.c.proposal)
    )
    rows = [dict(r) for r in con.execute(stmt).mappings()]
    now = con.scalar(select(tx.c.ts).where(tx.c.id == s["cursor"]))
    for r in rows:
        r["priority"] = round(
            100
            * (
                0.50 * r["risk"]
                + 0.30 * min(r["exposure"] / 15000000, 1)
                + 0.20 * max(0, 1 - (now - r["latest"]) / 86400)
            )
        )
        r["severity"] = (
            "Critical"
            if r["priority"] >= 85
            else "High"
            if r["priority"] >= 65
            else "Moderate"
        )
        r["title"] = f"Linked transfers · A{r['anchor']:05d}"
    return sorted(rows, key=lambda r: (-r["priority"], -r["latest"]))


@lru_cache
def shap_values():
    return np.load(DATA / "shap.npy", mmap_mode="r")


def explanation(tid):
    vals = shap_values()[tid - 1]
    return dict(
        bias=float(vals[-1]),
        margin=float(vals.sum()),
        factors=sorted(
            [dict(name=n, value=float(v)) for n, v in zip(FEATURES, vals)],
            key=lambda item: -abs(item["value"]),
        ),
    )


def detail(con, cid, s):
    case = next((r for r in queue(con, s) if r["id"] == cid), None)
    if not case:
        raise HTTPException(404, "Case outside current replay")
    rows = [
        tx_record(r)
        for r in con.execute(
            select(tx)
            .join(evidence, evidence.c.txid == tx.c.id)
            .where(evidence.c.case_id == cid)
            .order_by(tx.c.id.desc())
        ).mappings()
    ]
    g = nx.DiGraph()
    for r in rows:
        g.add_edge(r["src"], r["dst"])
    groups = nx.community.louvain_communities(g.to_undirected(), seed=2026)
    group = {n: i + 1 for i, community in enumerate(groups) for n in community}
    nodes = [
        dict(
            id=r.id,
            alias=r.alias,
            city=r.city,
            segment=r.segment,
            community=group[r.id],
            score=max(x["score"] for x in rows if r.id in (x["src"], x["dst"])),
        )
        for r in con.execute(select(accounts).where(accounts.c.id.in_(g.nodes)))
    ]
    top = max(rows, key=lambda r: r["score"])
    return dict(
        **case,
        nodes=nodes,
        transactions=rows,
        shap=explanation(top["id"]),
        explained_id=top["id"],
        history=[
            dict(r)
            for r in con.execute(
                select(audit).where(audit.c.case_id == cid).order_by(audit.c.id.desc())
            ).mappings()
        ],
    )
