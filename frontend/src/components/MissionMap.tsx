// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Mission map (MapLibre, OpenTopoMap): click to place stops, drag markers to move them.
 *  After a flight: the ground track and a moving vehicle marker. 3D: terrain (AWS Terrarium DEM),
 *  tilted camera, the flight path drawn as a ribbon at its altitude and the vehicle as a small block
 *  on a stem (altitudes are above the departure ground; the simulation has no terrain). */
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 ships an ES-module worker that imports a sibling chunk; let Vite bundle it
// (same fix as InSAR Studio GeoMap.tsx)
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import { useEffect, useRef } from "react";
import type { Truth } from "../api";
import { at, clock } from "../lib/playback";

maplibregl.setWorkerUrl(workerUrl);

export type ClickMode = "stop" | "departure" | "arrival";
export type MapDim = "2d" | "3d";
type LL = [number, number];

interface Props {
  route: LL[];
  flown?: Truth | null;
  mode: ClickMode;
  onChange: (route: LL[]) => void;
  fitKey: string;
  dim: MapDim;
}

const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    topo: {
      type: "raster", tileSize: 256, maxzoom: 17,
      tiles: ["a", "b", "c"].map((x) => `https://${x}.tile.opentopomap.org/{z}/{x}/{y}.png`),
      attribution: "© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)",
    },
    dem: {
      type: "raster-dem", encoding: "terrarium", tileSize: 256, maxzoom: 14,
      tiles: ["https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png"],
      attribution: "Terrain: Mapzen / AWS Terrain Tiles",
    },
    // lines live in the style itself, so setData works as soon as the style is parsed
    route: { type: "geojson", data: empty },
    flown: { type: "geojson", data: empty },
    path3d: { type: "geojson", data: empty },
    veh3d: { type: "geojson", data: empty },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#d6d3cc" } }, // while tiles load
    { id: "topo", type: "raster", source: "topo", paint: { "raster-saturation": -0.35, "raster-brightness-max": 0.85 } },
    { id: "route", type: "line", source: "route", paint: { "line-color": "#1e293b", "line-width": 2.5, "line-dasharray": [2, 1.5] } },
    { id: "flown", type: "line", source: "flown", paint: { "line-color": "#0284c7", "line-width": 3.5 } },
    { id: "path3d", type: "fill-extrusion", source: "path3d", layout: { visibility: "none" },
      paint: { "fill-extrusion-color": "#0ea5e9", "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "top"], "fill-extrusion-opacity": 0.85 } },
    { id: "veh3d", type: "fill-extrusion", source: "veh3d", layout: { visibility: "none" },
      paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "top"], "fill-extrusion-opacity": 0.95 } },
  ],
};

const line = (coords: [number, number][]): Feature => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } });
const M_PER_DEG = 111320;

/** A square (or a segment quad) around ENU-ish metre offsets from (lat, lon). */
function quad(lat: number, lon: number, pts: [number, number][], props: Record<string, unknown>): Feature<Polygon> {
  const k = Math.cos((lat * Math.PI) / 180);
  const ring = pts.map(([e, n]) => [lon + e / (M_PER_DEG * k), lat + n / M_PER_DEG]);
  ring.push(ring[0]);
  return { type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: [ring] } };
}

function ribbon(d: Truth, width: number): FeatureCollection {
  const n = d.t.length;
  const step = Math.max(1, Math.floor(n / 500));
  const f: Feature[] = [];
  for (let i = 0; i + step < n; i += step) {
    const j = i + step;
    const de = d.x[j] - d.x[i], dn = d.y[j] - d.y[i];
    const L = Math.hypot(de, dn) || 1;
    const pe = (-dn / L) * width / 2, pn = (de / L) * width / 2;
    const z = Math.max((d.z[i] + d.z[j]) / 2, 0);
    f.push(quad(d.lat[i], d.lon[i], [[pe, pn], [de + pe, dn + pn], [de - pe, dn - pn], [-pe, -pn]], { base: Math.max(z - width / 4, 0), top: z + width / 4 }));
  }
  return { type: "FeatureCollection", features: f };
}

function vehicleBlock(d: Truth, time: number, size: number): FeatureCollection {
  const [i] = at(d.t, time);
  const z = Math.max(d.z[i], 0);
  const s = size / 2, w = size / 8;
  return { type: "FeatureCollection", features: [
    quad(d.lat[i], d.lon[i], [[-s, -s], [s, -s], [s, s], [-s, s]], { base: z, top: z + size * 0.6, color: "#f8fafc" }),
    quad(d.lat[i], d.lon[i], [[-w, -w], [w, -w], [w, w], [-w, w]], { base: 0, top: z, color: "#f59e0b" }),
  ] };
}

