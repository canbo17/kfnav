// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Mission tab: vehicle, route on the map, Fly. */
import { Plane, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Presets, RunResult } from "../api";
import MissionMap, { type ClickMode, type MapDim } from "../components/MissionMap";
import PlaybackBar from "../components/PlaybackBar";

export interface Mission {
  vehicle: string;
  route: [number, number][];
  overrides: Record<string, number>;
}

interface Props {
  presets: Presets;
  mission: Mission;
  setMission: (m: Mission) => void;
  res: RunResult | null;
  busy: boolean;
  error: string | null;
  onFly: () => void;
}

export default function MissionView({ presets, mission, setMission, res, busy, error, onFly }: Props) {
  const [mode, setMode] = useState<ClickMode>("stop");
  const [dim, setDim] = useState<MapDim>(() => (new URLSearchParams(location.search).get("map") === "3d" ? "3d" : "2d"));
  const [fitKey, setFitKey] = useState(mission.vehicle);
  const spec = presets.vehicles.find((v) => v.id === mission.vehicle)!;
  const val = (k: "cruise_alt" | "cruise_speed") => mission.overrides[k] ?? spec[k];
  const setOv = (k: string, v: number) => setMission({ ...mission, overrides: { ...mission.overrides, [k]: v } });
  const r = mission.route;
  const setRoute = (route: [number, number][]) => setMission({ ...mission, route });
  const fresh = res && res.meta.vehicle === mission.vehicle && JSON.stringify(res.route.latlon) === JSON.stringify(r);

  return (
    <div className="split">
      <aside className="side">
        <section>
          <h4>Vehicle</h4>
          <div className="seg">
            {presets.vehicles.map((v) => (
              <button key={v.id} className={v.id === mission.vehicle ? "on" : ""}
                onClick={() => { setMission({ vehicle: v.id, route: presets.missions[v.id], overrides: {} }); setFitKey(v.id + Date.now()); }}>{v.label}</button>
            ))}
          </div>
          <div className="ctl-grid">
            <label>cruise altitude (m)<input type="number" value={val("cruise_alt")} min={10} step={10} onChange={(e) => setOv("cruise_alt", Number(e.target.value))} /></label>
            <label>cruise speed (m/s)<input type="number" value={val("cruise_speed")} min={1} step={1} onChange={(e) => setOv("cruise_speed", Number(e.target.value))} /></label>
          </div>
          <p className="hint">{spec.kind === "quad" ? "Multirotor: vertical take-off, tilts into its acceleration, stops and descends over the destination." : `Fixed-wing: take-off run, climb at ${spec.climb_rate} m/s, banks up to ${spec.max_bank_deg}° in turns, glide-slope descent and landing.`}</p>
        </section>
        <section>
          <h4>Route</h4>
          <div className="row">
            <span className="muted small">map click sets</span>
            <div className="seg small">
              {(["stop", "departure", "arrival"] as ClickMode[]).map((m) => <button key={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>{m}</button>)}
            </div>
          </div>
          <div className="wp-list">
            {r.map(([la, lo], i) => {
              const kind = i === 0 ? "D" : i === r.length - 1 ? "A" : `S${i}`;
              return (
                <div className="wp" key={i}>
                  <span className={`mk mk-${i === 0 ? "dep" : i === r.length - 1 ? "dst" : "wp"} inline`}>{kind}</span>
                  <input type="number" step={0.001} value={la} title="latitude (deg)" onChange={(e) => { const q = [...r]; q[i] = [Number(e.target.value), lo]; setRoute(q); }} />
                  <input type="number" step={0.001} value={lo} title="longitude (deg)" onChange={(e) => { const q = [...r]; q[i] = [la, Number(e.target.value)]; setRoute(q); }} />
                  {i > 0 && i < r.length - 1
                    ? <button className="icon-btn" title="remove this stop" onClick={() => setRoute(r.filter((_, j) => j !== i))}><Trash2 size={13} /></button>
                    : <span style={{ width: 28 }} />}
                </div>
              );
            })}
          </div>
          <div className="row">
            <button className="btn small ghost" onClick={() => { setRoute(presets.missions[mission.vehicle]); setFitKey(String(Date.now())); }}><RotateCcw size={13} /> default route</button>
            <button className="btn small ghost" onClick={() => setFitKey(String(Date.now()))}>zoom to route</button>
          </div>
          <p className="hint">D = departure, S1, S2 ... = stops the route passes over (in order), A = arrival. Click the map to add a stop before the arrival; drag any marker to move it.</p>
        </section>
        <section>
          <button className="btn primary wide" disabled={busy} onClick={onFly}><Plane size={15} /> {busy ? "Computing..." : "Fly"}</button>
          {error && <p className="error">{error}</p>}
          {res && (
            <div className={`kv ${fresh ? "" : "stale"}`}>
              <span>route</span><b>{(res.meta.route_len_m / 1000).toFixed(2)} km</b>
              <span>flight time</span><b>{Math.floor(res.meta.duration_s / 60)} min {Math.round(res.meta.duration_s % 60)} s</b>
              <span>cruise altitude</span><b>{res.meta.cruise_alt_m.toFixed(0)} m</b>
              <span>samples</span><b>{res.meta.samples.toLocaleString()} @ {res.meta.truth_rate_hz} Hz</b>
              <span>compute</span><b>{res.meta.timing_ms.total.toFixed(0)} ms</b>
            </div>
          )}
          {res && !fresh && <p className="hint">Route or vehicle changed since this flight: press Fly again.</p>}
          {res?.meta.notes.map((n) => <p key={n} className="warn-text">{n}</p>)}
        </section>
      </aside>
      <main className="map-col">
        <div className="map-main">
          <MissionMap route={r} flown={fresh ? res.truth : null} mode={mode} onChange={setRoute} fitKey={fitKey} dim={dim} />
          <div className="map-tools">
            <div className="seg small">
              <button className={dim === "2d" ? "on" : ""} onClick={() => setDim("2d")} title="flat map, north up">2D</button>
              <button className={dim === "3d" ? "on" : ""} onClick={() => setDim("3d")} title="terrain and the flight path at altitude; right-drag (or ctrl-drag) to tilt / rotate">3D</button>
            </div>
          </div>
        </div>
        {res && fresh && <PlaybackBar res={res} />}
      </main>
    </div>
  );
}
