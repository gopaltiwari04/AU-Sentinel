"use client";
import { useCallback, useEffect, useState, ReactNode } from "react";
import {
  Activity,
  ArrowLeftRight,
  AudioLines,
  BookOpen,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  CircleDot,
  ClipboardList,
  Database,
  FileSearch,
  FlaskConical,
  FolderOpen,
  GitFork,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  PanelTop,
  Pause,
  Play,
  Radio,
  ScanLine,
  Shield,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Wallet,
  X,
} from "lucide-react";
import { api, acct, caseId, compact, money, Row, stamp } from "./lib";
import { Graph, Trend } from "./visuals";
import {
  Cases,
  CaseView,
  Monitor,
  Evaluation,
  Audit,
  Assistant,
} from "./screens";
import { Button } from "../components/ui/button";
const nav = [
  ["Command Centre", LayoutDashboard, "command"],
  ["Transaction Monitor", Activity, "monitor"],
  ["Network Intelligence", Network, "network"],
  ["Investigation Cases", FolderOpen, "cases"],
  ["Investigation Copilot", Sparkles, "copilot"],
  ["Model Evaluation", ChartNoAxesCombined, "evaluation"],
  ["Governance & Audit", ShieldCheck, "audit"],
] as const;
const desc = [
  "Monitor transaction activity, investigate connected risk, and prioritize cases.",
  "Inspect ledger events as the synthetic stream advances.",
  "Explore directed transfers and inspect the accounts behind a case.",
  "Triage connected alerts and record investigation decisions.",
  "Ask questions grounded in the evidence for a selected case.",
  "Compare predictive performance on a chronological holdout.",
  "Review human decisions and verify the integrity of the audit trail.",
];
const steps = [
  ["Start the stream", "monitor"],
  ["Inspect flagged transactions", "monitor"],
  ["Explore a connected network", "network"],
  ["Open a consolidated case", "cases"],
  ["Inspect the SHAP factors", "detail"],
  ["Ask for cited evidence", "copilot"],
  ["Record a decision, then open Governance & Audit", "detail"],
  ["Compare the two models", "evaluation"],
];
import { Badge, Panel } from "./panels";
export default function Home() {
  const [route, R] = useState("command"),
    [cid, C] = useState(0),
    [data, D] = useState<Row | null>(null),
    [role, U] = useState(""),
    [env, E] = useState(false),
    [ready, Y] = useState(false),
    [err, Err] = useState(""),
    [mobile, M] = useState(false),
    [guide, G] = useState(-1),
    [manual, L] = useState(false),
    [password, P] = useState(""),
    [user, V] = useState("analyst"),
    [busy, B] = useState(false);
  const refresh = useCallback(async () => {
    const d = await api("dashboard");
    D(d);
    C((c) => (d.queue.some((r: Row) => r.id === c) ? c : d.queue[0]?.id || 0));
  }, []);
  const go = (to: string, id?: number) => {
    const selected = id || cid;
    window.location.hash =
      to +
      (["detail", "network", "copilot"].includes(to) && selected
        ? "/" + selected
        : "");
    R(to);
    if (id) C(id);
    M(false);
  };
  useEffect(() => {
    const hash = () => {
      let [page, id] = location.hash.slice(1).split("/");
      R(nav.some((n) => n[2] === page) || page === "detail" ? page : "command");
      if (Number(id) > 0) C(Number(id));
    };
    hash();
    window.addEventListener("hashchange", hash);
    return () => window.removeEventListener("hashchange", hash);
  }, []);
  useEffect(() => {
    (async () => {
      try {
        const e = await api("environment");
        E(e.demo);
        try {
          U((await api("me")).role);
        } catch {
          if (e.demo && !sessionStorage.signedOut)
            U(
              (
                await api("login", {
                  role: "analyst",
                  password: "Sentinel-analyst-2026!",
                })
              ).role,
            );
        }
      } catch (e) {
        Err(String(e));
      } finally {
        Y(true);
      }
    })();
  }, []);
  useEffect(() => {
    if (!role) return;
    let active = true;
    const load = () =>
      refresh().catch((e) => {
        if (active) Err(e.message);
      });
    load();
    const i = setInterval(load, 4500);
    return () => {
      active = false;
      clearInterval(i);
    };
  }, [role, refresh]);
  async function sign(r: string, p: string) {
    B(true);
    try {
      U((await api("login", { role: r, password: p })).role);
      delete sessionStorage.signedOut;
      L(false);
      Err("");
    } catch (e) {
      Err(String(e));
    } finally {
      B(false);
    }
  }
  async function logout() {
    try {
      await api("logout", {});
      sessionStorage.signedOut = "1";
      U("");
      D(null);
      L(false);
    } catch (e) {
      Err(String(e));
    }
  }
  const chosen = nav.find((n) => n[2] === route) || nav[3],
    idx = nav.indexOf(chosen);
  const navigateCase = (id: number) => go("detail", id);
  if (!ready) return <main className="gate">Opening secure workspace…</main>;
  if (!role)
    return (
      <main className="gate">
        <form
          className="login panel"
          onSubmit={(e) => {
            e.preventDefault();
            sign(user, password);
          }}
        >
          <div className="brand">
            <Logo /> AU Sentinel
          </div>
          <h1>Workspace access</h1>
          <label>
            Role
            <select value={user} onChange={(e) => V(e.target.value)}>
              {["analyst", "reviewer", "admin"].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label>
            Password
            <input
              type="password"
              required
              value={password}
              onChange={(e) => P(e.target.value)}
            />
          </label>
          <Button variant="primary" disabled={busy}>
            Sign in
          </Button>
          {env && (
            <Button
              type="button"
              disabled={busy}
              onClick={() => sign(user, "Sentinel-" + user + "-2026!")}
            >
              Enter as demo {user}
            </Button>
          )}
          {err && <p role="alert">{err}</p>}
        </form>
      </main>
    );
  return (
    <div className="shell">
      <aside className={mobile ? "expanded" : ""}>
        <div className="brand">
          <Logo />
          <div>
            AU <strong>Sentinel</strong>
            <small>FINANCIAL INTELLIGENCE</small>
          </div>
        </div>
        <div className="navwrap">
          {nav.map(([name, Icon, key], i) => (
            <div key={key}>
              {[0, 4, 6].includes(i) && (
                <div className="navgroup">
                  {i === 0
                    ? "WORKSPACE"
                    : i === 4
                      ? "INTELLIGENCE"
                      : "ADMINISTRATION"}
                </div>
              )}
              <button
                className={
                  "nav " +
                  (key === route || (key === "cases" && route === "detail")
                    ? "active"
                    : "")
                }
                onClick={() => go(key)}
              >
                <Icon size={18} />
                {name}
                {key === "cases" && data && (
                  <span className="count">{data.networks}</span>
                )}
              </button>
            </div>
          ))}
        </div>
        <div className="sidetail">
          <span className="lab">
            <FlaskConical size={15} /> Synthetic environment
          </span>
          <div className="profile">
            <span className="avatar">{role.slice(0, 2).toUpperCase()}</span>
            <div>
              <b>
                {role === "admin"
                  ? "Administrator"
                  : role === "reviewer"
                    ? "Case reviewer"
                    : "Risk analyst"}
              </b>
              <small>Demo workspace</small>
            </div>
            <button title="Sign out or change role" onClick={logout}>
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
      <main className="workspace">
        <header>
          <button
            className="menubtn"
            onClick={() => M(!mobile)}
            aria-label="Toggle navigation"
          >
            <Menu size={20} />
          </button>
          <span className="crumb">
            <PanelTop size={16} /> Workspace <ChevronRight size={14} />{" "}
            <b>{chosen[0]}</b>
          </span>
          <span className="health">
            <i /> API {data ? "connected" : "connecting"}
          </span>
        </header>
        <div className="content">
          <div className="heading">
            <div>
              <div className="eyebrow">
                <span />{" "}
                {idx < 4
                  ? "OPERATIONS WORKSPACE"
                  : idx < 6
                    ? "INTELLIGENCE WORKSPACE"
                    : "GOVERNANCE WORKSPACE"}
              </div>
              <h1>{route === "detail" ? "Case investigation" : chosen[0]}</h1>
              <p>
                {route === "detail"
                  ? caseId(cid) + " · Evidence and review history"
                  : desc[idx]}
              </p>
            </div>
            {route === "command" && (
              <Button
                variant="primary"
                onClick={() => {
                  G(0);
                  go("monitor");
                }}
              >
                <Play size={15} fill="currentColor" /> Guided demo
              </Button>
            )}
          </div>
          {guide >= 0 && (
            <div className="guide">
              <BookOpen size={18} />
              <span>
                Demo {guide + 1}/8 · {steps[guide][0]}
              </span>
              <Button
                onClick={() => {
                  if (guide === 7) {
                    G(-1);
                    return;
                  }
                  G(guide + 1);
                  go(steps[guide + 1][1]);
                }}
              >
                {guide === 7 ? "Finish" : "Next step"}
              </Button>
              <button aria-label="Close guide" onClick={() => G(-1)}>
                <X size={16} />
              </button>
            </div>
          )}
          {err && (
            <div className="error" role="alert">
              {err}
              <button aria-label="Dismiss error" onClick={() => Err("")}>
                <X size={16} />
              </button>
            </div>
          )}
          {!data ? (
            <div className="panel loading">
              Loading ledger and model evidence…
            </div>
          ) : (
            <>
              {route === "command" && (
                <>
                  <div className="metrics">
                    {[
                      [
                        "Transactions processed",
                        data.state.cursor.toLocaleString("en-IN"),
                        "of " +
                          data.total.toLocaleString("en-IN") +
                          " seeded events",
                        ArrowLeftRight,
                        "teal",
                      ],
                      [
                        "Flagged accounts",
                        data.flagged_accounts.toLocaleString(),
                        "Accounts with risk signals",
                        UsersRound,
                        "amber",
                      ],
                      [
                        "Suspicious networks",
                        String(data.networks),
                        "Connected investigations",
                        GitFork,
                        "purple",
                      ],
                      [
                        "Potential exposure",
                        compact(data.exposure),
                        "Flagged transfer value",
                        Wallet,
                        "orange",
                      ],
                    ].map(([t, val, sub, I, color]) => {
                      const Icon = I as typeof Activity;
                      return (
                        <div className={"metric " + color} key={String(t)}>
                          <div>
                            <span>{String(t)}</span>
                            <i>
                              <Icon size={17} />
                            </i>
                          </div>
                          <strong>{String(val)}</strong>
                          <small>{String(sub)}</small>
                        </div>
                      );
                    })}
                  </div>
                  <div className="maingrid">
                    <Panel
                      title="Network topology"
                      icon={Network}
                      sub="Priority networks and adjacent transfer activity"
                      action={
                        <button
                          className="textbtn"
                          onClick={() => go("network")}
                        >
                          Explore graph <ChevronRight size={14} />
                        </button>
                      }
                    >
                      <div className="map">
                        <div className="maplabel">
                          <ScanLine size={14} /> GRAPH VIEW
                        </div>
                        <Graph
                          nets={data.topology}
                          select={(id) => go("network", id)}
                        />
                        <div className="maplegend">
                          <span>
                            <i className="dot orangebg" /> Elevated risk
                          </span>
                          <span>
                            <i className="dot goldbg" /> Moderate risk
                          </span>
                          <span>
                            <i className="dot tealbg" /> Lower risk
                          </span>
                        </div>
                      </div>
                    </Panel>
                    <Panel
                      title="Priority cases"
                      icon={FileSearch}
                      sub="Ranked by risk, exposure and urgency"
                    >
                      {data.queue.slice(0, 4).map((r: Row) => (
                        <button
                          className="priorityrow"
                          key={r.id}
                          onClick={() => navigateCase(r.id)}
                        >
                          <div className="caseicon">
                            <GitFork size={17} />
                          </div>
                          <div>
                            <b>{caseId(r.id)}</b>
                            <small>
                              {r.alerts} alerts · {compact(r.exposure)}
                            </small>
                          </div>
                          <Badge>{r.severity}</Badge>
                        </button>
                      ))}
                      <button className="panelLink" onClick={() => go("cases")}>
                        View investigation queue <ChevronRight size={14} />
                      </button>
                    </Panel>
                  </div>
                  <div className="maingrid lower">
                    <Panel
                      title="Transaction volume"
                      icon={AudioLines}
                      sub="Transfer value per five-minute window"
                      action={<span className="chip">Last hour</span>}
                    >
                      <div className="chart">
                        <Trend data={data.trend} />
                      </div>
                    </Panel>
                    <Panel
                      title="Risk distribution"
                      icon={CircleDot}
                      sub="Cases by investigation priority"
                    >
                      {["Critical", "High", "Moderate"].map((k, i) => (
                        <div className="riskline" key={k}>
                          <span>{k}</span>
                          <div>
                            <i
                              style={{
                                width:
                                  ((data.severity[k] || 0) /
                                    Math.max(1, data.networks)) *
                                    100 +
                                  "%",
                                background: ["#f17f69", "#efa756", "#d5bf77"][
                                  i
                                ],
                              }}
                            />
                          </div>
                          <b>{data.severity[k] || 0}</b>
                        </div>
                      ))}
                    </Panel>
                  </div>
                  <div className="maingrid lower">
                    <Panel
                      title="Latest transactions"
                      icon={Radio}
                      action={
                        <button
                          className="textbtn"
                          onClick={() => go("monitor")}
                        >
                          Open monitor
                        </button>
                      }
                    >
                      {data.events.slice(0, 4).map((r: Row) => (
                        <div className="eventline" key={r.id}>
                          <code>TX-{r.id}</code>
                          <span>
                            {acct(r.src)} › {acct(r.dst)}
                          </span>
                          <b>{money(r.paise)}</b>
                        </div>
                      ))}
                    </Panel>
                    <Panel title="Investigation status" icon={ClipboardList}>
                      {Object.entries(data.statuses).map(([k, v]) => (
                        <div className="eventline" key={k}>
                          <Badge>{k}</Badge>
                          <b>{String(v)} cases</b>
                        </div>
                      ))}
                    </Panel>
                  </div>
                </>
              )}
              {route === "monitor" && (
                <Monitor d={data} role={role} refresh={refresh} />
              )}
              {route === "cases" && (
                <Cases rows={data.queue} open={navigateCase} />
              )}
              {["detail", "network"].includes(route) && (
                <CaseView
                  key={route + cid}
                  id={cid}
                  network={route === "network"}
                  rows={data.queue}
                  choose={(id) => go(route, id)}
                  role={role}
                  refresh={refresh}
                  cursor={data.state.cursor}
                  copilot={() => go("copilot")}
                  open={navigateCase}
                />
              )}
              {route === "copilot" && (
                <Assistant
                  key={cid}
                  id={cid}
                  rows={data.queue}
                  choose={(id) => go("copilot", id)}
                />
              )}
              {route === "evaluation" && <Evaluation />}
              {route === "audit" && <Audit />}
            </>
          )}
          <footer>
            <Shield size={14} /> AU Sentinel{" "}
            <span>Detect the network, not just the transaction.</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
function Logo() {
  return (
    <svg aria-hidden="true" className="logo" viewBox="0 0 40 46">
      <path
        d="M20 2 37 9v14c0 9-8 15-17 21C11 38 3 32 3 23V9Z"
        fill="#291e1b"
        stroke="#ff9457"
        strokeWidth="2.8"
      />
      <path
        d="m10 28 10-16 10 16m-16-5h12"
        fill="none"
        stroke="#ff9859"
        strokeWidth="2.4"
      />
      {[
        [10, 28],
        [20, 12],
        [30, 28],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="2.5" fill="#ffb77e" />
      ))}
    </svg>
  );
}
