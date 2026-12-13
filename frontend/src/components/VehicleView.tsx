// Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
/** Vehicle attitude view (three.js): the vehicle at its current roll / pitch / yaw, a ground grid
 *  that moves under it, compass, velocity (cyan) and acceleration (amber) arrows, orbit controls.
 *
 *  Frames: data are ENU + 3-2-1 Euler angles of body FRD w.r.t. NED (skills.md 3.1). three.js is
 *  y-up; T maps NED (n, e, d) -> three (e, -d, -n) and the model is built in the same mapping of
 *  body axes (nose -z, right wing +x, top +y), so the model rotation is T C_nb T^T. */
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Truth, VehicleSpec } from "../api";
import { at, clock, lerp, lerpDeg } from "../lib/playback";
import { useClock } from "../lib/useThrottled";

type Cam = "free" | "chase" | "top";
const D2R = Math.PI / 180;

function cnb(roll: number, pitch: number, yaw: number): number[][] {
  const [cr, sr, cp, sp, cy, sy] = [Math.cos(roll), Math.sin(roll), Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
  return [
    [cp * cy, sr * sp * cy - cr * sy, cr * sp * cy + sr * sy],
    [cp * sy, sr * sp * sy + cr * cy, cr * sp * sy - sr * cy],
    [-sp, sr * cp, cr * cp],
  ];
}
const T = [[0, 1, 0], [0, 0, -1], [-1, 0, 0]];
const mul = (a: number[][], b: number[][]) => a.map((r) => b[0].map((_, j) => r.reduce((s, v, k) => s + v * b[k][j], 0)));
const tr = (a: number[][]) => a[0].map((_, j) => a.map((r) => r[j]));

function mat(color: number, emissive = 0) {
  return new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.55, metalness: 0.15 });
}

/** Simple procedural models (no third-party assets), about 2 units long, nose at -z. */
function buildModel(kind: string, id: string): THREE.Group {
  const g = new THREE.Group();
  const body = mat(0xdbe4ee);
  const dark = mat(0x334155);
  const red = mat(0xef4444, 0x7f1d1d);
  const green = mat(0x22c55e, 0x14532d);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, ry = 0) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; g.add(o); return o;
  };
  if (kind === "quad") {
    add(new THREE.BoxGeometry(0.55, 0.16, 0.55), body);
    add(new THREE.SphereGeometry(0.12, 16, 12), mat(0xf59e0b, 0x78350f), 0, -0.02, -0.3); // camera = front
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const arm = add(new THREE.BoxGeometry(1.3, 0.05, 0.08), dark, sx * 0.42, 0.02, sz * 0.42);
      arm.rotation.y = sx * sz > 0 ? -Math.PI / 4 : Math.PI / 4;
      const rotor = add(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 28), new THREE.MeshStandardMaterial({ color: sz < 0 ? (sx < 0 ? 0xef4444 : 0x22c55e) : 0x94a3b8, transparent: true, opacity: 0.55 }), sx * 0.85, 0.1, sz * 0.85);
      rotor.userData.spin = true;
    }
    return g;
  }
  const jet = id === "jet";
  const fus = add(new THREE.CylinderGeometry(0.11, 0.07, 2.0, 20), body);
  fus.rotation.x = Math.PI / 2;
  const nose = add(new THREE.ConeGeometry(0.11, 0.35, 20), body, 0, 0, -1.17);
  nose.rotation.x = -Math.PI / 2;
  add(new THREE.BoxGeometry(0.16, 0.06, 0.25), mat(0x0ea5e9, 0x0c4a6e), 0, 0.09, -0.65); // canopy / cockpit
  const span = jet ? 1.05 : 1.15;
  const sweep = jet ? 0.5 : 0.05;
  for (const s of [-1, 1]) {
    const w = add(new THREE.BoxGeometry(span, 0.035, jet ? 0.42 : 0.32), body, s * (span / 2 + 0.05), 0, jet ? 0.0 : -0.1);
    w.rotation.y = -s * sweep;
    w.position.z += Math.abs(Math.sin(sweep)) * span / 2;
    add(new THREE.SphereGeometry(0.045, 10, 8), s < 0 ? red : green, s * (span + 0.08), 0, (jet ? 0.0 : -0.1) + Math.sin(sweep) * span * 0.95);
    const ht = add(new THREE.BoxGeometry(0.42, 0.025, 0.18), body, s * 0.22, 0, 0.9);
    ht.rotation.y = -s * sweep * 0.8;
  }
  add(new THREE.BoxGeometry(0.03, 0.38, 0.26), dark, 0, 0.2, 0.88);
  if (jet) for (const s of [-1, 1]) {
    const e = add(new THREE.CylinderGeometry(0.07, 0.07, 0.35, 14), dark, s * 0.2, 0.1, 0.55);
    e.rotation.x = Math.PI / 2;
  } else {
    const prop = add(new THREE.BoxGeometry(0.5, 0.04, 0.02), dark, 0, 0, -1.36);
    prop.userData.prop = true;
  }
  return g;
}

