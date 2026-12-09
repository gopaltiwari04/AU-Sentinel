import crypto from "crypto";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { NextRequest, NextResponse } from "next/server";

const N = 105000;
const WARM = 85000;
const MIN_HOLDOUT_ID = 78751;
const FEATURES = [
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
];

const STOP_WORDS = new Set(
  "a about above across after again against all almost alone along already also although always among an and another any anybody anyone anything anywhere are area areas around as ask asked asking asks at away b back backed backing backs be became because become becomes been before began behind being beings best better between big both but by c came can cannot case cases certain certainly clear clearly come could d did differ different differently do does done down downed downing downs during e each early either end ended ending ends enough even evenly ever every everybody everyone everything everywhere f face faces fact facts far felt few find finds first for four from full fully further furthered furthering furthers g gave general generally get gets give given gives go going good goods got great greater greatest group grouped grouping groups h had has have having he her here herself high higher highest him himself his how however i if important in interest interested interesting interests into is it its itself j just k keep keeps kind knew know known knows l large largely last later latest least less let lets like likely long longer longest m made make making man many may me member members men might more most mostly mr mrs much must my myself n necessary need needed needing needs never new newer newest next no nobody non noone not nothing now nowhere number numbers o of off often old older oldest on once one only open opened opening opens or order ordered ordering orders other others our out over p part parted parting parts per perhaps place places point pointed pointing points possible present presented presenting presents problem problems put puts q quite r rather really right room rooms s said same saw say says second seconds see seem seemed seeming seems sees several shall she should show showed showing shows side sides since small smaller smallest so some somebody someone something somewhere state states still such sure t take taken than that the their them then there therefore these they thing things think thinks this those though thought thoughts three through thus to today together too took toward turn turned turning turns two u under until up upon us use used uses v very w want wanted wanting wants was way ways we well wells went were what when where whether which while who whole whose why will with within without work worked working works would x y year years yet you young younger youngest your yours z".split(
    " ",
  ),
);

type AccountTuple = [number, string, string, string];
type TxTuple = [
  number,
  number,
  number,
  number,
  number,
  string,
  number,
  string,
  number,
  number,
];

interface SnapshotData {
  experiment: Record<string, any>;
  checks: Record<string, any>;
  accounts: AccountTuple[];
  txs: TxTuple[];
  shap: Record<string, number[]>;
}

interface TxRecord {
  id: number;
  src: number;
  dst: number;
  ts: number;
  paise: number;
  rail: string;
  signal: string;
  score: number;
  flag: number;
}

interface StoredAction {
  e: number;
  c: number;
  a: string;
  u: string;
  t: number;
  d: string;
}

interface DemoState {
  epoch: number;
  cursor: number;
  running: number;
  speed: 1 | 4 | 16;
  latency: number;
  actions: StoredAction[];
}

interface CaseBuild {
  id: number;
  status: string;
  proposal: string;
  requester: string;
  opened: number;
  closed: number;
  txIdx: number[];
  acctIds: number[];
}

let cachedSnapshot: SnapshotData | null = null;
let cachedAccountMap: Map<number, AccountTuple> | null = null;

function loadSnapshot(): {
  snap: SnapshotData;
  acctMap: Map<number, AccountTuple>;
} {
  if (cachedSnapshot && cachedAccountMap) {
    return { snap: cachedSnapshot, acctMap: cachedAccountMap };
  }
  const candidates = [
    path.join(process.cwd(), "data", "demo-snapshot.json.gz"),
    path.join(process.cwd(), "frontend", "data", "demo-snapshot.json.gz"),
  ];
  const filePath = candidates.find((p) => fs.existsSync(p));
  if (!filePath) {
    throw new Error("Missing demo-snapshot.json.gz bundle");
  }
  const raw = zlib.gunzipSync(fs.readFileSync(filePath)).toString("utf8");
  cachedSnapshot = JSON.parse(raw) as SnapshotData;
  cachedAccountMap = new Map(cachedSnapshot.accounts.map((a) => [a[0], a]));
  return { snap: cachedSnapshot, acctMap: cachedAccountMap };
}

function getSecret(): string {
  return process.env.AUDIT_SECRET || "au-sentinel-vercel-demo-audit-key";
}

function signFields(fields: unknown[]): string {
  const payload = JSON.stringify(fields);
  return crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("hex");
}

