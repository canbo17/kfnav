// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** A time series panel with layers and a playback cursor. The data are drawn once; the cursor
 *  and the "flown so far" shading move with Plotly.relayout only (cheap). Click to seek. */
import Plotly from "plotly.js-dist-min";
import { useEffect, useMemo, useRef } from "react";
import { clock } from "../lib/playback";
import { ab } from "./Abbr";
import Plot from "./Plot";

export interface Layer { name: string; t: number[]; y: (number | null)[]; color: string; dash?: string; width?: number; mode?: "lines" | "markers"; size?: number; legend?: boolean }

interface Props {
  title: string; unit: string; layers: Layer[]; duration: number; wrap360?: boolean; yRange?: [number, number]; log?: boolean;
  /** extra shapes that move with the playback time (e.g. each filter's prediction ahead, dashed) */
  ahead?: (t: number) => unknown[];
}

export default function TimePlot({ title, unit, layers, duration, wrap360, yRange, log, ahead }: Props) {
  const div = useRef<HTMLDivElement | null>(null);
  const aheadRef = useRef(ahead);
  aheadRef.current = ahead;
  const shapes = (t: number) => [cursor(t), shade(t, duration), ...(aheadRef.current?.(t) ?? [])];
  const data = useMemo(() => layers.map((l) => ({
    type: "scatter", mode: l.mode ?? "lines", name: l.name, x: l.t,
    // break the line at the 0/360 jump instead of drawing a vertical stroke
    y: wrap360 ? l.y.map((v, i) => (v != null && i > 0 && l.y[i - 1] != null && Math.abs(v - (l.y[i - 1] as number)) > 180 ? null : v)) : l.y,
    line: { color: l.color, width: l.width ?? 1.6, dash: l.dash ?? "solid" },
    marker: { color: l.color, size: l.size ?? 4, opacity: l.mode === "markers" ? 0.55 : 1 },
    hovertemplate: `%{y:.2f} ${unit}<extra>${l.name}</extra>`,
    showlegend: l.legend ?? true,
  })), [layers, unit, wrap360]);
  const layout = useMemo(() => ({
    margin: { l: 46, r: 10, t: 8, b: 28 },
    showlegend: layers.length > 0,
    // "constant": legend symbols at a fixed, readable size (small dots in the plot stay small)
    legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { size: 10 }, itemsizing: "constant" },
    xaxis: { title: { text: "time (s)", font: { size: 10 }, standoff: 2 }, range: [0, duration], gridcolor: "#1f2b3d" },
    yaxis: { title: { text: `${title} (${unit})`, font: { size: 10 } }, gridcolor: "#1f2b3d", ...(wrap360 ? { range: [0, 360], dtick: 90 } : {}), ...(yRange ? { range: yRange } : {}), ...(log ? { type: "log" } : {}) },
    shapes: shapes(clock.t),
    hovermode: "x",
  }), [layers.length, title, unit, duration, wrap360, yRange?.[0], yRange?.[1], log, ahead]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let last = 0;
    let pending = 0;
    const move = () => {
      const d = div.current as (HTMLDivElement & { _fullLayout?: unknown }) | null;
      if (!d?._fullLayout) return;
      void Plotly.relayout(d, { shapes: shapes(clock.t) } as Partial<Plotly.Layout>);
    };
    const un = clock.subscribe(() => {
      const now = performance.now();
      if (now - last > 90) { last = now; move(); }
      else { clearTimeout(pending); pending = window.setTimeout(move, 100); }
    });
    return () => { un(); clearTimeout(pending); };
  }, [duration]);

  return (
    <div className="panel">
      <div className="panel-title"><span>{ab(title)}</span></div>
      <Plot className="plot fill" data={data} layout={layout} onReady={(d) => { div.current = d; }}
        config={{ displayModeBar: false }}
        onClick={(pt) => { if (typeof pt.x === "number") clock.seek(pt.x); }} />
    </div>
  );
}

const cursor = (t: number) => ({ type: "line", xref: "x", yref: "paper", x0: t, x1: t, y0: 0, y1: 1, line: { color: "#f8fafc", width: 1.2 } });
const shade = (t: number, dur: number) => ({ type: "rect", xref: "x", yref: "paper", x0: t, x1: dur, y0: 0, y1: 1, fillcolor: "rgba(7,11,20,0.45)", line: { width: 0 }, layer: "above" });
