# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Single entry point for every transport (FastAPI in development, Pyodide in production).

Takes and returns plain dicts / lists of floats, so the browser worker and the HTTP API give the
same result for the same config (skills.md 6).
"""

from __future__ import annotations

import time
from dataclasses import asdict, fields
from typing import Any

import numpy as np

from kfnav import __version__
from kfnav.core import attitude, flight, gps, imu, vehicles
from kfnav.core.frames import LocalFrame

# default missions per vehicle (lat, lon); Mojave desert, open terrain
MISSIONS: dict[str, list[list[float]]] = {
    "quad": [[35.0500, -117.8000], [35.0590, -117.7900], [35.0530, -117.7800]],
    "uav": [[35.0500, -117.8000], [35.0900, -117.7400], [35.0300, -117.6800]],
    "jet": [[35.0500, -117.8000], [35.9000, -117.2000], [35.4000, -116.3000]],
}


def presets() -> dict[str, Any]:
    return {"version": __version__, "vehicles": vehicles.as_dicts(),
            "default_vehicle": vehicles.DEFAULT_VEHICLE, "missions": MISSIONS,
            "phases": list(flight.PHASES),
            "imu_grades": [{"id": k, "label": lab, **asdict(g)}
                           for k, (lab, g) in imu.GRADES.items()],
            "default_imu_grade": imu.DEFAULT_GRADE, "gps_default": asdict(gps.GpsSpec())}


def _route(cfg: dict[str, Any]) -> tuple[LocalFrame, flight.Route, np.ndarray]:
    ll = np.asarray(cfg.get("route") or MISSIONS[cfg.get("vehicle", vehicles.DEFAULT_VEHICLE)],
                    dtype=float)
    if ll.ndim != 2 or ll.shape[1] != 2 or len(ll) < 2:
        raise ValueError("route must be a list of [lat, lon] pairs, at least two")
    if len(ll) > 20:
        raise ValueError("at most 20 waypoints")
    frame = LocalFrame(ll[0, 0], ll[0, 1], 0.0)
    enu = frame.to_enu(ll[:, 0], ll[:, 1], 0.0)
    return frame, flight.Route(enu[:, :2]), ll


def _r(a: np.ndarray, nd: int) -> list[float | None]:
    """Rounded floats for JSON; NaN -> None (JSON null)."""
    return [None if x != x else round(float(x), nd) for x in a]


def run(cfg: dict[str, Any]) -> dict[str, Any]:
    """Whole pipeline for one config. v1: truth flight + derived attitude (build step 1)."""
    t0 = time.perf_counter()
    vid = cfg.get("vehicle", vehicles.DEFAULT_VEHICLE)
    veh = vehicles.get(vid, cfg.get("vehicle_overrides"))
    frame, route, ll = _route(cfg)
    rate = float(cfg.get("truth_rate_hz", 100.0))
    if not 10.0 <= rate <= 400.0:
        raise ValueError("truth_rate_hz must be within 10..400")
    tr = flight.fly(route, veh, dt=1.0 / rate)
    initial = float(route.leg_course[0])
    derive = attitude.quad if veh.kind == "quad" else attitude.fixed_wing
    roll, pitch, yaw = derive(tr.vel, tr.acc, initial_yaw=initial,
                              min_speed=2.0 if veh.kind == "quad" else 0.5)
    if veh.kind == "fixed_wing":
        roll = tr.roll  # the bank state itself (derived roll matches it; see tests)
    rates = attitude.body_rates(tr.t, roll, pitch, yaw)
    t_truth = time.perf_counter() - t0
    seed = int(cfg.get("seed", 1))

    # ---- onboard IMU (strapdown) + IMU-only dead reckoning
    icfg = cfg.get("imu") or {}
    grade_id = icfg.get("grade", imu.DEFAULT_GRADE)
    g = imu.grade(grade_id, icfg.get("overrides"))
    f_b, w_b, c_nb = imu.ideal(tr.t, tr.vel, roll, pitch, yaw)
    im = imu.measure(tr.t, f_b, w_b, g, bool(icfg.get("noise", True)), seed * 1000 + 1)
    dr = imu.dead_reckon(im.f_meas, im.w_meas, im.dt, c_nb[0], tr.pos[0], tr.vel[0])
    t_imu = time.perf_counter() - t0 - t_truth

    # ---- onboard GPS
    gcfg = dict(cfg.get("gps") or {})
    gnoise = bool(gcfg.pop("noise", True))
    known = {f.name for f in fields(gps.GpsSpec)}
    bad = set(gcfg) - known
    if bad:
        raise ValueError(f"unknown GPS fields {sorted(bad)}")
    outages = tuple((float(a), float(b)) for a, b in gcfg.pop("outages", ()))
    gspec = gps.GpsSpec(**{k: float(v) for k, v in gcfg.items()}, outages=outages)
    gd = gps.measure(tr.t, tr.pos, tr.vel, gspec, gnoise, seed * 1000 + 2)

    disp = float(cfg.get("display_rate_hz", 10.0))
    step = max(1, round(rate / disp))
    sl = slice(0, None, step)
    lat, lon, _ = frame.to_geodetic(tr.pos[sl] * np.array([1.0, 1.0, 0.0]))
    p = tr.pos[sl]
    v = tr.vel[sl]
    a = tr.acc[sl]
    truth = {
        "t": _r(tr.t[sl], 2),
        "x": _r(p[:, 0], 2), "y": _r(p[:, 1], 2), "z": _r(p[:, 2], 2),
        "vx": _r(v[:, 0], 3), "vy": _r(v[:, 1], 3), "vz": _r(v[:, 2], 3),
        "ax": _r(a[:, 0], 4), "ay": _r(a[:, 1], 4), "az": _r(a[:, 2], 4),
        "speed": _r(np.linalg.norm(v, axis=1), 3),
        "roll": _r(np.degrees(roll[sl]), 3), "pitch": _r(np.degrees(pitch[sl]), 3),
        "yaw": _r(np.degrees(yaw[sl]) % 360.0, 3),
        "p": _r(np.degrees(rates[sl, 0]), 3), "q": _r(np.degrees(rates[sl, 1]), 3),
        "r": _r(np.degrees(rates[sl, 2]), 3),
        "phase": tr.phase[::step],
        "lat": _r(lat, 6), "lon": _r(lon, 6),
    }
    deg = np.degrees
    imu_out = {
        "t": _r(im.t[sl], 2),
        **{f"f{ax}": _r(im.f_meas[sl, i], 4) for i, ax in enumerate("xyz")},
        **{f"f{ax}_true": _r(im.f_true[sl, i], 4) for i, ax in enumerate("xyz")},
        **{f"w{ax}": _r(deg(im.w_meas[sl, i]), 4) for i, ax in enumerate("xyz")},
        **{f"w{ax}_true": _r(deg(im.w_true[sl, i]), 4) for i, ax in enumerate("xyz")},
    }
    perr = dr.pos[sl] - p
    ins = {
        "x": _r(dr.pos[sl, 0], 2), "y": _r(dr.pos[sl, 1], 2), "z": _r(dr.pos[sl, 2], 2),
        "roll": _r(deg(dr.roll[sl]), 3), "pitch": _r(deg(dr.pitch[sl]), 3),
        "yaw": _r(deg(dr.yaw[sl]) % 360.0, 3),
        "err_h": _r(np.hypot(perr[:, 0], perr[:, 1]), 2), "err_v": _r(perr[:, 2], 2),
    }
    gerr = gd.pos - gd.pos_true
    glat, glon, _ = frame.to_geodetic(gd.pos * np.array([1.0, 1.0, 0.0]))
    gvh = np.hypot(gd.vel[:, 0], gd.vel[:, 1])
    gps_out = {
        "t": _r(gd.t, 2), "valid": [int(x) for x in gd.valid],
        "x": _r(gd.pos[:, 0], 2), "y": _r(gd.pos[:, 1], 2), "z": _r(gd.pos[:, 2], 2),
        "vx": _r(gd.vel[:, 0], 3), "vy": _r(gd.vel[:, 1], 3), "vz": _r(gd.vel[:, 2], 3),
        "lat": _r(glat, 7), "lon": _r(glon, 7),
        # course over ground and flight-path angle from the GPS velocity (undefined when slow)
        "course": _r(np.where(gvh > 1.0, deg(np.arctan2(gd.vel[:, 0], gd.vel[:, 1])) % 360.0,
                              np.nan), 3),
        "fpa": _r(np.where(gvh > 1.0, deg(np.arctan2(gd.vel[:, 2], gvh)), np.nan), 3),
        "err_h": _r(np.hypot(gerr[:, 0], gerr[:, 1]), 3), "err_v": _r(gerr[:, 2], 3),
    }
    return {
        "meta": {
            "version": __version__, "vehicle": vid, "vehicle_spec": asdict(veh), "seed": seed,
            "origin": [frame.lat0, frame.lon0], "route_len_m": round(route.length, 1),
            "duration_s": round(float(tr.t[-1]), 2), "cruise_alt_m": round(tr.cruise_alt, 1),
            "truth_rate_hz": rate, "display_rate_hz": rate / step, "samples": len(tr.t),
            "imu_grade": grade_id, "imu_spec": asdict(g),
            "imu_noise": bool(icfg.get("noise", True)),
            "gps_spec": {**asdict(gspec), "outages": [list(o) for o in gspec.outages]},
            "gps_noise": gnoise,
            "notes": tr.notes, "phases": list(flight.PHASES),
            "timing_ms": {"truth": round(1000 * t_truth, 1), "imu": round(1000 * t_imu, 1),
                          "total": round(1000 * (time.perf_counter() - t0), 1)},
        },
        "route": {"latlon": ll.tolist(), "enu": np.round(route.xy, 2).tolist()},
        "truth": truth,
        "imu": imu_out,
        "ins": ins,
        "gps": gps_out,
    }
