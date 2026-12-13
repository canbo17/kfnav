// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Guide, right column: every symbol defined once, then what each method takes in, carries and
 *  gives out, written with those symbols. Kept in step with kfnav/core. */
import { ab } from "../components/Abbr";

const SYMBOLS: [string, string, string][] = [
  ["p", "position [p_E, p_N, p_U]", "m, map frame: East, North, Up from the departure point"],
  ["v", "velocity [v_E, v_N, v_U]", "m/s, map frame"],
  ["roll, pitch, yaw", "attitude: bank, nose up, heading from North", "deg; held internally as the rotation C_nb (body to map)"],
  ["f_b", "specific force [f_x, f_y, f_z] measured by the 3 accelerometers", "m/s², body axes (x forward, y right wing, z down). Acceleration minus gravity: in level flight it reads about [0, 0, -9.8]"],
  ["w_b", "rotation rate [w_x, w_y, w_z] measured by the 3 gyros", "deg/s (rad/s inside), body axes: roll rate, pitch rate, yaw rate"],
  ["b_a, b_g", "accelerometer bias (3), gyro bias (3)", "slowly varying offsets inside the IMU readings"],
  ["b_gps", "GPS wander (3)", "m, the slow part of the GPS position error (minutes)"],
  ["z_gps", "GPS fix [p_E, p_N, p_U, v_E, v_N, v_U]", "6 values, 5 per second"],
  ["z_radar", "radar detection [range, azimuth, elevation, range rate]", "m, deg, deg, m/s, from one radar site, about 1 per second per radar"],
  ["x", "state vector: the numbers a filter estimates", "e.g. [p, v] = 6 values"],
  ["P", "covariance of x: its uncertainty", "n x n matrix; the square roots of its diagonal are the 1-sigma values"],
  ["dx", "error state: estimate minus truth", "what the onboard filter estimates and removes"],
  ["mu", "IMM model probabilities [quiet, maneuver]", "0..1, they add to 1"],
  ["w", "covariance-intersection weight", "share given to the onboard estimate, 0..1"],
  ["tau", "prediction horizon", "s"],
];

interface Row { m: string; color?: string; in: string; state: string; out: string }
const ROWS: Row[] = [
  { m: "IMU only (dead reckoning)", color: "#f59e0b", in: "f_b, w_b at 100 Hz; the starting p, v, attitude", state: "p, v, attitude (no uncertainty kept)", out: "p, v, roll / pitch / yaw: drifting" },
  { m: "GPS receiver", color: "#34d399", in: "satellite signals", state: "-", out: "z_gps (6) at 5 Hz; roll / pitch / yaw derived from v" },
  { m: "Onboard IMU + GPS filter", color: "#fdba74", in: "predict with f_b, w_b (100 Hz); correct with z_gps (6)", state: "p, v, attitude, b_a, b_g, b_gps; error state dx (18) = [dp, dv, tilt, db_a, db_g, b_gps], P 18 x 18", out: "p, v, roll / pitch / yaw, b_a, b_g, P" },
  { m: "Radar (each site)", color: "#c084fc", in: "the aircraft's echo", state: "-", out: "z_radar (4) per scan, with the site position" },
  { m: "Tracker (IMM EKF)", color: "#f87171", in: "z_radar (4) of every radar, in time order. No IMU, no GPS", state: "two filters, each x = [p, v] (6), P 6 x 6; mu", out: "x = [p, v], P 6 x 6, mu_maneuver" },
  { m: "Centralized fusion", color: "#e879f9", in: "predict with f_b, w_b; correct with z_gps (6) and z_radar (4), in time order", state: "the onboard filter's 18 error states, P 18 x 18", out: "p, v, roll / pitch / yaw, P" },
  { m: "Track-to-track", color: "#b8763e", in: "onboard x = [p, v] with P 6 x 6; tracker x = [p, v] with P 6 x 6", state: "none (combines at each instant)", out: "x = [p, v], P 6 x 6" },
  { m: "Covariance intersection", color: "#facc15", in: "same as track-to-track", state: "none", out: "x = [p, v], P 6 x 6, w" },
  { m: "Prediction ahead", in: "x = [p, v] of any estimate at time t; tau", state: "-", out: "x(t + tau) = [p + v tau, v], compared with the truth at t + tau" },
];

interface Place { m: string; color?: string; where: string; air: string; ground: string; link: string }
const PLACES: Place[] = [
  { m: "IMU only", color: "#f59e0b", where: "aircraft", air: "f_b, w_b", ground: "-", link: "nothing" },
  { m: "Onboard IMU + GPS filter", color: "#fdba74", where: "aircraft", air: "f_b, w_b, z_gps", ground: "-", link: "nothing" },
  { m: "Tracker", color: "#f87171", where: "ground station", air: "-", ground: "z_radar of every radar", link: "nothing" },
  { m: "Centralized fusion", color: "#e879f9", where: "one place: aircraft or ground", air: "f_b, w_b, z_gps (raw)", ground: "z_radar (raw)", link: "all raw data of the other side: every radar detection up (4 numbers per detection), or the IMU stream down (6 numbers x 100 per second) plus GPS" },
  { m: "Track-to-track", color: "#b8763e", where: "either side (or a third node)", air: "onboard estimate x, P", ground: "tracker estimate x, P", link: "one finished estimate: x (6) + P (21 unique numbers), e.g. once per second" },
  { m: "Covariance intersection", color: "#facc15", where: "either side", air: "onboard estimate x, P", ground: "tracker estimate x, P", link: "same as track-to-track" },
];

export default function GuideSummary() {
  return (
    <aside className="guide-summary">
      <h3>Summary: symbols</h3>
      <table className="io sym">
        <tbody>
          {SYMBOLS.map(([s, what, unit]) => (
            <tr key={s}><td className="mono">{s}</td><td>{ab(what)}<div className="muted small">{ab(unit)}</div></td></tr>
          ))}
        </tbody>
      </table>
      <h3>Summary: each method</h3>
      <p className="muted small">Inputs = what one filter cycle consumes. State = what it remembers between cycles. Outputs = what the plots show.</p>
      <table className="io">
        <thead><tr><th>Method</th><th>Inputs</th><th>State</th><th>Outputs</th></tr></thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.m}>
              <td>{r.color && <span className="swatch" style={{ background: r.color }} />}{ab(r.m)}</td>
              <td>{ab(r.in)}</td><td>{ab(r.state)}</td><td>{ab(r.out)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Summary: where each method runs</h3>
      <p className="muted small">Aircraft data: IMU and GPS. Ground data: the radars. The link is the datalink between them.</p>
      <table className="io">
        <thead><tr><th>Method</th><th>Runs on</th><th>Aircraft data used</th><th>Ground data used</th><th>Sent over the link</th></tr></thead>
        <tbody>
          {PLACES.map((r) => (
            <tr key={r.m}>
              <td>{r.color && <span className="swatch" style={{ background: r.color }} />}{ab(r.m)}</td>
              <td>{r.where}</td><td>{ab(r.air)}</td><td>{ab(r.ground)}</td><td>{ab(r.link)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </aside>
  );
}
