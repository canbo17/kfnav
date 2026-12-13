// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Tracker map (MapLibre 2D): radar sites with their maximum-range circles, the route, the true
 *  path, the radar measurements of the last minute, the EKF track and both vehicle positions,
 *  synced with the playback clock. Click to add a radar (up to MAX_RADARS), drag one to move it. */
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { Feature, FeatureCollection } from "geojson";
import { useEffect, useRef } from "react";
import type { RunResult } from "../api";
import { COLORS, MAX_RADARS, RADAR_COLORS, type Layers } from "../lib/layers";
import { at, clock } from "../lib/playback";

maplibregl.setWorkerUrl(workerUrl);

type LL = [number, number];
const M = 111320;
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
const SRC = ["route", "truth", "cover", "meas", "track", "pos"] as const;

const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    topo: {
      type: "raster", tileSize: 256, maxzoom: 17,
      tiles: ["a", "b", "c"].map((x) => `https://${x}.tile.opentopomap.org/{z}/{x}/{y}.png`),
      attribution: "© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)",
    },
    ...Object.fromEntries(SRC.map((s) => [s, { type: "geojson", data: empty }])),
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#d6d3cc" } },
    { id: "topo", type: "raster", source: "topo", paint: { "raster-saturation": -0.6, "raster-brightness-max": 0.7 } },
    { id: "cover-fill", type: "fill", source: "cover", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.07 } },
    { id: "cover", type: "line", source: "cover", paint: { "line-color": ["get", "color"], "line-width": 1.5, "line-dasharray": [3, 2] } },
    { id: "route", type: "line", source: "route", paint: { "line-color": "#1e293b", "line-width": 2, "line-dasharray": [2, 1.5] } },
    { id: "truth", type: "line", source: "truth", paint: { "line-color": COLORS.truth, "line-width": 2.5 } },
    { id: "track", type: "line", source: "track", paint: { "line-color": COLORS.track, "line-width": 2 } },
    { id: "meas", type: "circle", source: "meas", paint: { "circle-radius": 3.6, "circle-color": ["get", "color"], "circle-opacity": ["get", "a"], "circle-stroke-color": "#0f172a", "circle-stroke-width": 0.6 } },
    { id: "pos", type: "circle", source: "pos", paint: { "circle-radius": ["get", "r"], "circle-color": ["get", "color"], "circle-stroke-color": "#0f172a", "circle-stroke-width": 1.5 } },
  ],
};

const pt = (c: LL, p: Record<string, unknown> = {}): Feature => ({ type: "Feature", properties: p, geometry: { type: "Point", coordinates: c } });
const ln = (c: LL[]): Feature => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: c } });
const fc = (f: Feature[]): FeatureCollection => ({ type: "FeatureCollection", features: f });

/** radars: the configured sites (null = the defaults of the last run). Drawn straight away, so a
 *  click shows its radar before the re-run finishes, and quick clicks never overwrite each other. */
interface Props { res: RunResult; layers: Layers; radars: LL[] | null; onRadars: (r: LL[]) => void }

