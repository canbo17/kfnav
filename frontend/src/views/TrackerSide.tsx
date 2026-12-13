// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Tracker tab side panel: radar network (sites, measurement noise, coverage), the tracker EKF
 *  tuning, run statistics, display. skills.md 4.2. */
import { RotateCcw, Trash2 } from "lucide-react";
import type { RadarSpec, RunResult, SensorConfig, TrackerSpec } from "../api";
import { MAX_RADARS, RADAR_COLORS, type Bottom, type Layers } from "../lib/layers";
import { Collapse, DisplaySection, Noise, Num, Switch } from "./SensorSides";

interface Props {
  cfg: SensorConfig; setCfg: (c: SensorConfig) => void; res: RunResult;
  layers: Layers; setLayers: (l: Layers) => void; bottom: Bottom; setBottom: (b: Bottom) => void;
}

const f = (x: number | null, d = 1, u = " m") => (x == null ? "-" : `${x.toFixed(d)}${u}`);

export default function TrackerPanel({ cfg, setCfg, res, layers, setLayers, bottom, setBottom }: Props) {
  const tc = cfg.tracker;
  const set = (p: Partial<SensorConfig["tracker"]>) => setCfg({ ...cfg, tracker: { ...tc, ...p } });
  const setR = (p: Partial<RadarSpec>) => set({ radar: { ...tc.radar, ...p } });
  const setT = (p: Partial<TrackerSpec>) => set({ tracker: { ...tc.tracker, ...p } });
  const sites = res.tracker.sites;
  const st = res.tracker.stats;
  const nisOk = st.mean_nis != null && st.mean_nis > 0.6 * st.nis_dof && st.mean_nis < 1.5 * st.nis_dof;
  // editing the list starts from what the last run used (the default sites when none were set)
  const cur = (): [number, number][] => tc.radars ?? sites.map((s) => [s.lat, s.lon]);

  return (
    <>
      <DisplaySection keys={["truth", "radar", "track", "gps"]} layers={layers} setLayers={setLayers} bottom={bottom} setBottom={setBottom} />

      <Collapse id="radars" title="Radar network (ground)" badge={<Noise on={tc.noise} />}>
        <p className="hint">Ground radars watch the aircraft from outside: no access to its IMU or GPS. Each measures range, azimuth, elevation and range rate (Doppler) at its scan rate.
          On the map: <b>click</b> to add a radar (up to {MAX_RADARS}), <b>drag</b> to move one. Circles show the maximum range.</p>
        <Switch label="radar noise" on={tc.noise} set={(x) => set({ noise: x })} hint="off = perfect measurements (coverage and detection misses stay)" />
        {sites.map((s, i) => (
          <div className="row site-row" key={i}>
            <span className="swatch" style={{ background: RADAR_COLORS[i] }} />
            <span className="small">R{i + 1}</span>
            <span className="muted small mono">{s.lat.toFixed(4)}, {s.lon.toFixed(4)}</span>
            <button className="icon-btn" title="remove this radar" disabled={sites.length <= 1}
              onClick={() => set({ radars: cur().filter((_, j) => j !== i) })}><Trash2 size={13} /></button>
          </div>
        ))}
        {tc.radars && <button className="btn small ghost" onClick={() => set({ radars: null })}><RotateCcw size={13} /> default sites for this route</button>}
        <div className="sub-h">Measurement noise (1 sigma)</div>
        <div className={`ctl-grid ${tc.noise ? "" : "dim"}`}>
          <Num label="range m" value={tc.radar.sigma_r} step={1} set={(x) => setR({ sigma_r: x })} />
          <Num label="range rate m/s" value={tc.radar.sigma_rdot} step={0.1} set={(x) => setR({ sigma_rdot: x })} title="Doppler" />
          <Num label="azimuth mrad" value={tc.radar.sigma_az_mrad} step={0.5} set={(x) => setR({ sigma_az_mrad: x })} title="1 mrad = 1 m across the beam per km of range" />
          <Num label="elevation mrad" value={tc.radar.sigma_el_mrad} step={0.5} set={(x) => setR({ sigma_el_mrad: x })} />
        </div>
        <div className="sub-h">Scan and coverage</div>
        <div className="ctl-grid">
          <Num label="scan rate Hz" value={tc.radar.rate_hz} step={0.5} min={0.05} set={(x) => setR({ rate_hz: x })} />
          <Num label="detection prob." value={tc.radar.pd} step={0.05} set={(x) => setR({ pd: Math.min(1, Math.max(0, x)) })} title="chance a scan sees the target" />
          <Num label="max range km" value={tc.radar.max_range_km} step={10} set={(x) => setR({ max_range_km: x })} />
          <Num label="min elevation °" value={tc.radar.min_el_deg} step={0.1} set={(x) => setR({ min_el_deg: x })} title="below this the beam hits the ground" />
          <Num label="antenna height m" value={tc.mast_m} step={5} set={(x) => set({ mast_m: x })} title="radar horizon: higher sees farther" />
        </div>
        <p className="hint">A radar never measures the velocity vector: only the speed along its line of sight (Doppler). The tracker builds the full velocity from how the position moves between scans plus the Doppler of each radar; two radars at different angles see two different components. Bottom row <b>velocity</b> shows the result.</p>
        <p className="hint">Angle noise turns into metres that grow with range: 2 mrad is 20 m across the beam at 10 km, 200 m at 100 km. A second radar looking from another side pins that down.</p>
      </Collapse>

      <Collapse id="tracker" title="Tracker EKF">
        <p className="hint">The tracker only sees the dots. It assumes the aircraft flies at nearly constant velocity and treats every turn or climb as random acceleration of size <b>maneuver noise</b>. Each radar measurement corrects the guess through the radar geometry (an extended Kalman filter: the measurement is a nonlinear function of the position).</p>
        <div className="ctl-grid">
          <Num label="maneuver noise m/s²" value={tc.tracker.sigma_a} step={0.5} set={(x) => setT({ sigma_a: x })} title="process noise: small = smooth but lags in turns, large = follows turns but noisy" />
          <Num label="drop track after s" value={tc.tracker.drop_s} step={5} set={(x) => setT({ drop_s: x })} />
        </div>
        <Switch label="use Doppler" on={tc.tracker.use_doppler} set={(x) => setT({ use_doppler: x })} hint="range rate measures velocity along the line of sight directly" />
        <p className="hint">Try: maneuver noise 0.3 (the track overshoots every turn), 30 (it gets noisy), Doppler off (the velocity converges slower).</p>
      </Collapse>

      <Collapse id="trk-stats" title="This run">
        <div className="kv">
          <span>radar measurements</span><b>{st.measurements}</b>
          <span>time with a firm track</span><b>{(100 * st.tracked_frac).toFixed(0)} %</b>
          <span>coasting (no detection)</span><b>{(100 * st.coast_frac).toFixed(1)} %</b>
          <span>tracks started</span><b>{st.tracks_started}</b>
          <span>RMS error horizontal</span><b>{f(st.rms_h)}</b>
          <span>RMS error vertical</span><b>{f(st.rms_v)}</b>
          <span>mean NIS (ideal {st.nis_dof})</span><b className={nisOk ? "" : "warn"}>{f(st.mean_nis, 2, "")}</b>
        </div>
        <p className="hint"><b>NIS</b> (normalised innovation squared) checks the filter is honest: each measurement surprise divided by how surprised the filter expected to be. Averaged, it should be near the number of measured values ({st.nis_dof}). Much larger: the filter is overconfident (maneuver noise too small). Much smaller: too cautious.</p>
      </Collapse>
    </>
  );
}
