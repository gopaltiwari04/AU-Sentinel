# AU Sentinel

**Detect the network, not just the transaction.**

An explainable financial-crime investigation prototype for the AUreka 2026 hackathon. Investigators can replay a synthetic ledger, inspect connected accounts, ask for cited evidence, and submit a reasoned decision for independent review.

![Command Centre showing synthetic account networks and transaction volume](docs/command-centre.png)

## Run the demo

The local frontend uses [port 3000](http://127.0.0.1:3000). Its FastAPI service exposes [interactive API documentation](http://127.0.0.1:8100/docs). The first visit to a demo workspace starts an analyst session. Use the sign-out icon at the bottom of the sidebar to enter as a reviewer or administrator.

| Role | Demo password | Actions |
| --- | --- | --- |
| analyst | `Sentinel-analyst-2026!` | Inspect records, replay events, annotate, review, propose escalation or dismissal |
| reviewer | `Sentinel-reviewer-2026!` | Inspect and annotate records, approve or reject a proposal |
| admin | `Sentinel-admin-2026!` | Operate replay and investigations, approve another actor’s proposal |

### Docker Compose

From the repository root, copy `.env.example` to `.env`, then run the following. The default stack includes PostgreSQL, Neo4j, Redis, a CPU Python API and the Next.js frontend. The first build downloads dependencies. The repository includes a quantized FLAN-T5 checkpoint for offline CPU generation. Allow time for the initial seed and training run.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
docker compose up --build -d
docker compose ps
```

Open the [Compose workspace](http://127.0.0.1:3001) or its [API docs](http://127.0.0.1:8101/docs). The alternate ports allow the portable demo to run alongside Compose. Named volumes retain the ledger, case state, audit key, model artifacts and graph projection. `docker compose down` stops the services and retains their data.

### Portable Windows setup

Use Python 3.12 and Node 22. Run from the repository root.

```powershell
py -3.12 -m venv .venv
.venv/Scripts/python -m pip install -r backend/requirements.txt
.venv/Scripts/python -m backend.model
.venv/Scripts/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8100
```

In a second terminal run `npm ci` and `npm run dev` in `frontend`. The portable mode uses SQLite and NetworkX. To run the API natively against the containerized databases, use the optional compose.local-db.yaml overlay. It exposes PostgreSQL on loopback port 55432, Neo4j on 17687 and Redis on 16379. Set the corresponding database URLs for the native process. The seed command is idempotent on a completed ledger. To reproduce an independent experiment, set `SENTINEL_DATA` to a new directory and start the backend with the same setting. Avoid mixing model files from different seeds with an existing ledger.

## Judge walkthrough

1. Open **Guided demo** in the Command Centre. The prepared checkpoint contains 85,000 processed transfers. Of those, 6,250 belong to the scored holdout.
2. Start replay at 1×, 4× or 16×. Each tick scores a batch of 25, 100 or 400 transfers. Filter to flagged events. Pause before investigating to hold the evidence fixed.
3. Open **Network Intelligence**, select a case and zoom or pan. Select a node for account metadata or a directed edge for its most recent supporting transfer. The Command Centre map also shows adjacent observed transfers for context.
4. Open the case. Compare the transaction timeline, estimated exposure, peak calibrated transaction risk and signed SHAP contributions. Download the evidence dossier as JSON.
5. Ask the copilot “Why was this network flagged?” or “Summarize this case”. Select a citation to inspect its source.
6. Enter a reason and propose escalation or dismissal. Sign out, enter as reviewer, open the same case and approve or reject. Check the decision and chain verification in **Governance & Audit**.
7. Inspect **Model Evaluation** for holdout results, consolidation metrics, latest batch latency, workflow duration and the saved governance-test receipt.

A replay reset creates a fresh case epoch at event 85,000. Prior decisions remain in the signed audit history. Late evidence reopens a completed or pending case for review. All financial amounts represent synthetic activity. Exposure sums flagged transfers and can count money that circulates through a network more than once.

## Architecture

```mermaid
flowchart LR
  UI[Next.js investigation workspace] --> API[FastAPI / authenticated session]
  Seed[Seeded simulator] --> Ledger[(PostgreSQL or SQLite)]
  Ledger --> Feat[Chronological graph features]
  Feat --> Fit[XGBoost training and calibration]
  Fit --> Models[Two models and TreeSHAP artifacts]
  Models --> Replay[Replay inference worker]
  Replay --> Cases[Connected alert consolidation]
  Cases --> Ledger
  Replay --> Redis[Redis event notifications]
  Ledger --> Mirror[Checkpointed graph projection]
  Mirror --> Neo[(Neo4j)]
  API --> Ledger
  API --> NX[NetworkX communities]
  API --> RAG[Case-scoped retrieval and generation]
  API --> Audit[HMAC-chained decision log]
```

| Component | Source | Responsibility |
| --- | --- | --- |
| Ingestion and experiments | `backend/model.py`, `backend/inference.py` | Reproducible simulation, feature engineering, training, threshold selection, online batch inference |
| Evidence store | `backend/db.py`, `docs/schema.sql` | Relational source of truth, role sessions, cases and review history |
| Graph engine | `backend/investigation.py`, `backend/topology.py`, `backend/projection.py` | Shared-account components, merges, Louvain communities, bounded network context, Neo4j mirror |
| Investigation and governance | `backend/main.py`, `backend/governance.py` | Server-side role checks, validation, independent approvals and signed audit entries |
| Copilot | `backend/copilot.py` | Scoped evidence catalogue, lexical retrieval and constrained generation |
| Frontend | `frontend/app` | Next.js, TypeScript, Tailwind, Radix/shadcn-style button, Cytoscape.js and Recharts |

PostgreSQL stores the committed replay cursor and evidence membership together. The app uses one API process and one replay writer. NetworkX serves current case analytics while Neo4j asynchronously projects directed ledger transfers for graph queries. Projection batches use an idempotent transaction and watermark. Always filter Neo4j transactions to the current relational cursor when querying across resets. Redis publishes committed cursor changes on `sentinel.replay`. Dashboard polling also works when Redis or the graph mirror is offline.

### Experiment design

Seed 2026 generates **10,000 account records and 105,000 INR transfers**, including normal payments, legitimate recurring bursts, planted transfer rings and rule-based upstream signals. Integer paise preserve ledger precision. Source and destination are synthetic identifiers. The deliberately simplified ring generator makes the holdout a demonstration of this environment’s patterns. Performance on banking data requires separate validation.

| Interval | Records | Use |
| --- | ---: | --- |
| First 60% | 63,000 | Fit two XGBoost classifiers |
| Next 15% | 15,750 | Logistic calibration and validation F1 threshold selection |
| Last 25% | 26,250 | Held-out scoring and evaluation |

The baseline uses transfer value, local hour and payment rail. The hybrid adds directed degrees, prior activity and pair counts, reciprocity, sender velocity and recent incoming activity. Each feature vector is recorded before its event changes the graph. Labels and planted ring IDs are excluded from predictors, API evidence and retrieval. Repeated entities can occur on both sides of the temporal split. The experiment measures future activity among these accounts.

Both models use identical chronological partitions. The evaluation includes precision, recall, F1, average precision as PR-AUC, false-positive rate, confusion matrices and sampled precision–recall curves. Native XGBoost TreeSHAP contributions sum with the base term to the raw model margin. The sigmoid calibration is applied separately. [XGBoost prediction documentation](https://xgboost.readthedocs.io/en/stable/python/python_api.html)

Case priority combines peak calibrated risk (50%), capped flagged exposure (30%, saturation at ₹1.5 lakh) and recency (20%, decaying over 24 hours). These weights are a prototype triage policy. Case severity uses priority cutoffs of 65 and 85. The model score is a synthetic label probability for an individual transfer.

Consolidation precision measures the fraction of co-grouped flagged transfer pairs sharing a planted ring. Recall is computed among detected alerts belonging to the same planted ring. Duplicate reduction compares resulting case count with one case per flagged transfer. Batch latency covers inference and evidence consolidation before commit. Workflow time measures case creation to the most recent human-approved disposition in the current epoch. Unobserved measurements remain empty until the relevant action occurs.

### Copilot and governance

The local copilot uses TF-IDF retrieval over case, account, transfer and SHAP records. FLAN-T5 generates a lead sentence from retrieved context. If its decoded answer differs from the authorized evidence, the decoder scores the admissible sentences and selects the most likely length-normalized answer. Other supporting facts are rendered from retrieved records. The UI identifies the generation mode. With `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY`, an OpenAI-compatible model can call the allowlisted `cite_records` tool to select and order references. Its response cannot supply factual prose, database queries or workflow commands. If a model is unavailable, the UI explicitly identifies retrieval-only output. Unsupported topics and out-of-case identifiers trigger abstention.

All authenticated users share one synthetic investigation workspace. Mutations require a same-origin request header and a server-side session. Sessions expire after eight hours. Cookies are HttpOnly and SameSite Strict. Identity data is synthetic and masked. Audit signatures use an HMAC key held outside the database. This detects mutation and interior deletion when verified from the first entry. Independent retention of chain heads would be needed to detect rollback or removal of a valid tail. The prototype has no banking execution integration.

### Data and artifacts

| Path | Contents |
| --- | --- |
| `data/synthetic-transactions.csv.gz` | Full reproducible ledger export, simulation labels, rule alerts, scores and operational flags |
| `models/flan-t5-small-int8/` | Quantized language model and tokenizer for offline constrained summaries |
| `data/baseline.ubj`, `data/hybrid.ubj` | Trained XGBoost models |
| `data/features.npy`, `data/shap.npy` | Ordered features and exact hybrid contribution vectors |
| `data/experiment.json` | Calibration parameters, thresholds, holdout metrics and PR curves |
| `data/checks.json` | Governance and attribution test results from an isolated seeded ledger |
| `data/sentinel.db` | Locally generated working database, excluded from version control |

### API and verification

FastAPI generates OpenAPI at `/openapi.json` and Swagger UI at `/docs`. Frontend requests go through the same-origin `/api` rewrite. Authenticated reads include `dashboard`, `events`, `cases/{id}`, `transactions/{id}`, `evaluation` and `audit`. Mutations include `login`, `logout`, `replay`, `copilot` and `cases/{id}/decision`. Include `X-Sentinel-Client: console` for POST requests.

```powershell
$env:WRITE_CHECK_RECEIPT="1"
.venv/Scripts/python -m pytest tests -q
cd frontend
npm run build
```

For browser verification, install Playwright in the Python environment and run `python -m playwright install chromium`. With the demo active, run `python tests/browser_smoke.py http://127.0.0.1:3000`. Set `BROWSER_CHANNEL=msedge` to use an installed Edge browser. The browser check covers navigation, citations, case search, dialogs and the mobile layout.

### Hosted deployment

Deploy the Python image using the repository root as the build context and `backend/Dockerfile`. Attach durable storage at `/app/data`, set `DATABASE_URL` to a PostgreSQL SQLAlchemy URL using the psycopg driver, and run one replica with one Uvicorn worker. The API reads the platform’s `PORT`. Set a health check on `/api/environment`. Provide `NEO4J_URI`, `NEO4J_PASSWORD` and `REDIS_URL` for managed backing services. Budget CPU, memory and startup time for model loading, seed generation and the first training run. The bundled int8 checkpoint runs without an external API key. Set the LLM endpoint variables to use a remote tool-calling provider.

On Vercel, import the repository directly with default settings — `vercel.json` deploys both the Next.js `frontend` service and the FastAPI `backend` service together under one domain (`DEMO_MODE=1` out of the box, with serverless replay advancement and retrieval-grounded copilot; set `DATABASE_URL` to a PostgreSQL database for persistent state across cold starts, and `LLM_BASE_URL`/`LLM_MODEL`/`LLM_API_KEY` for remote tool-calling generation). Alternatively, to deploy only `frontend` on Vercel against an external `backend/Dockerfile` container, set **Root Directory** to `frontend` and set **API_INTERNAL_URL** in Vercel Environment Variables to the hosted API origin. Set `DEMO_MODE=0`, `COOKIE_SECURE=1`, distinct strong role passwords and a persistent random `AUDIT_SECRET` for a restricted hosted workspace. The public demo shortcuts disappear with demo mode disabled. Separate user identities, enterprise SSO, finer case entitlements, independent audit retention, continuous model monitoring and distributed writer coordination remain production engineering work.