function label(text: string, color: string): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = color; x.font = "bold 44px Inter, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
  x.fillText(text, 32, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(1.1, 1.1, 1);
  return s;
}

interface Props { truth: Truth; vehicle: VehicleSpec; cruiseAlt: number; phases: string[] }

export default function VehicleView({ truth, vehicle, cruiseAlt, phases }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [cam, setCam] = useState<Cam>("free");
  const camRef = useRef(cam);
  camRef.current = cam;
  const data = useRef({ truth, vehicle, cruiseAlt });
  data.current = { truth, vehicle, cruiseAlt };

  useEffect(() => {
    const el = box.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
    camera.position.set(4.5, 2.6, 4.5);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = 2; controls.maxDistance = 30;
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(3, 8, 2); scene.add(sun);

    const ground = new THREE.Group();
    const grid = new THREE.GridHelper(60, 60, 0x3b4a63, 0x1f2b3d);
    ground.add(grid);
    const compass = new THREE.Group();
    for (const [t, x, z, c] of [["N", 0, -8, "#f87171"], ["E", 8, 0, "#cbd5e1"], ["S", 0, 8, "#cbd5e1"], ["W", -8, 0, "#cbd5e1"]] as const) {
      const s = label(t, c); s.position.set(x, 0.4, z); compass.add(s);
    }
    ground.add(compass);
    scene.add(ground);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(shadow);

    let model = buildModel(data.current.vehicle.kind, data.current.vehicle.id);
    let modelKey = data.current.vehicle.id;
    model.matrixAutoUpdate = false;
    scene.add(model);
    const vArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 2.6, 0x22d3ee, 0.35, 0.18);
    const aArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, 0xfbbf24, 0.3, 0.15);
    scene.add(vArrow, aArrow);

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();

    let raf = 0;
    let lastT = performance.now();
    let spin = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dtw = (now - lastT) / 1000; lastT = now;
      const { truth: d, vehicle: v, cruiseAlt: hc } = data.current;
      if (v.id !== modelKey) {
        scene.remove(model); model = buildModel(v.kind, v.id); model.matrixAutoUpdate = false; scene.add(model); modelKey = v.id;
      }
      if (!d.t.length) { renderer.render(scene, camera); return; }
      const [i, f] = at(d.t, clock.t);
      const roll = lerp(d.roll, i, f) * D2R, pitch = lerp(d.pitch, i, f) * D2R, yaw = lerpDeg(d.yaw, i, f) * D2R;
      const R = mul(mul(T, cnb(roll, pitch, yaw)), tr(T));
      model.matrix.set(R[0][0], R[0][1], R[0][2], 0, R[1][0], R[1][1], R[1][2], 0, R[2][0], R[2][1], R[2][2], 0, 0, 0, 0, 1);
      const spd = lerp(d.speed, i, f);
      spin += dtw * (spd > 0.5 || v.kind === "quad" ? 40 : 0);
      model.traverse((o) => { if (o.userData.spin) o.rotation.y = spin; if (o.userData.prop) o.rotation.z = spin; });
      // ground drops away as the vehicle climbs; the grid scrolls with the horizontal motion
      const alt = lerp(d.z, i, f);
      const gy = -0.25 - Math.min(Math.max(alt, 0) / Math.max(hc, 1), 1) * 3.0;
      const cell = Math.max(v.cruise_speed * clock.speed * 0.5, 1);
      const e = lerp(d.x, i, f) / cell, n = lerp(d.y, i, f) / cell;
      grid.position.set(-(e - Math.floor(e)), 0, n - Math.floor(n));
      ground.position.y = gy;
      shadow.position.set(0, gy + 0.01, 0);
      (shadow.material as THREE.MeshBasicMaterial).opacity = 0.4 * (1 - Math.min(Math.max(alt, 0) / Math.max(hc, 1), 1) * 0.7);
      const vx = lerp(d.vx, i, f), vy = lerp(d.vy, i, f), vz = lerp(d.vz, i, f);
      const vel = new THREE.Vector3(vx, vz, -vy);
      vArrow.visible = vel.length() > 0.3;
      if (vArrow.visible) vArrow.setDirection(vel.normalize());
      const acc = new THREE.Vector3(lerp(d.ax, i, f), lerp(d.az, i, f), -lerp(d.ay, i, f));
      const am = acc.length();
      aArrow.visible = am > 0.05;
      if (aArrow.visible) { aArrow.setDirection(acc.normalize()); aArrow.setLength(0.6 + Math.min(am / 9.81, 1) * 2.2, 0.3, 0.15); }
      const c = camRef.current;
      if (c === "free") controls.update();
      else {
        const fwd = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
        if (c === "chase") camera.position.copy(fwd.clone().multiplyScalar(-6).add(new THREE.Vector3(0, 1.8, 0)));
        else camera.position.set(0.001, 11, 0.001);
        camera.lookAt(0, 0, 0);
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div className="vehicle-view">
      <div ref={box} className="vv-canvas" />
      <Hud truth={truth} phases={phases} />
      <div className="vv-tools">
        <div className="seg small">
          {(["free", "chase", "top"] as Cam[]).map((c) => (
            <button key={c} className={cam === c ? "on" : ""} onClick={() => setCam(c)}
              title={c === "free" ? "drag to rotate, scroll to zoom" : c === "chase" ? "camera follows behind the vehicle" : "from above, North up"}>{c}</button>
          ))}
        </div>
      </div>
      <div className="vv-legend"><span style={{ color: "#22d3ee" }}>&#9632; velocity</span> <span style={{ color: "#fbbf24" }}>&#9632; acceleration</span> <span style={{ color: "#ef4444" }}>&#9679;</span>/<span style={{ color: "#22c55e" }}>&#9679;</span> left/right</div>
    </div>
  );
}

function Hud({ truth: d, phases }: { truth: Truth; phases: string[] }) {
  const t = useClock(10);
  if (!d.t.length) return null;
  const [i, f] = at(d.t, t);
  const k = f < 0.5 ? i : i + 1;
  return (
    <div className="vv-hud">
      <div><span>roll</span><b>{d.roll[k].toFixed(1)}&deg;</b></div>
      <div><span>pitch</span><b>{d.pitch[k].toFixed(1)}&deg;</b></div>
      <div><span>yaw</span><b>{d.yaw[k].toFixed(1)}&deg;</b></div>
      <div><span>speed</span><b>{d.speed[k].toFixed(1)} m/s</b></div>
      <div><span>alt</span><b>{d.z[k].toFixed(0)} m</b></div>
      <div><span>phase</span><b>{phases[d.phase[k]] ?? ""}</b></div>
    </div>
  );
}
