// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
import { BookOpen, Crosshair, Gauge, Map as MapIcon, Plane, Radar } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, type Presets, type RunResult } from "./api";
import BrandName from "./components/BrandName";
import { clock } from "./lib/playback";
import GuideView from "./views/GuideView";
import MissionView, { type Mission } from "./views/MissionView";
import Monitor from "./views/Monitor";
import { ComingSide, FlightSide } from "./views/SidePanels";

type Tab = "mission" | "flight" | "imu" | "radar" | "kf" | "guide";
const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: "mission", label: "Mission", icon: <MapIcon size={15} /> },
  { id: "flight", label: "Flight", icon: <Plane size={15} /> },
  { id: "imu", label: "IMU", icon: <Gauge size={15} /> },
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

  const fly = useCallback(async (m: Mission, go: boolean) => {
    setBusy(true); setError(null);
    try {
      const r = await api.run({ vehicle: m.vehicle, route: m.route, vehicle_overrides: m.overrides });
      clock.pause();
      setRes(r);
      clock.load(r.meta.duration_s);
      if (go) { setTab("flight"); clock.play(); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }, [setTab]);

  useEffect(() => {
    api.presets().then((p) => {
      setPresets(p);
      const m = { vehicle: p.default_vehicle, route: p.missions[p.default_vehicle], overrides: {} };
      setMission(m);
      void fly(m, false);
    }).catch(() => setOffline(true));
  }, [fly]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code === "Space" && !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(el.tagName)) { e.preventDefault(); clock.toggle(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const side = (() => {
    if (!res) return null;
    switch (tab) {
      case "flight": return <FlightSide res={res} />;
      case "imu": return <ComingSide step={2} title="IMU" items={["IMU noise on / off (master switch)", "grade preset: ideal, navigation, tactical, industrial MEMS, consumer MEMS", "white noise (VRW / ARW), turn-on bias, bias random walk, scale factor", "panels: accelerometer / gyro truth vs measured", "IMU-only dead reckoning drift, gyro-only attitude"]} />;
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
        <div className="top-right muted small">{presets ? `v${presets.version}` : ""}</div>
      </header>
      {offline ? (
        <div className="empty big">Backend not reachable. Start it with <code>kfnav serve</code> and reload.</div>
      ) : !presets || !mission ? (
        <div className="empty">Loading...</div>
      ) : tab === "mission" ? (
        <MissionView presets={presets} mission={mission} setMission={setMission} res={res} busy={busy} error={error} onFly={() => void fly(mission, true)} />
      ) : tab === "guide" ? (
        <GuideView />
      ) : !res ? (
        <div className="empty">{busy ? "Computing the flight..." : "Plan a mission and press Fly."}</div>
      ) : (
        <div className="split">
          <aside className="side">{side}</aside>
          <Monitor res={res} />
        </div>
      )}
    </div>
  );
}
