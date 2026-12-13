# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Tracker EKF of the ground radar network (skills.md 4.2, estimate 2 of 3).

The tracker sees the aircraft only from outside: no IMU, no GPS. Its motion model is "nearly
constant velocity": state x = [p(3), v(3)] in ENU, acceleration treated as white noise of
strength sigma_a (the maneuver noise: how hard the target may turn or climb unannounced).
Each radar measurement z = [r, az, el, rdot] updates the state through the nonlinear h(x)
linearised at the prediction (extended Kalman filter). Measurements are processed one by one in
time order, whichever radar they come from (sequential centralised tracking).

The track is reported on the display time grid (prediction between measurements), with its
covariance, so the error and the filter's own +/-3 sigma can be compared.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from kfnav.core import radar
from kfnav.core.frames import F64

I3 = np.eye(3)


@dataclass(frozen=True)
class TrackerSpec:
    sigma_a: float = 3.0  # maneuver (process) noise, m/s^2
    use_doppler: bool = True
    coast_s: float = 8.0  # "coasting" (predicting only) when the last update is older than this
    drop_s: float = 30.0  # the track is dropped after this long without a detection
    init_speed_sigma: float = 100.0  # m/s, prior velocity uncertainty at track start


@dataclass
class Track:
    t: F64  # grid
    x: F64  # (N, 6) state, NaN before the track starts
    sd: F64  # (N, 6) 1-sigma of each state component
    p_pos: F64  # (N, 3, 3) position covariance (for ellipses / fusion)
    status: NDArray[np.int64]  # 0 no track (not started / dropped), 1 tracking, 2 coasting
    nis: F64  # (M,) normalised innovation squared per measurement (NaN if not used)
    nis_dof: int
    starts: int  # number of track initiations (1 + re-acquisitions after a drop)


def _fq(dt: float, q: float) -> tuple[F64, F64]:
    f = np.eye(6)
    f[:3, 3:] = dt * I3
    qm = np.zeros((6, 6))
    qm[:3, :3] = dt**3 / 3 * I3
    qm[:3, 3:] = qm[3:, :3] = dt**2 / 2 * I3
    qm[3:, 3:] = dt * I3
    return f, q * qm


def run(grid: F64, meas: radar.RadarMeas, sites: list[radar.Site], rspec: radar.RadarSpec,
        spec: TrackerSpec) -> Track:
    n = len(grid)
    xs = np.full((n, 6), np.nan)
    sds = np.full((n, 6), np.nan)
    pp = np.full((n, 3, 3), np.nan)
    status = np.zeros(n, dtype=np.int64)
    nis = np.full(len(meas.t), np.nan)
    rows = 4 if spec.use_doppler else 3
    rdiag = np.array([rspec.sigma_r, rspec.sigma_az_mrad * 1e-3, rspec.sigma_el_mrad * 1e-3,
                      rspec.sigma_rdot])[:rows] ** 2
    r_mat = np.diag(rdiag)
    s_arr = [np.asarray(s.enu, dtype=float) for s in sites]
    q = spec.sigma_a**2

    x: F64 | None = None
    p = np.eye(6)
    tx = 0.0  # time of x
    t_upd = -1e9
    m = 0
    starts = 0
    for g in range(n):
        tg = float(grid[g])
        while m < len(meas.t) and meas.t[m] <= tg:
            tm = float(meas.t[m])
            site = s_arr[int(meas.rid[m])]
            z = meas.z[m, :rows]
            if x is not None and tm - t_upd > spec.drop_s:
                x = None  # lost: a new track starts from this detection
            if x is None:  # start a track at a detection: position from it, velocity unknown
                x = np.concatenate([radar.polar_to_enu(meas.z[m], site), np.zeros(3)])
                rng = float(meas.z[m, 0])
                sp = max(rspec.sigma_r, rng * rspec.sigma_az_mrad * 1e-3,
                         rng * rspec.sigma_el_mrad * 1e-3)
                p = np.diag([sp**2] * 3 + [spec.init_speed_sigma**2] * 3)
                tx = t_upd = tm
                starts += 1
                m += 1
                continue
            f, qm = _fq(tm - tx, q)
            x = f @ x
            p = f @ p @ f.T + qm
            tx = tm
            zp = radar.h(x[:3], x[3:], site)[:rows]
            hj = radar.h_jacobian(x, site)[:rows]
            y = z - zp
            y[1] = (y[1] + np.pi) % (2 * np.pi) - np.pi
            s_cov = hj @ p @ hj.T + r_mat
            k = np.linalg.solve(s_cov, hj @ p).T  # P H^T S^-1
            x = x + k @ y
            ikh = np.eye(6) - k @ hj
            p = ikh @ p @ ikh.T + k @ r_mat @ k.T  # Joseph form: stays symmetric positive
            nis[m] = float(y @ np.linalg.solve(s_cov, y))
            t_upd = tm
            m += 1
        if x is None or tg - t_upd > spec.drop_s:
            continue
        f, qm = _fq(tg - tx, q)
        xg = f @ x
        pg = f @ p @ f.T + qm
        xs[g] = xg
        sds[g] = np.sqrt(np.diag(pg))
        pp[g] = pg[:3, :3]
        status[g] = 1 if tg - t_upd <= spec.coast_s else 2
    return Track(grid, xs, sds, pp, status, nis, rows, starts)
