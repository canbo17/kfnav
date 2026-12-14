// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Guide: plain-language GNC primer (skills.md Section 1), one collapsible chapter per topic.
 *  Kept in step with each build step. */
import { ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ab, GLOSSARY } from "../components/Abbr";
import { mem } from "../lib/mem";
import GuideSummary from "./GuideSummary";

function Chapter({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => mem.getItem(`kfnav.guide.${id}`) === "1");
  const toggle = () => { const v = !open; setOpen(v); mem.setItem(`kfnav.guide.${id}`, v ? "1" : "0"); };
  return (
    <section className={`chapter ${open ? "open" : ""}`}>
      <button className="chapter-head" onClick={toggle} aria-expanded={open}>
        <ChevronRight size={16} className="fold-chev" /><h3>{ab(title)}</h3>
      </button>
      {open && <div className="chapter-body">{ab(children)}</div>}
    </section>
  );
}

export default function GuideView() {
  return (
    <div className="guide guide-2col">
      <article>
        <h2>Guide</h2>
        <p className="muted">Click a chapter to open it. Dotted-underlined words show a short explanation on hover. The right-hand side summarises every symbol and what each method takes in and gives out.</p>

        <Chapter id="use" title="Using the tool">
          <ol>
            <li><b>Mission</b>: click the map to place stops, switch the click mode to move the departure (D) or arrival (A), pick a vehicle, press <b>Fly</b>. 2D / 3D toggles the terrain view.</li>
            <li><b>Flight</b>: the truth flight and the aircraft's own sensors (IMU, GPS) with their noise switches, plus the onboard IMU + GPS Kalman filter.</li>
            <li><b>Tracker</b>: the ground radar network watching the aircraft from outside, and its own tracking filter.</li>
            <li><b>Kalman Filter</b>: the onboard estimate, the tracker estimate and three ways to fuse them, compared with the truth.</li>
          </ol>
          <p>Every tab has <b>Display</b> switches for the curves and a <b>bottom row</b> choice; the choices follow the curves that are on. Space bar plays / pauses; click a plot to jump to that time. Mouse wheel over a plot's <b>axis</b> zooms that axis only; double-click or "reset zoom" restores it. Colours stay the same everywhere: blue truth, orange IMU (light orange IMU + GPS), green GPS, red tracker.</p>
        </Chapter>

        <Chapter id="gnc" title="GNC in one page">
          <p><b>Guidance</b>: where should I go (the route). <b>Navigation</b>: where am I, how fast, which way am I pointing (the state estimate). <b>Control</b>: move the control surfaces / motors so the vehicle follows the guidance. This tool simulates guidance and control simply, to produce a realistic <b>truth</b> flight, and focuses on navigation: estimating the state from imperfect sensors.</p>
          <p>Every navigation system combines two kinds of sensor. <b>Dead-reckoning</b> sensors (the IMU) measure how the vehicle moves: smooth, fast, never jammed, but their errors pile up. <b>Fixing</b> sensors (GPS, radar) measure where it is: noisy and slow, but their errors do not grow. A Kalman filter blends the two.</p>
          <p>Here the navigation is "open loop": the aircraft flies the truth path perfectly and the estimates are graded afterwards. In a real vehicle the estimate feeds guidance and control, so navigation errors change the flight path.</p>
        </Chapter>

        <Chapter id="truth" title="The truth flight">
          <p>The vehicle is a 3DOF point mass: position and velocity in a local East-North-Up (ENU) frame centred on the departure point. A guidance law follows the route legs (turning early so it can fly a turn of its minimum radius), climbs to cruise altitude, descends on a glide slope and lands. Roll, pitch and yaw are <b>derived</b> from the motion instead of simulated with full 6DOF dynamics:</p>
          <ul>
            <li><b>yaw</b> (heading): direction of the velocity, clockwise from North;</li>
            <li><b>pitch</b>: climb angle of the velocity (no angle of attack);</li>
            <li><b>roll</b>: bank of a coordinated turn. To turn, the lift must tilt sideways: tan(roll) = speed x turn rate / g.</li>
          </ul>
          <p>A multirotor instead leans its thrust along its acceleration plus gravity: it pitches nose-down to speed up and rolls into turns.</p>
        </Chapter>

        <Chapter id="imu" title="IMU: the dead-reckoning sensor">
          <p>Three accelerometers and three gyros fixed to the airframe ("strapdown"), sampled 100 times a second. Gyros measure rotation rate; integrating them keeps track of the attitude. Accelerometers measure <b>specific force</b>: acceleration minus gravity (in level flight they read 1 g up). Rotating that into the map frame, adding gravity back and integrating twice gives velocity and position: "IMU only" or <b>dead reckoning</b>.</p>
          <p>Each sensor has three error types: white <b>noise</b> (random every sample), a <b>turn-on bias</b> (a constant offset different every power-up) and a slow <b>bias walk</b>. Integration turns them into growing errors: an accelerometer bias b gives b t²/2 of position error (5 mg is 90 m after one minute); a gyro bias tilts the computed attitude, and the tilt leaks gravity into the horizontal: error grows like t³. That is the orange "IMU only" curve running away. The grades (consumer to navigation) span four orders of magnitude in price and in drift.</p>
        </Chapter>

        <Chapter id="gps" title="GPS: the fixing sensor">
          <p>Position and velocity a few times a second. The position error has two parts: fast white noise (about 1 m) and a slow <b>wander</b> (2-3 m that drifts over minutes: satellite geometry and the atmosphere change slowly). The velocity is much better (a few cm/s, from the Doppler shift of the satellite signals). Outages model jamming or masking.</p>
          <p>GPS has no attitude, but the velocity gives some: yaw = course over ground, pitch = climb angle, roll from how fast the course turns (the coordinated-turn relation). These are the green dots on the attitude plots.</p>
        </Chapter>

        <Chapter id="kf" title="The Kalman filter idea">
          <p>The filter carries two things: a best guess of the state, and its uncertainty (the <b>covariance</b> P: how wrong the guess might be, and how errors in different quantities go together). It alternates two steps:</p>
          <ul>
            <li><b>Predict</b>: move the guess forward with a model (here: the IMU). The uncertainty grows by the <b>process noise Q</b>: how much the model is trusted.</li>
            <li><b>Update</b>: a measurement arrives. The difference between what was measured and what the guess predicted is the <b>innovation</b>. The guess moves toward the measurement by the <b>Kalman gain</b>, large when the guess is uncertain and the measurement good (small <b>measurement noise R</b>), small the other way round. The uncertainty shrinks.</li>
          </ul>
          <p>Tuning is choosing Q and R. Too little Q (or too much R): the filter trusts its model, is smooth but slow to follow, and eventually ignores the measurements. Too much Q (or too little R): it chases every noisy measurement. The <b>Extended</b> Kalman filter (EKF) does the same with nonlinear models, linearising them at the current guess.</p>
        </Chapter>

        <Chapter id="nav" title="The onboard IMU + GPS filter">
          <p>The aircraft's own navigation (light orange). The IMU runs the prediction at 100 Hz; every GPS fix corrects it. Rather than estimating position directly it estimates the <b>errors</b> of the IMU solution (an "error-state" EKF), 18 of them: position (3), velocity (3), attitude tilt (3), accelerometer bias (3), gyro bias (3) and the GPS wander (3). After each fix the estimated errors are removed from the IMU solution and from every later IMU sample (closed loop).</p>
          <p>The less obvious part: GPS never measures attitude or biases, yet the filter learns them, because a tilt or a bias leaves a characteristic pattern in how the GPS corrections grow between fixes. Heading is the hardest: it only shows up when the aircraft accelerates or turns.</p>
          <p>Why the wander states: without them the filter treats the slow GPS wander as white noise, averages it away and claims centimetres while it is metres off (switch "estimate GPS wander" off to see it). During a GPS outage the filter coasts on the corrected IMU: its error and its own uncertainty grow slowly, and snap back when GPS returns.</p>
          <p>Knobs (Flight tab): <b>IMU noise x</b> scales Q, <b>GPS noise x</b> scales R, and the two switches remove the bias or wander states.</p>
        </Chapter>

        <Chapter id="tracker" title="Radar and the tracker">
          <p>A ground radar measures <b>range</b>, <b>azimuth</b>, <b>elevation</b> and <b>range rate</b> (Doppler: the speed toward or away from it, nothing sideways). The noise is in those native terms, so in metres it grows with distance: 2 mrad of angle noise is 20 m across the beam at 10 km. Coverage is limited by maximum range, minimum elevation and the horizon. Vertical is the weak axis: the aircraft is only a few degrees above the horizon, so elevation noise is large in metres and Doppler hardly sees vertical motion.</p>
          <p>The tracker (red) sees only these measurements. Its EKF assumes nearly constant velocity and treats every maneuver as random acceleration. One fixed maneuver noise cannot suit straight flight (wants small: smooth) and turns (wants large: no lag), so the default is an <b>IMM</b>: a quiet and a maneuver filter run side by side, weighted by how well each predicted the latest measurement. A track starts from two detections, "coasts" (predicts only) when detections stop and is dropped after 30 s.</p>
          <p>No radar measures the velocity vector: the tracker builds it from how the position moves between scans, plus the Doppler of each radar.</p>
        </Chapter>

        <Chapter id="consistency" title="Is the filter honest? NIS and NEES">
          <p>A filter is <b>consistent</b> when its claimed uncertainty matches its real errors. Two checks:</p>
          <ul>
            <li><b>NIS</b> (normalised innovation squared): each measurement's surprise divided by the surprise the filter expected. Needs no truth, so real systems use it. Averages the number of measured values (radar 4, GPS 6).</li>
            <li><b>NEES</b> (normalised estimation error squared): the true error divided by the filter's own uncertainty. Needs the truth, so only simulations have it. For a 3-value position it averages 3.</li>
          </ul>
          <p>Much larger than ideal: overconfident (too little Q, too little R, or a missing error state). Much smaller: too cautious. Errors that drift over minutes make one flight's average noisy (only a few independent samples); real studies average many runs (Monte Carlo): change the noise seed to see the spread.</p>
        </Chapter>

        <Chapter id="fusion" title="Fusion: one answer from two estimators">
          <p>The aircraft (IMU + GPS) and the ground station (radar tracker) each produce an estimate with its uncertainty. Three ways to get one answer (the right-hand table shows where each runs and what crosses the datalink):</p>
          <ul>
            <li><b>Central station KF</b> (magenta): one filter given every <b>raw</b> measurement: the IMU drives it, GPS fixes and each radar's range, angles and Doppler correct it. The best possible, the reference. Costly in practice: all raw data of one side must cross the link, quickly and reliably. With GPS off it is a GPS-denied aircraft navigating on IMU + radar uplink.</li>
            <li><b>Track-to-track</b> (dark brown) and <b>covariance intersection</b> (navy blue): each side runs its own filter and only the <b>finished estimates</b> (x and P) are exchanged. Cheap and robust to link drop-outs. They differ in one assumption.</li>
          </ul>
          <h4>Track-to-track vs covariance intersection</h4>
          <p>One-dimensional example: the onboard filter says the aircraft is at <b>100 m, sigma 2 m</b>; the tracker says <b>110 m, sigma 4 m</b>.</p>
          <ul>
            <li><b>Track-to-track</b> weights each by 1 / sigma²: 1/4 and 1/16, so the onboard estimate counts four times as much. Result <b>102 m, sigma 1.8 m</b>: better than either, because two independent opinions are worth more than one.</li>
            <li>That last step is the catch: it assumes the two errors are <b>independent</b>. If they share information (both filters assume the same smooth motion, both were started from the same data, or the tracker already used something the aircraft reported), the same evidence is counted twice and the claimed sigma is too small. Extreme case: fuse an estimate with a copy of itself. Track-to-track claims sigma shrinks from 2 m to 1.4 m, though nothing new was learned.</li>
            <li><b>Covariance intersection</b> makes no independence assumption. It blends the two with a weight w (between 0 and 1) chosen to make the result as tight as possible <b>while staying safe for any correlation</b>. In one dimension that simply means "take the better one": <b>100 m, sigma 2 m</b>. With a copy of itself it correctly returns sigma 2 m.</li>
            <li>It earns its keep in more dimensions, when the estimates are good in <b>different directions</b>: a radar is accurate in range but poor across the beam; another radar, or the aircraft, may be the opposite. CI then takes the good direction from each and is tighter than both, yet never claims more certainty than is justified.</li>
          </ul>
          <p>In the tool: with GPS the onboard estimate is better than the tracker in every direction, so CI gives it weight 1 (CI = onboard) and track-to-track is barely better. Add a long GPS outage on the Flight tab and watch the <b>consistency</b> row: as the onboard uncertainty grows, CI's weight slides toward the tracker, and the two methods start to differ. Their NEES shows the trade: track-to-track tighter and at risk of overconfidence, CI safe and somewhat pessimistic.</p>
        </Chapter>

        <Chapter id="predict" title="Prediction (Prediction tab)">
          <p>Every filter cycle starts by predicting: the state function moves the estimate forward to the next measurement. The Prediction tab stretches that further: at each moment, where will the aircraft be N samples later if no new measurement arrives? It uses the three Kalman filters only (onboard, ground tracker, central station); post-estimate fusion is left out.</p>
          <p>Set the number of samples and the sample period (0.1 s display sample, 0.2 s GPS fix, 1 s radar scan); the horizon tau is their product, 10 x 1 s = 10 s by default. The prediction is the constant-velocity state function, <b>p + v x tau</b>, the tracker's own motion model.</p>
          <p>Every plot shows each filter's own result as a solid line in its colour. From the playback time, its prediction over the next tau seconds is drawn dashed in the same colour: altitude and ground speed as predicted, the error plots as prediction minus truth over that window, and a dashed vector in the 3D plot with a hollow dot at the true position tau later. The scoreboard compares the estimate error with the prediction error, and with "no model" (assume the aircraft stays put).</p>
          <p>What to look for: in straight flight the prediction is nearly as good as the estimate. Through turns and at the start and end of climbs it misses by tens to hundreds of metres, because constant velocity cannot know the aircraft is about to change. Over a long horizon the motion model matters more than how accurate the estimate is now.</p>
        </Chapter>

        <Chapter id="refs" title="References and credits">
          <p><b>Methods</b> (implemented natively, no third-party code copied): R. E. Kalman (1960), "A new approach to linear filtering and prediction problems"; the extended Kalman filter, interacting multiple model (IMM) tracking, track-to-track fusion and covariance intersection from the standard estimation literature (e.g. Bar-Shalom, Li and Kirubarajan, <i>Estimation with Applications to Tracking and Navigation</i>; Groves, <i>Principles of GNSS, Inertial, and Multisensor Integrated Navigation Systems</i>; Julier and Uhlmann on covariance intersection); WGS-84 conversions after NIMA TR8350.2.</p>
          <p><b>Software</b> (used as libraries, not modified): Python (PSF), NumPy (BSD-3), FastAPI and Starlette (MIT, BSD-3), pydantic (MIT), React (MIT), Vite (MIT), TypeScript (Apache-2.0), plotly.js (MIT), three.js (MIT), MapLibre GL JS (BSD-3), lucide-react (ISC).</p>
          <p><b>Data and services</b>: map tiles OpenTopoMap (CC-BY-SA), map data © OpenStreetMap contributors (ODbL); terrain elevation tiles from the AWS Terrain Tiles open dataset (Mapzen terrarium). Hosted on Vercel.</p>
        </Chapter>

        <Chapter id="glossary" title="Glossary">
          <dl className="gloss">
            {Object.entries(GLOSSARY).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </Chapter>
      </article>
      <GuideSummary />
    </div>
  );
}