export default function MissionMap({ route, flown, mode, onChange, fitKey, dim }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const veh = useRef<maplibregl.Marker | null>(null);
  const st = useRef({ route, mode, onChange, flown, dim });
  st.current = { route, mode, onChange, flown, dim };

  const size = () => {
    const d = st.current.flown;
    const span = d ? Math.max(...d.x.map(Math.abs), ...d.y.map(Math.abs), 500) : 2000;
    return Math.max(span / 120, 6);
  };

  // vehicle position indicator, synced with the playback clock (10 Hz)
  const placeVehicle = () => {
    const m = map.current, d = st.current.flown;
    if (!m || !d?.t.length) { veh.current?.remove(); veh.current = null; return; }
    const [i] = at(d.t, clock.t);
    if (st.current.dim === "3d") {
      veh.current?.remove(); veh.current = null;
      (m.getSource("veh3d") as maplibregl.GeoJSONSource | undefined)?.setData(vehicleBlock(d, clock.t, size() * 3));
      return;
    }
    if (!veh.current) {
      const el = document.createElement("div");
      el.className = "veh-mk";
      el.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M12 2 L14 9 L22 13 L22 15 L14 13 L13.5 19 L16 21 L16 22 L12 21 L8 22 L8 21 L10.5 19 L10 13 L2 15 L2 13 L10 9 Z" fill="#f8fafc" stroke="#0f172a" stroke-width="1.2"/></svg>';
      veh.current = new maplibregl.Marker({ element: el, rotationAlignment: "map" }).setLngLat([d.lon[i], d.lat[i]]).addTo(m);
    }
    veh.current.setLngLat([d.lon[i], d.lat[i]]).setRotation(d.yaw[i]);
  };
  const placeRef = useRef(placeVehicle);
  placeRef.current = placeVehicle;

  useEffect(() => {
    const m = new maplibregl.Map({ container: box.current!, style: STYLE, center: [route[0][1], route[0][0]], zoom: 11, maxPitch: 80, attributionControl: { compact: true } });
    m.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
    m.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    m.on("styledata", () => drawRef.current());
    m.on("load", () => { drawRef.current(); fitRef.current(false); applyDim(m, st.current.dim, false); });
    m.on("click", (e) => {
      const { route: r, mode: md, onChange: ch } = st.current;
      const p: LL = [+e.lngLat.lat.toFixed(6), +e.lngLat.lng.toFixed(6)];
      if (md === "departure") ch([p, ...r.slice(1)]);
      else if (md === "arrival") ch([...r.slice(0, -1), p]);
      else ch([...r.slice(0, -1), p, r[r.length - 1]]);
    });
    map.current = m;
    (window as unknown as { __kfmap?: maplibregl.Map }).__kfmap = m; // for automated UI checks
    let last = 0, timer = 0;
    const un = clock.subscribe(() => {
      const now = performance.now();
      if (now - last > 100) { last = now; placeRef.current(); }
      else { clearTimeout(timer); timer = window.setTimeout(() => placeRef.current(), 110); }
    });
    return () => { un(); clearTimeout(timer); m.remove(); map.current = null; veh.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const draw = () => {
    const m = map.current;
    if (!m) return;
    (m.getSource("route") as maplibregl.GeoJSONSource | undefined)?.setData(line(route.map(([la, lo]) => [lo, la])));
    (m.getSource("flown") as maplibregl.GeoJSONSource | undefined)?.setData(line(flown ? flown.lat.map((la, i) => [flown.lon[i], la]) : []));
    (m.getSource("path3d") as maplibregl.GeoJSONSource | undefined)?.setData(flown ? ribbon(flown, size()) : empty);
    if (!flown) (m.getSource("veh3d") as maplibregl.GeoJSONSource | undefined)?.setData(empty);
    markers.current.forEach((mk) => mk.remove());
    markers.current = route.map(([la, lo], i) => {
      const el = document.createElement("div");
      const kind = i === 0 ? "dep" : i === route.length - 1 ? "dst" : "wp";
      el.className = `mk mk-${kind}`;
      el.textContent = kind === "dep" ? "D" : kind === "dst" ? "A" : `S${i}`;
      el.title = kind === "dep" ? "departure (drag to move)" : kind === "dst" ? "arrival (drag to move)" : `stop ${i}: the route passes over it (drag to move)`;
      const mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([lo, la]).addTo(m);
      mk.on("dragend", () => {
        const q = mk.getLngLat();
        const r = [...st.current.route];
        r[i] = [+q.lat.toFixed(6), +q.lng.toFixed(6)];
        st.current.onChange(r);
      });
      return mk;
    });
    placeVehicle();
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(draw, [route, flown]); // eslint-disable-line react-hooks/exhaustive-deps

  const fit = (animate = true) => {
    const m = map.current;
    if (!m) return;
    const b = new maplibregl.LngLatBounds();
    route.forEach(([la, lo]) => b.extend([lo, la]));
    m.fitBounds(b, { padding: 90, duration: animate ? 600 : 0, maxZoom: 15, pitch: st.current.dim === "3d" ? 60 : 0 });
  };
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useEffect(() => fit(), [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (m && m.isStyleLoaded()) applyDim(m, dim, true);
    placeVehicle();
  }, [dim]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="mission-map" />;
}

function applyDim(m: maplibregl.Map, dim: MapDim, animate: boolean) {
  const three = dim === "3d";
  m.setTerrain(three ? { source: "dem", exaggeration: 1.0 } : null);
  m.setLayoutProperty("path3d", "visibility", three ? "visible" : "none");
  m.setLayoutProperty("veh3d", "visibility", three ? "visible" : "none");
  m.easeTo({ pitch: three ? 60 : 0, bearing: three ? m.getBearing() || -20 : 0, duration: animate ? 700 : 0 });
}
