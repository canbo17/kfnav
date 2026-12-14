// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Layer switches and colours shared by every monitor panel. */
export interface Layers { truth: boolean; ins: boolean; nav: boolean; gps: boolean; radar: boolean; track: boolean; central: boolean; t2t: boolean; ci: boolean }
export type LayerKey = keyof Layers;
export type Bottom = "attitude" | "rates" | "motion" | "accel" | "gyro" | "errors" | "radar" | "quality" | "velocity" | "consistency" | "prediction";
export const COLORS = { truth: "#38bdf8", ins: "#f59e0b", nav: "#fdba74", gps: "#34d399", meas: "#f472b6", radar: "#c084fc", track: "#f87171", central: "#e879f9", t2t: "#b8763e", ci: "#facc15" };
export const LAYER_LABEL: Record<LayerKey, string> = {
  truth: "truth", ins: "IMU only (dead reckoning, no GPS)", nav: "onboard KF (IMU + GPS)", gps: "GPS", radar: "radar measurements", track: "ground tracker KF (radar)",
  central: "central station KF (all raw data)", t2t: "track-to-track", ci: "covariance intersection",
};
export const BOTTOM_LABEL: Record<Bottom, string> = {
  attitude: "attitude", rates: "body rates", motion: "speed & load", accel: "accel", gyro: "gyro", errors: "errors",
  radar: "radar r / az / el", quality: "Doppler & quality", velocity: "velocity", consistency: "consistency (NEES)", prediction: "prediction ahead",
};
export const NO_LAYERS: Layers = { truth: true, ins: false, nav: false, gps: false, radar: false, track: false, central: false, t2t: false, ci: false };

/** Bottom-row choices follow what is shown: truth gives attitude / rates / motion, the IMU its
 *  raw signals, radar its raw measurements, and errors appear as soon as an estimate is on. */
export function bottomOptions(l: Layers, tab?: string): Bottom[] {
  if (tab === "prediction") return ["prediction"];
  const o: Bottom[] = ["attitude"];
  if (l.truth) o.push("rates", "motion");
  if (l.ins) o.push("accel", "gyro");
  if (l.radar) o.push("radar");
  if (l.radar || l.track) o.push("quality");
  const fused = l.central || l.t2t || l.ci;
  if (l.track || l.gps || l.nav || fused) o.push("velocity");
  if (l.ins || l.nav || l.gps || l.track || fused) o.push("errors");
  if (fused) o.push("consistency");
  return o;
}
/** one colour per radar site */
/** one colour per radar site (kept clear of truth blue, IMU orange, GPS green, track red) */
export const RADAR_COLORS = ["#c084fc", "#facc15", "#f472b6", "#94a3b8", "#818cf8", "#fef3c7"];
export const MAX_RADARS = RADAR_COLORS.length;
