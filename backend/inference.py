"""Calibrated XGBoost inference on chronological event features at replay time."""

import json
from functools import lru_cache
import numpy as np
from sqlalchemy import bindparam
from xgboost import XGBClassifier
from .db import DATA, tx


@lru_cache
def bundle():
    model = XGBClassifier(n_jobs=2)
    model.load_model(DATA / "hybrid.ubj")
    cfg = json.loads((DATA / "experiment.json").read_text())["models"]["hybrid"]
    return model, np.load(DATA / "features.npy", mmap_mode="r"), cfg


def score_batch(con, lo, hi):
    model, x, cfg = bundle()
    margin = model.predict(x[lo:hi], output_margin=True)
    slope, intercept = cfg["calibration"]
    probs = 1 / (1 + np.exp(-np.clip(slope * margin + intercept, -40, 40)))
    stmt = (
        tx.update()
        .where(tx.c.id == bindparam("event_id"))
        .values(score=bindparam("risk"), flag=bindparam("flagged"))
    )
    con.execute(
        stmt,
        [
            dict(event_id=lo + i + 1, risk=float(p), flagged=int(p >= cfg["threshold"]))
            for i, p in enumerate(probs)
        ],
    )
