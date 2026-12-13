// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
import { Pause, Play, RotateCcw } from "lucide-react";
import type { RunResult } from "../api";
import { at, clock } from "../lib/playback";
import { useClock } from "../lib/useThrottled";

const SPEEDS = [1, 2, 5, 10, 20, 50, 100, 200];
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function PlaybackBar({ res }: { res: RunResult }) {
  const t = useClock(15);
  const d = res.truth;
  const [i] = at(d.t, t);
  const dur = res.meta.duration_s;
  return (
    <div className="playback">
      <button className="icon-btn play" onClick={() => clock.toggle()} title="play / pause (space)">
        {clock.playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <button className="icon-btn" onClick={() => { clock.pause(); clock.seek(0); }} title="back to the start"><RotateCcw size={14} /></button>
      <span className="pb-time">{mmss(t)} / {mmss(dur)}</span>
      <input type="range" min={0} max={dur} step={dur / 2000} value={t} onChange={(e) => clock.seek(Number(e.target.value))} />
      <label className="mini">speed
        <select value={clock.speed} onChange={(e) => clock.setSpeed(Number(e.target.value))}>
          {SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
        </select>
      </label>
      <span className="tag">{res.meta.phases[d.phase[i]]}</span>
      <span className="pb-read">lat {d.lat[i].toFixed(5)} lon {d.lon[i].toFixed(5)}</span>
    </div>
  );
}
