// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** 3D trajectory (Plotly, ENU km): planned route on the ground, full truth path (faint), flown
 *  part (bright), the current position. Redrawn a few times per second while playing. */
import { useMemo } from "react";
import type { RunResult } from "../api";
import { COLORS, RADAR_COLORS, type Layers } from "../lib/layers";
import { at } from "../lib/playback";
import { useClock } from "../lib/useThrottled";
import Plot from "./Plot";

export default function Traj3D({ res, layers, horizon = null }: { res: RunResult; layers: Layers; horizon?: number | null }) {
  const t = useClock(4);
  const d = res.truth;
  const km = useMemo(() => ({ x: d.x.map((v) => v / 1000), y: d.y.map((v) => v / 1000), z: d.z.map((v) => v / 1000) }), [d]);
  const [i] = at(d.t, t);
  const k = Math.min(i + 1, d.t.length - 1);
  const route = res.route.enu;
  const extra = useMemo(() => {
    const out: unknown[] = [];
    const ins = res.ins, g = res.gps;
    if (layers.ins) out.push({ type: "scatter3d", mode: "lines", name: "IMU only", x: ins.x.slice(0, k + 1).map((v) => v / 1000), y: ins.y.slice(0, k + 1).map((v) => v / 1000), z: ins.z.slice(0, k + 1).map((v) => v / 1000),
      line: { color: COLORS.ins, width: 3 }, hovertemplate: "IMU only<extra></extra>" });
    if (layers.nav) out.push({ type: "scatter3d", mode: "lines", name: "IMU + GPS", x: res.nav.x.slice(0, k + 1).map((v) => v / 1000), y: res.nav.y.slice(0, k + 1).map((v) => v / 1000), z: res.nav.z.slice(0, k + 1).map((v) => v / 1000),
      line: { color: COLORS.nav, width: 3 }, hovertemplate: "IMU + GPS<extra></extra>" });
    if (layers.gps) {
      const sel = g.t.map((tt, i) => (g.valid[i] && tt <= t ? i : -1)).filter((i) => i >= 0);
      out.push({ type: "scatter3d", mode: "markers", name: "GPS fixes", x: sel.map((i) => g.x[i] / 1000), y: sel.map((i) => g.y[i] / 1000), z: sel.map((i) => g.z[i] / 1000),
        marker: { size: 1.8, color: COLORS.gps }, hovertemplate: "GPS<extra></extra>" });
    }
    const tr = res.tracker;
    if (layers.radar || layers.track) {
      out.push({ type: "scatter3d", mode: "markers+text", name: "radars", x: tr.sites.map((s) => s.enu[0] / 1000), y: tr.sites.map((s) => s.enu[1] / 1000), z: tr.sites.map(() => 0),
        text: tr.sites.map((_, j) => `R${j + 1}`), textposition: "top center", textfont: { color: "#e2e8f0", size: 10 },
        marker: { size: 5, symbol: "diamond", color: tr.sites.map((_, j) => RADAR_COLORS[j]) }, hoverinfo: "skip" });
    }
    if (layers.radar) {
      const m = tr.meas;
      const sel = m.t.map((tt, i) => (tt <= t ? i : -1)).filter((i) => i >= 0);
      out.push({ type: "scatter3d", mode: "markers", name: "radar", x: sel.map((i) => m.x[i] / 1000), y: sel.map((i) => m.y[i] / 1000), z: sel.map((i) => m.z[i] / 1000),
        marker: { size: 1.8, color: sel.map((i) => RADAR_COLORS[m.rid[i]]) }, hovertemplate: "radar<extra></extra>" });
    }
    if (layers.track) {
      const tk = tr.track;
      const kk = (a: (number | null)[]) => a.slice(0, k + 1).map((v) => (v == null ? null : v / 1000));
      out.push({ type: "scatter3d", mode: "lines", name: "track", x: kk(tk.x), y: kk(tk.y), z: kk(tk.z), connectgaps: false,
        line: { color: COLORS.track, width: 3 }, hovertemplate: "track<extra></extra>" });
    }
    for (const key of ["central", "t2t", "ci"] as const) {
      if (!layers[key]) continue;
      const e = res.fusion[key];
      const kk = (a: (number | null)[]) => a.slice(0, k + 1).map((v) => (v == null ? null : v / 1000));
      out.push({ type: "scatter3d", mode: "lines", name: key, x: kk(e.x), y: kk(e.y), z: kk(e.z), line: { color: COLORS[key], width: 3 }, hovertemplate: `${key}<extra></extra>` });
    }
    if (horizon != null) {
      // each filter's prediction ahead (dashed) and the true position at that time (hollow dot)
      const kk = Math.min(k + Math.round(horizon * res.meta.display_rate_hz), d.t.length - 1);
      const src: [boolean, { x: (number | null)[]; y: (number | null)[]; z: (number | null)[]; vx: (number | null)[]; vy: (number | null)[]; vz: (number | null)[] }, string][] = [
        [layers.nav, res.nav, COLORS.nav], [layers.track, res.tracker.track, COLORS.track],
        [layers.central, res.fusion.central, COLORS.central], [layers.t2t, res.fusion.t2t, COLORS.t2t], [layers.ci, res.fusion.ci, COLORS.ci]];
      for (const [on, e, color] of src) {
        const v = [e.x[k], e.y[k], e.z[k], e.vx[k], e.vy[k], e.vz[k]];
        if (!on || v.some((q) => q == null)) continue;
        const [x, y, z, vx, vy, vz] = v as number[];
        out.push({ type: "scatter3d", mode: "lines+markers", name: "prediction", x: [x / 1000, (x + vx * horizon) / 1000], y: [y / 1000, (y + vy * horizon) / 1000], z: [z / 1000, (z + vz * horizon) / 1000],
          line: { color, width: 2, dash: "dash" }, marker: { size: [0, 3], color }, hoverinfo: "skip" });
      }
      out.push({ type: "scatter3d", mode: "markers", name: "truth ahead", x: [d.x[kk] / 1000], y: [d.y[kk] / 1000], z: [d.z[kk] / 1000],
        marker: { size: 4, color: "rgba(0,0,0,0)", line: { color: COLORS.truth, width: 1.5 } }, hoverinfo: "skip" });
    }
    return out;
  }, [res, layers, k, t, horizon, d]);
  const data = useMemo((): unknown[] => ([
    { type: "scatter3d", mode: "lines+markers", name: "planned route", x: route.map((p) => p[0] / 1000), y: route.map((p) => p[1] / 1000), z: route.map(() => 0),
      line: { color: "#64748b", width: 3, dash: "dash" }, marker: { size: 3, color: "#94a3b8" }, hoverinfo: "skip" },
    { type: "scatter3d", mode: "lines", name: "truth (whole flight)", x: km.x, y: km.y, z: km.z, line: { color: "#334155", width: 3 }, hoverinfo: "skip" },
    { type: "scatter3d", mode: "lines", name: "truth flown", x: km.x.slice(0, k + 1), y: km.y.slice(0, k + 1), z: km.z.slice(0, k + 1), line: { color: "#38bdf8", width: 5 },
      hovertemplate: "E %{x:.2f} km<br>N %{y:.2f} km<br>alt %{z:.3f} km<extra></extra>" },
    { type: "scatter3d", mode: "markers", name: "vehicle", x: [km.x[k]], y: [km.y[k]], z: [km.z[k]], marker: { size: 5, color: "#f8fafc", line: { color: "#38bdf8", width: 2 } }, hoverinfo: "skip" },
  ].filter((_, j) => layers.truth || j === 0 || j === 3) as unknown[]).concat(extra), [km, k, route, extra, layers.truth]);
  const span = Math.max(...km.x.map(Math.abs), ...km.y.map(Math.abs), 0.1);
  const zmax = Math.max(...km.z, 0.01);
  // axes follow the truth (a drifting IMU-only track leaves the box instead of shrinking the flight)
  const rng = (a: number[]) => { const lo = Math.min(...a), hi = Math.max(...a), m = 0.15 * Math.max(hi - lo, 0.2); return [lo - m, hi + m]; };
  const xr = rng(km.x), yr = rng(km.y);
  const layout = useMemo(() => ({
    margin: { l: 0, r: 0, t: 0, b: 0 }, showlegend: false, uirevision: res.meta.route_len_m,
    scene: {
      xaxis: { title: { text: "East (km)" }, gridcolor: "#1f2b3d", color: "#8b9bb4", range: xr },
      yaxis: { title: { text: "North (km)" }, gridcolor: "#1f2b3d", color: "#8b9bb4", range: yr },
      zaxis: { title: { text: "Up (km)" }, gridcolor: "#1f2b3d", color: "#8b9bb4", range: [0, zmax * 1.15] },
      aspectmode: "manual", aspectratio: { x: Math.max(0.4, (xr[1] - xr[0]) / Math.max(xr[1] - xr[0], yr[1] - yr[0])), y: Math.max(0.4, (yr[1] - yr[0]) / Math.max(xr[1] - xr[0], yr[1] - yr[0])), z: Math.min(0.5, Math.max(0.25, zmax / span * 4)) },
      camera: { eye: { x: -1.3, y: -1.5, z: 0.9 } },
    },
  }), [res.meta.route_len_m, span, zmax, xr[0], xr[1], yr[0], yr[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="panel">
      <div className="panel-title">3D position (ENU, km) <span className="muted small">drag to rotate</span></div>
      <Plot className="plot fill" data={data} layout={layout} holdWhileDragging config={{ displayModeBar: false }} />
    </div>
  );
}
