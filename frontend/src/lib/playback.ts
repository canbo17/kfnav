// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Playback clock shared by every panel, outside React so the 3D view can read it each frame
 *  without re-rendering the page. Panels subscribe and throttle themselves. */

type Listener = () => void;

class Clock {
  t = 0;
  duration = 0;
  playing = false;
  speed = 10;
  private ls = new Set<Listener>();
  private raf = 0;
  private last = 0;

  subscribe(fn: Listener): () => void { this.ls.add(fn); return () => { this.ls.delete(fn); }; }
  private emit() { this.ls.forEach((f) => f()); }

  load(duration: number, keepTime = false) { this.duration = duration; this.t = keepTime ? Math.min(this.t, duration) : 0; this.emit(); }
  seek(t: number) { this.t = Math.min(Math.max(t, 0), this.duration); this.emit(); }
  setSpeed(s: number) { this.speed = s; this.emit(); }
  play() {
    if (this.playing || this.duration <= 0) return;
    if (this.t >= this.duration) this.t = 0;
    this.playing = true;
    this.last = performance.now();
    const step = (now: number) => {
      if (!this.playing) return;
      const dt = Math.min((now - this.last) / 1000, 0.1);
      this.last = now;
      this.t = Math.min(this.t + dt * this.speed, this.duration);
      if (this.t >= this.duration) this.playing = false;
      this.emit();
      if (this.playing) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
    this.emit();
  }
  pause() { this.playing = false; cancelAnimationFrame(this.raf); this.emit(); }
  toggle() { if (this.playing) this.pause(); else this.play(); }
}

export const clock = new Clock();

/** Sample index and fraction for time t on a uniform time base. */
export function at(t: number[], time: number): [number, number] {
  if (t.length < 2) return [0, 0];
  const dt = t[1] - t[0];
  const f = Math.min(Math.max(time / dt, 0), t.length - 1);
  const i = Math.min(Math.floor(f), t.length - 2);
  return [i, f - i];
}
export const lerp = (a: number[], i: number, f: number) => a[i] + (a[i + 1] - a[i]) * f;
/** Interpolate angles in degrees across the 0/360 wrap. */
export function lerpDeg(a: number[], i: number, f: number) {
  let d = a[i + 1] - a[i];
  if (d > 180) d -= 360; else if (d < -180) d += 360;
  return a[i] + d * f;
}
