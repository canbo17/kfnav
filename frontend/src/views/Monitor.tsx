// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** The monitor (skills.md 2.1): top row vehicle view | 3D position | altitude; bottom row
 *  roll | pitch | yaw (or IMU signals / errors); playback bar. */
import { useMemo, type ReactNode } from "react";
import type { EstOut, RunResult } from "../api";
import PlaybackBar from "../components/PlaybackBar";
import TimePlot, { type Layer } from "../components/TimePlot";
import Traj3D from "../components/Traj3D";
import VehicleView from "../components/VehicleView";
import { useHorizon, usePredictShown, type Est } from "../lib/predict";
import { COLORS as C, RADAR_COLORS, type Bottom, type Layers } from "../lib/layers";

interface Panel { key: string; title: string; unit: string; layers: Layer[]; wrap360?: boolean; yRange?: [number, number]; log?: boolean; ahead?: (t: number) => unknown[] }

/** chi-square 95 % interval for the mean-free NIS of one measurement, by degrees of freedom */
const CHI2_95: Record<number, [number, number]> = { 3: [0.216, 9.35], 4: [0.484, 11.14] };

export default function Monitor({ res, layers, bottom, topLeft, predictTab = false }: { res: RunResult; layers: Layers; bottom: Bottom; topLeft?: ReactNode; predictTab?: boolean }) {
  const d = res.truth;
  const ins = res.ins;
  const nav = res.nav;
  const g = res.gps;
  const dur = res.meta.duration_s;
  const gt = useMemo(() => g.t.filter((_, i) => g.valid[i]), [g]);
  const gv = useMemo(() => <T,>(a: T[]) => a.filter((_, i) => g.valid[i]), [g]);
  const tk = res.tracker.track;
  const horizon = useHorizon();
  const showAhead = usePredictShown();
  /** estimates that carry position + velocity, i.e. can predict ahead (same colours as their curves) */
  const predictors = useMemo(() => {
    const out: { name: string; e: EstOut; color: string }[] = [];
    if (!predictTab) return out;
    if (layers.nav) out.push({ name: "onboard", e: res.fusion.onboard, color: C.nav });
    if (layers.track) out.push({ name: "ground tracker", e: res.fusion.tracker, color: C.track });
    if (layers.central && res.fusion.central) out.push({ name: "central station", e: res.fusion.central, color: C.central });
    return out;
  }, [layers, res, predictTab]);
  /** altitude plot: from the playback time, each estimate's constant-velocity prediction, dashed */
  const altAhead = useMemo(() => (!showAhead || !predictors.length ? undefined : (t: number) => {
    const i = Math.min(Math.round(t * res.meta.display_rate_hz), d.t.length - 1);
    return predictors.flatMap(({ e, color }) => {
      const z = (e as Est).z[i], vz = (e as Est).vz[i];
      if (z == null || vz == null) return [];
      return [{ type: "line", xref: "x", yref: "y", x0: t, y0: z, x1: t + horizon, y1: z + vz * horizon, line: { color, width: 1.2, dash: "dash" }, layer: "above" },
        { type: "circle", xref: "x", yref: "y", xsizemode: "pixel", ysizemode: "pixel", xanchor: t + horizon, yanchor: z + vz * horizon, x0: -2, x1: 2, y0: -2, y1: 2, line: { color, width: 1 }, fillcolor: color }];
    });
  }), [showAhead, predictors, horizon, res.meta.display_rate_hz, d.t.length]);
  const rm = res.tracker.meas;
  const nR = res.tracker.sites.length;
  /** fused estimates that are switched on (Kalman Filter tab) */
  const fused = useMemo(() => (["central", "t2t", "ci"] as const).filter((k) => layers[k])
    .map((k) => ({ k, e: res.fusion[k] as EstOut, color: C[k], name: { central: "central station", t2t: "track-to-track", ci: "cov. intersection" }[k] })), [layers, res.fusion]);
  /** radar measurements split per site */
  const byR = useMemo(() => Array.from({ length: nR }, (_, k) => rm.rid.map((r, i) => (r === k ? i : -1)).filter((i) => i >= 0)), [rm, nR]);

  const alt = useMemo(() => {
    const L: Layer[] = [];
    if (predictTab) {
      L.push({ name: "truth", t: d.t, y: d.z, color: C.truth, width: 2 });
      predictors.forEach((p) => {
        const e = p.e as Est;
        L.push({ name: p.name, t: d.t, y: e.z, color: p.color, width: 1.3 });
      });
      return { L, range: undefined };
    }
    if (layers.truth) L.push({ name: "truth", t: d.t, y: d.z, color: C.truth });
    if (layers.ins) L.push({ name: "IMU only", t: d.t, y: ins.z, color: C.ins, width: 1.3 });
    if (layers.gps) L.push({ name: "GPS", t: gt, y: gv(g.z), color: C.gps, mode: "markers", size: 3 });
    if (layers.nav) L.push({ name: "onboard (IMU + GPS)", t: d.t, y: nav.z, color: C.nav, width: 1.4 });
    if (layers.radar) L.push({ name: "radar", t: rm.t, y: rm.z, color: C.radar, mode: "markers", size: 3 });
    if (layers.track) L.push({ name: "ground tracker", t: d.t, y: tk.z, color: C.track, width: 1.3 });
    fused.forEach((f) => L.push({ name: f.name, t: d.t, y: f.e.z, color: f.color, width: 1.3 }));
    const top = Math.max(...d.z, 1);
    return { L, range: [-0.1 * top, 1.25 * top] as [number, number] };
  }, [d, ins, nav, g, gt, gv, layers, rm, tk, fused, predictTab, predictors, horizon, res.meta.display_rate_hz]);

  const panels: Panel[] = useMemo(() => {
    const att = (k: "roll" | "pitch" | "yaw", gk: "roll" | "fpa" | "course", tkk: "roll" | "pitch" | "yaw"): Layer[] => {
      const L: Layer[] = [];
      if (layers.truth) L.push({ name: "truth", t: d.t, y: d[k], color: C.truth });
      if (layers.ins) L.push({ name: "IMU only (gyro)", t: d.t, y: ins[k], color: C.ins, width: 1.3 });
      if (layers.gps) L.push({ name: "from GPS velocity", t: gt, y: gv(g[gk]), color: C.gps, mode: "markers", size: 3 });
      if (layers.nav) L.push({ name: "onboard (IMU + GPS)", t: d.t, y: nav[k], color: C.nav, width: 1.4 });
      if (layers.track) L.push({ name: "from track velocity", t: d.t, y: tk[tkk], color: C.track, width: 1.2 });
      return L;
    };
    const it = res.imu.t;
    const sig = (k: "fx" | "fy" | "fz" | "wx" | "wy" | "wz"): Layer[] => [
      { name: "IMU measured", t: it, y: res.imu[k], color: C.ins, width: 1 },
      { name: "true", t: it, y: res.imu[`${k}_true`], color: C.truth, width: 1.6 },
    ];
    const one = (y: number[], name = "truth"): Layer[] => [{ name, t: d.t, y, color: C.truth }];
    // errors: same quantity, same log scale for every source, so they can be compared directly
    const pos = (k: "err_h" | "err_v"): Layer[] => {
      const L: Layer[] = [];
      if (layers.ins) L.push({ name: "IMU only", t: d.t, y: ins[k].map((v) => Math.max(Math.abs(v), 0.01)), color: C.ins });
      if (layers.gps) L.push({ name: "GPS", t: gt, y: gv(g[k]).map((v) => Math.max(Math.abs(v), 0.01)), color: C.gps, width: 1 });
      if (layers.nav) L.push({ name: "onboard (IMU + GPS)", t: d.t, y: nav[k].map((v) => Math.max(Math.abs(v), 0.01)), color: C.nav, width: 1.4 });
      if (layers.track) L.push({ name: "ground tracker", t: d.t, y: tk[k].map((v) => (v == null ? null : Math.max(Math.abs(v), 0.01))), color: C.track, width: 1.2 });
      fused.forEach((f) => L.push({ name: f.name, t: d.t, y: f.e[k].map((v) => (v == null ? null : Math.max(Math.abs(v), 0.01))), color: f.color, width: 1.2 }));
      return L;
    };
    /** one layer per radar: measured (dots) and the true value at the same instants (line) */
    const raw = (k: "r" | "az" | "el" | "rdot", scale = 1): Layer[] => byR.flatMap((ix, j) => [
      ...(layers.truth ? [{ name: j === 0 ? "true" : `R${j + 1} true`, legend: j === 0, t: ix.map((i) => rm.t[i]), y: ix.map((i) => rm[`${k}_true`][i] * scale), color: C.truth, width: 1 }] : []),
      { name: `R${j + 1}`, t: ix.map((i) => rm.t[i]), y: ix.map((i) => rm[k][i] * scale), color: RADAR_COLORS[j], mode: "markers" as const, size: 3 },
    ]);
    const dof = res.tracker.stats.nis_dof;
    const [lo, hi] = CHI2_95[dof] ?? [0, 0];
    const wrap = (e: number) => (e > 180 ? e - 360 : e < -180 ? e + 360 : e);
    switch (bottom) {
      case "rates": return [
        { key: "p", title: "roll rate p", unit: "deg/s", layers: one(d.p) },
        { key: "q", title: "pitch rate q", unit: "deg/s", layers: one(d.q) },
        { key: "r", title: "yaw rate r", unit: "deg/s", layers: one(d.r) },
      ];
      case "motion": return [
        { key: "spd", title: "speed", unit: "m/s", layers: one(d.speed) },
        { key: "vz", title: "climb rate", unit: "m/s", layers: one(d.vz) },
        // load factor = |specific force| / g (1 in level flight, 1/cos(bank) in a level turn)
        { key: "n", title: "load factor", unit: "g", layers: one(d.ax.map((ax, i) => Math.hypot(ax, d.ay[i], d.az[i] + 9.80665) / 9.80665)) },
      ];
      case "accel": return [
        { key: "fx", title: "accel x (forward)", unit: "m/s²", layers: sig("fx") },
        { key: "fy", title: "accel y (right)", unit: "m/s²", layers: sig("fy") },
        { key: "fz", title: "accel z (down)", unit: "m/s²", layers: sig("fz") },
      ];
      case "gyro": return [
        { key: "wx", title: "gyro x (roll rate)", unit: "deg/s", layers: sig("wx") },
        { key: "wy", title: "gyro y (pitch rate)", unit: "deg/s", layers: sig("wy") },
        { key: "wz", title: "gyro z (yaw rate)", unit: "deg/s", layers: sig("wz") },
      ];
      case "radar": return [
        { key: "rr", title: "range", unit: "km", layers: raw("r", 0.001) },
        { key: "raz", title: "azimuth", unit: "deg", layers: raw("az"), wrap360: true },
        { key: "rel", title: "elevation", unit: "deg", layers: raw("el") },
      ];
      case "quality": return [
        { key: "rd", title: "range rate (Doppler)", unit: "m/s", layers: raw("rdot") },
        { key: "nis", title: `NIS per measurement (95 % band, ${dof} values)`, unit: "-", log: true, layers: [
          { name: "NIS", t: rm.t, y: rm.nis.map((v) => (v == null ? null : Math.max(v, 1e-3))), color: C.radar, mode: "markers", size: 3 },
          { name: "2.5 %", t: [0, dur], y: [lo, lo], color: "#94a3b8", dash: "dash", width: 1 },
          { name: "97.5 %", t: [0, dur], y: [hi, hi], color: "#94a3b8", dash: "dash", width: 1 },
        ] },
        res.meta.tracker_spec.model === "imm"
          ? { key: "mu", title: "IMM: maneuver model probability", unit: "-", yRange: [-0.05, 1.05], layers: [
            { name: "P(maneuver)", t: d.t, y: tk.mu_maneuver, color: C.track, width: 1.4 }] }
          : { key: "sig", title: "track uncertainty (1 sigma)", unit: "m", log: true, layers: [
            { name: "horizontal", t: d.t, y: tk.sig_h, color: C.track, width: 1.4 },
            { name: "vertical", t: d.t, y: tk.sig_v, color: "#fda4af", width: 1.2, dash: "dot" },
          ] },
      ];
      case "velocity": {
        // ground speed / climb rate: truth line, track line, GPS dots; error = |v_est - v_true| (3D)
        const gsT = d.vx.map((v, i) => Math.hypot(v, d.vy[i]));
        const rate = res.meta.display_rate_hz;
        const ti = (tt: number) => Math.min(Math.round(tt * rate), d.t.length - 1); // truth index at a time
        const L = (k: "gs" | "vz"): Layer[] => {
          const out: Layer[] = [];
          if (layers.truth) out.push({ name: "truth", t: d.t, y: k === "gs" ? gsT : d.vz, color: C.truth });
          if (layers.gps) out.push({ name: "GPS", t: gt, y: gv(k === "gs" ? g.vx.map((v, i) => Math.hypot(v, g.vy[i])) : g.vz), color: C.gps, mode: "markers", size: 3 });
          if (layers.nav) out.push({ name: "onboard (IMU + GPS)", t: d.t, y: k === "gs" ? nav.vx.map((v, i) => Math.hypot(v, nav.vy[i])) : nav.vz, color: C.nav, width: 1.4 });
          fused.forEach((f) => out.push({ name: f.name, t: d.t, y: k === "gs" ? f.e.vx.map((v, i) => (v == null || f.e.vy[i] == null ? null : Math.hypot(v, f.e.vy[i]!))) : f.e.vz, color: f.color, width: 1.2 }));
          if (layers.track) out.push({ name: "ground tracker", t: d.t, y: k === "gs" ? tk.vx.map((v, i) => (v == null || tk.vy[i] == null ? null : Math.hypot(v, tk.vy[i]!))) : tk.vz, color: C.track, width: 1.3 });
          return out;
        };
        const err: Layer[] = [];
        if (layers.gps) err.push({ name: "GPS", t: gt, y: gv(g.t.map((tt, i) => { const j = ti(tt); return Math.max(Math.hypot(g.vx[i] - d.vx[j], g.vy[i] - d.vy[j], g.vz[i] - d.vz[j]), 1e-3); })), color: C.gps, width: 1 });
        if (layers.nav) err.push({ name: "onboard (IMU + GPS)", t: d.t, y: nav.vx.map((v, i) => Math.max(Math.hypot(v - d.vx[i], nav.vy[i] - d.vy[i], nav.vz[i] - d.vz[i]), 1e-3)), color: C.nav, width: 1.3 });
        fused.forEach((f) => err.push({ name: f.name, t: d.t, y: f.e.vx.map((v, i) => (v == null ? null : Math.max(Math.hypot(v - d.vx[i], f.e.vy[i]! - d.vy[i], f.e.vz[i]! - d.vz[i]), 1e-3))), color: f.color, width: 1.2 }));
        if (layers.track) err.push({ name: "ground tracker", t: d.t, y: tk.vx.map((v, i) => (v == null ? null : Math.max(Math.hypot(v - d.vx[i], tk.vy[i]! - d.vy[i], tk.vz[i]! - d.vz[i]), 1e-3))), color: C.track, width: 1.2 });
        return [
          { key: "gs", title: "ground speed", unit: "m/s", layers: L("gs") },
          { key: "vz", title: "climb rate", unit: "m/s", layers: L("vz") },
          { key: "ve", title: "velocity error (3D)", unit: "m/s", log: true, layers: err },
        ];
      }
      case "prediction": {
        // solid: each filter's own result. dashed (moving with playback): its prediction from the
        // current time over the next tau seconds, p + v s for s in [0, tau], against the truth then.
        const rate = res.meta.display_rate_hz;
        const n = Math.max(1, Math.round(horizon * rate));
        const clip = (a: (number | null)[]) => a.map((v) => (v == null ? null : Math.max(v, 0.01)));
        const lg = (v: number) => Math.log10(Math.max(v, 0.01)); // shapes on a log axis use log10 values
        const path = (xs: number[], ys: number[]) => xs.map((x, q) => `${q ? "L" : "M"}${x},${ys[q]}`).join(" ");
        /** future window from the playback time: kind "h" | "v" (error, log axis) or "gs" (speed) */
        const future = (kind: "h" | "v" | "gs") => (t: number) => {
          const i = Math.min(Math.round(t * rate), d.t.length - 1);
          return predictors.flatMap(({ e, color }) => {
            const E = e as Est;
            const v = [E.x[i], E.y[i], E.z[i], E.vx[i], E.vy[i], E.vz[i]];
            if (v.some((q) => q == null)) return [];
            const [x, y, z, vx, vy, vz] = v as number[];
            const xs: number[] = [], ys: number[] = [];
            const step = Math.max(1, Math.floor(n / 40));
            for (let s = 0; s <= n && i + s < d.t.length; s += step) {
              const ts = s / rate, j = i + s;
              xs.push(d.t[j]);
              ys.push(kind === "gs" ? Math.hypot(vx, vy)
                : kind === "h" ? lg(Math.hypot(x + vx * ts - d.x[j], y + vy * ts - d.y[j])) : lg(Math.abs(z + vz * ts - d.z[j])));
            }
            if (xs.length < 2) return [];
            return [{ type: "path", xref: "x", yref: "y", path: path(xs, ys), line: { color, width: 1.2, dash: "dash" }, layer: "above" }];
          });
        };
        return [
          { key: "ph", title: `horizontal error: estimate, then ${horizon} s prediction (dashed)`, unit: "m", log: true, ahead: future("h"),
            layers: predictors.map((x) => ({ name: x.name, t: d.t, y: clip(x.e.err_h), color: x.color, width: 1.1 })) },
          { key: "pv", title: `vertical error: estimate, then ${horizon} s prediction (dashed)`, unit: "m", log: true, ahead: future("v"),
            layers: predictors.map((x) => ({ name: x.name, t: d.t, y: clip(x.e.err_v), color: x.color, width: 1.1 })) },
          { key: "pg", title: "ground speed", unit: "m/s", ahead: future("gs"), layers: [
            { name: "truth", t: d.t, y: d.t.map((_, i) => Math.hypot(d.vx[i], d.vy[i])), color: C.truth, width: 2 },
            ...predictors.map((x) => { const e = x.e as Est; return { name: x.name, t: d.t, y: e.vx.map((v, i) => (v == null || e.vy[i] == null ? null : Math.hypot(v, e.vy[i]!))), color: x.color, width: 1.1 }; }),
          ] },
        ];
      }
      case "consistency": {
        const est: { name: string; e: EstOut; color: string }[] = [
          ...(layers.nav ? [{ name: "onboard", e: res.fusion.onboard, color: C.nav }] : []),
          ...(layers.track ? [{ name: "ground tracker", e: res.fusion.tracker, color: C.track }] : []),
          ...fused,
        ];
        return [
          { key: "nees", title: "NEES (3 values: ideal mean 3, dashed = 95 % of single samples)", unit: "-", log: true, layers: [
            ...est.map((x) => ({ name: x.name, t: d.t, y: x.e.nees.map((v) => (v == null ? null : Math.max(v, 1e-3))), color: x.color, width: 1 })),
            { name: "2.5 %", t: [0, dur], y: [0.216, 0.216], color: "#64748b", dash: "dash", width: 1, legend: false },
            { name: "97.5 %", t: [0, dur], y: [9.35, 9.35], color: "#64748b", dash: "dash", width: 1, legend: false },
          ] },
          { key: "sig", title: "claimed horizontal uncertainty (1 sigma)", unit: "m", log: true, layers: est.map((x) => ({ name: x.name, t: d.t, y: x.e.sig_h, color: x.color, width: 1.3 })) },
          { key: "w", title: "covariance intersection: weight on onboard", unit: "-", yRange: [-0.05, 1.05], layers: [
            { name: "w (1 = onboard only)", t: d.t, y: res.fusion.ci.w_onboard ?? [], color: C.ci, width: 1.4 }] },
        ];
      }
      case "errors": return [
        { key: "eh", title: "horizontal position error", unit: "m", log: true, layers: pos("err_h") },
        { key: "ev", title: "vertical position error", unit: "m", log: true, layers: pos("err_v") },
        fused.length ? { key: "e3f", title: `${fused[0].name}: error vs its own 3 sigma`, unit: "m", log: true, layers: [
          { name: "horizontal error", t: d.t, y: fused[0].e.err_h.map((v) => (v == null ? null : Math.max(v, 0.01))), color: fused[0].color, width: 1.2 },
          { name: "3 sigma (filter's claim)", t: d.t, y: fused[0].e.sig_h.map((v) => (v == null ? null : 3 * v)), color: "#e2e8f0", dash: "dash", width: 1.2 },
        ] } : !layers.ins && !layers.nav && layers.track ? { key: "e3", title: "track error vs its own 3 sigma", unit: "m", log: true, layers: [
          { name: "horizontal error", t: d.t, y: tk.err_h.map((v) => (v == null ? null : Math.max(v, 0.01))), color: C.track, width: 1.2 },
          { name: "3 sigma (filter's claim)", t: d.t, y: tk.sig_h.map((v) => (v == null ? null : 3 * v)), color: "#e2e8f0", dash: "dash", width: 1.2 },
        ] } : { key: "ea", title: `roll / pitch / yaw error${layers.ins && !layers.nav ? " (IMU only)" : ""}`, unit: "deg", layers: [
          ...(layers.ins ? [
            { name: layers.nav ? "roll, IMU only" : "roll", t: d.t, y: ins.roll.map((v, i) => v - d.roll[i]), color: "#f472b6", width: 1.3 },
            { name: layers.nav ? "pitch, IMU only" : "pitch", t: d.t, y: ins.pitch.map((v, i) => v - d.pitch[i]), color: "#a78bfa", width: 1.3 },
            { name: layers.nav ? "yaw, IMU only" : "yaw", t: d.t, y: ins.yaw.map((v, i) => wrap(v - d.yaw[i])), color: "#facc15", width: 1.3 }] : []),
          ...(layers.nav ? [
            { name: "roll, IMU + GPS", t: d.t, y: nav.err_roll, color: "#f472b6", width: 1.6, dash: "dot" },
            { name: "pitch, IMU + GPS", t: d.t, y: nav.err_pitch, color: "#a78bfa", width: 1.6, dash: "dot" },
            { name: "yaw, IMU + GPS", t: d.t, y: nav.err_yaw, color: "#facc15", width: 1.6, dash: "dot" }] : []),
        ] },
      ];
      default: return [
        { key: "roll", title: "roll", unit: "deg", layers: att("roll", "roll", "roll") },
        { key: "pitch", title: "pitch", unit: "deg", layers: att("pitch", "fpa", "pitch") },
        { key: "yaw", title: "yaw (heading)", unit: "deg", layers: att("yaw", "course", "yaw"), wrap360: true },
      ];
    }
  }, [horizon, predictors, fused, bottom, layers, d, ins, nav, g, gt, gv, res.imu, res.tracker, tk, rm, byR, dur]);

  return (
    <div className="monitor">
      <div className="mon-grid">
        {topLeft ?? <VehicleView truth={d} vehicle={res.meta.vehicle_spec} cruiseAlt={res.meta.cruise_alt_m} phases={res.meta.phases} />}
        <Traj3D res={res} layers={layers} horizon={predictTab && showAhead ? horizon : null} />
        <TimePlot title="altitude" unit="m" layers={alt.L} duration={dur} yRange={alt.range} ahead={predictTab ? altAhead : undefined} />
        {panels.map((p) => <TimePlot key={p.key} title={p.title} unit={p.unit} layers={p.layers} duration={dur} wrap360={p.wrap360} yRange={p.yRange} log={p.log} ahead={predictTab && showAhead ? p.ahead : undefined} />)}
      </div>
      <PlaybackBar res={res} />
    </div>
  );
}
