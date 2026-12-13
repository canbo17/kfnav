// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** IMU and GPS controls, layer switches and bottom-row choice (build step 2). */
import { Plus, Trash2 } from "lucide-react";
import type { ImuParam, Presets, RunResult, SensorConfig } from "../api";
import { COLORS, LAYER_LABEL, type Bottom, type Layers } from "../lib/layers";

function Switch({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="toggle" title={hint}>
      <span>{label}</span>
      <span className="switch"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span /></span>
    </label>
  );
}

function Num({ label, value, set, step = 1, min = 0, title }: { label: string; value: number; set: (v: number) => void; step?: number; min?: number; title?: string }) {
  return (
    <label title={title}>{label}
      <input type="number" value={value} step={step} min={min} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set(v); }} />
    </label>
  );
}

export function LayerBox({ layers, setLayers, bottom, setBottom, options }: {
  layers: Layers; setLayers: (l: Layers) => void; bottom: Bottom; setBottom: (b: Bottom) => void; options: Bottom[];
}) {
  const names: Record<Bottom, string> = { attitude: "attitude", rates: "body rates", motion: "speed & load", accel: "accel", gyro: "gyro", errors: "errors" };
  return (
    <section>
      <h4>Show</h4>
      {(Object.keys(layers) as (keyof Layers)[]).map((k) => (
        <label key={k} className="toggle">
          <span><span className="swatch" style={{ background: COLORS[k] }} />{LAYER_LABEL[k]}</span>
          <span className="switch"><input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} /><span /></span>
        </label>
      ))}
      <div className="row"><span className="muted small">bottom row</span>
        <div className="seg small">{options.map((o) => <button key={o} className={bottom === o ? "on" : ""} onClick={() => setBottom(o)}>{names[o]}</button>)}</div>
      </div>
    </section>
  );
}

const IMU_FIELDS: { k: ImuParam; label: string; step: number; title: string }[] = [
  { k: "accel_noise_ug", label: "accel noise µg/√Hz", step: 10, title: "white noise density: velocity random walk" },
  { k: "accel_bias_mg", label: "accel bias mg", step: 0.5, title: "turn-on bias (1 sigma, random per seed)" },
  { k: "accel_bias_rw_mg", label: "accel bias walk mg/√h", step: 0.05, title: "slow bias drift (random walk)" },
  { k: "gyro_arw_deg", label: "gyro noise °/√h", step: 0.05, title: "angle random walk" },
  { k: "gyro_bias_degh", label: "gyro bias °/h", step: 1, title: "turn-on bias (1 sigma)" },
  { k: "gyro_bias_rw_degh", label: "gyro bias walk °/h/√h", step: 0.5, title: "slow bias drift (random walk)" },
];

