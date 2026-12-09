"""Relational source of truth for the synthetic ledger and review workflow."""

import os
import tempfile
from pathlib import Path
from sqlalchemy import (
    create_engine,
    MetaData,
    Table,
    Column,
    Integer,
    Float,
    String,
    Text,
    event,
)
from sqlalchemy.pool import NullPool

_BASE_DIR = Path(__file__).resolve().parent
if os.getenv("SENTINEL_DATA"):
    DATA = Path(os.environ["SENTINEL_DATA"])
elif os.getenv("VERCEL"):
    DATA = Path(tempfile.gettempdir()) / "au-sentinel"
else:
    DATA = _BASE_DIR.parent / "data"
DATA.mkdir(parents=True, exist_ok=True)
url = os.getenv("DATABASE_URL", "sqlite:///" + (DATA / "sentinel.db").as_posix())
engine = create_engine(url, poolclass=NullPool)
if url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def configure(db, _):
        db.execute("PRAGMA busy_timeout=30000")
        db.execute("PRAGMA foreign_keys=ON")


meta = MetaData()


def col(name, typ, **kw):
    return Column(name, typ, nullable=False, **kw)


def pk():
    return col("id", Integer, primary_key=True, autoincrement=False)


accounts = Table(
    "accounts",
    meta,
    pk(),
    col("city", String(40)),
    col("segment", String(30)),
    col("alias", String(40)),
)
tx = Table(
    "transactions",
    meta,
    pk(),
    col("src", Integer, index=True),
    col("dst", Integer, index=True),
    col("ts", Integer),
    col("paise", Integer),
    col("rail", String(16)),
    col("truth", Integer),
    col("ring", Integer),
    col("signal", String(40)),
    col("score", Float),
    col("flag", Integer, index=True),
)
state = Table(
    "replay",
    meta,
    pk(),
    col("cursor", Integer),
    col("running", Integer),
    col("speed", Integer),
    col("epoch", Integer),
    col("latency", Float),
)
cases = Table(
    "investigations",
    meta,
    Column("id", Integer, primary_key=True),
    col("epoch", Integer, index=True),
    col("status", String(24)),
    col("opened", Float),
    col("closed", Float),
    col("requester", String(40)),
    col("proposal", String(24)),
    col("merged", Integer),
)
evidence = Table(
    "case_evidence",
    meta,
    col("epoch", Integer, primary_key=True),
    col("txid", Integer, primary_key=True),
    col("case_id", Integer, index=True),
)
members = Table(
    "case_members",
    meta,
    col("epoch", Integer, primary_key=True),
    col("account", Integer, primary_key=True),
    col("case_id", Integer, index=True),
)
audit = Table(
    "audit_log",
    meta,
    Column("id", Integer, primary_key=True),
    col("at", Float),
    col("actor", String(40)),
    col("action", String(40)),
    col("case_id", Integer),
    col("detail", Text),
    col("previous", String(64)),
    col("digest", String(64)),
)
sessions = Table(
    "sessions",
    meta,
    col("digest", String(64), primary_key=True),
    col("actor", String(40)),
    col("expires", Float),
)
