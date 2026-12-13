// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Flight tab side panel: collapsible Truth / IMU / GPS / Display sections (skills.md 2). */
import { ChevronRight, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { ImuParam, Presets, RunResult, SensorConfig } from "../api";
import { ab } from "../components/Abbr";
import { mem } from "../lib/mem";
import { predict, useHorizon, usePredictShown } from "../lib/predict";
import { BOTTOM_LABEL, bottomOptions, COLORS, LAYER_LABEL, type Bottom, type LayerKey, type Layers } from "../lib/layers";

/** A side-panel section that folds; open/closed is remembered for this page load. */
export function Collapse({ id, title, badge, children, start = true }: { id: string; title: ReactNode; badge?: ReactNode; children: ReactNode; start?: boolean }) {
  const [open, setOpen] = useState(() => { const v = mem.getItem(`kfnav.fold.${id}`); return v === null ? start : v === "1"; });
  const toggle = () => { const v = !open; setOpen(v); mem.setItem(`kfnav.fold.${id}`, v ? "1" : "0"); };
  return (
    <section className={`fold ${open ? "open" : ""}`}>
      <button className="fold-head" onClick={toggle} aria-expanded={open}>
        <ChevronRight size={14} className="fold-chev" /><h4>{ab(title)}</h4>{badge}
      </button>
      {open && <div className="fold-body">{ab(children)}</div>}
    </section>
  );
}

export function Switch({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: ReactNode; hint?: string }) {
  return (
    <label className="toggle" title={hint}>
      <span>{label}</span>
      <span className="switch"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span /></span>
    </label>
  );
}

export function Num({ label, value, set, step = 1, min = 0, title }: { label: string; value: number; set: (v: number) => void; step?: number; min?: number; title?: string }) {
  return (
    <label title={title}>{label}
      <input type="number" value={value} step={step} min={min} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set(v); }} />
    </label>
  );
}