export function ImuSide({ presets, cfg, setCfg, res }: { presets: Presets; cfg: SensorConfig; setCfg: (c: SensorConfig) => void; res: RunResult }) {
  const grade = presets.imu_grades.find((g) => g.id === cfg.imu.grade)!;
  const val = (k: ImuParam) => cfg.imu.overrides[k] ?? grade[k];
  const setImu = (p: Partial<SensorConfig["imu"]>) => setCfg({ ...cfg, imu: { ...cfg.imu, ...p } });
  const ins = res.ins;
  const end = ins.err_h.length - 1;
  const at60 = Math.min(Math.round(60 * res.meta.display_rate_hz), end);
  return (
    <>
      <section>
        <h4>Onboard IMU (strapdown)</h4>
        <p className="hint">Three accelerometers and three gyros fixed to the airframe (body axes: x forward, y right wing, z down), 100 Hz. Each sample is a velocity and angle increment, as real IMUs output.</p>
        <Switch label="IMU noise" on={cfg.imu.noise} set={(v) => setImu({ noise: v })} hint="off = perfect sensors" />
        <label className="ctl-full">grade
          <select value={cfg.imu.grade} onChange={(e) => setImu({ grade: e.target.value, overrides: {} })}>
            {presets.imu_grades.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </label>
        <div className={`ctl-grid ${cfg.imu.noise ? "" : "dim"}`}>
          {IMU_FIELDS.map((f) => <Num key={f.k} label={f.label} value={val(f.k)} step={f.step} title={f.title} set={(v) => setImu({ overrides: { ...cfg.imu.overrides, [f.k]: v } })} />)}
        </div>
        <Num label="noise seed" value={cfg.seed} step={1} min={1} set={(v) => setCfg({ ...cfg, seed: Math.max(1, Math.round(v)) })} title="change for another random realisation" />
      </section>
      <section>
        <h4>IMU alone (no GPS)</h4>
        <div className="kv">
          <span>position error after 1 min</span><b>{fmtM(ins.err_h[at60])}</b>
          <span>position error at the end</span><b>{fmtM(ins.err_h[end])}</b>
        </div>
        <p className="hint">Integrating the IMU twice gives position, and every error grows: an accelerometer bias as t², a gyro bias as t³ (a tilted platform leaks gravity into the horizontal). That is why the onboard computer aids the IMU with GPS. Set the bottom row to <b>errors</b> to watch it grow.</p>
      </section>
    </>
  );
}

const fmtM = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(1)} m`);

export function GpsSide({ cfg, setCfg, res }: { cfg: SensorConfig; setCfg: (c: SensorConfig) => void; res: RunResult }) {
  const g = cfg.gps;
  const setG = (p: Partial<SensorConfig["gps"]>) => setCfg({ ...cfg, gps: { ...g, ...p } });
  const valid = res.gps.err_h.filter((_, i) => res.gps.valid[i]);
  const rms = (a: number[]) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / Math.max(a.length, 1));
  return (
    <>
      <section>
        <h4>Onboard GPS receiver</h4>
        <p className="hint">Position and velocity fixes at a low rate. Errors: fast white noise plus a slow wander (satellite geometry, atmosphere) that drifts over minutes. Vertical is worse than horizontal.</p>
        <Switch label="GPS noise" on={g.noise} set={(v) => setG({ noise: v })} />
        <div className={`ctl-grid ${g.noise ? "" : "dim"}`}>
          <Num label="rate Hz" value={g.rate_hz} step={1} min={0.1} set={(v) => setG({ rate_hz: v })} />
          <Num label="wander time s" value={g.gm_tau} step={30} set={(v) => setG({ gm_tau: v })} title="Gauss-Markov time constant" />
          <Num label="noise horiz m" value={g.sigma_h} step={0.5} set={(v) => setG({ sigma_h: v })} />
          <Num label="noise vert m" value={g.sigma_v} step={0.5} set={(v) => setG({ sigma_v: v })} />
          <Num label="wander horiz m" value={g.gm_sigma_h} step={0.5} set={(v) => setG({ gm_sigma_h: v })} />
          <Num label="wander vert m" value={g.gm_sigma_v} step={0.5} set={(v) => setG({ gm_sigma_v: v })} />
          <Num label="velocity noise m/s" value={g.sigma_vel_h} step={0.01} set={(v) => setG({ sigma_vel_h: v })} />
          <Num label="vert vel noise m/s" value={g.sigma_vel_v} step={0.01} set={(v) => setG({ sigma_vel_v: v })} />
        </div>
      </section>
      <section>
        <h4>Outages (jamming, masking)</h4>
        {g.outages.map(([s, d], i) => (
          <div className="row" key={i}>
            <label className="mini">from s<input type="number" value={s} step={10} style={{ width: 70 }} onChange={(e) => { const o = [...g.outages]; o[i] = [Number(e.target.value), d]; setG({ outages: o }); }} /></label>
            <label className="mini">for s<input type="number" value={d} step={10} style={{ width: 60 }} onChange={(e) => { const o = [...g.outages]; o[i] = [s, Number(e.target.value)]; setG({ outages: o }); }} /></label>
            <button className="icon-btn" onClick={() => setG({ outages: g.outages.filter((_, j) => j !== i) })}><Trash2 size={13} /></button>
          </div>
        ))}
        <button className="btn small ghost" onClick={() => setG({ outages: [...g.outages, [Math.round(res.meta.duration_s * 0.4), 60]] })}><Plus size={13} /> add outage</button>
        <p className="hint">No fixes inside an outage. Later the Kalman filter will coast on the IMU through it.</p>
      </section>
      <section>
        <h4>This run</h4>
        <div className="kv">
          <span>fixes</span><b>{valid.length} of {res.gps.t.length}</b>
          <span>RMS horizontal error</span><b>{rms(valid).toFixed(2)} m</b>
        </div>
        <p className="hint">Green dots on the roll, pitch and yaw plots: attitude derived from the GPS velocity alone. Yaw = course over ground, pitch = climb angle, roll = coordinated-turn bank from how fast the course changes (noisier: it differentiates the velocity).</p>
      </section>
    </>
  );
}

export function ErrHint() {
  return <p className="hint">Bottom row <b>errors</b>: position errors of every source on the same logarithmic scale (each grid line is 10x), so metres and kilometres fit on one plot. Switch a layer on to add its curve.</p>;
}
