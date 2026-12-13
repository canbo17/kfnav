# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Tracker EKF of the ground radar network (skills.md 4.2, estimate 2 of 3).

The tracker sees the aircraft only from outside: no IMU, no GPS. State x = [p(3), v(3)] in ENU,
"nearly constant velocity" motion: acceleration is treated as white noise of strength sigma_a.
Each radar measurement z = [r, az, el, rdot] corrects the state through the nonlinear h(x),
linearised at the prediction (extended Kalman filter), one measurement at a time in time order.

One sigma_a cannot fit both straight flight (wants it small: smooth) and turns (wants it large:
no lag). Model "imm" (interacting multiple model) runs two such filters side by side, a quiet one
and a maneuver one; before each measurement they exchange information according to the chance of
switching, after it each is weighted by how well it predicted the measurement. The result follows
the quiet filter in straight flight and the maneuver filter in turns. Model "cv" is the single
filter (the IMM with one model reduces to it exactly).

A track starts from two detections (position from the second, velocity from the difference), is
"coasting" after coast_s without a detection and is dropped after drop_s.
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
    model: str = "imm"  # "imm" (quiet + maneuver) or "cv" (single model with sigma_a)
    sigma_a: float = 3.0  # cv: maneuver (process) noise, m/s^2
    sigma_quiet: float = 0.2  # imm: straight-flight model
    sigma_maneuver: float = 4.0  # imm: turning / climbing model
    quiet_hold_s: float = 60.0  # imm: mean time in each mode (sets the switching chance)
    maneuver_hold_s: float = 10.0
    r_scale: float = 1.0  # x the radar noise the tracker assumes (tuning, not the sensor)
    use_doppler: bool = True
    coast_s: float = 8.0  # "coasting" (predicting only) when the last update is older than this
    drop_s: float = 30.0  # the track is dropped after this long without a detection
    init_speed_sigma: float = 100.0  # m/s, prior velocity uncertainty at track start


@dataclass
class Track:
    t: F64  # grid
    x: F64  # (N, 6) state, NaN before the track starts
    sd: F64  # (N, 6) 1-sigma of each state component
    p_pos: F64  # (N, 3, 3) position covariance
    p_full: F64  # (N, 6, 6) position-velocity covariance (for fusion)
    status: NDArray[np.int64]  # 0 no track (not started / dropped), 1 tracking, 2 coasting
    nis: F64  # (M,) normalised innovation squared per measurement (NaN if not used)
    nis_dof: int
    starts: int  # number of track initiations (1 + re-acquisitions after a drop)
    mu_maneuver: F64  # (N,) imm: probability of the maneuver model (NaN without a track; 0 for cv)


def _fq(dt: float, q: float) -> tuple[F64, F64]:
    f = np.eye(6)
    f[:3, 3:] = dt * I3
    qm = np.zeros((6, 6))
    qm[:3, :3] = dt**3 / 3 * I3
    qm[:3, 3:] = qm[3:, :3] = dt**2 / 2 * I3
    qm[3:, 3:] = dt * I3
    return f, q * qm


def _combine(xs: list[F64], ps: list[F64], mu: F64) -> tuple[F64, F64]:
    x = sum(m * xi for m, xi in zip(mu, xs, strict=True))
    p = sum(m * (pi + np.outer(xi - x, xi - x)) for m, xi, pi in zip(mu, xs, ps, strict=True))
    return np.asarray(x), np.asarray(p)


