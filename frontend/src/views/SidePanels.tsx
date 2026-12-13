// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Side panels of the monitor tabs. IMU / Radar / KF controls arrive in build steps 2-5. */

export function ComingSide({ step, title, items }: { step: number; title: string; items: string[] }) {
  return (
    <section>
      <h4>{title}</h4>
      <p className="hint">Build step {step} (skills.md Section 11). Planned controls:</p>
      <ul className="hint plan">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </section>
  );
}
