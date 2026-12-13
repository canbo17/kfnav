// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** The only module that talks to the computation (skills.md 6). Transport "server" = FastAPI
 *  (development); "pyodide" (production, build step 6) will run kfnav.service in a web worker. */

export interface VehicleSpec {
  id: string; label: string; kind: "fixed_wing" | "quad";
  cruise_speed: number; cruise_alt: number; max_bank_deg: number; climb_rate: number;
  length_m: number; [k: string]: number | string;
}
export interface Presets {
  version: string; vehicles: VehicleSpec[]; default_vehicle: string;
  missions: Record<string, [number, number][]>; phases: string[];
}
export interface RunConfig {
  vehicle: string;
  route: [number, number][];
  vehicle_overrides?: Record<string, number>;
  truth_rate_hz?: number;
  display_rate_hz?: number;
}
export interface Truth {
  t: number[]; x: number[]; y: number[]; z: number[];
  vx: number[]; vy: number[]; vz: number[]; ax: number[]; ay: number[]; az: number[];
  speed: number[]; roll: number[]; pitch: number[]; yaw: number[];
  p: number[]; q: number[]; r: number[]; phase: number[]; lat: number[]; lon: number[];
}
export interface RunResult {
  meta: {
    version: string; vehicle: string; vehicle_spec: VehicleSpec; origin: [number, number];
    route_len_m: number; duration_s: number; cruise_alt_m: number; truth_rate_hz: number;
    display_rate_hz: number; samples: number; notes: string[]; phases: string[];
    timing_ms: Record<string, number>;
  };
  route: { latlon: [number, number][]; enu: [number, number][] };
  truth: Truth;
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/${path}`, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try { const j = await r.json(); if (j.detail) msg = String(j.detail); } catch { /* not JSON */ }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}

export const api = {
  health: () => call<{ app: string; version: string }>("health"),
  presets: () => call<Presets>("presets"),
  run: (cfg: RunConfig) => call<RunResult>("run", cfg),
};
