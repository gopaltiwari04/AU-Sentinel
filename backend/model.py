"""Seeded chronological experiment. Only past events may enter feature state."""

import csv
import gzip
import json
import math
from collections import Counter, deque
import numpy as np
import networkx as nx
from xgboost import XGBClassifier, DMatrix
from .db import DATA, accounts, engine, meta, tx

N = 105000
WARM = 85000
FEATURES = [
    "Log transfer value",
    "Overnight transfer",
    "Instant rail",
    "Sender outflow count",
    "Distinct recipients",
    "Recipient in-degree",
    "Prior reverse edge",
    "Sender 10-minute velocity",
    "Prior pair frequency",
    "Recent incoming transfer",
]
BASE = 3
START = 1796083200


def generate():
    rng = np.random.default_rng(2026)
    G = nx.DiGraph()
    G.add_nodes_from(range(1, 10001))
    counts = Counter()
    recent = [deque() for _ in range(10001)]
    last_in = np.full(10001, -1000000)
    rows, features = [], []
    for i in range(N):
        ts = START + i * 5
        # Each burst has an independent label, with salary sweeps and household
        # payments supplying benign examples of similar transaction behaviour.
        phase = i % 271
        group = (i // 271 * 37) % 120
        ring = group + 1 if phase < 16 else 0
        if phase < 24:
            base = (group * 6 + 1) if ring else 721 + group * 6
            src, dst = base + phase % 6, base + (phase + 1) % 6
        else:
            src, dst = map(int, rng.integers(1, 10001, 2))
            if src == dst:
                dst = dst % 10000 + 1
        amount = int(
            min(18000000, max(5000, rng.lognormal(13.05 if ring else 11.9, 1.04)))
        )
        rail = str(rng.choice(["UPI", "IMPS", "NEFT"], p=[0.58, 0.30, 0.12]))
        hour = ((ts + 19800) // 3600) % 24
        q = recent[src]
        while q and q[0] < ts - 600:
            q.popleft()
        features.append(
            [
                math.log1p(amount / 100),
                int(hour < 6),
                int(rail != "NEFT"),
                counts[src],
                G.out_degree(src),
                G.in_degree(dst),
                int(G.has_edge(dst, src)),
                len(q),
                G.get_edge_data(src, dst, {}).get("count", 0),
                int(ts - last_in[src] <= 120),
            ]
        )
        signal = (
            "Rapid outflow" if len(q) >= 2 else "High value" if amount > 1800000 else ""
        )
        rows.append(
            dict(
                id=i + 1,
                src=src,
                dst=dst,
                ts=ts,
                paise=amount,
                rail=rail,
                truth=int(ring > 0),
                ring=ring,
                signal=signal,
                score=0.0,
                flag=0,
            )
        )
        q.append(ts)
        last_in[dst] = ts
        counts[src] += 1
        G.add_edge(src, dst, count=features[-1][8] + 1)
    return rows, np.asarray(features, dtype=np.float32)


def fit(rows, X):
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import (
        average_precision_score,
        confusion_matrix,
        precision_recall_curve,
        precision_recall_fscore_support,
    )

    np.save(DATA / "features.npy", X)
    y = np.array([r["truth"] for r in rows])
    a, b = 63000, 78750
    results = {}
    for name, width in [("baseline", BASE), ("hybrid", len(FEATURES))]:
        model = XGBClassifier(
            max_depth=4,
            n_estimators=100,
            learning_rate=0.13,
            n_jobs=4,
            random_state=2026,
        )
        model.fit(X[:a, :width], y[:a])
        margin = model.predict(X[:, :width], output_margin=True)
        cal = LogisticRegression().fit(margin[a:b, None], y[a:b])
        prob = cal.predict_proba(margin[:, None])[:, 1]
        p, r, thresholds = precision_recall_curve(y[a:b], prob[a:b])
        f = 2 * p[:-1] * r[:-1] / np.maximum(p[:-1] + r[:-1], 1e-12)
        threshold = float(thresholds[np.argmax(f)])
        pred = prob[b:] >= threshold
        tn, fp, fn, tp = confusion_matrix(y[b:], pred).ravel().tolist()
        precision, recall, f1, _ = precision_recall_fscore_support(
            y[b:], pred, average="binary", zero_division=0
        )
        p, r, _ = precision_recall_curve(y[b:], prob[b:])
        take = np.unique(np.linspace(0, len(r) - 1, min(100, len(r))).astype(int))
        results[name] = dict(
            precision=precision,
            recall=recall,
            f1=f1,
            pr_auc=float(average_precision_score(y[b:], prob[b:])),
            fpr=fp / (fp + tn),
            matrix=[[tn, fp], [fn, tp]],
            curve=[dict(recall=float(r[j]), precision=float(p[j])) for j in take],
            threshold=threshold,
            calibration=[float(cal.coef_[0, 0]), float(cal.intercept_[0])],
        )
        model.save_model(DATA / (name + ".ubj"))
        if name == "hybrid":
            # XGBoost's native exact TreeSHAP. Contributions sum to raw margin.
            contrib = model.get_booster().predict(DMatrix(X), pred_contribs=True)
            np.save(DATA / "shap.npy", contrib)
            for i, row in enumerate(rows):
                row.update(
                    score=float(prob[i]), flag=int(i >= b and prob[i] >= threshold)
                )
    (DATA / "experiment.json").write_text(
        json.dumps(
            dict(models=results, train=a, calibration=b - a, test=N - b, seed=2026)
        )
    )


def seed():
    meta.create_all(engine)
    from sqlalchemy import select, func

    with engine.connect() as con:
        ready = con.scalar(select(func.count()).select_from(tx)) == N
        required = (
            "baseline.ubj",
            "hybrid.ubj",
            "experiment.json",
            "features.npy",
            "shap.npy",
            "synthetic-transactions.csv.gz",
        )
        has_artifacts = all((DATA / name).exists() for name in required)
        if ready and has_artifacts:
            return
    if has_artifacts:
        with gzip.open(
            DATA / "synthetic-transactions.csv.gz", "rt", encoding="utf8"
        ) as source:
            rows = [
                dict(
                    id=int(r["id"]),
                    src=int(r["src"]),
                    dst=int(r["dst"]),
                    ts=int(r["ts"]),
                    paise=int(r["paise"]),
                    rail=r["rail"],
                    truth=int(r["truth"]),
                    ring=int(r["ring"]),
                    signal=r["signal"],
                    score=float(r["score"]),
                    flag=int(r["flag"]),
                )
                for r in csv.DictReader(source)
            ]
    else:
        rows, X = generate()
        fit(rows, X)
    cities = [
        "Jaipur",
        "Mumbai",
        "Pune",
        "Indore",
        "Delhi",
        "Ahmedabad",
        "Chandigarh",
        "Bengaluru",
    ]
    if not ready:
        with engine.begin() as con:
            con.execute(
                accounts.insert(),
                [
                    dict(
                        id=i,
                        city=cities[i % 8],
                        segment=["Savings", "Current", "Business"][i % 3],
                        alias=f"Customer •••• {i:05d}",
                    )
                    for i in range(1, 10001)
                ],
            )
            for pos in range(0, N, 5000):
                con.execute(tx.insert(), rows[pos : pos + 5000])
    if not has_artifacts:
        with gzip.open(
            DATA / "synthetic-transactions.csv.gz",
            "wt",
            newline="",
            encoding="utf8",
            compresslevel=1,
        ) as out:
            writer = csv.DictWriter(out, fieldnames=rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)


if __name__ == "__main__":
    seed()
