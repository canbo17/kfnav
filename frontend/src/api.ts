// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** The only module that talks to the computation (skills.md 6). Transport "server" = FastAPI
 *  (development); "pyodide" (production, build step 6) will run kfnav.service in a web worker. */

export interface VehicleSpec {
  id: string; label: string; kind: "fixed_wing" | "quad";
  cruise_speed: number; cruise_alt: number; max_bank_deg: number; climb_rate: number;
  length_m: number; [k: string]: number | string;
}
export interface ImuGrade {
  id: string; label: string;
  accel_noise_ug: number; accel_bias_mg: number; accel_bias_rw_mg: number;
  gyro_arw_deg: number; gyro_bias_degh: number; gyro_bias_rw_degh: number;
}
export type ImuParam = Exclude<keyof ImuGrade, "id" | "label">;
export interface GpsSpec {
  rate_hz: number; sigma_h: number; sigma_v: number; gm_sigma_h: number; gm_sigma_v: number;
  gm_tau: number; sigma_vel_h: number; sigma_vel_v: number; outages: [number, number][];
}
export interface Presets {
  version: string; vehicles: VehicleSpec[]; default_vehicle: string;
  missions: Record<string, [number, number][]>; phases: string[];
  imu_grades: ImuGrade[]; default_imu_grade: string; gps_default: GpsSpec;
}
export interface SensorConfig {
  seed: number;
  imu: { noise: boolean; grade: string; overrides: Partial<Record<ImuParam, number>> };
  gps: { noise: boolean } & GpsSpec;
}
export interface RunConfig {
  vehicle: string;
  route: [number, number][];
  vehicle_overrides?: Record<string, number>;
  truth_rate_hz?: number;
  display_rate_hz?: number;
  seed?: number;
  imu?: SensorConfig["imu"];
  gps?: SensorConfig["gps"];
}
type N = (number | null)[];
export interface ImuOut {
  t: number[]; fx: number[]; fy: number[]; fz: number[]; fx_true: number[]; fy_true: number[]; fz_true: number[];
  wx: number[]; wy: number[]; wz: number[]; wx_true: number[]; wy_true: number[]; wz_true: number[];
}
export interface InsOut { x: number[]; y: number[]; z: number[]; roll: number[]; pitch: number[]; yaw: number[]; err_h: number[]; err_v: number[] }
export interface GpsOut {
  t: number[]; valid: number[]; x: number[]; y: number[]; z: number[]; vx: number[]; vy: number[]; vz: number[];
  lat: number[]; lon: number[]; course: N; fpa: N; roll: N; err_h: number[]; err_v: number[];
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
    display_rate_hz: number; samples: number; notes: string[]; phases: string[]; seed: number;
    imu_grade: string; imu_noise: boolean; gps_noise: boolean; gps_spec: GpsSpec;
    timing_ms: Record<string, number>;
  };
  route: { latlon: [number, number][]; enu: [number, number][] };
  truth: Truth;
  imu: ImuOut;
  ins: InsOut;
  gps: GpsOut;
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
