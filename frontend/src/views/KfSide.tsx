// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Kalman Filter tab side panel: the three estimates (onboard, tracker, fused), the fusion
 *  methods, the aiding switches of the centralized filter, and a scoreboard. skills.md 5. */
import type { EstKey, RunResult, SensorConfig } from "../api";
import { COLORS, type Bottom, type Layers } from "../lib/layers";
import { Collapse, DisplaySection, Switch } from "./SensorSides";

interface Props {
  cfg: SensorConfig; setCfg: (c: SensorConfig) => void; res: RunResult;
  layers: Layers; setLayers: (l: Layers) => void; bottom: Bottom; setBottom: (b: Bottom) => void;
}

const ROWS: { k: EstKey; label: string; color: string }[] = [
  { k: "onboard", label: "onboard IMU + GPS", color: COLORS.nav },
  { k: "tracker", label: "ground tracker", color: COLORS.track },
  { k: "central", label: "centralized", color: COLORS.central },
  { k: "t2t", label: "track-to-track", color: COLORS.t2t },
  { k: "ci", label: "cov. intersection", color: COLORS.ci },
];
const f = (x: number | null | undefined, d = 2) => (x == null ? "-" : x.toFixed(d));

export default function KfPanel({ cfg, setCfg, res, layers, setLayers, bottom, setBottom }: Props) {
  const fu = res.fusion;
  const setF = (p: Partial<SensorConfig["fusion"]>) => setCfg({ ...cfg, fusion: { ...cfg.fusion, ...p } });
  const pending = !fu.config.central;
  return (
    <>
      <DisplaySection keys={["truth", "nav", "track", "central", "t2t", "ci"]} layers={layers} setLayers={setLayers} bottom={bottom} setBottom={setBottom} />

      <Collapse id="kf-score" title="Scoreboard (whole flight)">
        <table className="score">
          <thead><tr><th /><th title="RMS horizontal position error">horiz. m</th><th title="RMS vertical position error">vert. m</th><th title="RMS velocity error">vel. m/s</th><th title="mean NEES, ideal 3">NEES</th></tr></thead>
          <tbody>
            {ROWS.map((r) => {
              const s = fu[r.k].stats;
              const bad = s.mean_nees != null && (s.mean_nees > 6 || s.mean_nees < 1);
              return (
                <tr key={r.k}>
                  <td><span className="swatch" style={{ background: r.color }} />{r.label}</td>
                  <td>{f(s.rms_h)}</td><td>{f(s.rms_v)}</td><td>{f(s.rms_vel)}</td>
                  <td className={bad ? "warn" : ""}>{f(s.mean_nees, 1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {pending && <p className="hint">Computing the centralized filter...</p>}
        <p className="hint">NEES: the true position error measured in the filter's own uncertainty. An honest filter averages 3 (3 position values). Above about 6: overconfident. Below 1: too cautious. With errors that drift over minutes, one flight holds only a few independent samples, so the NEES of a single run is noisy: change the noise seed (Flight tab) to see it move.</p>
      </Collapse>

      <Collapse id="kf-central" title="Centralized filter: inputs">
        <p className="hint">One filter, driven by the IMU, given every raw measurement: GPS fixes and each radar's range, angles and Doppler. The theoretical best, the reference for the other two.</p>
        <Switch label="GPS fixes" on={cfg.fusion.gps} set={(x) => setF({ gps: x })} hint="off = GPS denied (jammed for the whole flight)" />
        <Switch label="raw radar measurements" on={cfg.fusion.radar} set={(x) => setF({ radar: x })} />
        <p className="hint">Try GPS off: the IMU is now aided only by the ground radars. Or keep both and add a long GPS outage on the Flight tab: the onboard filter drifts, the centralized one hands over to the radars.</p>
      </Collapse>

      <Collapse id="kf-methods" title="How the three estimates differ">
        <p className="hint"><b>Onboard</b> (light orange): the aircraft's own IMU + GPS filter. <b>Tracker</b> (red): the ground station's radar-only IMM tracker. Both are finished estimates with their own uncertainty.</p>
        <p className="hint"><b>Centralized</b> (magenta): one filter with all raw data (above). Best possible, but needs every raw measurement in one place.</p>
        <p className="hint"><b>Track-to-track</b> (brown): combine the two finished estimates, each weighted by the inverse of its uncertainty. Simple and common, but it assumes the two errors are independent; when they are not, it claims more certainty than it has.</p>
        <p className="hint"><b>Covariance intersection</b> (yellow): a safe blend for when the correlation is unknown. Never overconfident, a little pessimistic. The <b>consistency</b> bottom row shows how much it trusts the onboard estimate.</p>
      </Collapse>
    </>
  );
}
