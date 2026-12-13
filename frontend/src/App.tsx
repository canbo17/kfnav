// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
import { BookOpen, Crosshair, Gauge, Map as MapIcon, Plane, Radar, Satellite } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Presets, type RunResult, type SensorConfig } from "./api";
import type { Bottom, Layers } from "./lib/layers";
import BrandName from "./components/BrandName";
import { clock } from "./lib/playback";
import GuideView from "./views/GuideView";
import MissionView, { type Mission } from "./views/MissionView";
import Monitor from "./views/Monitor";
import { ErrHint, GpsSide, ImuSide, LayerBox } from "./views/SensorSides";
import { ComingSide, FlightSide } from "./views/SidePanels";

type Tab = "mission" | "flight" | "imu" | "gps" | "radar" | "kf" | "guide";
const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: "mission", label: "Mission", icon: <MapIcon size={15} /> },
  { id: "flight", label: "Flight", icon: <Plane size={15} /> },
  { id: "imu", label: "IMU", icon: <Gauge size={15} /> },
  { id: "gps", label: "GPS", icon: <Satellite size={15} /> },
  { id: "radar", label: "Radar", icon: <Radar size={15} /> },
  { id: "kf", label: "Kalman Filter", icon: <Crosshair size={15} /> },
  { id: "guide", label: "Guide", icon: <BookOpen size={15} /> },
];
const isTab = (x: string): x is Tab => TABS.some((t) => t.id === x);

export default function App() {
  const [tab, setTabState] = useState<Tab>(() => { const h = location.hash.slice(1); return isTab(h) ? h : "mission"; });
  const setTab = useCallback((t: Tab) => { setTabState(t); history.replaceState(null, "", `#${t}`); }, []);
  const [presets, setPresets] = useState<Presets | null>(null);
  const [offline, setOffline] = useState(false);
  const [mission, setMission] = useState<Mission | null>(null);
  const [res, setRes] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sensors, setSensors] = useState<SensorConfig | null>(null);
  // each tab remembers its own layer switches
  const [layersBy, setLayersBy] = useState<Partial<Record<Tab, Layers>>>({
    flight: { truth: true, ins: false, gps: false }, imu: { truth: true, ins: true, gps: true },
    gps: { truth: true, ins: false, gps: true }, radar: { truth: true, ins: false, gps: false },
    kf: { truth: true, ins: false, gps: true },
  });
  const layers = layersBy[tab] ?? { truth: true, ins: false, gps: false };
  const setLayers = (l: Layers) => setLayersBy({ ...layersBy, [tab]: l });
  const [bottom, setBottom] = useState<Partial<Record<Tab, Bottom>>>({ imu: "errors", gps: "attitude" });
  const seq = useRef(0);

  /** mode "fly": new flight from the Mission tab; "sensors": same flight, new sensor settings
   *  (keeps the playback time and play state) */
  const run = useCallback(async (m: Mission, s: SensorConfig, mode: "init" | "fly" | "sensors") => {
    const my = ++seq.current;
    setBusy(true); setError(null);
    try {
      const r = await api.run({ vehicle: m.vehicle, route: m.route, vehicle_overrides: m.overrides, seed: s.seed, imu: s.imu, gps: s.gps });
      if (my !== seq.current) return; // a newer request superseded this one
      if (mode !== "sensors") clock.pause();
      setRes(r);
      clock.load(r.meta.duration_s, mode === "sensors");
      // Fly stays on the Mission map: the vehicle marker flies the route (a sensor re-run keeps playing)
      if (mode === "fly") clock.play();
    } catch (e) { if (my === seq.current) setError((e as Error).message); } finally { if (my === seq.current) setBusy(false); }
  }, [setTab]);

  useEffect(() => {
    api.presets().then((p) => {
      setPresets(p);
      const m = { vehicle: p.default_vehicle, route: p.missions[p.default_vehicle], overrides: {} };
      const s: SensorConfig = { seed: 1, imu: { noise: true, grade: p.default_imu_grade, overrides: {} }, gps: { noise: true, ...p.gps_default } };
      setMission(m); setSensors(s);
      void run(m, s, "init");
    }).catch(() => setOffline(true));
  }, [run]);

  // sensor settings changed: re-run the same flight (debounced while typing)
  const firstSensors = useRef(true);
  useEffect(() => {
    if (!sensors || !mission) return;
    if (firstSensors.current) { firstSensors.current = false; return; }
    const id = window.setTimeout(() => void run(mission, sensors, "sensors"), 250);
    return () => clearTimeout(id);
  }, [sensors]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code === "Space" && !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(el.tagName)) { e.preventDefault(); clock.toggle(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const side = (() => {
    if (!res || !presets || !sensors) return null;
    const box = (opts: Bottom[]) => <LayerBox layers={layers} setLayers={setLayers} bottom={bottom[tab] ?? "attitude"} setBottom={(b) => setBottom({ ...bottom, [tab]: b })} options={opts} />;
    switch (tab) {
      case "flight": return <><FlightSide res={res} />{box(["attitude", "rates", "motion"])}</>;
      case "imu": return <><ImuSide presets={presets} cfg={sensors} setCfg={setSensors} res={res} />{box(["attitude", "accel", "gyro", "errors"])}<ErrHint /></>;
      case "gps": return <><GpsSide cfg={sensors} setCfg={setSensors} res={res} />{box(["attitude", "errors"])}<ErrHint /></>;
      case "radar": return <ComingSide step={3} title="Radar (Quality of State)" items={["radar site on the map, rate (default 1 Hz)", "radar noise on / off; range, azimuth, elevation, range-rate sigmas", "coverage: max range, min elevation, horizon, dropouts, outage windows", "panels: range / az / el / range-rate truth vs measured", "measurement points with their quality ellipses in 3D"]} />;
      case "kf": return <ComingSide step={4} title="Kalman filter" items={["F1 radar-only KF (constant velocity)", "F2 IMU-driven KF + radar (with accelerometer bias)", "F3 EKF on raw radar range / angles (step 5)", "tuning: Q, R, P0 scale knobs", "error vs time with +/-3 sigma, RMSE table, NIS / NEES consistency"]} />;
      default: return null;
    }
  })();

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand"><img src="/brand/cale-mark.png" alt="" /><BrandName /></div>
        <nav className="tabs">
          {TABS.map((t) => <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>{t.icon}{t.label}</button>)}
        </nav>
        <div className="top-right muted small">{busy && res ? "computing..." : ""} {presets ? `v${presets.version}` : ""}</div>
      </header>
      {offline ? (
        <div className="empty big">Backend not reachable. Start it with <code>kfnav serve</code> and reload.</div>
      ) : !presets || !mission ? (
        <div className="empty">Loading...</div>
      ) : tab === "mission" ? (
        <MissionView presets={presets} mission={mission} setMission={setMission} res={res} busy={busy} error={error} onFly={() => sensors && void run(mission, sensors, "fly")} />
      ) : tab === "guide" ? (
        <GuideView />
      ) : !res ? (
        <div className="empty">{busy ? "Computing the flight..." : "Plan a mission and press Fly."}</div>
      ) : (
        <div className="split">
          <aside className="side">{side}</aside>
          <Monitor res={res} layers={layers} bottom={bottom[tab] ?? "attitude"} />
        </div>
      )}
    </div>
  );
}
