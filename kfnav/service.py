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
from kfnav.core import attitude, flight, fusion, gps, imu, ins_gps, radar, tracker, vehicles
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
            "default_imu_grade": imu.DEFAULT_GRADE, "gps_default": asdict(gps.GpsSpec()),
            "radar_default": asdict(radar.RadarSpec()),
            "tracker_default": asdict(tracker.TrackerSpec()),
            "nav_default": asdict(ins_gps.NavTuning())}


MAX_RADARS = 6  # a UI limit (one colour each); the tracker itself takes any number


def default_sites(route: flight.Route, max_range_m: float) -> list[tuple[float, float]]:
    """Radars beside the departure and the arrival (left of the track, offset ~20 % of the route,
    300 m .. 5 km); a third at the middle of the route when two cannot cover it. ENU (east, north).
    """
    off = min(max(0.2 * route.length, 300.0), 5000.0)
    cum = np.r_[0.0, np.cumsum(route.leg_len)]

    def beside(d: float) -> tuple[float, float]:
        k = min(int(np.searchsorted(cum, d, side="right")) - 1, len(route.leg_len) - 1)
        f = (d - cum[k]) / route.leg_len[k]
        pt = route.xy[k] + f * (route.xy[k + 1] - route.xy[k])
        left = route.leg_course[k] - np.pi / 2  # course is from North, clockwise
        return float(pt[0] + off * np.sin(left)), float(pt[1] + off * np.cos(left))

    stations = [0.0, route.length / 2, route.length] if route.length > 1.4 * max_range_m else [
        0.0, route.length]
    return [beside(d) for d in stations]


def _spec(cls: Any, raw: dict[str, Any] | None, what: str) -> Any:
    raw = dict(raw or {})
    names = {f.name for f in fields(cls)}
    bad = set(raw) - names
    if bad:
        raise ValueError(f"unknown {what} fields {sorted(bad)}")
    base = cls()
    return cls(**{k: type(getattr(base, k))(v) for k, v in raw.items()})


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
    a = np.round(np.asarray(a, dtype=float), nd)
    out: list[float | None] = a.tolist()
    bad = np.flatnonzero(~np.isfinite(a))
    for i in bad:
        out[i] = None
    return out


def _nanrms(a: np.ndarray) -> float | None:
    a = a[np.isfinite(a)]
    return round(float(np.sqrt(np.mean(a**2))), 3) if len(a) else None


