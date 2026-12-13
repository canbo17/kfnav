// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Layer switches and colours shared by every monitor panel. */
export interface Layers { truth: boolean; ins: boolean; gps: boolean }
export type Bottom = "attitude" | "rates" | "motion" | "accel" | "gyro" | "errors";
export const COLORS = { truth: "#38bdf8", ins: "#f59e0b", gps: "#34d399", meas: "#f472b6" };
export const LAYER_LABEL: Record<keyof Layers, string> = { truth: "truth", ins: "IMU only (no aiding)", gps: "GPS" };
export const BOTTOM_LABEL: Record<Bottom, string> = { attitude: "attitude", rates: "body rates", motion: "speed & load", accel: "accel", gyro: "gyro", errors: "errors" };