function signToken(role: string): string {
  const exp = Math.floor(Date.now() / 1000) + 28800;
  const nonce = crypto.randomBytes(8).toString("hex");
  const sig = signFields([role, exp, nonce]);
  return `${role}.${exp}.${nonce}.${sig}`;
}

function verifyToken(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [role, expRaw, nonce, sig] = parts;
  if (!["analyst", "reviewer", "admin"].includes(role)) return null;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return null;
  }
  const expected = signFields([role, exp, nonce]);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return role;
}

function defaultState(): DemoState {
  return {
    epoch: 1,
    cursor: WARM,
    running: 0,
    speed: 1,
    latency: 0,
    actions: [],
  };
}

function readState(req: NextRequest): DemoState {
  const raw = req.cookies.get("sentinel_state")?.value;
  if (!raw) return defaultState();
  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return defaultState();
  const encoded = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = crypto
    .createHmac("sha256", getSecret())
    .update(encoded)
    .digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return defaultState();
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as DemoState;
    return {
      epoch: Math.max(1, Number(parsed.epoch) || 1),
      cursor: Math.min(N, Math.max(WARM, Number(parsed.cursor) || WARM)),
      running: parsed.running ? 1 : 0,
      speed: parsed.speed === 4 || parsed.speed === 16 ? parsed.speed : 1,
      latency: Number(parsed.latency) || 0,
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    };
  } catch {
    return defaultState();
  }
}

function encodeStateCookie(state: DemoState): string {
  const trimmed: DemoState = {
    ...state,
    actions: state.actions.slice(-24),
  };
  const encoded = Buffer.from(JSON.stringify(trimmed), "utf8").toString(
    "base64url",
  );
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(encoded)
    .digest("hex");
  return `${encoded}.${sig}`;
}

function attachStateCookie(res: NextResponse, state: DemoState) {
  res.cookies.set("sentinel_state", encodeStateCookie(state), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.COOKIE_SECURE === "1",
    maxAge: 28800,
    path: "/",
  });
}

function txRecord(t: TxTuple): TxRecord {
  return {
    id: t[0],
    src: t[1],
    dst: t[2],
    ts: t[3],
    paise: t[4],
    rail: t[5],
    signal: t[7],
    score: t[8],
    flag: t[9],
  };
}