export default function TrackerMap({ res, layers, radars, onRadars }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const mks = useRef<maplibregl.Marker[]>([]);
  const ready = useRef(false); // style parsed (isStyleLoaded() also goes false while tiles load)
  const st = useRef({ res, layers, onRadars, radars });
  st.current = { res, layers, onRadars, radars };

  // ENU (m) -> [lon, lat], small-area approximation around the mission origin (display only)
  const toLL = (e: number, n: number): LL => {
    const [la0, lo0] = st.current.res.meta.origin;
    return [lo0 + e / (M * Math.cos((la0 * Math.PI) / 180)), la0 + n / M];
  };
  const sitesLL = (): LL[] => (st.current.radars ?? st.current.res.tracker.sites.map((s) => [s.lat, s.lon] as LL)).map((x) => [...x] as LL);

  const drawStatic = () => {
    const m = map.current;
    if (!m || !ready.current) return;
    const { res: r, layers: l } = st.current;
    const sites = sitesLL();
    const src = (id: string) => m.getSource(id) as maplibregl.GeoJSONSource | undefined;
    src("route")?.setData(fc([ln(r.route.latlon.map(([a, b]) => [b, a]))]));
    src("truth")?.setData(fc(l.truth ? [ln(r.truth.lat.map((a, i) => [r.truth.lon[i], a]))] : []));
    const R = r.meta.radar_spec.max_range_km * 1000;
    src("cover")?.setData(fc(sites.map(([la, lo], k) => {
      const ring: LL[] = [];
      const kx = M * Math.cos((la * Math.PI) / 180);
      for (let i = 0; i <= 72; i++) { const a = (i / 72) * 2 * Math.PI; ring.push([lo + (R * Math.sin(a)) / kx, la + (R * Math.cos(a)) / M]); }
      return { type: "Feature", properties: { color: RADAR_COLORS[k] }, geometry: { type: "Polygon", coordinates: [ring] } } as Feature;
    })));
    mks.current.forEach((x) => x.remove());
    mks.current = sites.map(([la, lo], k) => {
      const el = document.createElement("div");
      el.className = "radar-mk";
      el.style.background = RADAR_COLORS[k];
      el.textContent = `R${k + 1}`;
      el.title = `radar ${k + 1} (drag to move)`;
      const mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([lo, la]).addTo(m);
      mk.on("dragend", () => {
        const q = mk.getLngLat();
        const all = sitesLL();
        all[k] = [+q.lat.toFixed(5), +q.lng.toFixed(5)];
        st.current.onRadars(all);
      });
      return mk;
    });
    drawTime();
  };

  /** the parts that move with the clock: recent measurements, the track so far, positions */
  const drawTime = () => {
    const m = map.current;
    if (!m || !ready.current) return;
    const { res: r, layers: l } = st.current;
    const t = clock.t;
    const src = (id: string) => m.getSource(id) as maplibregl.GeoJSONSource | undefined;
    const ms = r.tracker.meas;
    const meas: Feature[] = [];
    if (l.radar) {
      for (let i = 0; i < ms.t.length && ms.t[i] <= t; i++) {
        if (ms.t[i] < t - 60) continue; // the last minute, fading
        meas.push(pt(toLL(ms.x[i], ms.y[i]), { color: RADAR_COLORS[ms.rid[i]], a: 0.25 + 0.75 * (1 - (t - ms.t[i]) / 60) }));
      }
    }
    src("meas")?.setData(fc(meas));
    const d = r.truth, tk = r.tracker.track;
    const [k] = at(d.t, t);
    const tr: LL[] = [];
    const segs: Feature[] = [];
    if (l.track) {
      for (let i = 0; i <= k; i++) {
        if (tk.x[i] == null) { if (tr.length > 1) segs.push(ln([...tr])); tr.length = 0; continue; }
        tr.push(toLL(tk.x[i]!, tk.y[i]!));
      }
      if (tr.length > 1) segs.push(ln(tr));
    }
    src("track")?.setData(fc(segs));
    const pos: Feature[] = [pt([d.lon[k], d.lat[k]], { color: "#f8fafc", r: 6 })];
    if (l.track && tk.x[k] != null) pos.push(pt(toLL(tk.x[k]!, tk.y[k]!), { color: tk.status[k] === 2 ? "#fbbf24" : COLORS.track, r: 4.5 }));
    src("pos")?.setData(fc(pos));
  };
  const staticRef = useRef(drawStatic);
  staticRef.current = drawStatic;
  const timeRef = useRef(drawTime);
  timeRef.current = drawTime;

  useEffect(() => {
    const m = new maplibregl.Map({ container: box.current!, style: STYLE, center: [res.meta.origin[1], res.meta.origin[0]], zoom: 9, attributionControl: { compact: true } });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    m.on("load", () => {
      ready.current = true;
      staticRef.current(); fit(m, false);
      box.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"); // small panel: start folded
    });
    m.on("click", (e) => {
      const all = sitesLL();
      if (all.length >= MAX_RADARS) return;
      st.current.onRadars([...all, [+e.lngLat.lat.toFixed(5), +e.lngLat.lng.toFixed(5)]]);
    });
    map.current = m;
    (window as unknown as { __kftrk?: maplibregl.Map }).__kftrk = m;
    let last = 0, timer = 0;
    const un = clock.subscribe(() => {
      const now = performance.now();
      if (now - last > 150) { last = now; timeRef.current(); }
      else { clearTimeout(timer); timer = window.setTimeout(() => timeRef.current(), 160); }
    });
    return () => { un(); clearTimeout(timer); m.remove(); map.current = null; ready.current = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fit = (m: maplibregl.Map, animate: boolean) => {
    const b = new maplibregl.LngLatBounds();
    const r = st.current.res;
    r.route.latlon.forEach(([a, o]) => b.extend([o, a]));
    r.tracker.sites.forEach((s) => b.extend([s.lon, s.lat]));
    m.fitBounds(b, { padding: 40, duration: animate ? 500 : 0, maxZoom: 14 });
  };
  useEffect(() => drawStatic(), [res, layers, radars]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (map.current && ready.current) fit(map.current, true); }, [res.meta.route_len_m]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="panel trk-map-panel">
      <div className="panel-title">radar network <span className="muted small">click: add radar · drag: move</span></div>
      <div ref={box} className="trk-map" />
      <div className="trk-legend small">
        <span><i style={{ background: "#f8fafc" }} />truth</span>
        <span><i style={{ background: COLORS.track }} />track</span>
        <span><i style={{ background: "#fbbf24" }} />coasting</span>
        <span className="muted">dots: radar measurements, last 60 s</span>
      </div>
    </div>
  );
}
