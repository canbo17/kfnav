// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Side panels of the monitor tabs. IMU / Radar / KF controls arrive in build steps 2-5. */
import type { RunResult } from "../api";

export function FlightSide({ res }: { res: RunResult }) {
  const m = res.meta;
  const v = m.vehicle_spec;
  return (
    <>
      <section>
        <h4>Truth flight</h4>
        <div className="kv">
          <span>vehicle</span><b>{v.label}</b>
          <span>route</span><b>{(m.route_len_m / 1000).toFixed(2)} km</b>
          <span>duration</span><b>{m.duration_s.toFixed(0)} s</b>
          <span>cruise</span><b>{m.cruise_alt_m.toFixed(0)} m, {v.cruise_speed} m/s</b>
          <span>truth rate</span><b>{m.truth_rate_hz} Hz (plots {m.display_rate_hz} Hz)</b>
        </div>
        <p className="hint">This is the <b>truth</b>: what the vehicle really did. Sensors (IMU, radar) measure it with errors, and the Kalman filter tries to recover it from those measurements.</p>
      </section>
      <section>
        <h4>How roll / pitch / yaw are made</h4>
        <p className="hint">No 6DOF dynamics: the motion is a 3DOF point mass and the attitude is derived from its vectors.
          {v.kind === "quad"
            ? " Multirotor: yaw follows the direction of travel; roll and pitch tilt the thrust axis along the acceleration plus gravity (it leans into its acceleration)."
            : " Fixed-wing: yaw = direction of the velocity, pitch = climb angle of the velocity, roll = bank of a coordinated turn (the lift tilts to supply the turning force: tan(roll) = V x turn rate / g)."}</p>
        <p className="hint">Vehicle view: cyan arrow = velocity, amber = acceleration. Red / green dots = left / right side.</p>
      </section>
    </>
  );
}

export function ComingSide({ step, title, items }: { step: number; title: string; items: string[] }) {
  return (
    <section>
      <h4>{title}</h4>
      <p className="hint">Build step {step} (skills.md Section 11). Planned controls:</p>
      <ul className="hint plan">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </section>
  );
}
