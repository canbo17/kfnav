// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
import { useEffect, useState } from "react";
import { clock } from "./playback";

/** Re-render at most `hz` times per second while the clock moves; returns the clock time. */
export function useClock(hz = 10): number {
  const [t, setT] = useState(clock.t);
  useEffect(() => {
    let last = 0;
    let timer = 0;
    const un = clock.subscribe(() => {
      const now = performance.now();
      if (now - last >= 1000 / hz) { last = now; setT(clock.t); }
      else { clearTimeout(timer); timer = window.setTimeout(() => { last = performance.now(); setT(clock.t); }, 1000 / hz); }
    });
    return () => { un(); clearTimeout(timer); };
  }, [hz]);
  return t;
}
