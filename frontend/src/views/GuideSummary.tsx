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

interface Row { m: string; color?: string; in: string[]; how: string; state: string; out: string }
// inputs are labelled by origin: onboard / ground, measurement (raw sensor data) / estimate (a filter's output)
const ROWS: Row[] = [
  { m: "IMU only (dead reckoning)", color: "#f59e0b", in: ["onboard measurement: f_b, w_b (100 Hz)", "starting p, v, attitude"], how: "integrates: w_b turns the attitude, f_b rotated to the map + gravity gives acceleration, twice integrated gives v and p. No correction ever.", state: "p, v, attitude (no uncertainty kept)", out: "p, v, roll / pitch / yaw (drifting)" },
  { m: "GPS receiver", color: "#34d399", in: ["satellite signals"], how: "-", state: "-", out: "onboard measurement z_gps (6) at 5 Hz" },
  { m: "Onboard KF (IMU + GPS)", color: "#fdba74", in: ["predict: onboard measurement f_b, w_b (100 Hz)", "update: onboard measurement z_gps (5 Hz)"], how: "Kalman filter: the IMU predicts, each GPS fix corrects in proportion to the two uncertainties.", state: "p, v, attitude, b_a, b_g, b_gps; error state dx (18), P 18 x 18", out: "onboard estimate: p, v, roll / pitch / yaw, b_a, b_g, P" },
  { m: "Radar (each site)", color: "#c084fc", in: ["the aircraft's echo"], how: "-", state: "-", out: "ground measurement z_radar (4) per scan" },
  { m: "Ground tracker KF (IMM EKF)", color: "#f87171", in: ["predict: constant-velocity model (no sensor)", "update: ground measurement z_radar of every radar"], how: "two Kalman filters (quiet, maneuver) corrected by each radar detection through the radar geometry, weighted by how well each predicted it.", state: "per model x = [p, v], P 6 x 6; mu", out: "ground estimate: x = [p, v], P 6 x 6, mu_maneuver" },
  { m: "Central station KF", color: "#e879f9", in: ["predict: onboard measurement f_b, w_b", "update: onboard measurement z_gps", "update: ground measurement z_radar"], how: "one Kalman filter given every raw measurement once, in time order.", state: "the onboard filter's 18 error states, P 18 x 18", out: "fused estimate: p, v, roll / pitch / yaw, P" },
  { m: "Post-estimate fusion: track-to-track", color: "#8b5a2b", in: ["onboard estimate: x1 = [p, v], P1", "ground estimate: x2 = [p, v], P2"], how: "adds the information of both: P = (P1⁻¹ + P2⁻¹)⁻¹, x = P (P1⁻¹ x1 + P2⁻¹ x2). Each counts in full: right only if their errors are independent.", state: "none (combines at each instant)", out: "fused estimate: x = [p, v], P" },
  { m: "Post-estimate fusion: covariance intersection", color: "#3b5bdb", in: ["onboard estimate: x1, P1", "ground estimate: x2, P2"], how: "blends the information: P⁻¹ = w P1⁻¹ + (1 - w) P2⁻¹, w chosen for the tightest position. Shares add up to one, so evidence is never counted twice.", state: "none", out: "fused estimate: x, P, w" },
  { m: "Prediction (Prediction tab)", in: ["estimate of the onboard, ground tracker or central station KF: x = [p, v] at time t; tau = samples x sample period"], how: "the constant-velocity state function, no measurement: p + v tau.", state: "-", out: "x(t + tau) = [p + v tau, v], dashed in the plots, compared with the truth at t + tau" },
];

interface Place { m: string; color?: string; where: string; air: string; ground: string; link: string }
const PLACES: Place[] = [
  { m: "IMU only", color: "#f59e0b", where: "aircraft", air: "onboard measurement f_b, w_b", ground: "-", link: "nothing" },
  { m: "Onboard KF (IMU + GPS)", color: "#fdba74", where: "aircraft", air: "onboard measurement f_b, w_b, z_gps", ground: "-", link: "nothing" },
  { m: "Ground tracker KF", color: "#f87171", where: "ground station", air: "-", ground: "ground measurement z_radar of every radar", link: "nothing" },
  { m: "Central station KF", color: "#e879f9", where: "one place: aircraft or ground", air: "onboard measurement f_b, w_b, z_gps", ground: "ground measurement z_radar", link: "all raw data of the other side: every radar detection up (4 numbers per detection), or the IMU stream down (6 numbers x 100 per second) plus GPS" },
  { m: "Post-estimate fusion: track-to-track", color: "#8b5a2b", where: "either side (or a third node)", air: "onboard estimate x, P", ground: "ground estimate x, P", link: "one finished estimate: x (6) + P (21 unique numbers), e.g. once per second" },
  { m: "Post-estimate fusion: covariance intersection", color: "#3b5bdb", where: "either side", air: "onboard estimate x, P", ground: "ground estimate x, P", link: "same as track-to-track" },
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
      <p className="muted small"><b>Measurement</b> = raw sensor data. <b>Estimate</b> = a filter's output (x with its uncertainty P). <b>Onboard</b> = on the aircraft, <b>ground</b> = at the radar station. Inputs = what one cycle consumes; state = what it remembers between cycles.</p>
      <table className="io">
        <thead><tr><th>Method</th><th>Inputs</th><th>How it combines them</th><th>State</th><th>Outputs</th></tr></thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.m}>
              <td>{r.color && <span className="swatch" style={{ background: r.color }} />}{ab(r.m)}</td>
              <td><ul className="in-list">{r.in.map((x) => <li key={x}>{ab(x)}</li>)}</ul></td>
              <td>{ab(r.how)}</td><td>{ab(r.state)}</td><td>{ab(r.out)}</td>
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
