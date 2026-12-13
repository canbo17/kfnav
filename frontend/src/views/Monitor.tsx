// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** The monitor (skills.md 2.1): top row vehicle view | 3D position | altitude; bottom row
 *  roll | pitch | yaw; playback bar. Sensor and filter layers are added in build steps 2-5. */
import { useMemo } from "react";
import type { RunResult } from "../api";
import PlaybackBar from "../components/PlaybackBar";
import TimePlot, { type Layer } from "../components/TimePlot";
import Traj3D from "../components/Traj3D";
import VehicleView from "../components/VehicleView";

const TRUTH = "#38bdf8";

export default function Monitor({ res }: { res: RunResult }) {
  const d = res.truth;
  const dur = res.meta.duration_s;
  const L = useMemo(() => {
    const one = (y: number[]): Layer[] => [{ name: "truth", t: d.t, y, color: TRUTH }];
    return { alt: one(d.z), roll: one(d.roll), pitch: one(d.pitch), yaw: one(d.yaw) };
  }, [d]);
  return (
    <div className="monitor">
      <div className="mon-grid">
        <VehicleView truth={d} vehicle={res.meta.vehicle_spec} cruiseAlt={res.meta.cruise_alt_m} phases={res.meta.phases} />
        <Traj3D res={res} />
        <TimePlot title="altitude" unit="m" layers={L.alt} duration={dur} />
        <TimePlot title="roll" unit="deg" layers={L.roll} duration={dur} />
        <TimePlot title="pitch" unit="deg" layers={L.pitch} duration={dur} />
        <TimePlot title="yaw (heading)" unit="deg" layers={L.yaw} duration={dur} wrap360 />
      </div>
      <PlaybackBar res={res} />
    </div>
  );
}
