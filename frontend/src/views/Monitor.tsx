// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** The monitor (skills.md 2.1): top row vehicle view | 3D position | altitude; bottom row
 *  roll | pitch | yaw (or IMU signals / errors); playback bar. */
import { useMemo } from "react";
import type { RunResult } from "../api";
import PlaybackBar from "../components/PlaybackBar";
import TimePlot, { type Layer } from "../components/TimePlot";
import Traj3D from "../components/Traj3D";
import VehicleView from "../components/VehicleView";
import { COLORS as C, type Bottom, type Layers } from "../lib/layers";

interface Panel { key: string; title: string; unit: string; layers: Layer[]; wrap360?: boolean; yRange?: [number, number]; log?: boolean }

export default function Monitor({ res, layers, bottom }: { res: RunResult; layers: Layers; bottom: Bottom }) {
  const d = res.truth;
  const ins = res.ins;
  const g = res.gps;
  const dur = res.meta.duration_s;
  const gt = useMemo(() => g.t.filter((_, i) => g.valid[i]), [g]);
  const gv = useMemo(() => <T,>(a: T[]) => a.filter((_, i) => g.valid[i]), [g]);

  const alt = useMemo(() => {
    const L: Layer[] = [];
    if (layers.truth) L.push({ name: "truth", t: d.t, y: d.z, color: C.truth });
    if (layers.ins) L.push({ name: "IMU only", t: d.t, y: ins.z, color: C.ins, width: 1.3 });
    if (layers.gps) L.push({ name: "GPS", t: gt, y: gv(g.z), color: C.gps, mode: "markers", size: 3 });
    const top = Math.max(...d.z, 1);
    return { L, range: [-0.1 * top, 1.25 * top] as [number, number] };
  }, [d, ins, g, gt, gv, layers]);

  const panels: Panel[] = useMemo(() => {
    const att = (k: "roll" | "pitch" | "yaw", gk: "roll" | "fpa" | "course"): Layer[] => {
      const L: Layer[] = [];
      if (layers.truth) L.push({ name: "truth", t: d.t, y: d[k], color: C.truth });
      if (layers.ins) L.push({ name: "IMU only (gyro)", t: d.t, y: ins[k], color: C.ins, width: 1.3 });
      if (layers.gps) L.push({ name: "from GPS velocity", t: gt, y: gv(g[gk]), color: C.gps, mode: "markers", size: 3 });
      return L;
    };
    const it = res.imu.t;
    const sig = (k: "fx" | "fy" | "fz" | "wx" | "wy" | "wz"): Layer[] => [
      { name: "measured", t: it, y: res.imu[k], color: C.meas, width: 1 },
      { name: "true", t: it, y: res.imu[`${k}_true`], color: C.truth, width: 1.6 },
    ];
    const one = (y: number[], name = "truth"): Layer[] => [{ name, t: d.t, y, color: C.truth }];
    // errors: same quantity, same log scale for every source, so they can be compared directly
    const pos = (k: "err_h" | "err_v"): Layer[] => {
      const L: Layer[] = [];
      if (layers.ins) L.push({ name: "IMU only", t: d.t, y: ins[k].map((v) => Math.max(Math.abs(v), 0.01)), color: C.ins });
      if (layers.gps) L.push({ name: "GPS", t: gt, y: gv(g[k]).map((v) => Math.max(Math.abs(v), 0.01)), color: C.gps, width: 1 });
      return L;
    };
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
      case "errors": return [
        { key: "eh", title: "horizontal position error", unit: "m", log: true, layers: pos("err_h") },
        { key: "ev", title: "vertical position error", unit: "m", log: true, layers: pos("err_v") },
        { key: "ea", title: "IMU-only attitude error", unit: "deg", layers: layers.ins ? [
          { name: "roll", t: d.t, y: ins.roll.map((v, i) => v - d.roll[i]), color: "#f472b6", width: 1.3 },
          { name: "pitch", t: d.t, y: ins.pitch.map((v, i) => v - d.pitch[i]), color: "#a78bfa", width: 1.3 },
          { name: "yaw", t: d.t, y: ins.yaw.map((v, i) => wrap(v - d.yaw[i])), color: C.ins, width: 1.3 }] : [] },
      ];
      default: return [
        { key: "roll", title: "roll", unit: "deg", layers: att("roll", "roll") },
        { key: "pitch", title: "pitch", unit: "deg", layers: att("pitch", "fpa") },
        { key: "yaw", title: "yaw (heading)", unit: "deg", layers: att("yaw", "course"), wrap360: true },
      ];
    }
  }, [bottom, layers, d, ins, g, gt, gv, res.imu]);

  return (
    <div className="monitor">
      <div className="mon-grid">
        <VehicleView truth={d} vehicle={res.meta.vehicle_spec} cruiseAlt={res.meta.cruise_alt_m} phases={res.meta.phases} />
        <Traj3D res={res} layers={layers} />
        <TimePlot title="altitude" unit="m" layers={alt.L} duration={dur} yRange={alt.range} />
        {panels.map((p) => <TimePlot key={p.key} title={p.title} unit={p.unit} layers={p.layers} duration={dur} wrap360={p.wrap360} yRange={p.yRange} log={p.log} />)}
      </div>
      <PlaybackBar res={res} />
    </div>
  );
}
