"""Bounded, as-of context around flagged network members for the overview map."""

from sqlalchemy import select
from .db import tx


def neighborhood(con, case, cursor):
    nodes = [dict(n, core=True) for n in case["nodes"]]
    known = {n["id"] for n in nodes}
    edges = {(t["src"], t["dst"], True) for t in case["transactions"]}
    for node in case["nodes"][:8]:
        outgoing = con.execute(
            select(tx.c.dst, tx.c.score)
            .where(tx.c.src == node["id"], tx.c.id <= cursor, tx.c.flag == 0)
            .order_by(tx.c.id.desc())
            .limit(8)
        )
        added = 0
        for target, score in outgoing:
            if target in known:
                continue
            known.add(target)
            nodes.append(dict(id=target, core=False, score=score, parent=node["id"]))
            edges.add((node["id"], target, False))
            added += 1
            if added == 2:
                break
    return dict(id=case["id"], nodes=nodes, edges=sorted(edges))