def run(grid: F64, meas: radar.RadarMeas, sites: list[radar.Site], rspec: radar.RadarSpec,
        spec: TrackerSpec) -> Track:
    if spec.model not in ("imm", "cv"):
        raise ValueError("tracker model must be 'imm' or 'cv'")
    qs = [spec.sigma_quiet**2, spec.sigma_maneuver**2] if spec.model == "imm" else [
        spec.sigma_a**2]
    holds = [spec.quiet_hold_s, spec.maneuver_hold_s]
    nm = len(qs)
    n = len(grid)
    xs_out = np.full((n, 6), np.nan)
    sds = np.full((n, 6), np.nan)
    pp = np.full((n, 3, 3), np.nan)
    pf = np.full((n, 6, 6), np.nan)
    mu_out = np.full(n, np.nan)
    status = np.zeros(n, dtype=np.int64)
    nis = np.full(len(meas.t), np.nan)
    rows = 4 if spec.use_doppler else 3
    r_mat = np.diag(np.array([rspec.sigma_r, rspec.sigma_az_mrad * 1e-3,
                              rspec.sigma_el_mrad * 1e-3, rspec.sigma_rdot])[:rows] ** 2
                   * spec.r_scale)
    s_arr = [np.asarray(s.enu, dtype=float) for s in sites]

    xm: list[F64] = []  # per-model state and covariance
    pm: list[F64] = []
    mu = np.full(nm, 1.0 / nm)
    tx = 0.0
    t_upd = -1e9
    first: tuple[float, F64, float] | None = None  # pending first detection (t, pos, sigma)
    live = False
    starts = 0
    m = 0

    def pos_sigma(z: F64) -> float:
        return float(max(rspec.sigma_r, z[0] * rspec.sigma_az_mrad * 1e-3,
                         z[0] * rspec.sigma_el_mrad * 1e-3))

    for g in range(n):
        tg = float(grid[g])
        while m < len(meas.t) and meas.t[m] <= tg:
            tm = float(meas.t[m])
            site = s_arr[int(meas.rid[m])]
            zfull = meas.z[m]
            z = zfull[:rows]
            if live and tm - t_upd > spec.drop_s:
                live, first = False, None  # lost: a new track starts from fresh detections
            if not live:
                p_meas = radar.polar_to_enu(zfull, site)
                sp = pos_sigma(zfull)
                if first is None or tm - first[0] > spec.drop_s or tm - first[0] < 0.5:
                    if first is None or tm - first[0] > spec.drop_s:
                        first = (tm, p_meas, sp)
                    m += 1
                    continue
                # two-point start: position from this detection, velocity from the difference
                dtf = tm - first[0]
                v0 = (p_meas - first[1]) / dtf
                sv = np.hypot(sp, first[2]) / dtf
                x0 = np.concatenate([p_meas, v0])
                p0 = np.diag([sp**2] * 3 + [min(sv, spec.init_speed_sigma) ** 2] * 3)
                xm = [x0.copy() for _ in qs]
                pm = [p0.copy() for _ in qs]
                mu = np.full(nm, 1.0 / nm)
                tx = t_upd = tm
                live, first = True, None
                starts += 1
                m += 1
                continue
            dt = tm - tx
            # ---- IMM interaction: mix the model estimates by the chance of having switched
            if nm > 1:
                p12 = min(dt / holds[0], 0.5)
                p21 = min(dt / holds[1], 0.5)
                tpm = np.array([[1 - p12, p12], [p21, 1 - p21]])
                cbar = mu @ tpm
                w = (tpm * mu[:, None]) / np.maximum(cbar[None, :], 1e-300)  # w[i, j] = P(i | j)
                mixed = [_combine(xm, pm, w[:, j]) for j in range(nm)]
                xm = [mx[0] for mx in mixed]
                pm = [mx[1] for mx in mixed]
            else:
                cbar = mu
            # ---- per-model predict + update
            lik = np.empty(nm)
            xp_all, pp_all = [], []
            for j in range(nm):
                f, qm = _fq(dt, qs[j])
                xj = f @ xm[j]
                pj = f @ pm[j] @ f.T + qm
                xp_all.append(xj)
                pp_all.append(pj)
                hj = radar.h_jacobian(xj, site)[:rows]
                y = z - radar.h(xj[:3], xj[3:], site)[:rows]
                y[1] = (y[1] + np.pi) % (2 * np.pi) - np.pi
                s_cov = hj @ pj @ hj.T + r_mat
                sinv_y = np.linalg.solve(s_cov, y)
                k = np.linalg.solve(s_cov, hj @ pj).T
                ikh = np.eye(6) - k @ hj
                xm[j] = xj + k @ y
                pm[j] = ikh @ pj @ ikh.T + k @ r_mat @ k.T  # Joseph form
                d2 = float(y @ sinv_y)
                lik[j] = np.exp(-0.5 * min(d2, 700.0)) / np.sqrt(
                    max(np.linalg.det(2 * np.pi * s_cov), 1e-300))
            # NIS of the combined prediction (what the tracker as a whole expected)
            xc, pc = _combine(xp_all, pp_all, cbar)
            hc = radar.h_jacobian(xc, site)[:rows]
            yc = z - radar.h(xc[:3], xc[3:], site)[:rows]
            yc[1] = (yc[1] + np.pi) % (2 * np.pi) - np.pi
            nis[m] = float(yc @ np.linalg.solve(hc @ pc @ hc.T + r_mat, yc))
            mu = cbar * lik
            mu = mu / mu.sum() if mu.sum() > 0 else np.full(nm, 1.0 / nm)
            tx = t_upd = tm
            m += 1
        if not live or tg - t_upd > spec.drop_s:
            continue
        preds = [_fq(tg - tx, q) for q in qs]
        xg, pg = _combine([f @ x for (f, _), x in zip(preds, xm, strict=True)],
                          [f @ p @ f.T + q for (f, q), p in zip(preds, pm, strict=True)], mu)
        xs_out[g] = xg
        sds[g] = np.sqrt(np.diag(pg))
        pp[g] = pg[:3, :3]
        pf[g] = pg
        mu_out[g] = mu[1] if nm > 1 else 0.0
        status[g] = 1 if tg - t_upd <= spec.coast_s else 2
    return Track(grid, xs_out, sds, pp, pf, status, nis, rows, starts, mu_out)