export const Noise = ({ on }: { on: boolean }) => <span className={`tag ${on ? "running" : "ok"}`}>{on ? "noisy" : "perfect"}</span>;
const fmtM = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(1)} m`);

const IMU_FIELDS: { k: ImuParam; label: string; step: number; title: string }[] = [
  { k: "accel_noise_ug", label: "accel noise µg/√Hz", step: 10, title: "white noise density: velocity random walk" },
  { k: "accel_bias_mg", label: "accel bias mg", step: 0.5, title: "turn-on bias (1 sigma, random per seed)" },
  { k: "accel_bias_rw_mg", label: "accel bias walk mg/√h", step: 0.05, title: "slow bias drift (random walk)" },
  { k: "gyro_arw_deg", label: "gyro noise °/√h", step: 0.05, title: "angle random walk" },
  { k: "gyro_bias_degh", label: "gyro bias °/h", step: 1, title: "turn-on bias (1 sigma)" },
  { k: "gyro_bias_rw_degh", label: "gyro bias walk °/h/√h", step: 0.5, title: "slow bias drift (random walk)" },
];

interface Props {
  presets: Presets; cfg: SensorConfig; setCfg: (c: SensorConfig) => void; res: RunResult;
  layers: Layers; setLayers: (l: Layers) => void; bottom: Bottom; setBottom: (b: Bottom) => void;
}

/** Layer switches + bottom-row choice (the choices follow the layers that are on). */
export function DisplaySection({ keys, layers, setLayers, bottom, setBottom }: { keys: LayerKey[]; layers: Layers; setLayers: (l: Layers) => void; bottom: Bottom; setBottom: (b: Bottom) => void }) {
  const opts = bottomOptions(layers);
  const horizon = useHorizon();
  const shown = usePredictShown();
  const canPredict = layers.nav || layers.track || layers.central || layers.t2t || layers.ci;
  return (
    <Collapse id="display" title="Display">
      {keys.map((k) => (
        <label key={k} className="toggle">
          <span><span className="swatch" style={{ background: COLORS[k] }} />{LAYER_LABEL[k]}</span>
          <span className="switch"><input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} /><span /></span>
        </label>
      ))}
      <div className="bottom-pick">
        <span className="muted small">bottom row</span>
        <div className="seg small">{opts.map((o) => <button key={o} className={bottom === o ? "on" : ""} onClick={() => setBottom(o)}>{BOTTOM_LABEL[o]}</button>)}</div>
      </div>
      {canPredict && (
        <div className="row ahead-row">
          <Switch label="show prediction ahead (dashed)" on={shown} set={predict.setShow} hint="each estimate's constant-velocity prediction from the playback time, in its own colour" />
          <Num label="ahead (s)" value={horizon} step={1} min={0.1} set={predict.set} title="10 s = 10 radar scans at 1 Hz = 100 display samples" />
        </div>
      )}
      {bottom === "prediction" && (
        <>
          <p className="hint">At every moment each filter predicts where the aircraft will be <b>{horizon} s</b> later using its own state function (position + velocity x time, the constant-velocity model), with no new measurement. Bottom row: the predicted altitude against the true altitude when that time comes, then the horizontal and vertical prediction errors against the truth, with a "no model" reference (assume it stays where it is). The 3D plot draws each prediction as a dashed line and the true position at that time as a hollow blue dot.</p>
        </>
      )}
      {bottom === "errors" && <p className="hint">Errors: every source on the same logarithmic scale (each grid line is 10x), so metres and kilometres fit on one plot.</p>}
    </Collapse>
  );
}

export function FlightPanel({ presets, cfg, setCfg, res, layers, setLayers, bottom, setBottom }: Props) {
  const m = res.meta;
  const v = m.vehicle_spec;
  const grade = presets.imu_grades.find((g) => g.id === cfg.imu.grade)!;
  const ival = (k: ImuParam) => cfg.imu.overrides[k] ?? grade[k];
  const setImu = (p: Partial<SensorConfig["imu"]>) => setCfg({ ...cfg, imu: { ...cfg.imu, ...p } });
  const g = cfg.gps;
  const setG = (p: Partial<SensorConfig["gps"]>) => setCfg({ ...cfg, gps: { ...g, ...p } });
  const ins = res.ins;
  const end = ins.err_h.length - 1;
  const at60 = Math.min(Math.round(60 * m.display_rate_hz), end);
  const valid = res.gps.err_h.filter((_, i) => res.gps.valid[i]);
  const rms = (a: number[]) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / Math.max(a.length, 1));
  return (
    <>
      <DisplaySection keys={["truth", "ins", "nav", "gps"]} layers={layers} setLayers={setLayers} bottom={bottom} setBottom={setBottom} />

      <Collapse id="imu" title="IMU (onboard)" badge={<Noise on={cfg.imu.noise} />}>
        <p className="hint">Three accelerometers and three gyros fixed to the airframe (x forward, y right wing, z down), 100 Hz. Each sample is a velocity and angle increment, as real IMUs output.</p>
        <Switch label="IMU noise" on={cfg.imu.noise} set={(x) => setImu({ noise: x })} hint="off = perfect sensors" />
        <label className="ctl-full">grade
          <select value={cfg.imu.grade} onChange={(e) => setImu({ grade: e.target.value, overrides: {} })}>
            {presets.imu_grades.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
        <div className={`ctl-grid ${cfg.imu.noise ? "" : "dim"}`}>
          {IMU_FIELDS.map((f) => <Num key={f.k} label={f.label} value={ival(f.k)} step={f.step} title={f.title} set={(x) => setImu({ overrides: { ...cfg.imu.overrides, [f.k]: x } })} />)}
        </div>
        <div className="kv">
          <span>IMU-only error after 1 min</span><b>{fmtM(ins.err_h[at60])}</b>
          <span>IMU-only error at the end</span><b>{fmtM(ins.err_h[end])}</b>
        </div>
        <p className="hint">Integrating the IMU alone, every error grows: an accelerometer bias as t², a gyro bias as t³ (a tilted platform leaks gravity into the horizontal). That is why it is aided by GPS.</p>
      </Collapse>

      <Collapse id="nav" title="IMU + GPS (Kalman filter)">
        <p className="hint">The onboard navigation filter. The IMU runs it at 100 Hz (<b>predict</b>); each GPS fix <b>corrects</b> it. It also estimates what is wrong with the sensors (gyro and accelerometer biases, the attitude tilt, the slow GPS wander: 18 numbers) and removes them, so it keeps the IMU's smoothness and the GPS's long-term accuracy.</p>
        <div className="kv">
          <span>RMS error horizontal</span><b>{fmtM(res.nav.stats.rms_h ?? NaN)}</b>
          <span>RMS error vertical</span><b>{fmtM(res.nav.stats.rms_v ?? NaN)}</b>
          <span>mean NIS (ideal {res.nav.stats.nis_dof})</span><b>{(res.nav.stats.mean_nis ?? NaN).toFixed(2)}</b>
        </div>
        <div className="sub-h">Filter tuning (what it assumes, not what the sensors do)</div>
        <div className="ctl-grid">
          <Num label="IMU noise x" value={cfg.nav.q_scale} step={0.5} min={0.01} set={(x) => setCfg({ ...cfg, nav: { ...cfg.nav, q_scale: x } })} title="process noise Q: how much the filter distrusts its own IMU prediction" />
          <Num label="GPS noise x" value={cfg.nav.r_scale} step={0.5} min={0.01} set={(x) => setCfg({ ...cfg, nav: { ...cfg.nav, r_scale: x } })} title="measurement noise R: how much it distrusts each GPS fix" />
        </div>
        <Switch label="estimate sensor biases" on={cfg.nav.est_bias} set={(x) => setCfg({ ...cfg, nav: { ...cfg.nav, est_bias: x } })} hint="off: the gyro / accelerometer biases are never corrected" />
        <Switch label="estimate GPS wander" on={cfg.nav.est_wander} set={(x) => setCfg({ ...cfg, nav: { ...cfg.nav, est_wander: x } })} hint="off: the slow GPS wander is treated as white noise" />
        <p className="hint">Try: <b>GPS noise x 0.1</b> (trusts GPS too much: follows its noise, NIS explodes), <b>x 10</b> (smooth but slow to correct), <b>IMU noise x 0.01</b> (trusts the IMU too much: drifts away from GPS), <b>estimate sensor biases off</b> during a GPS outage (much faster drift), <b>GPS wander off</b> (the filter claims centimetres while it is metres off).</p>
        <p className="hint">Try a GPS outage (below): the filter coasts on the corrected IMU, its error and its own uncertainty grow slowly, and both snap back when GPS returns. Compare with the IMU-only curve.</p>
      </Collapse>

      <Collapse id="gps" title="GPS (onboard)" badge={<Noise on={g.noise} />}>
        <p className="hint">Position and velocity fixes at a low rate: fast white noise plus a slow wander over minutes. Vertical is worse than horizontal.</p>
        <Switch label="GPS noise" on={g.noise} set={(x) => setG({ noise: x })} />
        <div className={`ctl-grid ${g.noise ? "" : "dim"}`}>
          <Num label="rate Hz" value={g.rate_hz} step={1} min={0.1} set={(x) => setG({ rate_hz: x })} />
          <Num label="wander time s" value={g.gm_tau} step={30} set={(x) => setG({ gm_tau: x })} title="Gauss-Markov time constant" />
          <Num label="noise horiz m" value={g.sigma_h} step={0.5} set={(x) => setG({ sigma_h: x })} />
          <Num label="noise vert m" value={g.sigma_v} step={0.5} set={(x) => setG({ sigma_v: x })} />
          <Num label="wander horiz m" value={g.gm_sigma_h} step={0.5} set={(x) => setG({ gm_sigma_h: x })} />
          <Num label="wander vert m" value={g.gm_sigma_v} step={0.5} set={(x) => setG({ gm_sigma_v: x })} />
          <Num label="velocity noise m/s" value={g.sigma_vel_h} step={0.01} set={(x) => setG({ sigma_vel_h: x })} />
          <Num label="vert vel noise m/s" value={g.sigma_vel_v} step={0.01} set={(x) => setG({ sigma_vel_v: x })} />
        </div>
        <div className="sub-h">Outages (jamming, masking)</div>
        {g.outages.map(([s, d], i) => (
          <div className="row" key={i}>
            <label className="mini">from s<input type="number" value={s} step={10} style={{ width: 70 }} onChange={(e) => { const o = [...g.outages]; o[i] = [Number(e.target.value), d]; setG({ outages: o }); }} /></label>
            <label className="mini">for s<input type="number" value={d} step={10} style={{ width: 60 }} onChange={(e) => { const o = [...g.outages]; o[i] = [s, Number(e.target.value)]; setG({ outages: o }); }} /></label>
            <button className="icon-btn" title="remove" onClick={() => setG({ outages: g.outages.filter((_, j) => j !== i) })}><Trash2 size={13} /></button>
          </div>
        ))}
        <button className="btn small ghost" onClick={() => setG({ outages: [...g.outages, [Math.round(m.duration_s * 0.4), 60]] })}><Plus size={13} /> add outage</button>
        <div className="kv">
          <span>fixes</span><b>{valid.length} of {res.gps.t.length}</b>
          <span>RMS horizontal error</span><b>{rms(valid).toFixed(2)} m</b>
        </div>
        <p className="hint">Green dots on the attitude plots: roll, pitch and yaw derived from the GPS velocity alone (course, climb angle, and the coordinated-turn bank from how fast the course changes).</p>
      </Collapse>

      <Collapse id="noise-seed" title="Random seed" start={false}>
        <Num label="noise seed (all sensors)" value={cfg.seed} step={1} min={1} set={(x) => setCfg({ ...cfg, seed: Math.max(1, Math.round(x)) })} title="change for another random realisation" />
      </Collapse>

      <Collapse id="truth" title="Truth flight" start={false}>
        <div className="kv">
          <span>vehicle</span><b>{v.label}</b>
          <span>route</span><b>{(m.route_len_m / 1000).toFixed(2)} km</b>
          <span>duration</span><b>{m.duration_s.toFixed(0)} s</b>
          <span>cruise</span><b>{m.cruise_alt_m.toFixed(0)} m, {v.cruise_speed} m/s</b>
        </div>
        <p className="hint">The truth is what the vehicle really did. Motion is a 3DOF point mass; attitude is derived from its vectors.
          {v.kind === "quad"
            ? " Multirotor: yaw follows the direction of travel; roll and pitch tilt the thrust axis along the acceleration plus gravity."
            : " Fixed-wing: yaw = direction of the velocity, pitch = its climb angle, roll = coordinated-turn bank, tan(roll) = V x turn rate / g."}
          {" "}Vehicle view: cyan arrow = velocity, amber = acceleration, red / green dots = left / right.</p>
      </Collapse>
    </>
  );
}
