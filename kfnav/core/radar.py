# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Ground radar network: forward simulation of the measurements (skills.md 4.2).

truth -> ideal measurement h(x) per radar -> coverage / detection -> + noise (switchable).
Each radar measures range r, azimuth az (from North, clockwise), elevation el and range-rate
(Doppler) rdot of the target relative to its site. Noise is white Gaussian in these native
coordinates, so the position error in metres grows with range across the beam (sigma_angle x r).

Coverage: max range, min elevation, and the radar horizon over a 4/3-earth (standard refraction):
the target is visible when its ground distance < sqrt(2 k R h_radar) + sqrt(2 k R h_target).
Detection probability pd per scan (seeded).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from numpy.typing import NDArray

from kfnav.core.frames import F64

K_EARTH_R = 4.0 / 3.0 * 6371000.0  # effective earth radius for radar propagation


@dataclass(frozen=True)
class RadarSpec:
    """Shared measurement parameters of the network (each site adds only its position)."""

    rate_hz: float = 1.0  # scans per second per radar
    sigma_r: float = 10.0  # m
    sigma_az_mrad: float = 2.0
    sigma_el_mrad: float = 2.0
    sigma_rdot: float = 0.5  # m/s
    max_range_km: float = 120.0
    min_el_deg: float = 0.3
    pd: float = 0.95  # detection probability per scan


@dataclass(frozen=True)
class Site:
    enu: tuple[float, float, float]  # m, in the mission frame


@dataclass
class RadarMeas:
    t: F64  # (M,) measurement times, sorted
    rid: NDArray[np.int64]  # radar index per measurement
    z: F64  # (M, 4) measured r, az, el, rdot
    z_true: F64  # (M, 4)
    pos: F64  # (M, 3) measurement converted to ENU (for display / converted-measurement use)
    scans: int = 0  # scans attempted inside coverage
    covered: NDArray[np.bool_] = field(default_factory=lambda: np.zeros(0, dtype=bool))


def h(p: F64, v: F64, site: F64) -> F64:
    """Ideal measurement [r, az, el, rdot] for target positions/velocities (N, 3)."""
    d = p - site
    r = np.linalg.norm(d, axis=-1)
    az = np.arctan2(d[..., 0], d[..., 1])
    el = np.arcsin(np.clip(d[..., 2] / np.maximum(r, 1e-9), -1.0, 1.0))
    rdot = np.sum(d * v, axis=-1) / np.maximum(r, 1e-9)
    return np.stack([r, az, el, rdot], axis=-1)


def h_jacobian(x: F64, site: F64) -> F64:
    """d h / d [p, v] at one state x = [p(3), v(3)], shape (4, 6)."""
    d = x[:3] - site
    v = x[3:6]
    r2 = float(d @ d)
    r = np.sqrt(r2)
    rh2 = d[0] ** 2 + d[1] ** 2
    rh = np.sqrt(max(rh2, 1e-12))
    j = np.zeros((4, 6))
    j[0, :3] = d / r
    j[1, 0] = d[1] / max(rh2, 1e-12)
    j[1, 1] = -d[0] / max(rh2, 1e-12)
    j[2, 0] = -d[0] * d[2] / (r2 * rh)
    j[2, 1] = -d[1] * d[2] / (r2 * rh)
    j[2, 2] = rh / r2
    rdot = float(d @ v) / r
    j[3, :3] = (v - rdot * d / r) / r
    j[3, 3:] = d / r
    return j


def polar_to_enu(z: F64, site: F64) -> F64:
    r, az, el = z[..., 0], z[..., 1], z[..., 2]
    ce = np.cos(el)
    return site + np.stack([r * ce * np.sin(az), r * ce * np.cos(az), r * np.sin(el)], axis=-1)


def visible(p: F64, site: F64, spec: RadarSpec) -> NDArray[np.bool_]:
    d = p - site
    r = np.linalg.norm(d, axis=-1)
    el = np.degrees(np.arcsin(np.clip(d[:, 2] / np.maximum(r, 1e-9), -1, 1)))
    ground = np.hypot(d[:, 0], d[:, 1])
    hz = np.sqrt(2 * K_EARTH_R * max(site[2], 0.0)) + np.sqrt(2 * K_EARTH_R
                                                             * np.maximum(p[:, 2], 0.0))
    ok: NDArray[np.bool_] = (r <= spec.max_range_km * 1000.0) & (el >= spec.min_el_deg) & (
        ground <= hz)
    return ok


def measure(t: F64, pos: F64, vel: F64, sites: list[Site], spec: RadarSpec, noise: bool,
            seed: int) -> RadarMeas:
    if not 0.05 <= spec.rate_hz <= 20.0:
        raise ValueError("radar rate must be within 0.05..20 Hz")
    if not 0.0 <= spec.pd <= 1.0:
        raise ValueError("detection probability must be within 0..1")
    rng = np.random.default_rng(seed)
    dt = float(t[1] - t[0])
    step = max(1, round(1.0 / (spec.rate_hz * dt)))
    sig = np.array([spec.sigma_r, spec.sigma_az_mrad * 1e-3, spec.sigma_el_mrad * 1e-3,
                    spec.sigma_rdot])
    ts, rids, zs, zts, ps = [], [], [], [], []
    scans = 0
    for k, site in enumerate(sites):
        s = np.asarray(site.enu, dtype=float)
        # radars scan out of step with each other (offset by a fraction of the period)
        idx = np.arange(int(k * step / max(len(sites), 1)), len(t), step)
        p, v = pos[idx], vel[idx]
        vis = visible(p, s, spec)
        det = vis & (rng.random(len(idx)) < spec.pd)
        n = rng.standard_normal((len(idx), 4)) * sig  # drawn for every scan: stable realisations
        scans += int(vis.sum())
        zt = h(p[det], v[det], s)
        zm = zt + n[det] if noise else zt.copy()
        zm[:, 1] = (zm[:, 1] + np.pi) % (2 * np.pi) - np.pi
        ts.append(t[idx][det])
        rids.append(np.full(int(det.sum()), k))
        zs.append(zm)
        zts.append(zt)
        ps.append(polar_to_enu(zm, s))
    if not sites:
        e = np.zeros((0, 4))
        return RadarMeas(np.zeros(0), np.zeros(0, dtype=np.int64), e, e, np.zeros((0, 3)))
    tt = np.concatenate(ts)
    order = np.argsort(tt, kind="stable")
    return RadarMeas(tt[order], np.concatenate(rids)[order].astype(np.int64),
                     np.concatenate(zs)[order], np.concatenate(zts)[order],
                     np.concatenate(ps)[order], scans)
