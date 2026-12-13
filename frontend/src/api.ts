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
export interface RadarSpec {
  rate_hz: number; sigma_r: number; sigma_az_mrad: number; sigma_el_mrad: number; sigma_rdot: number;
  max_range_km: number; min_el_deg: number; pd: number;
}
export interface TrackerSpec {
  model: "imm" | "cv"; sigma_a: number; sigma_quiet: number; sigma_maneuver: number; quiet_hold_s: number; maneuver_hold_s: number;
  use_doppler: boolean; coast_s: number; drop_s: number; init_speed_sigma: number; r_scale: number;
}
export interface NavTuning { q_scale: number; r_scale: number; est_bias: boolean; est_wander: boolean }
export interface FusionConfig { gps: boolean; radar: boolean; central?: boolean }
export interface TrackerConfig {
  noise: boolean; radars: [number, number][] | null; // null = default sites from the route
  mast_m: number; radar: RadarSpec; tracker: TrackerSpec;
}
export interface Presets {
  version: string; vehicles: VehicleSpec[]; default_vehicle: string;
  missions: Record<string, [number, number][]>; phases: string[];
  imu_grades: ImuGrade[]; default_imu_grade: string; gps_default: GpsSpec;
  radar_default: RadarSpec; tracker_default: TrackerSpec; nav_default: NavTuning;
}
export interface SensorConfig {
  seed: number;
  imu: { noise: boolean; grade: string; overrides: Partial<Record<ImuParam, number>> };
  gps: { noise: boolean } & GpsSpec;
  tracker: TrackerConfig;
  nav: NavTuning;
  fusion: FusionConfig;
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
  tracker?: TrackerConfig;
  nav?: NavTuning;
  fusion?: FusionConfig;
}
type N = (number | null)[];
export interface ImuOut {
  t: number[]; fx: number[]; fy: number[]; fz: number[]; fx_true: number[]; fy_true: number[]; fz_true: number[];
  wx: number[]; wy: number[]; wz: number[]; wx_true: number[]; wy_true: number[]; wz_true: number[];
}
export interface InsOut { x: number[]; y: number[]; z: number[]; roll: number[]; pitch: number[]; yaw: number[]; err_h: number[]; err_v: number[] }
export interface NavOut {
  x: number[]; y: number[]; z: number[]; vx: number[]; vy: number[]; vz: number[];
  roll: number[]; pitch: number[]; yaw: number[]; err_h: number[]; err_v: number[]; sig_h: number[]; sig_v: number[];
  err_roll: number[]; err_pitch: number[]; err_yaw: number[]; sig_roll: number[]; sig_pitch: number[]; sig_yaw: number[];
  stats: { rms_h: number | null; rms_v: number | null; mean_nis: number | null; nis_dof: number };
}
export interface EstOut {
  x: N; y: N; z: N; vx: N; vy: N; vz: N; err_h: N; err_v: N; sig_h: N; sig_v: N; nees: N;
  stats: { rms_h: number | null; rms_v: number | null; rms_vel: number | null; mean_nees: number | null; nees_dof: number };
  w_onboard?: N; radar_nis_mean?: number | null; gps_nis_mean?: number | null;
}
export type EstKey = "onboard" | "tracker" | "central" | "t2t" | "ci";
export interface FusionOut extends Record<EstKey, EstOut> { config: Required<FusionConfig> }
export interface GpsOut {
  t: number[]; valid: number[]; x: number[]; y: number[]; z: number[]; vx: number[]; vy: number[]; vz: number[];
  lat: number[]; lon: number[]; course: N; fpa: N; roll: N; err_h: number[]; err_v: number[];
}
export interface TrackerOut {
  sites: { lat: number; lon: number; enu: [number, number, number] }[];
  meas: {
    t: number[]; rid: number[]; r: number[]; az: number[]; el: number[]; rdot: number[];
    r_true: number[]; az_true: number[]; el_true: number[]; rdot_true: number[]; x: number[]; y: number[]; z: number[]; nis: N;
  };
  track: {
    x: N; y: N; z: N; vx: N; vy: N; vz: N; sig_h: N; sig_v: N; err_h: N; err_v: N;
    status: number[]; mu_maneuver: N; roll: N; pitch: N; yaw: N;
  };
  stats: {
    measurements: number; scans_in_coverage: number; rms_h: number | null; rms_v: number | null;
    mean_nis: number | null; nis_dof: number; tracked_frac: number; coast_frac: number; tracks_started: number;
  };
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
    tracker_noise: boolean; radar_spec: RadarSpec; tracker_spec: TrackerSpec;
    timing_ms: Record<string, number>;
  };
  route: { latlon: [number, number][]; enu: [number, number][] };
  truth: Truth;
  imu: ImuOut;
  ins: InsOut;
  nav: NavOut;
  gps: GpsOut;
  tracker: TrackerOut;
  fusion: FusionOut;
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
