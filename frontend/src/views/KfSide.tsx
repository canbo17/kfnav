// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Kalman Filter tab side panel: the three estimates (onboard, tracker, fused), the fusion
 *  methods, the aiding switches of the centralized filter, and a scoreboard. skills.md 5. */
import type { EstKey, RunResult, SensorConfig } from "../api";
import { Fragment } from "react";
import { COLORS, type Bottom, type Layers } from "../lib/layers";
import { Collapse, DisplaySection, Switch } from "./SensorSides";

interface Props {
  cfg: SensorConfig; setCfg: (c: SensorConfig) => void; res: RunResult;
  layers: Layers; setLayers: (l: Layers) => void; bottom: Bottom; setBottom: (b: Bottom) => void;
}

const ROWS: { k: EstKey; label: string; color: string; post?: boolean }[] = [
  { k: "onboard", label: "onboard KF", color: COLORS.nav },
  { k: "tracker", label: "ground tracker KF", color: COLORS.track },
  { k: "central", label: "central station KF", color: COLORS.central },
  { k: "t2t", label: "track-to-track", color: COLORS.t2t, post: true },
  { k: "ci", label: "cov. intersection", color: COLORS.ci, post: true },
];
const f = (x: number | null | undefined, d = 2) => (x == null ? "-" : x.toFixed(d));

export default function KfPanel({ cfg, setCfg, res, layers, setLayers, bottom, setBottom }: Props) {
  const fu = res.fusion;
  const setF = (p: Partial<SensorConfig["fusion"]>) => setCfg({ ...cfg, fusion: { ...cfg.fusion, ...p } });
  const pending = !fu.config.central;
  return (
    <>
      <DisplaySection tab="kf" keys={["truth", "nav", "track", "central"]} post={["t2t", "ci"]} layers={layers} setLayers={setLayers} bottom={bottom} setBottom={setBottom} />

      <Collapse id="kf-score" title="Scoreboard (whole flight)">
        <table className="score">
          <thead><tr><th /><th title="RMS horizontal position error">horiz. m</th><th title="RMS vertical position error">vert. m</th><th title="RMS velocity error">vel. m/s</th><th title="mean NEES, ideal 3">NEES</th></tr></thead>
          <tbody>
            {ROWS.map((r, ri) => {
              const s = fu[r.k].stats;
              const bad = s.mean_nees != null && (s.mean_nees > 6 || s.mean_nees < 1);
              return (
                <Fragment key={r.k}>
                {r.post && !ROWS[ri - 1]?.post && <tr key="post-h" className="grp"><td colSpan={5}>post-estimate fusion</td></tr>}
                <tr key={r.k}>
                  <td><span className="swatch" style={{ background: r.color }} />{r.label}</td>
                  <td>{f(s.rms_h)}</td><td>{f(s.rms_v)}</td><td>{f(s.rms_vel)}</td>
                  <td className={bad ? "warn" : ""}>{f(s.mean_nees, 1)}</td>
                </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {pending && <p className="hint">Computing the centralized filter...</p>}
        <p className="hint">NEES: the true position error measured in the filter's own uncertainty. An honest filter averages 3 (3 position values). Above about 6: overconfident. Below 1: too cautious. With errors that drift over minutes, one flight holds only a few independent samples, so the NEES of a single run is noisy: change the noise seed (Flight tab) to see it move.</p>
      </Collapse>

      <Collapse id="kf-central" title="Central station KF: inputs">
        <p className="hint">One filter, driven by the IMU, given every raw measurement: GPS fixes and each radar's range, angles and Doppler. The theoretical best: the reference for the post-estimate fusion.</p>
        <Switch label="GPS fixes" on={cfg.fusion.gps} set={(x) => setF({ gps: x })} hint="off = GPS denied (jammed for the whole flight)" />
        <Switch label="raw radar measurements" on={cfg.fusion.radar} set={(x) => setF({ radar: x })} />
        <p className="hint">Try GPS off: the IMU is now aided only by the ground radars. Or keep both and add a long GPS outage on the Flight tab: the onboard filter drifts, the centralized one hands over to the radars.</p>
      </Collapse>

      <Collapse id="kf-methods" title="Three Kalman filters, two ways to fuse">
        <p className="hint"><b>Onboard KF</b> (light orange): the aircraft's IMU + GPS filter. <b>Ground tracker KF</b> (red): the radar station's IMM tracker. <b>Central station KF</b> (magenta): one filter fed every raw measurement (IMU, GPS, radar).</p>
        <p className="hint"><b>Post-estimate fusion</b> is not a filter: at each instant it combines the two finished estimates (onboard and ground tracker, each position + velocity with its uncertainty). <b>Track-to-track</b> (dark brown) adds their information, right only if their errors are independent. <b>Covariance intersection</b> (navy blue) blends it so nothing is counted twice: never overconfident, a little pessimistic. The <b>consistency</b> row shows its weight on the onboard estimate.</p>
      </Collapse>
    </>
  );
}
