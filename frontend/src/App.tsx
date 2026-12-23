// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
import { Analytics } from "@vercel/analytics/react";
import { BookOpen, Crosshair, Home, Map as MapIcon, Plane, Radar, TrendingUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Presets, type RunResult, type SensorConfig } from "./api";
import { bottomOptions, NO_LAYERS, type Bottom, type Layers } from "./lib/layers";
import BrandName from "./components/BrandName";
import { clock } from "./lib/playback";
import GuideView from "./views/GuideView";
import HomeView from "./views/HomeView";
import MissionView, { type Mission } from "./views/MissionView";
import Monitor from "./views/Monitor";
import { FlightPanel } from "./views/SensorSides";
import TrackerMap from "./components/TrackerMap";
import TrackerPanel from "./views/TrackerSide";
import KfPanel from "./views/KfSide";
import PredictionPanel from "./views/PredictionSide";

type Tab = "home" | "mission" | "flight" | "tracker" | "kf" | "prediction" | "guide";
const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: "home", label: "Home", icon: <Home size={15} /> },
  { id: "mission", label: "Mission", icon: <MapIcon size={15} /> },
  { id: "flight", label: "Flight", icon: <Plane size={15} /> },
  { id: "tracker", label: "Tracker", icon: <Radar size={15} /> },
  { id: "kf", label: "Kalman Filter", icon: <Crosshair size={15} /> },
  { id: "prediction", label: "Prediction", icon: <TrendingUp size={15} /> },
  { id: "guide", label: "Guide", icon: <BookOpen size={15} /> },
];
const isTab = (x: string): x is Tab => TABS.some((t) => t.id === x);

export default function App() {
  const [tab, setTabState] = useState<Tab>(() => {
    const h = location.hash.slice(1);
    return isTab(h) ? h : ["imu", "gps"].includes(h) ? "flight" : "home"; // old links: IMU / GPS live in Flight now
  });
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
    flight: { ...NO_LAYERS, nav: true, gps: true }, tracker: { ...NO_LAYERS, radar: true, track: true },
    kf: { ...NO_LAYERS, nav: true, track: true, central: true, t2t: true },
    prediction: { ...NO_LAYERS, truth: true, nav: true, track: true, central: true },
  });
  const layers = layersBy[tab] ?? NO_LAYERS;
  const setLayers = (l: Layers) => setLayersBy({ ...layersBy, [tab]: l });
  const [bottomBy, setBottomBy] = useState<Partial<Record<Tab, Bottom>>>({ tracker: "errors", kf: "errors" });
  // the choice falls back to attitude when its layer is switched off
  const bottom: Bottom = (() => {
    if (tab === "prediction") return "prediction";
    const b = bottomBy[tab] ?? "attitude"; return bottomOptions(layers, tab).includes(b) ? b : "attitude";
  })();
  const setBottom = (b: Bottom) => setBottomBy({ ...bottomBy, [tab]: b });
  const seq = useRef(0);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  /** mode "fly": new flight from the Mission tab; "sensors": same flight, new sensor settings
   *  (keeps the playback time and play state) */
  const run = useCallback(async (m: Mission, s: SensorConfig, mode: "init" | "fly" | "sensors") => {
    const my = ++seq.current;
    setBusy(true); setError(null);
    try {
      const r = await api.run({ vehicle: m.vehicle, route: m.route, vehicle_overrides: m.overrides, seed: s.seed, imu: s.imu, gps: s.gps, tracker: s.tracker, nav: s.nav,
        fusion: { ...s.fusion, central: tabRef.current === "kf" || tabRef.current === "prediction" } }); // the extra filter only where it is shown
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
      const s: SensorConfig = { seed: 1, imu: { noise: true, grade: p.default_imu_grade, overrides: {} }, gps: { noise: true, ...p.gps_default },
        tracker: { noise: true, radars: null, mast_m: 10, radar: p.radar_default, tracker: p.tracker_default },
        nav: p.nav_default, fusion: { gps: true, radar: true } };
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

  // the centralized filter is only computed for the Kalman Filter tab: fetch it on arrival
  useEffect(() => {
    if ((tab === "kf" || tab === "prediction") && res && !res.fusion.config.central && mission && sensors) void run(mission, sensors, "sensors");
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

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
    switch (tab) {
      case "flight": return <FlightPanel presets={presets} cfg={sensors} setCfg={setSensors} res={res} layers={layers} setLayers={setLayers} bottom={bottom} setBottom={setBottom} />;
      case "tracker": return <TrackerPanel cfg={sensors} setCfg={setSensors} res={res} layers={layers} setLayers={setLayers} bottom={bottom} setBottom={setBottom} />;
      case "prediction": return <PredictionPanel res={res} layers={layers} setLayers={setLayers} />;
      case "kf": return <KfPanel cfg={sensors} setCfg={setSensors} res={res} layers={layers} setLayers={setLayers} bottom={bottom} setBottom={setBottom} />;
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
      {tab === "home" ? (
        <HomeView onTry={() => setTab("mission")} onGuide={() => setTab("guide")} />
      ) : offline ? (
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
          <aside className="side">{error && <div className="err-box">Last change failed: {error}</div>}{side}</aside>
          <Monitor res={res} layers={layers} bottom={bottom} predictTab={tab === "prediction"}
            topLeft={tab === "tracker" && sensors ? <TrackerMap res={res} layers={layers} radars={sensors.tracker.radars} onRadars={(r) => setSensors({ ...sensors, tracker: { ...sensors.tracker, radars: r } })} /> : undefined} />
        </div>
      )}
      <Analytics />
    </div>
  );
}
