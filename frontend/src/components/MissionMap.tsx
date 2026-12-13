// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Mission map (MapLibre, OpenTopoMap): click to place waypoints, drag markers to move them. */
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Feature } from "geojson";
import { useEffect, useRef } from "react";

export type ClickMode = "waypoint" | "departure" | "destination";
type LL = [number, number];

interface Props {
  route: LL[];
  flown?: { lat: number[]; lon: number[] } | null;
  mode: ClickMode;
  onChange: (route: LL[]) => void;
  fitKey: string;
}

const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    topo: {
      type: "raster", tileSize: 256, maxzoom: 17,
      tiles: ["a", "b", "c"].map((x) => `https://${x}.tile.opentopomap.org/{z}/{x}/{y}.png`),
      attribution: "© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)",
    },
  },
  layers: [{ id: "topo", type: "raster", source: "topo", paint: { "raster-saturation": -0.35, "raster-brightness-max": 0.85 } }],
};

const line = (coords: [number, number][]): Feature => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } });

export default function MissionMap({ route, flown, mode, onChange, fitKey }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const st = useRef({ route, mode, onChange });
  st.current = { route, mode, onChange };

  useEffect(() => {
    const m = new maplibregl.Map({ container: box.current!, style: STYLE, center: [route[0][1], route[0][0]], zoom: 11, attributionControl: { compact: true } });
    m.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");
    m.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    m.on("load", () => {
      m.addSource("route", { type: "geojson", data: line([]) });
      m.addSource("flown", { type: "geojson", data: line([]) });
      m.addLayer({ id: "route", type: "line", source: "route", paint: { "line-color": "#1e293b", "line-width": 2.5, "line-dasharray": [2, 1.5] } });
      m.addLayer({ id: "flown", type: "line", source: "flown", paint: { "line-color": "#0284c7", "line-width": 3.5 } });
      draw();
    });
    m.on("click", (e) => {
      const { route: r, mode: md, onChange: ch } = st.current;
      const p: LL = [+e.lngLat.lat.toFixed(6), +e.lngLat.lng.toFixed(6)];
      if (md === "departure") ch([p, ...r.slice(1)]);
      else if (md === "destination") ch([...r.slice(0, -1), p]);
      else ch([...r.slice(0, -1), p, r[r.length - 1]]);
    });
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const draw = () => {
    const m = map.current;
    if (!m || !m.isStyleLoaded()) return;
    (m.getSource("route") as maplibregl.GeoJSONSource | undefined)?.setData(line(route.map(([la, lo]) => [lo, la])));
    (m.getSource("flown") as maplibregl.GeoJSONSource | undefined)?.setData(line(flown ? flown.lat.map((la, i) => [flown.lon[i], la]) : []));
    markers.current.forEach((mk) => mk.remove());
    markers.current = route.map(([la, lo], i) => {
      const el = document.createElement("div");
      const kind = i === 0 ? "dep" : i === route.length - 1 ? "dst" : "wp";
      el.className = `mk mk-${kind}`;
      el.textContent = kind === "dep" ? "D" : kind === "dst" ? "A" : String(i);
      el.title = kind === "dep" ? "departure (drag to move)" : kind === "dst" ? "destination / arrival (drag to move)" : `waypoint ${i} (drag to move)`;
      const mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([lo, la]).addTo(m);
      mk.on("dragend", () => {
        const q = mk.getLngLat();
        const r = [...st.current.route];
        r[i] = [+q.lat.toFixed(6), +q.lng.toFixed(6)];
        st.current.onChange(r);
      });
      return mk;
    });
  };
  useEffect(draw, [route, flown]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const b = new maplibregl.LngLatBounds();
    route.forEach(([la, lo]) => b.extend([lo, la]));
    m.fitBounds(b, { padding: 70, duration: 600, maxZoom: 15 });
  }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="mission-map" />;
}
