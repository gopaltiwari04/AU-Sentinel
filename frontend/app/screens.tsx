"use client";
import { useEffect, useState, ReactNode } from "react";
import {
  Activity,
  ArrowLeftRight,
  ChartNoAxesCombined,
  ClipboardList,
  Download,
  FileCheck,
  FileSearch,
  GitFork,
  History,
  Layers,
  MessagesSquare,
  Network,
  Pause,
  Play,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { Badge, Panel } from "./panels";
import { api, acct, caseId, compact, money, Row, stamp } from "./lib";
import { Curve, Graph } from "./visuals";
function useData(path: string, rev = 0) {
  const [d, D] = useState<any>(null),
    [error, E] = useState("");
  useEffect(() => {
    let active = true;
    api(path)
      .then((v) => {
        if (active) {
          D(v);
          E("");
        }
      })
      .catch((e) => {
        if (active) E(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, rev]);
  return { d, error };
}
function Status({ error }: { error: string }) {
  return (
    <div className="notice" role="status">
      {error || "Loading evidence…"}
    </div>
  );
}
function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [close]);
  return (
    <div className="overlay" onClick={close}>
      <div
        className="sheet panel"
        role="dialog"
        aria-label={title}
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheethead">
          <h2>{title}</h2>
          <button autoFocus aria-label="Close evidence" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
function Factors({ shap }: { shap: Row }) {
  return (
    <div className="padded">
      <div className="hint">
        TreeSHAP contributions to the uncalibrated model margin
      </div>
      {shap.factors.slice(0, 6).map((r: Row) => (
        <div className="factor" key={r.name}>
          <span>{r.name}</span>
          <div>
            <i
              style={{
                width:
                  (Math.abs(r.value) /
                    Math.max(0.001, Math.abs(shap.factors[0].value))) *
                    100 +
                  "%",
                background: r.value < 0 ? "#4ccbb6" : "#f79a60",
              }}
            />
          </div>
          <code>
            {r.value >= 0 ? "+" : ""}
            {r.value.toFixed(2)}
          </code>
        </div>
      ))}
      <small>
        Base margin {shap.bias.toFixed(2)} · Final margin{" "}
        {shap.margin.toFixed(2)}
      </small>
    </div>
  );
}
function TxEvidence({ id, close }: { id: number; close: () => void }) {
  const { d, error } = useData("transactions/" + id);
  return (
    <Sheet title={"Transaction TX-" + id} close={close}>
      {d ? (
        <>
          <div className="padded">
            <b>{money(d.paise)}</b>
            <p>
              {acct(d.src)} → {acct(d.dst)} · {d.rail} · {stamp(d.ts)} IST
            </p>
            <Badge>{d.flag ? "Flagged" : "Observed"}</Badge>
            <p>
              Calibrated risk {(d.score * 100).toFixed(1)}% · Upstream signal{" "}
              {d.signal || "none"}
            </p>
          </div>
          <Factors shap={d.shap} />
        </>
      ) : (
        <Status error={error} />
      )}
    </Sheet>
  );
}
function Ledger({ rows, open }: { rows: Row[]; open: (id: number) => void }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {[
              "Transaction",
              "Time · IST",
              "Directed transfer",
              "Rail",
              "Value",
              "Risk signal",
            ].map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <button className="textbtn" onClick={() => open(r.id)}>
                  TX-{r.id}
                </button>
              </td>
              <td>{stamp(r.ts)}</td>
              <td>
                <code>
                  {acct(r.src)} → {acct(r.dst)}
                </code>
              </td>
              <td>{r.rail}</td>
              <td>{money(r.paise)}</td>
              <td>
                <Badge>{r.flag ? "Flagged" : "Observed"}</Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <div className="notice">No matching transactions.</div>}
    </div>
  );
}
export function Monitor({
  d,
  role,
  refresh,
}: {
  d: Row;
  role: string;
  refresh: () => Promise<void>;
}) {
  const [flag, F] = useState(false),
    [before, B] = useState(105001),
    [tid, T] = useState(0),
    [err, E] = useState(""),
    [busy, W] = useState(false);
  const { d: rows, error } = useData(
    "events?flagged=" + flag + "&before=" + before,
    d.state.cursor,
  );
  const control = async (action: string, speed = 1) => {
    W(true);
    try {
      await api("replay", { action, speed });
      B(105001);
      await refresh();
      E("");
    } catch (e) {
      E(String(e));
    } finally {
      W(false);
    }
  };
  return (
    <>
      <div className="panel toolbar">
        <div>
          <Badge>{d.state.running ? "Streaming" : "Paused"}</Badge>
          <b>
            {d.state.cursor.toLocaleString()} / {d.total.toLocaleString()}
          </b>
        </div>
        <div>
          <select
            aria-label="Replay speed"
            value={d.state.speed}
            disabled={busy || role === "reviewer"}
            onChange={(e) => control("speed", +e.target.value)}
          >
            {[1, 4, 16].map((n) => (
              <option key={n} value={n}>
                {n}× speed
              </option>
            ))}
          </select>
          <Button
            disabled={busy || role === "reviewer"}
            onClick={() => control("reset")}
          >
            <RotateCcw size={15} /> Reset
          </Button>
          <Button
            variant="primary"
            disabled={busy || role === "reviewer"}
            onClick={() => control(d.state.running ? "pause" : "start")}
          >
            {d.state.running ? <Pause size={15} /> : <Play size={15} />}{" "}
            {d.state.running ? "Pause" : "Start replay"}
          </Button>
        </div>
      </div>
      {err && <Status error={err} />}
      <Panel
        title="Transaction ledger"
        icon={Activity}
        action={
          <label className="check">
            <input
              type="checkbox"
              checked={flag}
              onChange={(e) => {
                F(e.target.checked);
                B(105001);
              }}
            />{" "}
            Flagged only
          </label>
        }
      >
        {rows ? <Ledger rows={rows} open={T} /> : <Status error={error} />}
        <div className="actions">
          <Button onClick={() => B(105001)} disabled={before === 105001}>
            Latest
          </Button>
          <Button
            disabled={!rows || rows.length < 60}
            onClick={() => B(rows[rows.length - 1].id)}
          >
            Older events
          </Button>
        </div>
      </Panel>
      {tid > 0 && <TxEvidence id={tid} close={() => T(0)} />}
    </>
  );
}
export function Cases({
  rows,
  open,
}: {
  rows: Row[];
  open: (id: number) => void;
}) {
  const [q, Q] = useState(""),
    [severity, S] = useState("All severities"),
    [status, T] = useState("All statuses");
  const filtered = rows.filter(
    (r) =>
      (caseId(r.id) + " " + r.title).toLowerCase().includes(q.toLowerCase()) &&
      (severity === "All severities" || r.severity === severity) &&
      (status === "All statuses" || r.status === status),
  );
  return (
    <Panel
      title="Investigation queue"
      icon={ClipboardList}
      action={<span className="chip">{filtered.length} cases</span>}
    >
      <div className="filters">
        <label className="search">
          <Search size={16} />
          <input
            placeholder="Search case or account"
            value={q}
            onChange={(e) => Q(e.target.value)}
          />
        </label>
        <select
          aria-label="Severity"
          value={severity}
          onChange={(e) => S(e.target.value)}
        >
          {["All severities", "Critical", "High", "Moderate"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label="Status"
          value={status}
          onChange={(e) => T(e.target.value)}
        >
          {[
            "All statuses",
            "Open",
            "In review",
            "Awaiting approval",
            "Escalated",
            "Dismissed",
          ].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Case",
                "Network",
                "Priority",
                "Status",
                "Alerts",
                "Potential exposure",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id}>
                <td>
                  <button className="textbtn" onClick={() => open(r.id)}>
                    {caseId(r.id)}
                  </button>
                </td>
                <td>{r.title}</td>
                <td>
                  <Badge>{r.severity}</Badge>
                </td>
                <td>{r.status}</td>
                <td>{r.alerts}</td>
                <td>{money(r.exposure)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && (
          <div className="notice">No cases match these filters.</div>
        )}
      </div>
    </Panel>
  );
}
function Picker({
  id,
  rows,
  choose,
}: {
  id: number;
  rows: Row[];
  choose: (id: number) => void;
}) {
  return (
    <select
      aria-label="Select investigation case"
      value={id}
      onChange={(e) => choose(+e.target.value)}
    >
      {rows.map((r) => (
        <option key={r.id} value={r.id}>
          {caseId(r.id)} · {r.severity}
        </option>
      ))}
    </select>
  );
}
export function CaseView({
  id,
  rows,
  choose,
  role,
  refresh,
  network,
  cursor,
  copilot,
  open,
}: {
  id: number;
  rows: Row[];
  choose: (id: number) => void;
  role: string;
  refresh: () => Promise<void>;
  network: boolean;
  cursor: number;
  copilot: () => void;
  open: (id: number) => void;
}) {
  const [rev, V] = useState(0),
    [node, A] = useState(0),
    [tid, T] = useState(0),
    [threshold, H] = useState(0),
    [reason, R] = useState(""),
    [action, K] = useState("Annotate"),
    [msg, M] = useState(""),
    [busy, B] = useState(false),
    [summary, S] = useState<Row | null>(null);
  const { d, error } = useData("cases/" + id, cursor + rev);
  if (!d) return <Status error={error} />;
  const seen = new Set<string>();
  const edges = d.transactions
    .filter((t: Row) => {
      const k = t.src + "-" + t.dst;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((t: Row) => [t.src, t.dst, t.id]);
  const selected = d.nodes.find((n: Row) => n.id === node);
  const actions = [
    "Annotate",
    ...(role !== "reviewer" && ["Open", "In review"].includes(d.status)
      ? ["Review", "Escalate", "Dismiss"]
      : []),
    ...(role !== "analyst" && d.status === "Awaiting approval"
      ? ["Approve", "Reject"]
      : []),
  ];
  async function submit() {
    B(true);
    try {
      await api("cases/" + id + "/decision", { action, reason });
      R("");
      K("Annotate");
      V((x) => x + 1);
      await refresh();
      M("Decision recorded in the audit trail.");
    } catch (e) {
      M(String(e));
    } finally {
      B(false);
    }
  }
  return (
    <>
      <div className="toolbar panel">
        <div>
          <Picker {...{ id, rows, choose }} />
          <Badge>{d.severity}</Badge>
          <Badge>{d.status}</Badge>
        </div>
        <div>
          {network ? (
            <Button onClick={() => open(id)}>Open case</Button>
          ) : (
            <a
              className="btn outline"
              href={"/api/cases/" + id + "/report"}
              download
            >
              <Download size={15} /> Download report
            </a>
          )}
        </div>
      </div>
      <div className="metrics caseMetrics">
        {[
          ["Flagged accounts", d.nodes.length],
          ["Linked alerts", d.alerts],
          ["Potential exposure", compact(d.exposure)],
          ["Peak calibrated risk", (100 * d.risk).toFixed(1) + "%"],
        ].map(([k, v]) => (
          <div className="metric" key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <Panel
        title="Account network"
        icon={Network}
        sub="Select an account or transfer. Scroll to zoom and drag to pan."
        action={
          <select
            aria-label="Filter by account risk"
            value={threshold}
            onChange={(e) => H(+e.target.value)}
          >
            <option value={0}>All risk scores</option>
            <option value={0.85}>Risk ≥ 85%</option>
            <option value={0.95}>Risk ≥ 95%</option>
          </select>
        }
      >
        <div className="map">
          <Graph
            nets={[{ id, nodes: d.nodes, edges }]}
            large
            threshold={threshold}
            select={(_, n, tx) => {
              if (n) A(n);
              if (tx) T(tx);
            }}
          />
        </div>
      </Panel>
      {!network && (
        <>
          <div className="maingrid lower">
            <Panel
              title="Risk explanation"
              icon={ChartNoAxesCombined}
              sub={"Highest-scoring transfer · TX-" + d.explained_id}
            >
              <Factors shap={d.shap} />
            </Panel>
            <Panel title="Investigation summary" icon={Sparkles}>
              <div className="padded">
                {summary ? (
                  <Evidence
                    result={summary}
                    inspect={(r) => {
                      if (r.type === "transaction") T(r.id);
                      else if (r.type === "account") A(r.id);
                      else document.getElementById("records")?.scrollIntoView();
                    }}
                  />
                ) : (
                  <p>
                    Generate a cited summary from the selected case records.
                  </p>
                )}
                <div className="actions inline">
                  <Button
                    disabled={busy}
                    onClick={async () => {
                      B(true);
                      try {
                        S(
                          await api("copilot", {
                            case_id: id,
                            question:
                              "Summarize this case and its supporting evidence",
                          }),
                        );
                      } catch (e) {
                        M(String(e));
                      } finally {
                        B(false);
                      }
                    }}
                  >
                    {busy ? "Working…" : "Generate summary"}
                  </Button>
                  <Button onClick={copilot}>Ask copilot</Button>
                </div>
              </div>
            </Panel>
          </div>
          <Panel
            title="Analyst decision"
            icon={ShieldCheck}
            sub={
              d.proposal
                ? "Pending proposal · " + d.proposal
                : "Escalation and dismissal require independent human approval."
            }
          >
            <form
              className="decision"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <select
                aria-label="Decision"
                value={action}
                onChange={(e) => K(e.target.value)}
              >
                {actions.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
              <input
                required
                minLength={5}
                maxLength={1200}
                placeholder="Record your reasoning…"
                aria-label="Decision reasoning"
                value={reason}
                onChange={(e) => R(e.target.value)}
              />
              <Button variant="primary" disabled={busy}>
                Record decision
              </Button>
            </form>
            {msg && <div className="notice">{msg}</div>}
            {d.history.map((a: Row) => (
              <div className="eventline" key={a.id}>
                <b>{a.action}</b>
                <span>{a.detail}</span>
                <small>{a.actor}</small>
              </div>
            ))}
          </Panel>
        </>
      )}
      <div id="records">
        <Panel
          title="Transaction evidence"
          icon={ArrowLeftRight}
          sub="Flagged transfers, newest first"
        >
          <Ledger rows={d.transactions} open={T} />
        </Panel>
      </div>
      {selected && (
        <Sheet title={"Account " + acct(node)} close={() => A(0)}>
          <div className="padded">
            <b>{selected.alias}</b>
            <p>
              {selected.segment} · {selected.city} · Community{" "}
              {selected.community}
            </p>
            <p>Peak linked risk {(selected.score * 100).toFixed(1)}%</p>
          </div>
          <Ledger
            rows={d.transactions.filter(
              (t: Row) => t.src === node || t.dst === node,
            )}
            open={(n) => {
              A(0);
              T(n);
            }}
          />
        </Sheet>
      )}
      {tid > 0 && <TxEvidence id={tid} close={() => T(0)} />}
    </>
  );
}
function Evidence({
  result,
  inspect,
}: {
  result: Row;
  inspect: (r: Row) => void;
}) {
  return (
    <div className="evidence">
      <small>{result.mode}</small>
      {result.message && <p>{result.message}</p>}
      {result.items.map((r: Row, i: number) => (
        <div key={i}>
          <label>{r.section}</label>
          <p>{r.text}</p>
          <button className="textbtn" onClick={() => inspect(r)}>
            {r.type === "account"
              ? acct(r.id)
              : r.type === "case"
                ? caseId(r.id)
                : "TX-" + r.id}
          </button>
        </div>
      ))}
    </div>
  );
}
export function Assistant({
  id,
  rows,
  choose,
}: {
  id: number;
  rows: Row[];
  choose: (id: number) => void;
}) {
  const [q, Q] = useState(""),
    [log, L] = useState<Row[]>([]),
    [busy, B] = useState(false),
    [ref, F] = useState<Row | null>(null);
  const { d } = useData("cases/" + id);
  async function send(question: string) {
    B(true);
    Q("");
    try {
      const result = await api("copilot", { case_id: id, question });
      L((x) => [...x, { question, result }]);
    } catch (e) {
      L((x) => [
        ...x,
        {
          question,
          result: { mode: "Request failed", message: String(e), items: [] },
        },
      ]);
    } finally {
      B(false);
    }
  }
  return (
    <Panel
      title="Evidence workspace"
      icon={MessagesSquare}
      action={<Picker {...{ id, rows, choose }} />}
    >
      <div className="chatlog">
        {!log.length && (
          <div className="starter">
            <div className="spark">
              <Sparkles />
            </div>
            <h2>Investigate {caseId(id)}</h2>
            <p>Explore account links, risk factors, and transfer evidence.</p>
            <div className="actions inline">
              {[
                "Summarize this case",
                "Why was this network flagged?",
                "Show transaction evidence",
              ].map((s) => (
                <Button key={s} disabled={busy} onClick={() => send(s)}>
                  {s}
                </Button>
              ))}
            </div>
          </div>
        )}
        {log.map((m, i) => (
          <article key={i}>
            <h3>{m.question}</h3>
            <Evidence result={m.result} inspect={F} />
          </article>
        ))}
        {busy && <div className="notice">Retrieving case evidence…</div>}
      </div>
      <form
        className="decision"
        onSubmit={(e) => {
          e.preventDefault();
          send(q);
        }}
      >
        <input
          aria-label="Investigation question"
          placeholder="Ask about this case…"
          value={q}
          minLength={3}
          maxLength={500}
          required
          onChange={(e) => Q(e.target.value)}
        />
        <Button variant="primary" disabled={busy}>
          <Send size={15} /> Ask
        </Button>
      </form>
      {ref?.type === "transaction" && (
        <TxEvidence id={ref.id} close={() => F(null)} />
      )}{" "}
      {ref && ref.type !== "transaction" && d && (
        <Sheet
          title={ref.type === "case" ? caseId(id) : acct(ref.id)}
          close={() => F(null)}
        >
          <div className="padded">
            {ref.type === "case" ? (
              <>
                <h3>{d.title}</h3>
                <p>
                  {d.alerts} flagged transfers · {money(d.exposure)} potential
                  exposure · {d.status}
                </p>
              </>
            ) : (
              d.nodes
                .filter((n: Row) => n.id === ref.id)
                .map((n: Row) => (
                  <p key={n.id}>
                    {n.alias} · {n.city} · {n.segment} · Community {n.community}
                  </p>
                ))
            )}
          </div>
        </Sheet>
      )}
    </Panel>
  );
}
const pct = (v: number | null) =>
  v === null ? "Awaiting observations" : (v * 100).toFixed(2) + "%";
export function Evaluation() {
  const { d, error } = useData("evaluation");
  if (!d) return <Status error={error} />;
  return (
    <>
      <Panel
        title="Temporal holdout experiment"
        icon={FlaskIcon}
        sub={
          d.train.toLocaleString() +
          " training · " +
          d.calibration.toLocaleString() +
          " calibration · " +
          d.test.toLocaleString() +
          " test events"
        }
      >
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Model",
                  "Precision",
                  "Recall",
                  "F1",
                  "PR-AUC (AP)",
                  "False positive rate",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {["baseline", "hybrid"].map((k) => (
                <tr key={k}>
                  <td>
                    {k === "baseline"
                      ? "Transaction only"
                      : "Transaction + graph"}
                  </td>
                  {["precision", "recall", "f1", "pr_auc", "fpr"].map((m) => (
                    <td key={m}>{pct(d.models[k][m])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="maingrid lower">
        <Panel
          title="Precision–recall curves"
          icon={ChartNoAxesCombined}
          sub="Precision (vertical) by recall (horizontal)"
        >
          <div className="padded">
            <Curve models={d.models} />
            <small>
              Orange · transaction only　 Teal · transaction + graph
            </small>
          </div>
        </Panel>
        <Panel
          title="Confusion matrices"
          icon={Layers}
          sub="Counts from the same held-out interval"
        >
          {["baseline", "hybrid"].map((k) => (
            <div className="padded matrix" key={k}>
              <b>{k}</b>
              {d.models[k].matrix.flat().map((v: number, i: number) => (
                <span key={i}>
                  {["TN", "FP", "FN", "TP"][i]}{" "}
                  <strong>{v.toLocaleString()}</strong>
                </span>
              ))}
            </div>
          ))}
        </Panel>
      </div>
      <Panel title="Operational benchmarks" icon={Activity}>
        {[
          ["Consolidation pair precision", pct(d.pair_precision)],
          ["Consolidation pair recall", pct(d.pair_recall)],
          ["Duplicate case reduction", pct(d.reduction)],
          [
            "Last replay batch processing time",
            d.latency
              ? d.latency.toFixed(2) + " ms"
              : "Start replay to measure",
          ],
          [
            "Mean case opening to approved decision",
            d.workflow_seconds
              ? d.workflow_seconds.toFixed(1) + " s"
              : "Awaiting completed review",
          ],
        ].map(([k, v]) => (
          <div className="eventline" key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </Panel>
      <Panel title="Evidence and governance checks" icon={FileCheck}>
        {d.checks ? (
          d.checks.checks.map((r: Row) => (
            <div className="eventline" key={r.name}>
              <span>{r.name}</span>
              <Badge>{r.passed ? "Passed" : "Failed"}</Badge>
            </div>
          ))
        ) : (
          <div className="notice">No recorded test run.</div>
        )}
      </Panel>
    </>
  );
}
const FlaskIcon = ChartNoAxesCombined;
export function Audit() {
  const [rev, V] = useState(0),
    [q, Q] = useState("");
  const { d, error } = useData("audit", rev);
  if (!d) return <Status error={error} />;
  const rows = d.events.filter((r: Row) =>
    (r.actor + " " + r.action + " " + r.detail + " " + caseId(r.case_id))
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  return (
    <Panel
      title="Tamper-evident audit trail"
      icon={History}
      sub={d.total + " signed entries · latest 150 shown"}
      action={<Badge>{d.valid ? "Chain verified" : "Integrity failure"}</Badge>}
    >
      <div className="filters">
        <input
          placeholder="Search audit records"
          value={q}
          onChange={(e) => Q(e.target.value)}
        />
        <Button onClick={() => V(rev + 1)}>
          <RotateCcw size={14} /> Verify chain
        </Button>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Time · IST",
                "Actor",
                "Action",
                "Case",
                "Reason / evidence",
                "Signature",
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r: Row) => (
              <tr key={r.id}>
                <td>{stamp(r.at)}</td>
                <td>{r.actor}</td>
                <td>{r.action}</td>
                <td>{r.case_id ? caseId(r.case_id) : "—"}</td>
                <td>{r.detail}</td>
                <td>
                  <code title={r.digest}>{r.digest.slice(0, 12)}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