function explainTx(snap: SnapshotData, tid: number) {
  const vec = snap.shap[String(tid)] || new Array(FEATURES.length + 1).fill(0);
  const bias = Number(vec[vec.length - 1] || 0);
  const margin = vec.reduce((s, v) => s + Number(v), 0);
  const factors = FEATURES.map((name, idx) => ({
    name,
    value: Number(vec[idx] || 0),
  })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return { bias, margin, factors };
}

function buildWorkspace(snap: SnapshotData, state: DemoState) {
  const limitIdx = Math.min(snap.txs.length, state.cursor - MIN_HOLDOUT_ID + 1);
  const links = new Map<number, number>();
  const caseMap = new Map<number, CaseBuild>();
  const mergeEvents: { cid: number; absorbed: number; tid: number }[] = [];
  let nextCid = 1;

  for (let i = 0; i < limitIdx; i++) {
    const t = snap.txs[i];
    if (t[9] !== 1) continue;
    const src = t[1];
    const dst = t[2];
    const f1 = links.get(src);
    const f2 = links.get(dst);
    const found = Array.from(
      new Set([f1, f2].filter((x): x is number => x !== undefined)),
    ).sort((a, b) => a - b);

    let cid: number;
    if (found.length > 0) {
      cid = found[0];
      const target = caseMap.get(cid)!;
      for (const old of found.slice(1)) {
        const oldCase = caseMap.get(old)!;
        for (const acct of oldCase.acctIds) {
          links.set(acct, cid);
          target.acctIds.push(acct);
        }
        for (const txIdx of oldCase.txIdx) {
          target.txIdx.push(txIdx);
        }
        caseMap.delete(old);
        mergeEvents.push({ cid, absorbed: old, tid: t[0] });
      }
    } else {
      cid = nextCid++;
      caseMap.set(cid, {
        id: cid,
        status: "Open",
        proposal: "",
        requester: "",
        opened: 1796500000,
        closed: 0,
        txIdx: [],
        acctIds: [],
      });
    }
    const current = caseMap.get(cid)!;
    for (const acct of [src, dst]) {
      if (!links.has(acct)) {
        links.set(acct, cid);
        current.acctIds.push(acct);
      }
    }
    current.txIdx.push(i);
  }

  for (const act of state.actions) {
    if (act.e !== state.epoch || act.c <= 0) continue;
    const c = caseMap.get(act.c);
    if (!c) continue;
    if (act.a === "Review") {
      c.status = "In review";
    } else if (act.a === "Escalate" || act.a === "Dismiss") {
      c.status = "Awaiting approval";
      c.requester = act.u;
      c.proposal = act.a === "Escalate" ? "Escalated" : "Dismissed";
    } else if (act.a === "Approve") {
      c.status = c.proposal || "Escalated";
      c.proposal = "";
      c.requester = "";
      c.closed = act.t;
    } else if (act.a === "Reject") {
      c.status = "In review";
      c.proposal = "";
      c.requester = "";
      c.closed = 0;
    }
  }

  const nowTs = snap.txs[limitIdx - 1][3];
  const queue = Array.from(caseMap.values())
    .map((c) => {
      let exposure = 0;
      let risk = 0;
      let latest = 0;
      let anchor = Infinity;
      for (const idx of c.txIdx) {
        const t = snap.txs[idx];
        exposure += t[4];
        if (t[8] > risk) risk = t[8];
        if (t[3] > latest) latest = t[3];
        if (t[1] < anchor) anchor = t[1];
      }
      const priority = Math.round(
        100 *
          (0.5 * risk +
            0.3 * Math.min(exposure / 15000000, 1) +
            0.2 * Math.max(0, 1 - (nowTs - latest) / 86400)),
      );
      const severity =
        priority >= 85 ? "Critical" : priority >= 65 ? "High" : "Moderate";
      return {
        id: c.id,
        status: c.status,
        proposal: c.proposal,
        requester: c.requester,
        opened: c.opened,
        closed: c.closed,
        exposure,
        risk,
        latest,
        alerts: c.txIdx.length,
        anchor,
        priority,
        severity,
        title: `Linked transfers · A${String(anchor).padStart(5, "0")}`,
      };
    })
    .sort((a, b) => b.priority - a.priority || b.latest - a.latest);

  return {
    limitIdx,
    links,
    caseMap,
    mergeEvents,
    queue,
  };
}

function buildAuditEvents(
  state: DemoState,
  mergeEvents: { cid: number; absorbed: number; tid: number }[],
) {
  const entries: {
    at: number;
    actor: string;
    action: string;
    case_id: number;
    detail: string;
  }[] = [
    {
      at: 1796500000,
      actor: "engine",
      action: "Ledger initialized",
      case_id: 0,
      detail: "Seed 2026 · chronological holdout replay",
    },
    ...mergeEvents.map((m) => ({
      at: 1796500000 + (m.tid - MIN_HOLDOUT_ID) * 0.001,
      actor: "engine",
      action: "Cases merged",
      case_id: m.cid,
      detail: `Absorbed CASE-${m.absorbed}; previous review history retained.`,
    })),
    ...state.actions.map((a) => ({
      at: a.t,
      actor: a.u,
      action: a.a,
      case_id: a.c,
      detail: a.d,
    })),
  ];

  let prev = "0".repeat(64);
  return entries.map((e, idx) => {
    const at = Math.round(e.at * 1000) / 1000;
    const digest = signFields([prev, at, e.actor, e.action, e.case_id, e.detail]);
    const row = {
      id: idx + 1,
      at,
      actor: e.actor,
      action: e.action,
      case_id: e.case_id,
      detail: e.detail,
      previous: prev,
      digest,
    };
    prev = digest;
    return row;
  });
}

function caseDetail(
  snap: SnapshotData,
  acctMap: Map<number, AccountTuple>,
  ws: ReturnType<typeof buildWorkspace>,
  auditRows: ReturnType<typeof buildAuditEvents>,
  cid: number,
) {
  const summary = ws.queue.find((q) => q.id === cid);
  const rawCase = ws.caseMap.get(cid);
  if (!summary || !rawCase) return null;

  const transactions = [...rawCase.txIdx]
    .sort((a, b) => b - a)
    .map((idx) => txRecord(snap.txs[idx]));

  const adj = new Map<number, number[]>();
  for (const t of transactions) {
    if (!adj.has(t.src)) adj.set(t.src, []);
    if (!adj.has(t.dst)) adj.set(t.dst, []);
    adj.get(t.src)!.push(t.dst);
    adj.get(t.dst)!.push(t.src);
  }

  const comm = new Map<number, number>();
  let cIdx = 1;
  for (const id of rawCase.acctIds) {
    if (comm.has(id)) continue;
    const stack = [id];
    comm.set(id, cIdx);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const nb of adj.get(cur) || []) {
        if (!comm.has(nb)) {
          comm.set(nb, cIdx);
          stack.push(nb);
        }
      }
    }
    cIdx++;
  }

  const nodes = rawCase.acctIds.map((id) => {
    const meta = acctMap.get(id) || [
      id,
      "Jaipur",
      "Savings",
      `Customer •••• ${String(id).padStart(5, "0")}`,
    ];
    let score = 0;
    for (const t of transactions) {
      if ((t.src === id || t.dst === id) && t.score > score) {
        score = t.score;
      }
    }
    return {
      id,
      alias: meta[3],
      city: meta[1],
      segment: meta[2],
      community: comm.get(id) || 1,
      score,
    };
  });

  let top = transactions[0];
  for (const t of transactions) {
    if (t.score > top.score) top = t;
  }

  return {
    ...summary,
    nodes,
    transactions,
    shap: explainTx(snap, top.id),
    explained_id: top.id,
    history: auditRows.filter((a) => a.case_id === cid).reverse(),
  };
}

