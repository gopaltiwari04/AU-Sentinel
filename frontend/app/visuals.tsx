"use client";
import { useEffect, useRef } from "react";
import cytoscape from "cytoscape";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { acct, Row, stamp } from "./lib";
const tip = {
  background: "#172537",
  border: "1px solid #374657",
  borderRadius: 8,
  color: "#f0f4fa",
};
export function Trend({ data }: { data: Row[] }) {
  return (
    <ResponsiveContainer width="100%" height={155}>
      <AreaChart
        data={data}
        margin={{ left: -22, right: 8, top: 8, bottom: 0 }}
      >
        <defs>
          <linearGradient id="volume" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#38cdb9" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#38cdb9" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid
          stroke="#283345"
          strokeDasharray="3 5"
          vertical={false}
        />
        <XAxis
          dataKey="ts"
          tickFormatter={(t) => stamp(t).slice(-5)}
          tick={{ fill: "#96a5b7", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          minTickGap={35}
        />
        <YAxis
          tick={{ fill: "#96a5b7", fontSize: 11 }}
          tickFormatter={(v) => (v / 1e7).toFixed(0) + "L"}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          contentStyle={tip}
          labelFormatter={(t) => stamp(Number(t)) + " IST"}
          formatter={(v) => [
            "₹" + Math.round(Number(v) / 100).toLocaleString("en-IN"),
            "Volume",
          ]}
        />
        <Area
          type="monotone"
          dataKey="volume"
          stroke="#40d4be"
          strokeWidth={2.5}
          fill="url(#volume)"
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
export function Curve({ models }: { models: Row }) {
  return (
    <ResponsiveContainer width="100%" height={235}>
      <LineChart margin={{ left: 0, right: 16, top: 12, bottom: 10 }}>
        <CartesianGrid stroke="#263445" strokeDasharray="3 5" />
        <XAxis
          type="number"
          dataKey="recall"
          domain={[0, 1]}
          tick={{ fill: "#9aaabe", fontSize: 12 }}
        />
        <YAxis domain={[0, 1]} tick={{ fill: "#9aaabe", fontSize: 12 }} />
        <Tooltip contentStyle={tip} />
        {["baseline", "hybrid"].map((k, i) => (
          <Line
            key={k}
            name={k}
            data={models[k].curve}
            dataKey="precision"
            stroke={i ? "#43d3bd" : "#ff9352"}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
export function Graph({
  nets,
  select,
  large = false,
  threshold = 0,
}: {
  nets: Row[];
  select: (cid: number, id: number, tx?: number) => void;
  large?: boolean;
  threshold?: number;
}) {
  const host = useRef<HTMLDivElement>(null),
    callback = useRef(select);
  callback.current = select;
  const key = JSON.stringify(nets);
  useEffect(() => {
    if (!host.current) return;
    const items: cytoscape.ElementDefinition[] = [],
      w = host.current.clientWidth,
      h = host.current.clientHeight;
    const palette = ["#ff9755", "#64d5c3", "#ad9aff"];
    nets.forEach((net, ni) => {
      const nodes = net.nodes.filter((n: Row) => n.score >= threshold);
      const core = nodes.filter((n: Row) => n.core !== false);
      const ids = new Set(nodes.map((n: Row) => n.id));
      const cx = w * (nets.length === 1 ? 0.5 : [0.49, 0.19, 0.8][ni]),
        cy = h * (nets.length === 1 ? 0.49 : [0.53, 0.39, 0.58][ni]);
      const rad = Math.min(
        w * (nets.length === 1 ? 0.25 : 0.13),
        h * (nets.length === 1 ? 0.33 : ni === 0 ? 0.31 : 0.22),
      );
      nodes.forEach((n: Row, j: number) => {
        const leaf = n.core === false;
        const parent = leaf ? core.findIndex((k: Row) => k.id === n.parent) : j;
        const angle =
          (2 * Math.PI * parent) / Math.max(1, core.length) + 0.2 + ni;
        const arm = rad * (large ? 1 : 0.68);
        let x = cx + arm * Math.cos(angle),
          y = cy + arm * Math.sin(angle);
        if (leaf) {
          const branch = angle + (j % 2 ? 0.7 : -0.7);
          x += rad * 0.65 * Math.cos(branch);
          y += rad * 0.65 * Math.sin(branch);
        }
        items.push({
          data: {
            id: net.id + "a" + n.id,
            account: n.id,
            cid: net.id,
            label: leaf ? "" : acct(n.id),
            color: palette[ni % 3],
            risk:
              n.score > 0.85
                ? "#ff9156"
                : n.score > 0.5
                  ? "#e6bd6c"
                  : "#48cbb5",
            size: leaf ? 7 : ni === 0 ? 15 : 11,
          },
          position: { x, y },
        });
      });
      net.edges.forEach((e: number[], j: number) => {
        if (ids.has(e[0]) && ids.has(e[1]))
          items.push({
            data: {
              id: "e" + net.id + "-" + j,
              source: net.id + "a" + e[0],
              target: net.id + "a" + e[1],
              cid: net.id,
              tx: e[2] || 0,
              color: e[2] === 0 ? "#496c73" : palette[ni % 3],
            },
          });
      });
    });
    const cy = cytoscape({
      container: host.current,
      elements: items,
      layout: { name: "preset", fit: false },
      minZoom: 0.35,
      maxZoom: 3,
      wheelSensitivity: 0.2,
      userZoomingEnabled: large,
      style: [
        {
          selector: "node",
          style: {
            "background-color": "data(risk)",
            width: "data(size)",
            height: "data(size)",
            "border-color": "data(risk)",
            "border-width": 5,
            "border-opacity": 0.19,
            "border-position": "outside",
            label: "data(label)",
            "font-family": "monospace",
            "font-size": 10,
            color: "#bdcbd9",
            "text-margin-y": -7,
            "text-background-color": "#101d2a",
            "text-background-opacity": 0.82,
            "text-background-padding": "2px",
          },
        },
        {
          selector: "edge",
          style: {
            "line-color": "data(color)",
            "target-arrow-color": "data(color)",
            "target-arrow-shape": "triangle",
            "arrow-scale": 0.65,
            "curve-style": "bezier",
            width: 1.35,
            opacity: 0.7,
          },
        },
      ],
    });
    cy.on("tap", "node", (e) =>
      callback.current(e.target.data("cid"), e.target.data("account")),
    );
    cy.on("tap", "edge", (e) =>
      callback.current(e.target.data("cid"), 0, e.target.data("tx")),
    );
    const obs = new ResizeObserver(() => {
      cy.resize();
      cy.fit(undefined, 30);
    });
    obs.observe(host.current);
    return () => {
      obs.disconnect();
      cy.destroy();
    };
  }, [key, large, threshold]);
  return (
    <div
      ref={host}
      role="img"
      aria-label="Interactive directed graph of linked synthetic accounts"
      className={"graph " + (large ? "large" : "")}
    />
  );
}
