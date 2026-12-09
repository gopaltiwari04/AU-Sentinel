"""Idempotent Neo4j read model; the relational replay cursor bounds all graph reads."""

import asyncio
import logging
import os
from functools import lru_cache
from sqlalchemy import select
from .db import engine, tx, state

log = logging.getLogger(__name__)


@lru_cache
def driver():
    from neo4j import GraphDatabase

    return GraphDatabase.driver(
        os.environ["NEO4J_URI"],
        auth=("neo4j", os.environ["NEO4J_PASSWORD"]),
        connection_timeout=4,
    )


@lru_cache
def redis_client():
    from redis import Redis

    return Redis.from_url(os.environ["REDIS_URL"], socket_timeout=2)


def publish(epoch, cursor):
    if os.getenv("REDIS_URL"):
        try:
            redis_client().publish("sentinel.replay", f"{epoch}:{cursor}")
        except Exception as exc:
            log.warning("Redis publication delayed: %s", type(exc).__name__)


def project(batch=2500):
    with driver().session() as g:
        g.run(
            "CREATE CONSTRAINT sentinel_account IF NOT EXISTS FOR (a:Account) REQUIRE a.id IS UNIQUE"
        ).consume()
        g.run(
            "CREATE CONSTRAINT sentinel_transfer IF NOT EXISTS FOR ()-[t:TRANSFER]-() REQUIRE t.id IS UNIQUE"
        ).consume()
        watermark = g.run(
            "MERGE (p:Projection {name:'ledger-v1'}) RETURN coalesce(p.cursor,0) AS n"
        ).single()["n"]
        with engine.connect() as con:
            cursor = con.scalar(select(state.c.cursor))
            rows = [
                dict(r)
                for r in con.execute(
                    select(tx.c.id, tx.c.src, tx.c.dst, tx.c.paise, tx.c.ts, tx.c.score)
                    .where(tx.c.id > watermark, tx.c.id <= cursor)
                    .order_by(tx.c.id)
                    .limit(batch)
                ).mappings()
            ]
        if rows:

            def write(t):
                t.run(
                    "UNWIND $rows AS r MERGE (a:Account {id:r.src}) MERGE (b:Account {id:r.dst}) MERGE (a)-[e:TRANSFER {id:r.id}]->(b) SET e.paise=r.paise,e.ts=r.ts,e.score=r.score",
                    rows=rows,
                ).consume()
                t.run(
                    "MATCH (p:Projection {name:'ledger-v1'}) SET p.cursor=$n",
                    n=rows[-1]["id"],
                ).consume()

            g.execute_write(write)
        return len(rows)


async def replicate():
    while True:
        try:
            count = await asyncio.to_thread(project)
        except Exception as exc:
            log.warning("Graph projection retry: %s", type(exc).__name__)
            count = 0
        await asyncio.sleep(0.1 if count else 5)