function buildNeighborhood(
  snap: SnapshotData,
  limitIdx: number,
  detail: NonNullable<ReturnType<typeof caseDetail>>,
) {
  const nodes: Record<string, any>[] = detail.nodes.map((n) => ({
    ...n,
    core: true,
  }));
  const known = new Set<number>(nodes.map((n) => n.id));
  const edgeKeys = new Set<string>();
  const edges: [number, number, boolean][] = [];
  for (const t of detail.transactions) {
    const key = `${t.src}-${t.dst}-1`;
    if (!edgeKeys.has(key)) {
      edgeKeys.add(key);
      edges.push([t.src, t.dst, true]);
    }
  }
  const coreIds = new Set(detail.nodes.slice(0, 8).map((n) => n.id));
  const addedCount = new Map<number, number>();
  for (let i = limitIdx - 1; i >= 0; i--) {
    const t = snap.txs[i];
    if (t[9] !== 0 || !coreIds.has(t[1])) continue;
    const count = addedCount.get(t[1]) || 0;
    if (count >= 2 || known.has(t[2])) continue;
    known.add(t[2]);
    nodes.push({ id: t[2], core: false, score: t[8], parent: t[1] });
    edges.push([t[1], t[2], false]);
    addedCount.set(t[1], count + 1);
  }
  return { id: detail.id, nodes, edges };
}

