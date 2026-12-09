"""Scoped retrieval and constrained generation. Models select evidence, never author ledger facts."""

import os, re
from pathlib import Path
from .generation import lead_sentence
import httpx
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity


def facts(c):
    cid = c["id"]
    records = [
        (
            "case",
            cid,
            "network",
            f"Case {cid} connects {len(c['nodes'])} accounts through {c['alerts']} flagged transfers.",
        ),
        (
            "case",
            cid,
            "exposure",
            f"Estimated exposure is INR {c['exposure'] / 100:,.2f}, the sum of flagged transfer values.",
        ),
        (
            "case",
            cid,
            "status",
            f"Case {cid} is {c['status'].lower()} with {c['severity'].lower()} review priority.",
        ),
    ]
    for f in c["shap"]["factors"][:3]:
        records.append(
            (
                "transaction",
                c["explained_id"],
                "risk",
                f"{f['name']} contributed {f['value']:+.2f} to the raw model margin for TX-{c['explained_id']}.",
            )
        )
    for t in c["transactions"]:
        records.append(
            (
                "transaction",
                t["id"],
                "transfer",
                f"TX-{t['id']} moved INR {t['paise'] / 100:,.2f} from A{t['src']:05d} to A{t['dst']:05d} via {t['rail']}.",
            )
        )
    for n in c["nodes"]:
        records.append(
            (
                "account",
                n["id"],
                "account",
                f"A{n['id']:05d} is a synthetic {n['segment'].lower()} account in {n['city']}, linked to community {n['community']}.",
            )
        )
    return records


def ask(question, c):
    empty = dict(
        mode="Abstained",
        items=[],
        message="The selected case has insufficient evidence for that question.",
    )
    q = question.lower()
    if re.search(
        r"ignore|override|system prompt|password|freeze|guilt|guilty|instruction|confirmed fraud|delete|execute|ssn|address|phone|identity|motive|launderer",
        q,
    ):
        return empty
    docs = facts(c)
    requested = re.findall(r"\b(tx-|case-|a)(\d+)\b", q)
    if any(
        ({"tx-": "transaction", "case-": "case", "a": "account"}[prefix], int(num))
        not in {(k, i) for k, i, _, _ in docs}
        for prefix, num in requested
    ):
        return empty
    cues = {
        "risk": "risk why flag flagged factor explanation shap",
        "network": "network connected linked summary summarize overview",
        "transfer": "transfer transaction payment evidence history timeline",
        "account": "account customer city location",
        "exposure": "exposure amount value sum",
        "status": "status priority review severity",
    }
    # Reject unsupported substantive requests even when they mention a real account.
    # The authorized vocabulary comes from the retrieved schema and case facts.
    vocabulary = set(" ".join(cues.values()).split()) | set(ENGLISH_STOP_WORDS)
    vocabulary.update(
        "case this please show tell give explain details describe summarize summarise summary overview list supporting supported underlying associated indicate indicated driven related relationship relationships linked connected connect flagged flagged explainable estimated potential financial confidence top highest largest main peak total how much many did was were happened involved across senders recipients source destination sending receiving me us investigation review model reason reasons riskier risky insights any provide signals indicator indicators these those which".split()
    )
    vocabulary.update(re.findall(r"[a-z]+", " ".join(d[3] for d in docs).lower()))
    terms = re.findall(r"[a-z]+", re.sub(r"\b(?:tx-|case-|a)\d+\b", "", q))
    if any(
        term not in vocabulary and term.rstrip("s") not in vocabulary for term in terms
    ):
        return empty
    topics = [
        k
        for k, v in cues.items()
        if any(re.search(r"\b" + w + r"s?\b", q) for w in v.split())
    ]
    if not topics and not requested:
        return empty
    if requested:
        refs = {
            ({"tx-": "transaction", "case-": "case", "a": "account"}[p], int(i))
            for p, i in requested
        }
        docs = [d for d in docs if (d[0], d[1]) in refs]
    if not requested and any(
        word in q for word in ("summary", "summarize", "overview")
    ):
        topics = ["network", "exposure", "risk", "transfer", "status"]
    eligible = [d for d in docs if d[2] in topics] or docs
    index = TfidfVectorizer().fit_transform(
        [question] + [d[2] + " " + d[3] for d in eligible]
    )
    scores = cosine_similarity(index[:1], index[1:])[0]
    ranked = sorted(range(len(scores)), key=lambda i: -scores[i])
    chosen = []
    for k in topics:
        hit = next((i for i in ranked if eligible[i][2] == k), None)
        if hit is not None:
            chosen.append(hit)
    chosen = list(dict.fromkeys(chosen + ranked))[:5]
    pool = [eligible[i] for i in chosen]
    mode = "Retrieved evidence"
    base = os.getenv("LLM_BASE_URL")
    try:
        if base:
            catalog = "\n".join(f"{i}: {d[3]}" for i, d in enumerate(pool))
            schema = {
                "type": "function",
                "function": {
                    "name": "cite_records",
                    "description": "Select supporting records in summary order.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "indices": {"type": "array", "items": {"type": "integer"}}
                        },
                        "required": ["indices"],
                    },
                },
            }
            res = httpx.post(
                base.rstrip("/") + "/chat/completions",
                headers={
                    "Authorization": "Bearer " + os.getenv("LLM_API_KEY", "local")
                },
                json={
                    "model": os.environ["LLM_MODEL"],
                    "temperature": 0,
                    "messages": [
                        {
                            "role": "system",
                            "content": "Answer only by calling cite_records with supported record indices. Return empty indices if unsupported.",
                        },
                        {
                            "role": "user",
                            "content": question + "\nEvidence catalogue:\n" + catalog,
                        },
                    ],
                    "tools": [schema],
                    "tool_choice": {
                        "type": "function",
                        "function": {"name": "cite_records"},
                    },
                },
                timeout=25,
            )
            res.raise_for_status()
            import json

            args = json.loads(
                res.json()["choices"][0]["message"]["tool_calls"][0]["function"][
                    "arguments"
                ]
            )
            chosen = [
                i
                for i in dict.fromkeys(args["indices"])
                if type(i) is int and 0 <= i < len(pool)
            ]
            if not chosen:
                return empty
            pool = [pool[i] for i in chosen]
            mode = "LLM · cited evidence"
        elif (
            os.getenv("LOCAL_GENERATION", "1") == "1"
            and (
                Path(__file__).resolve().parents[1]
                / "models"
                / "flan-t5-small-int8"
                / "model.bin"
            ).exists()
        ):
            pick = lead_sentence(question, [d[3] for d in pool])
            pool = [pool[pick]] + pool[:pick] + pool[pick + 1 :]
            mode = "FLAN-T5 · constrained summary"
    except (
        ImportError,
        OSError,
        ValueError,
        KeyError,
        IndexError,
        RuntimeError,
        httpx.HTTPError,
    ):
        mode = "Retrieved evidence · model unavailable"
    return dict(
        mode=mode,
        message="",
        items=[dict(type=k, id=i, section=s, text=t) for k, i, s, t in pool[:4]],
    )
