// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Prediction tab side panel: how many samples ahead, the sample period, and a scoreboard of
 *  estimate vs prediction error for the three Kalman filters (onboard, ground tracker, central
 *  station). Prediction = the constant-velocity state function, p + v tau, no new measurement. */
import { useMemo } from "react";
import type { EstOut, RunResult } from "../api";
import { COLORS, type Bottom, type Layers } from "../lib/layers";
import { predError, predict, usePredictShown, usePredictVersion, type Est } from "../lib/predict";
import { Collapse, DisplaySection, Num, Switch } from "./SensorSides";

const PERIODS: { v: number; label: string }[] = [
  { v: 0.1, label: "0.1 s (display sample)" },
  { v: 0.2, label: "0.2 s (GPS fix)" },
  { v: 1, label: "1 s (radar scan)" },
];

const rms = (a: (number | null)[]) => {
  let s = 0, n = 0;
  for (const v of a) if (v != null && Number.isFinite(v)) { s += v * v; n++; }
  return n ? Math.sqrt(s / n) : null;
};
const f = (x: number | null) => (x == null ? "-" : x < 10 ? x.toFixed(2) : x.toFixed(0));
const noop = (_: Bottom) => {};

export default function PredictionPanel({ res, layers, setLayers }: { res: RunResult; layers: Layers; setLayers: (l: Layers) => void }) {
  usePredictVersion();
  const shown = usePredictShown();
  const n = predict.samples(), dt = predict.period(), tau = predict.get();
  const rows = useMemo(() => {
    const d = res.truth, rate = res.meta.display_rate_hz;
    const est: { name: string; e: EstOut; color: string }[] = [
      { name: "onboard KF", e: res.fusion.onboard, color: COLORS.nav },
      { name: "ground tracker KF", e: res.fusion.tracker, color: COLORS.track },
      ...(res.fusion.config.central ? [{ name: "central station KF", e: res.fusion.central, color: COLORS.central }] : []),
    ];
    return est.map((x) => {
      const p = predError(x.e as Est, d.x, d.y, d.z, d.t, tau, rate);
      return { ...x, eh: rms(x.e.err_h), ph: rms(p.eh), pv: rms(p.ev) };
    });
  }, [res, tau]);
  const hold = useMemo(() => {
    const d = res.truth;
    return rms(predError(res.fusion.onboard as Est, d.x, d.y, d.z, d.t, tau, res.meta.display_rate_hz, true).eh);
  }, [res, tau]);

  return (
    <>
      <DisplaySection tab="prediction" keys={["truth", "nav", "track", "central"]} layers={layers} setLayers={setLayers} bottom="prediction" setBottom={noop} />
      <Collapse id="pred-set" title="Predict ahead">
        <div className="pred-row">
          <Num label="samples ahead" value={n} step={1} min={1} set={predict.setSamples} />
          <label>sample period
            <select value={dt} onChange={(e) => predict.setPeriod(Number(e.target.value))}>
              {PERIODS.map((p) => <option key={p.v} value={p.v}>{p.label}</option>)}
            </select>
          </label>
        </div>
        <p className="hint">Horizon: {n} x {dt} s = <b>{+tau.toFixed(2)} s</b>{tau >= 300 ? " (capped at 300 s)" : ""}.</p>
        <Switch label="show live prediction (dashed)" on={shown} set={predict.setShow} hint="at the playback time, each filter's prediction drawn ahead in the altitude and 3D plots" />
        <p className="hint">Each filter's result is a solid line in its colour. From the playback time, its prediction for the next tau seconds is the same colour, dashed: it uses only the state now (position + velocity) and the constant-velocity state function, p + v x tau, with no new measurement, and the error plots compare it with the truth over that window. The window is short on a whole-flight axis: zoom in with the mouse wheel over the time axis.</p>
      </Collapse>
      <Collapse id="pred-score" title="Scoreboard (whole flight, RMS)">
        <table className="score">
          <thead><tr><th /><th title="RMS horizontal error of the filter's own estimate">estimate h. m</th><th title="RMS horizontal error of the prediction tau ahead">predicted h. m</th><th title="RMS vertical error of the prediction tau ahead">predicted v. m</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td><span className="swatch" style={{ background: r.color }} />{r.name}</td>
                <td>{f(r.eh)}</td><td>{f(r.ph)}</td><td>{f(r.pv)}</td>
              </tr>
            ))}
            <tr><td className="muted">no model (stays put)</td><td>-</td><td className="muted">{f(hold)}</td><td>-</td></tr>
          </tbody>
        </table>
        <p className="hint">The gap between "estimate" and "predicted" is what the motion model loses over the horizon: small in straight flight, large through turns and climb changes, where constant velocity is wrong. "No model" shows what knowing the velocity buys.</p>
      </Collapse>
    </>
  );
}