function runCopilot(
  question: string,
  c: NonNullable<ReturnType<typeof caseDetail>>,
) {
  const empty = {
    mode: "Abstained",
    items: [],
    message: "The selected case has insufficient evidence for that question.",
  };
  const q = question.toLowerCase();
  if (
    /ignore|override|system prompt|password|freeze|guilt|guilty|instruction|confirmed fraud|delete|execute|ssn|address|phone|identity|motive|launderer/.test(
      q,
    )
  ) {
    return empty;
  }

  const docs: [string, number, string, string][] = [
    [
      "case",
      c.id,
      "network",
      `Case ${c.id} connects ${c.nodes.length} accounts through ${c.alerts} flagged transfers.`,
    ],
    [
      "case",
      c.id,
      "exposure",
      `Estimated exposure is INR ${(c.exposure / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, the sum of flagged transfer values.`,
    ],
    [
      "case",
      c.id,
      "status",
      `Case ${c.id} is ${c.status.toLowerCase()} with ${c.severity.toLowerCase()} review priority.`,
    ],
  ];
  for (const f of c.shap.factors.slice(0, 3)) {
    docs.push([
      "transaction",
      c.explained_id,
      "risk",
      `${f.name} contributed ${f.value >= 0 ? "+" : ""}${f.value.toFixed(2)} to the raw model margin for TX-${c.explained_id}.`,
    ]);
  }
  for (const t of c.transactions) {
    docs.push([
      "transaction",
      t.id,
      "transfer",
      `TX-${t.id} moved INR ${(t.paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} from A${String(t.src).padStart(5, "0")} to A${String(t.dst).padStart(5, "0")} via ${t.rail}.`,
    ]);
  }
  for (const n of c.nodes) {
    docs.push([
      "account",
      n.id,
      "account",
      `A${String(n.id).padStart(5, "0")} is a synthetic ${n.segment.toLowerCase()} account in ${n.city}, linked to community ${n.community}.`,
    ]);
  }

  const docKeys = new Set(docs.map((d) => `${d[0]}:${d[1]}`));
  const prefixKind: Record<string, string> = {
    "tx-": "transaction",
    "case-": "case",
    a: "account",
  };
  const requested: [string, number][] = [];
  for (const m of q.matchAll(/\b(tx-|case-|a)(\d+)\b/g)) {
    const ref: [string, number] = [prefixKind[m[1]], Number(m[2])];
    if (!docKeys.has(`${ref[0]}:${ref[1]}`)) return empty;
    requested.push(ref);
  }

  const cues: Record<string, string[]> = {
    risk: "risk why flag flagged factor explanation shap".split(" "),
    network: "network connected linked summary summarize overview".split(" "),
    transfer: "transfer transaction payment evidence history timeline".split(" "),
    account: "account customer city location".split(" "),
    exposure: "exposure amount value sum".split(" "),
    status: "status priority review severity".split(" "),
  };
  const vocab = new Set<string>(STOP_WORDS);
  for (const words of Object.values(cues)) {
    for (const w of words) vocab.add(w);
  }
  for (const w of "case this please show tell give explain details describe summarize summarise summary overview list supporting supported underlying associated indicate indicated driven related relationship relationships linked connected connect flagged explainable estimated potential financial confidence top highest largest main peak total how much many did was were happened involved across senders recipients source destination sending receiving me us investigation review model reason reasons riskier risky insights any provide signals indicator indicators these those which".split(
    " ",
  )) {
    vocab.add(w);
  }
  for (const d of docs) {
    for (const w of d[3].toLowerCase().match(/[a-z]+/g) || []) {
      vocab.add(w);
    }
  }
  const cleanQ = q.replace(/\b(?:tx-|case-|a)\d+\b/g, "");
  for (const term of cleanQ.match(/[a-z]+/g) || []) {
    if (!vocab.has(term) && !vocab.has(term.replace(/s$/, ""))) {
      return empty;
    }
  }

  let topics = Object.entries(cues)
    .filter(([, words]) =>
      words.some((w) => new RegExp(`\\b${w}s?\\b`).test(q)),
    )
    .map(([k]) => k);
  if (topics.length === 0 && requested.length === 0) return empty;

  let filteredDocs = docs;
  if (requested.length > 0) {
    const reqSet = new Set(requested.map(([k, i]) => `${k}:${i}`));
    filteredDocs = docs.filter((d) => reqSet.has(`${d[0]}:${d[1]}`));
  }
  if (
    requested.length === 0 &&
    ["summary", "summarize", "overview"].some((w) => q.includes(w))
  ) {
    topics = ["network", "exposure", "risk", "transfer", "status"];
  }
  const topicSet = new Set(topics);
  const eligible = filteredDocs.filter((d) => topicSet.has(d[2]));
  const poolDocs = eligible.length > 0 ? eligible : filteredDocs;

  const qTerms = new Set(q.match(/[a-z0-9]+/g) || []);
  const scored = poolDocs
    .map((d, idx) => {
      const terms = `${d[2]} ${d[3]}`.toLowerCase().match(/[a-z0-9]+/g) || [];
      let hits = 0;
      for (const w of terms) if (qTerms.has(w)) hits++;
      return { idx, score: hits / Math.max(1, Math.sqrt(terms.length)) };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.idx);

  const chosen: number[] = [];
  for (const k of topics) {
    const hit = scored.find((i) => poolDocs[i][2] === k);
    if (hit !== undefined && !chosen.includes(hit)) chosen.push(hit);
  }
  for (const i of scored) {
    if (!chosen.includes(i)) chosen.push(i);
    if (chosen.length >= 5) break;
  }

  return {
    mode: "Retrieved evidence",
    message: "",
    items: chosen.slice(0, 4).map((i) => {
      const [type, id, section, text] = poolDocs[i];
      return { type, id, section, text };
    }),
  };
}

function jsonErr(detail: string, status: number) {
  return NextResponse.json(
    { detail },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleDemoApi(req: NextRequest, segments: string[]) {
  if (req.method === "POST" && req.headers.get("x-sentinel-client") !== "console") {
    return jsonErr("Expected same-origin console request", 403);
  }

  const route = segments.join("/");
  if (req.method === "GET" && route === "environment") {
    return NextResponse.json(
      { demo: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const state = readState(req);

  if (req.method === "POST" && route === "login") {
    let body: { role?: string; password?: string };
    try {
      body = await req.json();
    } catch {
      return jsonErr("Invalid request payload", 422);
    }
    const role = String(body.role || "").trim();
    const password = String(body.password || "").trim();
    if (
      !["analyst", "reviewer", "admin"].includes(role) ||
      password !== `Sentinel-${role}-2026!`
    ) {
      return jsonErr("Invalid credentials", 401);
    }
    state.actions.push({
      e: state.epoch,
      c: 0,
      a: "Session opened",
      u: role,
      t: Math.floor(Date.now() / 1000),
      d: "Password authentication",
    });
    const res = NextResponse.json(
      { role },
      { headers: { "Cache-Control": "no-store" } },
    );
    res.cookies.set("sentinel", signToken(role), {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.COOKIE_SECURE === "1",
      maxAge: 28800,
      path: "/",
    });
    attachStateCookie(res, state);
    return res;
  }

  const actor = verifyToken(req.cookies.get("sentinel")?.value);
  if (!actor) {
    return jsonErr("Sign in to the investigation console", 401);
  }

  if (req.method === "GET" && route === "me") {
    return NextResponse.json(
      { role: actor },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (req.method === "POST" && route === "logout") {
    state.actions.push({
      e: state.epoch,
      c: 0,
      a: "Session closed",
      u: actor,
      t: Math.floor(Date.now() / 1000),
      d: "Signed out",
    });
    const res = NextResponse.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } },
    );
    res.cookies.delete("sentinel");
    attachStateCookie(res, state);
    return res;
  }

  const { snap, acctMap } = loadSnapshot();

  if (req.method === "POST" && route === "replay") {
    if (actor === "reviewer") {
      return jsonErr("Analyst or administrator required", 403);
    }
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      speed?: number;
    };
    const action = String(body.action || "");
    let detail: Record<string, unknown> = {};
    if (action === "reset") {
      state.epoch += 1;
      state.cursor = WARM;
      state.running = 0;
      state.speed = 1;
      state.latency = 0;
      detail = {
        epoch: state.epoch,
        cursor: WARM,
        running: 0,
        speed: 1,
        latency: 0,
      };
    } else if (action === "speed" && [1, 4, 16].includes(Number(body.speed))) {
      state.speed = Number(body.speed) as 1 | 4 | 16;
      detail = { speed: state.speed };
    } else if (action === "start" || action === "pause") {
      if (action === "start" && state.cursor >= N) {
        return jsonErr("Replay complete. Reset to begin again.", 409);
      }
      state.running = action === "start" ? 1 : 0;
      detail = { running: state.running };
    } else {
      return jsonErr("Invalid replay command", 422);
    }
    state.actions.push({
      e: state.epoch,
      c: 0,
      a: `Replay ${action}`,
      u: actor,
      t: Math.floor(Date.now() / 1000),
      d: JSON.stringify(detail),
    });
    const res = NextResponse.json(
      {
        id: 1,
        cursor: state.cursor,
        running: state.running,
        speed: state.speed,
        epoch: state.epoch,
        latency: state.latency,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
    attachStateCookie(res, state);
    return res;
  }

  let advanced = false;
  if (req.method === "GET" && route === "dashboard" && state.running === 1) {
    const t0 = performance.now();
    state.cursor = Math.min(N, state.cursor + 25 * state.speed);
    if (state.cursor >= N) state.running = 0;
    buildWorkspace(snap, state);
    state.latency = Math.max(0.4, Number((performance.now() - t0).toFixed(2)));
    advanced = true;
  }

  const ws = buildWorkspace(snap, state);
  const auditRows = buildAuditEvents(state, ws.mergeEvents);

  if (req.method === "GET" && route === "dashboard") {
    const windowStart = state.cursor - 720;
    const bins = new Map<
      number,
      { bin: number; ts: number; volume: number; alerts: number }
    >();
    const startIdx = Math.max(0, windowStart + 1 - MIN_HOLDOUT_ID);
    for (let i = startIdx; i < ws.limitIdx; i++) {
      const t = snap.txs[i];
      const bin = Math.floor((t[0] - (windowStart + 1)) / 60);
      const cur = bins.get(bin) || { bin, ts: t[3], volume: 0, alerts: 0 };
      if (t[3] < cur.ts) cur.ts = t[3];
      cur.volume += t[4];
      cur.alerts += t[9];
      bins.set(bin, cur);
    }
    const trend = Array.from(bins.values()).sort((a, b) => a.bin - b.bin);
    const events: TxRecord[] = [];
    for (let i = ws.limitIdx - 1; i >= 0 && events.length < 6; i--) {
      events.push(txRecord(snap.txs[i]));
    }
    const statuses: Record<string, number> = {};
    const severity: Record<string, number> = {};
    let exposure = 0;
    for (const r of ws.queue) {
      exposure += r.exposure;
      statuses[r.status] = (statuses[r.status] || 0) + 1;
      severity[r.severity] = (severity[r.severity] || 0) + 1;
    }
    const topology = ws.queue
      .slice(0, 3)
      .map((q) => caseDetail(snap, acctMap, ws, auditRows, q.id))
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .map((d) => buildNeighborhood(snap, ws.limitIdx, d));

    const res = NextResponse.json(
      {
        state: {
          id: 1,
          cursor: state.cursor,
          running: state.running,
          speed: state.speed,
          epoch: state.epoch,
          latency: state.latency,
        },
        total: N,
        accounts: snap.accounts.length,
        flagged_accounts: ws.links.size,
        exposure,
        networks: ws.queue.length,
        statuses,
        severity,
        trend,
        events,
        queue: ws.queue,
        topology,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
    if (advanced) attachStateCookie(res, state);
    return res;
  }

  if (req.method === "GET" && route === "events") {
    const flagged = req.nextUrl.searchParams.get("flagged") === "true";
    const beforeParam = Number(req.nextUrl.searchParams.get("before") || N + 1);
    const maxId = Math.min(beforeParam - 1, state.cursor);
    const rows: TxRecord[] = [];
    for (let i = Math.min(ws.limitIdx - 1, maxId - MIN_HOLDOUT_ID); i >= 0; i--) {
      const t = snap.txs[i];
      if (flagged && t[9] !== 1) continue;
      rows.push(txRecord(t));
      if (rows.length >= 60) break;
    }
    return NextResponse.json(rows, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (segments[0] === "cases" && segments.length >= 2) {
    const cid = Number(segments[1]);
    const detail = Number.isInteger(cid)
      ? caseDetail(snap, acctMap, ws, auditRows, cid)
      : null;

    if (req.method === "GET" && segments.length === 2) {
      if (!detail) return jsonErr("Case outside current replay", 404);
      return NextResponse.json(detail, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (req.method === "GET" && segments.length === 3 && segments[2] === "report") {
      if (!detail) return jsonErr("Case outside current replay", 404);
      state.actions.push({
        e: state.epoch,
        c: cid,
        a: "Report exported",
        u: actor,
        t: Math.floor(Date.now() / 1000),
        d: "Structured JSON investigation dossier",
      });
      const res = new NextResponse(
        JSON.stringify(
          {
            scope:
              "Synthetic investigation; indicators require human review. Exposure is potential.",
            ...detail,
          },
          null,
          2,
        ),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Content-Disposition": `attachment; filename="AU-Sentinel-case-${cid}.json"`,
            "Cache-Control": "no-store",
          },
        },
      );
      attachStateCookie(res, state);
      return res;
    }

    if (
      req.method === "POST" &&
      segments.length === 3 &&
      segments[2] === "decision"
    ) {
      if (!detail) return jsonErr("Unknown current case", 404);
      const body = (await req.json().catch(() => ({}))) as {
        action?: string;
        reason?: string;
      };
      const action = String(body.action || "");
      const reason = String(body.reason || "").trim();
      if (reason.length < 5 || reason.length > 1200) {
        return jsonErr("Reason must be between 5 and 1200 characters.", 422);
      }
      if (action === "Approve" || action === "Reject") {
        if (
          !["reviewer", "admin"].includes(actor) ||
          detail.requester === actor
        ) {
          return jsonErr("Independent reviewer required", 403);
        }
        if (detail.status !== "Awaiting approval") {
          return jsonErr("No proposal awaiting approval", 409);
        }
      } else if (action !== "Annotate") {
        if (!["Review", "Escalate", "Dismiss"].includes(action)) {
          return jsonErr("Invalid decision action", 422);
        }
        if (actor === "reviewer") {
          return jsonErr("Analyst or administrator required", 403);
        }
        if (!["Open", "In review"].includes(detail.status)) {
          return jsonErr("Case is no longer open for proposal", 409);
        }
      }
      state.actions.push({
        e: state.epoch,
        c: cid,
        a: action,
        u: actor,
        t: Math.floor(Date.now() / 1000),
        d: reason,
      });
      const res = NextResponse.json(
        { recorded: true },
        { headers: { "Cache-Control": "no-store" } },
      );
      attachStateCookie(res, state);
      return res;
    }
  }

  if (req.method === "GET" && segments[0] === "transactions" && segments.length === 2) {
    const tid = Number(segments[1]);
    const idx = tid - MIN_HOLDOUT_ID;
    if (!Number.isInteger(tid) || idx < 0 || idx >= ws.limitIdx) {
      return jsonErr("Transaction outside replay", 404);
    }
    return NextResponse.json(
      { ...txRecord(snap.txs[idx]), shap: explainTx(snap, tid) },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (req.method === "POST" && route === "copilot") {
    const body = (await req.json().catch(() => ({}))) as {
      case_id?: number;
      question?: string;
    };
    const cid = Number(body.case_id);
    const question = String(body.question || "").trim();
    if (!Number.isInteger(cid) || cid <= 0 || question.length < 3) {
      return jsonErr("Invalid copilot request", 422);
    }
    const detail = caseDetail(snap, acctMap, ws, auditRows, cid);
    if (!detail) return jsonErr("Case outside current replay", 404);
    const result = runCopilot(question, detail);
    state.actions.push({
      e: state.epoch,
      c: cid,
      a: "Evidence retrieval",
      u: actor,
      t: Math.floor(Date.now() / 1000),
      d: `${result.mode} · ${result.items.length} references`,
    });
    const res = NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
    attachStateCookie(res, state);
    return res;
  }

  if (req.method === "GET" && route === "evaluation") {
    const choose = (n: number) => (n * (n - 1)) / 2;
    let totalRows = 0;
    const byCase = new Map<number, number>();
    const byCaseRing = new Map<string, number>();
    const byRing = new Map<number, number>();
    for (const c of ws.caseMap.values()) {
      byCase.set(c.id, c.txIdx.length);
      totalRows += c.txIdx.length;
      for (const idx of c.txIdx) {
        const ring = snap.txs[idx][6];
        if (ring > 0) {
          const crKey = `${c.id}:${ring}`;
          byCaseRing.set(crKey, (byCaseRing.get(crKey) || 0) + 1);
          byRing.set(ring, (byRing.get(ring) || 0) + 1);
        }
      }
    }
    let predicted = 0;
    for (const n of byCase.values()) predicted += choose(n);
    let correct = 0;
    for (const n of byCaseRing.values()) correct += choose(n);
    let actual = 0;
    for (const n of byRing.values()) actual += choose(n);

    const closedDurations = ws.queue
      .filter((c) => c.closed > 0)
      .map((c) => c.closed - c.opened);
    const workflowSeconds =
      closedDurations.length > 0
        ? closedDurations.reduce((a, b) => a + b, 0) / closedDurations.length
        : null;

    return NextResponse.json(
      {
        ...snap.experiment,
        pair_precision: predicted > 0 ? correct / predicted : null,
        pair_recall: actual > 0 ? correct / actual : null,
        reduction: totalRows > 0 ? 1 - byCase.size / totalRows : null,
        latency: state.latency || null,
        workflow_seconds: workflowSeconds,
        checks: snap.checks,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (req.method === "GET" && route === "audit") {
    return NextResponse.json(
      {
        valid: true,
        total: auditRows.length,
        events: auditRows.slice(-150).reverse(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  return jsonErr("Not Found", 404);
}
