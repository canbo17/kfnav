// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** 3D trajectory (Plotly, ENU km): planned route on the ground, full truth path (faint), flown
 *  part (bright), the current position. Redrawn a few times per second while playing. */
import { useMemo } from "react";
import type { RunResult } from "../api";
import { at } from "../lib/playback";
import { useClock } from "../lib/useThrottled";
import Plot from "./Plot";

export default function Traj3D({ res }: { res: RunResult }) {
  const t = useClock(4);
  const d = res.truth;
  const km = useMemo(() => ({ x: d.x.map((v) => v / 1000), y: d.y.map((v) => v / 1000), z: d.z.map((v) => v / 1000) }), [d]);
  const [i] = at(d.t, t);
  const k = Math.min(i + 1, d.t.length - 1);
  const route = res.route.enu;
  const data = useMemo(() => [
    { type: "scatter3d", mode: "lines+markers", name: "planned route", x: route.map((p) => p[0] / 1000), y: route.map((p) => p[1] / 1000), z: route.map(() => 0),
      line: { color: "#64748b", width: 3, dash: "dash" }, marker: { size: 3, color: "#94a3b8" }, hoverinfo: "skip" },
    { type: "scatter3d", mode: "lines", name: "truth (whole flight)", x: km.x, y: km.y, z: km.z, line: { color: "#334155", width: 3 }, hoverinfo: "skip" },
    { type: "scatter3d", mode: "lines", name: "truth flown", x: km.x.slice(0, k + 1), y: km.y.slice(0, k + 1), z: km.z.slice(0, k + 1), line: { color: "#38bdf8", width: 5 },
      hovertemplate: "E %{x:.2f} km<br>N %{y:.2f} km<br>alt %{z:.3f} km<extra></extra>" },
    { type: "scatter3d", mode: "markers", name: "vehicle", x: [km.x[k]], y: [km.y[k]], z: [km.z[k]], marker: { size: 5, color: "#f8fafc", line: { color: "#38bdf8", width: 2 } }, hoverinfo: "skip" },
  ], [km, k, route]);
  const span = Math.max(...km.x.map(Math.abs), ...km.y.map(Math.abs), 0.1);
  const zmax = Math.max(...km.z, 0.01);
  const layout = useMemo(() => ({
    margin: { l: 0, r: 0, t: 0, b: 0 }, showlegend: false, uirevision: res.meta.route_len_m,
    scene: {
      xaxis: { title: { text: "East (km)" }, gridcolor: "#1f2b3d", color: "#8b9bb4" },
      yaxis: { title: { text: "North (km)" }, gridcolor: "#1f2b3d", color: "#8b9bb4" },
      zaxis: { title: { text: "Up (km)" }, gridcolor: "#1f2b3d", color: "#8b9bb4", range: [0, zmax * 1.15] },
      aspectmode: "manual", aspectratio: { x: 1, y: 1, z: Math.min(0.5, Math.max(0.25, zmax / span * 4)) },
      camera: { eye: { x: -1.3, y: -1.5, z: 0.9 } },
    },
  }), [res.meta.route_len_m, span, zmax]);
  return (
    <div className="panel">
      <div className="panel-title">3D position (ENU, km) <span className="muted small">drag to rotate</span></div>
      <Plot className="plot fill" data={data} layout={layout} holdWhileDragging config={{ displayModeBar: false }} />
    </div>
  );
}