def _nanmean(a: np.ndarray) -> float | None:
    a = a[np.isfinite(a)]
    return round(float(a.mean()), 3) if len(a) else None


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


    # ---- external tracker: ground radar network + its own EKF
    tcfg = cfg.get("tracker") or {}
    rspec = _spec(radar.RadarSpec, tcfg.get("radar"), "radar")
    tspec = _spec(tracker.TrackerSpec, tcfg.get("tracker"), "tracker")
    if tcfg.get("radars"):
        rll = np.asarray(tcfg["radars"], dtype=float).reshape(-1, 2)
        if len(rll) > MAX_RADARS:
            raise ValueError(f"at most {MAX_RADARS} radars")
        renu = frame.to_enu(rll[:, 0], rll[:, 1], 0.0)[:, :2]
    else:
        renu = np.asarray(default_sites(route, rspec.max_range_km * 1000.0))
    mast = float(tcfg.get("mast_m", 10.0))
    sites = [radar.Site((float(e), float(n), mast)) for e, n in renu]
    rlat, rlon, _ = frame.to_geodetic(np.c_[renu, np.zeros(len(renu))])
    tnoise = bool(tcfg.get("noise", True))
    rm = radar.measure(tr.t, tr.pos, tr.vel, sites, rspec, tnoise, seed * 1000 + 3)

    disp = float(cfg.get("display_rate_hz", 10.0))
    step = max(1, round(rate / disp))
    sl = slice(0, None, step)
    t_trk0 = time.perf_counter()
    trk = tracker.run(tr.t[sl], rm, sites, rspec, tspec)
    t_trk = time.perf_counter() - t_trk0

    # ---- onboard navigation filter: IMU corrected by GPS (error-state EKF)
    tuning = _spec(ins_gps.NavTuning, cfg.get("nav"), "nav filter")
    out_idx = np.arange(0, len(tr.t), step)
    t_nav0 = time.perf_counter()
    nav = ins_gps.run(im, g, gd, gspec, c_nb[0], tr.pos[0], tr.vel[0], tuning=tuning,
                      out_idx=out_idx)
    t_nav = time.perf_counter() - t_nav0

    # ---- fusion (Kalman Filter tab): centralized filter + two ways to fuse finished estimates
    fcfg = cfg.get("fusion") or {}
    f_gps = bool(fcfg.get("gps", True))
    f_radar = bool(fcfg.get("radar", True))
    f_central = bool(fcfg.get("central", True))  # the UI asks for it on the Kalman Filter tab only
    t_fus0 = time.perf_counter()
    if (f_gps and not f_radar) or not f_central:
        cen = nav  # the same filter
    else:
        cen = ins_gps.run(im, g, gd, gspec, c_nb[0], tr.pos[0], tr.vel[0], tuning=tuning,
                          use_gps=f_gps, rm=rm if f_radar else None, sites=sites, rspec=rspec,
                          use_doppler=tspec.use_doppler, out_idx=out_idx)
    x_nav = np.c_[nav.pos[sl], nav.vel[sl]]
    x_trk = trk.x
    x_t2t, p_t2t = fusion.track_to_track(x_nav, nav.p_pv, x_trk, trk.p_full)
    x_ci, p_ci, w_ci = fusion.covariance_intersection(x_nav, nav.p_pv, x_trk, trk.p_full)
    t_fus = time.perf_counter() - t_fus0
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
    nerr = nav.pos[sl] - p
    sdn = nav.sd[sl]
    wrap = lambda a: (a + 180.0) % 360.0 - 180.0  # noqa: E731
    nav_out = {
        "x": _r(nav.pos[sl, 0], 2), "y": _r(nav.pos[sl, 1], 2), "z": _r(nav.pos[sl, 2], 2),
        "vx": _r(nav.vel[sl, 0], 3), "vy": _r(nav.vel[sl, 1], 3), "vz": _r(nav.vel[sl, 2], 3),
        "roll": _r(deg(nav.roll[sl]), 3), "pitch": _r(deg(nav.pitch[sl]), 3),
        "yaw": _r(deg(nav.yaw[sl]) % 360.0, 3),
        "err_h": _r(np.hypot(nerr[:, 0], nerr[:, 1]), 3), "err_v": _r(nerr[:, 2], 3),
        "sig_h": _r(np.hypot(sdn[:, 0], sdn[:, 1]), 3), "sig_v": _r(sdn[:, 2], 3),
        "err_roll": _r(wrap(deg(nav.roll[sl] - roll[sl])), 4),
        "err_pitch": _r(wrap(deg(nav.pitch[sl] - pitch[sl])), 4),
        "err_yaw": _r(wrap(deg(nav.yaw[sl] - yaw[sl])), 4),
        "sig_roll": _r(deg(sdn[:, 6]), 4), "sig_pitch": _r(deg(sdn[:, 7]), 4),
        "sig_yaw": _r(deg(sdn[:, 8]), 4),
        "stats": {"rms_h": _nanrms(np.hypot(nerr[:, 0], nerr[:, 1])),
                  "rms_v": _nanrms(nerr[:, 2]), "mean_nis": _nanmean(nav.nis), "nis_dof": 6},
    }
    gerr = gd.pos - gd.pos_true
    glat, glon, _ = frame.to_geodetic(gd.pos * np.array([1.0, 1.0, 0.0]))
    g_roll, g_pitch, g_yaw = gps.derived_attitude(gd)
    gps_out = {
        "t": _r(gd.t, 2), "valid": [int(x) for x in gd.valid],
        "x": _r(gd.pos[:, 0], 2), "y": _r(gd.pos[:, 1], 2), "z": _r(gd.pos[:, 2], 2),
        "vx": _r(gd.vel[:, 0], 3), "vy": _r(gd.vel[:, 1], 3), "vz": _r(gd.vel[:, 2], 3),
        "lat": _r(glat, 7), "lon": _r(glon, 7),
        # attitude derived from the GPS velocity alone (course, climb angle, turn bank)
        "course": _r(deg(g_yaw) % 360.0, 3), "fpa": _r(deg(g_pitch), 3),
        "roll": _r(deg(g_roll), 3),
        "err_h": _r(np.hypot(gerr[:, 0], gerr[:, 1]), 3), "err_v": _r(gerr[:, 2], 3),
    }
    terr = trk.x[:, :3] - p
    on = trk.status > 0
    firm = trk.status == 1
    t_roll, t_pitch, t_yaw = attitude.from_velocity(trk.t, np.nan_to_num(trk.x[:, 3:]), on,
                                                    smooth_s=3.0)
    sig_h = np.sqrt(trk.p_pos[:, 0, 0] + trk.p_pos[:, 1, 1])
    zt, zm = rm.z_true, rm.z
    truth6 = np.c_[p, tr.vel[sl]]

    def est(x6: np.ndarray, p6: np.ndarray, extra: dict[str, Any] | None = None) -> dict[str, Any]:
        e = x6 - truth6
        sd6 = np.sqrt(np.maximum(np.diagonal(p6, axis1=1, axis2=2), 0.0))
        ne = fusion.nees(e[:, :3], p6[:, :3, :3])
        eh = np.hypot(e[:, 0], e[:, 1])
        return {
            "x": _r(x6[:, 0], 2), "y": _r(x6[:, 1], 2), "z": _r(x6[:, 2], 2),
            "vx": _r(x6[:, 3], 3), "vy": _r(x6[:, 4], 3), "vz": _r(x6[:, 5], 3),
            "err_h": _r(eh, 3), "err_v": _r(e[:, 2], 3),
            "sig_h": _r(np.hypot(sd6[:, 0], sd6[:, 1]), 3), "sig_v": _r(sd6[:, 2], 3),
            "nees": _r(ne, 3),
            "stats": {"rms_h": _nanrms(eh), "rms_v": _nanrms(e[:, 2]),
                      "rms_vel": _nanrms(np.linalg.norm(e[:, 3:], axis=1)),
                      "mean_nees": _nanmean(ne), "nees_dof": 3},
            **(extra or {}),
        }

    fusion_out = {
        "config": {"gps": f_gps, "radar": f_radar, "central": f_central},
        "onboard": est(x_nav, nav.p_pv),
        "tracker": est(x_trk, trk.p_full),
        "central": est(np.c_[cen.pos[sl], cen.vel[sl]], cen.p_pv,
                       {"radar_nis_mean": _nanmean(cen.radar_nis),
                        "gps_nis_mean": _nanmean(cen.nis)}),
        "t2t": est(x_t2t, p_t2t),
        "ci": est(x_ci, p_ci, {"w_onboard": _r(w_ci, 3)}),
    }
    track_out = {
        "sites": [{"lat": float(a), "lon": float(b), "enu": [float(e), float(n), mast]}
                  for a, b, (e, n) in zip(rlat, rlon, renu, strict=True)],
        "meas": {
            "t": _r(rm.t, 2), "rid": [int(i) for i in rm.rid],
            "r": _r(zm[:, 0], 1), "az": _r(deg(zm[:, 1]) % 360.0, 3), "el": _r(deg(zm[:, 2]), 4),
            "rdot": _r(zm[:, 3], 2),
            "r_true": _r(zt[:, 0], 1), "az_true": _r(deg(zt[:, 1]) % 360.0, 3),
            "el_true": _r(deg(zt[:, 2]), 4), "rdot_true": _r(zt[:, 3], 2),
            "x": _r(rm.pos[:, 0], 1), "y": _r(rm.pos[:, 1], 1), "z": _r(rm.pos[:, 2], 1),
            "nis": _r(trk.nis, 3),
        },
        "track": {
            "x": _r(trk.x[:, 0], 2), "y": _r(trk.x[:, 1], 2), "z": _r(trk.x[:, 2], 2),
            "vx": _r(trk.x[:, 3], 3), "vy": _r(trk.x[:, 4], 3), "vz": _r(trk.x[:, 5], 3),
            "sig_h": _r(sig_h, 2), "sig_v": _r(trk.sd[:, 2], 2),
            "err_h": _r(np.hypot(terr[:, 0], terr[:, 1]), 2), "err_v": _r(terr[:, 2], 2),
            "status": [int(x) for x in trk.status],
            "mu_maneuver": _r(trk.mu_maneuver, 3),
            "roll": _r(deg(t_roll), 3), "pitch": _r(deg(t_pitch), 3),
            "yaw": _r(deg(t_yaw) % 360.0, 3),
        },
        "stats": {
            "measurements": len(rm.t), "scans_in_coverage": rm.scans,
            "rms_h": _nanrms(np.hypot(terr[:, 0], terr[:, 1])[firm]),
            "rms_v": _nanrms(terr[firm, 2]), "mean_nis": _nanmean(trk.nis),
            "nis_dof": trk.nis_dof, "tracked_frac": round(float(firm.mean()), 4),
            "coast_frac": round(float((trk.status == 2).mean()), 4),
            "tracks_started": trk.starts,
        },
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
            "gps_noise": gnoise, "tracker_noise": tnoise,
            "radar_spec": asdict(rspec), "tracker_spec": asdict(tspec),
            "notes": tr.notes, "phases": list(flight.PHASES),
            "timing_ms": {"truth": round(1000 * t_truth, 1), "imu": round(1000 * t_imu, 1),
                          "nav": round(1000 * t_nav, 1),
                          "tracker": round(1000 * t_trk, 1),
                          "fusion": round(1000 * t_fus, 1),
                          "total": round(1000 * (time.perf_counter() - t0), 1)},
        },
        "route": {"latlon": ll.tolist(), "enu": np.round(route.xy, 2).tolist()},
        "truth": truth,
        "imu": imu_out,
        "ins": ins,
        "nav": nav_out,
        "gps": gps_out,
        "tracker": track_out,
        "fusion": fusion_out,
    }
