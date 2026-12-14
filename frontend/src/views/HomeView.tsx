// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Landing page: what the tool does, the steps, limits of this website, disclaimers, privacy,
 *  terms of use and contact. "Try the tool" opens the Mission tab. */
import { ArrowRight, BookOpen, Crosshair, Map as MapIcon, Plane, Radar, TrendingUp } from "lucide-react";
import Copyright from "../components/Copyright";
import { CONTACT_EMAIL, OWNER, OWNER_URL } from "../lib/brand";

const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export default function HomeView({ onTry, onGuide }: { onTry: () => void; onGuide: () => void }) {
  return (
    <main className="home-view">
      <div className="home-inner">
        <section className="home-hero">
          <img className="home-mark" src="/brand/cale-mark.png" alt="" />
          <p className="home-kicker">kfNavTool by CALE</p>
          <h1>Kalman Filters for Navigation and Tracking</h1>
          <p className="home-lead">
            Fly a simulated aircraft, measure it with noisy sensors, and watch Kalman filters estimate where it really is.
            An onboard filter combines the IMU with GPS, a ground tracker follows it with radar, and fusion brings the two
            together. Every estimate is compared with the truth, with its own uncertainty, so you can see when a filter is
            right, when it is honest about being wrong, and how far ahead it can predict.
          </p>
          <div className="home-cta">
            <button className="btn primary big" onClick={onTry}>Try the tool<ArrowRight size={16} /></button>
            <button className="btn big" onClick={onGuide}><BookOpen size={15} />Read the guide</button>
          </div>
          <p className="home-built">Built by <a href={OWNER_URL} target="_blank" rel="noopener">{OWNER}</a> · <a href={OWNER_URL} target="_blank" rel="noopener">alicanbakir.calefamily.org</a></p>
        </section>

        <section className="home-steps">
          <div className="card home-step"><MapIcon size={18} /><h3>1. Mission</h3><p>Pick a drone, UAV or jet and click a route on the map.</p></div>
          <div className="card home-step"><Plane size={18} /><h3>2. Flight</h3><p>IMU and GPS with real error models, and the onboard IMU + GPS Kalman filter.</p></div>
          <div className="card home-step"><Radar size={18} /><h3>3. Tracker</h3><p>Place up to 6 ground radars; an IMM extended Kalman filter tracks the aircraft.</p></div>
          <div className="card home-step"><Crosshair size={18} /><h3>4. Kalman Filter</h3><p>Onboard, ground and central-station filters, post-estimate fusion, and consistency (NEES).</p></div>
          <div className="card home-step"><TrendingUp size={18} /><h3>5. Prediction</h3><p>Predict N samples ahead with each filter's state function and compare with the truth.</p></div>
        </section>

        <section className="card home-sec">
          <h2>Usage limits on this website</h2>
          <ul>
            <li><b>Computed on demand.</b> Each change re-runs the whole simulation on a shared serverless host. A run takes
              about 5 to 20 seconds (longer for the jet and for long routes); the first one after a quiet period can take a few
              seconds more while the server starts.</li>
            <li><b>Size.</b> Very long routes, especially for the jet, may be refused when the result is too large to send back.</li>
            <li><b>Nothing is kept.</b> Missions and results exist only in your browser tab; they are gone when you reload.</li>
            <li><b>Availability.</b> The site may be slow, changed or offline without notice.</li>
          </ul>
        </section>

        <section className="card home-sec">
          <h2>Disclaimers</h2>
          <ul>
            <li><b>Research and education only.</b> This is a teaching and test tool, not a product. The vehicle, sensor and
              radar models are simplified, the numbers are illustrative, and the filters are tuned for demonstration.</li>
            <li><b>Not for navigation or operations.</b> Do not use the output for flight planning, navigation, air traffic,
              surveillance, safety-critical, military or any operational purpose. It does not represent any real aircraft,
              sensor or radar system.</li>
            <li><b>Maps.</b> Map and terrain tiles come from third-party services and may be inaccurate or unavailable.</li>
            <li><b>No warranty.</b> The website and the tool are provided "as is", without warranty of any kind. To the extent
              permitted by law, {OWNER} is not liable for any damage arising from their use.</li>
          </ul>
        </section>

        <section className="card home-sec">
          <h2>Privacy</h2>
          <p>
            No accounts, no cookies, no analytics, no advertising trackers. Your browser remembers which panels you opened
            (local storage, on your device only). Mission settings are sent to the server to compute the flight and are not
            stored. Map tiles are loaded from OpenTopoMap and terrain from AWS open data, which see your IP address as for any
            web request. Like any website, the hosting provider (Vercel) keeps standard access logs (IP address, time, page requested).
          </p>
        </section>

        <section className="card home-sec" id="terms">
          <h2>Terms of use</h2>
          <p>
            By using this website you agree to these terms. The kfNavTool software, its documentation, and all content
            of this website, including text, screenshots, images, figures, layout and design, as well as the CALE name and logo,
            are the intellectual property of {OWNER}. All rights reserved.
          </p>
          <p>Without prior written permission it is not allowed to:</p>
          <ul>
            <li>copy, reproduce, publish or distribute any part of this website or its content, including screenshots;</li>
            <li>copy, modify, reverse-engineer or redistribute the software, or build derivative works from it;</li>
            <li>use the kfNavTool or CALE names or logo;</li>
            <li>use the website for commercial purposes, automated or bulk processing, or to provide services to others.</li>
          </ul>
          <p>
            Third-party software and map data are credited in the Guide and on the maps, and remain under their own licences;
            nothing here limits rights granted by those licences. These terms may be updated; the current version is always
            on this page. Last updated 13 December 2026.
          </p>
        </section>

        <section className="card home-sec">
          <h2>Contact</h2>
          <p>
            Questions, permission requests or feedback: <Mail />. More projects:{" "}
            <a href={OWNER_URL} target="_blank" rel="noopener">alicanbakir.calefamily.org</a>.
          </p>
        </section>

        <Copyright full />
      </div>
    </main>
  );
}
