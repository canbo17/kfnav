// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Acronym hints: <Ab> walks its children and wraps every known acronym in a hover tooltip. */
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

export const GLOSSARY: Record<string, string> = {
  IMU: "Inertial Measurement Unit: 3 accelerometers + 3 gyros fixed to the airframe",
  GPS: "Global Positioning System: satellite position and velocity fixes",
  INS: "Inertial Navigation System: position, velocity and attitude computed from the IMU",
  KF: "Kalman Filter: blends a prediction with measurements, weighted by their uncertainties",
  EKF: "Extended Kalman Filter: a Kalman filter for nonlinear models, linearised at the current estimate",
  IMM: "Interacting Multiple Model: several filters with different motion models, weighted by how well each explains the measurements",
  NIS: "Normalised Innovation Squared: measurement surprise divided by the surprise the filter expected. Averages to the number of measured values when the filter is honest",
  NEES: "Normalised Estimation Error Squared: true error divided by the filter's own uncertainty (needs the truth)",
  RMS: "Root Mean Square: the typical size of an error",
  ENU: "East-North-Up: local map frame centred on the departure point",
  NED: "North-East-Down: local frame used for aircraft attitude",
  MEMS: "Micro-Electro-Mechanical Systems: chip-sized sensors (phones, drones)",
  UAV: "Uncrewed Aerial Vehicle",
  VTOL: "Vertical Take-Off and Landing",
  "3DOF": "3 degrees of freedom: the vehicle is a moving point; attitude is derived from its motion",
  DEM: "Digital Elevation Model: terrain heights",
  mrad: "milliradian: 1 m across per km of range",
  mg: "milli-g: 0.001 x gravity = 0.0098 m/s²",
  "µg": "micro-g: 0.000001 x gravity",
  Doppler: "Doppler: the speed toward / away from the radar, from the frequency shift of the echo",
};

const RE = new RegExp(`(?<![\\w-])(${Object.keys(GLOSSARY).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w-])`, "g");
const SKIP = new Set(["option", "select", "textarea", "input", "abbr", "svg"]);

function split(s: string, key: string): ReactNode {
  const parts = s.split(RE);
  if (parts.length === 1) return s;
  return parts.map((p, i) => (i % 2 === 1 ? <abbr key={`${key}-${i}`} className="ab" data-tip={GLOSSARY[p]}>{p}</abbr> : p));
}

export function ab(node: ReactNode, key = "a"): ReactNode {
  if (typeof node === "string") return split(node, key);
  if (Array.isArray(node)) return Children.map(node, (c, i) => ab(c, `${key}.${i}`));
  if (isValidElement(node)) {
    const el = node as ReactElement<{ children?: ReactNode }>;
    if (typeof el.type === "string" && SKIP.has(el.type)) return el;
    if (el.props.children === undefined) return el;
    return cloneElement(el, undefined, ab(el.props.children, key));
  }
  return node;
}

export default function Ab({ children }: { children: ReactNode }) {
  return <>{ab(children)}</>;
}
