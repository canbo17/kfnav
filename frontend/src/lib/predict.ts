// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** k-step-ahead prediction with the filters' own state function (skills.md 5).
 *  Every estimate carries position p and velocity v; the trackers' motion model is "nearly constant
 *  velocity", so the prediction made at time t for t + tau is p(t) + v(t) tau, with no measurement
 *  in between. Comparing it with the truth at t + tau shows how far ahead the state is useful. */
import { useSyncExternalStore } from "react";

type N = (number | null)[];
export interface Est { x: N; y: N; z: N; vx: N; vy: N; vz: N }

let horizon = 10; // seconds (= 10 radar scans at 1 Hz, 100 display samples)
let show = true; // draw each estimate's prediction ahead (dashed) at the playback time
let version = 0;
const subs = new Set<() => void>();
const bump = () => { version++; subs.forEach((f) => f()); };
export const predict = {
  get: () => horizon,
  shown: () => show,
  set: (h: number) => { horizon = Math.max(0.1, Math.min(h, 300)); bump(); },
  setShow: (v: boolean) => { show = v; bump(); },
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};
export const useHorizon = () => useSyncExternalStore(predict.subscribe, predict.get);
export const usePredictShown = () => { useSyncExternalStore(predict.subscribe, () => version); return show; };

/** horizontal / vertical error of the tau-ahead prediction, plotted at the time it comes true
 *  (t + tau), against the truth at that time. "hold" = no motion model: assume it stays put. */
export function predError(e: Est, tx: number[], ty: number[], tz: number[], t: number[], tau: number, rate: number, hold = false) {
  const k = Math.round(tau * rate);
  const tt: number[] = [], eh: (number | null)[] = [], ev: (number | null)[] = [];
  for (let i = 0; i + k < t.length; i++) {
    const x = e.x[i], y = e.y[i], z = e.z[i], vx = e.vx[i], vy = e.vy[i], vz = e.vz[i];
    tt.push(t[i + k]);
    if (x == null || y == null || z == null || vx == null || vy == null || vz == null) { eh.push(null); ev.push(null); continue; }
    const s = hold ? 0 : tau;
    eh.push(Math.max(Math.hypot(x + vx * s - tx[i + k], y + vy * s - ty[i + k]), 0.01));
    ev.push(Math.max(Math.abs(z + vz * s - tz[i + k]), 0.01));
  }
  return { t: tt, eh, ev };
}
