// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Guide: plain-language GNC primer (skills.md Section 1). Grows with each build step. */
export default function GuideView() {
  return (
    <div className="guide">
      <article>
        <h2>What this tool shows</h2>
        <p><b>GNC</b> = Guidance (where should I go), Navigation (where am I), Control (make the vehicle follow the commands). This tool simulates guidance and control simply, to produce a realistic <b>truth</b> flight, and focuses on <b>navigation</b>: estimating the vehicle's state from imperfect sensors.</p>
        <h3>1. Truth flight</h3>
        <p>The vehicle is a 3DOF point mass: position and velocity in a local East-North-Up frame centred on the departure point. A simple guidance law follows the route legs (turning early so it can fly a turn of its minimum radius), climbs to cruise altitude, descends on a glide slope and lands. Roll, pitch and yaw are <b>derived</b> from the motion vectors instead of simulated with full 6DOF dynamics:</p>
        <ul>
          <li><b>yaw</b> (heading): direction of the velocity, clockwise from North;</li>
          <li><b>pitch</b>: climb angle of the velocity (fixed-wing; no angle of attack assumed);</li>
          <li><b>roll</b>: bank of a coordinated turn. To turn, the lift must tilt sideways: tan(roll) = speed x turn rate / g.</li>
        </ul>
        <p>A multirotor instead leans its thrust axis along its acceleration plus gravity, so it pitches nose-down to speed up and rolls into turns.</p>
        <h3>2. IMU (next step)</h3>
        <p>An IMU measures acceleration (accelerometer) and rotation rate (gyroscope) at a high rate. It does not measure position: integrating acceleration twice gives position, and every small error grows. A constant accelerometer bias b gives a position error of b t&sup2;/2: 0.01 m/s&sup2; for 10 minutes is 1.8 km.</p>
        <h3>3. Radar ("Quality of State")</h3>
        <p>A ground radar measures range, azimuth and elevation (and, from Doppler, the radial velocity) about once per second. Its errors do not grow with time, but it is noisy, slow, and can lose the target.</p>
        <h3>4. Kalman filter</h3>
        <p>The filter keeps an estimate of the state and of its uncertainty. Between radar measurements it <b>predicts</b> with the IMU (uncertainty grows); at each radar measurement it <b>updates</b>, weighting the measurement against the prediction by their uncertainties (uncertainty shrinks). The result follows the truth better than either sensor alone.</p>
      </article>
    </div>
  );
}
