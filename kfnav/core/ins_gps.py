# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Onboard navigation: loosely coupled INS/GPS error-state EKF (skills.md 5, filter F2).

Nominal state (propagated by the IMU, 100 Hz): position, velocity (NED), attitude C_nb, and the
current estimates of the accelerometer and gyro biases (subtracted from every IMU sample).
Error state, 15 values, estimated by the Kalman filter:

    x = [dp(3), dv(3), phi(3), dba(3), dbg(3), bgps(3)]   (NED; phi = small attitude error)

with C_hat = (I - [phi x]) C and d* = estimate - truth. Flat earth, constant gravity (the same
model the truth uses). Error dynamics:

    dp' = dv
    dv' = [f_n x] phi - C dba + C n_a        (a tilt leaks specific force, mostly gravity)
    phi' = C dbg - C n_g
    dba' = w_ba,  dbg' = w_bg                (bias random walks)
    bgps' = -bgps / tau + w                  (the slow GPS position wander, Gauss-Markov)

GPS position and velocity fixes update it (y = gps - ins = -[dp, dv] + [bgps, 0] + white noise).
Without the bgps states the filter would treat the wander as white noise, average it away, and
claim far less uncertainty than it really has (an overconfident, inconsistent filter).
After each update the first 15 estimated errors are fed back into the nominal state and reset to
zero (closed loop); bgps is a property of the GPS, so it stays in the filter state.
The covariance is propagated once per GPS interval with the mean C and specific force of the
interval (second-order transition matrix) -- standard practice when the IMU is much faster than
the aiding.

The same filter is the **centralized fusion** of the Kalman Filter tab when it is also given the
raw radar measurements: each (r, az, el, rdot) updates the same error state through the radar
geometry (H = -dh/d[p, v]), in time order with the GPS fixes. With GPS off it is the GPS-denied
INS aided by ground radar.

Tuning knobs (what the filter assumes, not what the sensors do): q_scale multiplies the IMU noise
the filter expects, r_scale the GPS / radar noise; est_bias / est_wander switch the sensor-bias and
GPS-wander states on or off (to see what each one buys).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from kfnav.core import imu, radar
from kfnav.core.frames import C_ENU_NED, F64, G0
from kfnav.core.gps import GpsData, GpsSpec

D2R = np.pi / 180.0


def _skew(v: F64) -> F64:
    return np.array([[0.0, -v[2], v[1]], [v[2], 0.0, -v[0]], [-v[1], v[0], 0.0]])


@dataclass(frozen=True)
class NavTuning:
    q_scale: float = 1.0  # x the IMU noise the filter assumes (process noise)
    r_scale: float = 1.0  # x the GPS / radar noise the filter assumes (measurement noise)
    est_bias: bool = True  # estimate the accelerometer and gyro biases
    est_wander: bool = True  # estimate the GPS wander (otherwise treated as white noise)


@dataclass
class NavSolution:
    pos: F64  # (N, 3) ENU, at the truth rate
    vel: F64  # (N, 3) ENU
    roll: F64
    pitch: F64
    yaw: F64
    sd: F64  # (N, 18) 1-sigma of the error state (NED order), held between updates
    ba: F64  # (N, 3) accelerometer bias estimate (body)
    bg: F64  # (N, 3) gyro bias estimate
    nis: F64  # (M,) per GPS epoch (NaN when no fix / not used)
    p_pv: F64  # (len(out_idx), 6, 6) position-velocity covariance in ENU at out_idx
    radar_nis: F64  # (R,) per radar measurement (NaN when not used)


def run(im: imu.ImuData, g: imu.ImuGrade, gd: GpsData, gspec: GpsSpec, c0: F64,
        pos0_enu: F64, vel0_enu: F64, *, tuning: NavTuning | None = None, use_gps: bool = True,
        rm: radar.RadarMeas | None = None, sites: list[radar.Site] | None = None,
        rspec: radar.RadarSpec | None = None, use_doppler: bool = True,
        out_idx: np.ndarray | None = None) -> NavSolution:
    tu = tuning or NavTuning()
    dt = im.dt
    n = len(im.f_meas) + 1
    f_m, w_m = im.f_meas, im.w_meas
    out_idx = np.arange(n) if out_idx is None else np.asarray(out_idx, dtype=int)

    # ---- noise model the filter assumes (from the IMU grade / GPS spec: its "tuning")
    qa = max((g.accel_noise_ug * imu.UG) ** 2, 1e-8) * tu.q_scale  # (m/s^2)^2 / Hz
    qg = max((g.gyro_arw_deg * D2R / 60.0) ** 2, 1e-12) * tu.q_scale  # rad^2 / s
    qba = (g.accel_bias_rw_mg * imu.MG / 60.0) ** 2 * tu.q_scale if tu.est_bias else 0.0
    qbg = (g.gyro_bias_rw_degh * D2R / 3600.0 / 60.0) ** 2 * tu.q_scale if tu.est_bias else 0.0
    gm_tau = max(gspec.gm_tau, 1.0)
    gm_var = np.array([gspec.gm_sigma_h**2] * 2 + [gspec.gm_sigma_v**2])
    pos_var = np.array([gspec.sigma_h**2] * 2 + [gspec.sigma_v**2])
    if not tu.est_wander:
        pos_var = pos_var + gm_var  # the wander lumped into white noise: averaged away (wrongly)
    r_gps = np.diag(np.maximum(np.r_[pos_var, [gspec.sigma_vel_h**2] * 2,
                                     [gspec.sigma_vel_v**2]], 1e-4) * tu.r_scale)
    h_gps = np.zeros((6, 18))
    h_gps[:3, :3] = h_gps[3:, 3:6] = -np.eye(3)
    if tu.est_wander:
        h_gps[:3, 15:18] = np.eye(3)
    xg = np.zeros(3)  # GPS wander estimate (NED)

    p = np.diag(np.r_[[1.0] * 3, [0.1**2] * 3, [(0.5 * D2R) ** 2] * 2, [(1.0 * D2R) ** 2],
                      [(max(g.accel_bias_mg, 0.1) * imu.MG) ** 2 if tu.est_bias else 0.0] * 3,
                      [(max(g.gyro_bias_degh, 0.1) * D2R / 3600.0) ** 2 if tu.est_bias
                       else 0.0] * 3,
                      np.maximum(gm_var, 1e-4) if tu.est_wander else np.zeros(3)])

    # ---- radar (centralized fusion)
    rows = 4 if use_doppler else 3
    if rm is not None and rspec is not None and sites:
        r_rad = np.diag(np.array([rspec.sigma_r, rspec.sigma_az_mrad * 1e-3,
                                  rspec.sigma_el_mrad * 1e-3, rspec.sigma_rdot])[:rows] ** 2
                        * tu.r_scale)
        s_arr = [np.asarray(x.enu, dtype=float) for x in sites]
        kr = np.clip(np.round(rm.t / dt).astype(int), 0, n - 1)
    else:
        rm = None
        kr = np.zeros(0, dtype=int)
    t_blk = np.zeros((6, 6))  # NED pos/vel -> ENU pos/vel (C_ENU_NED is its own inverse)
    t_blk[:3, :3] = t_blk[3:, 3:] = C_ENU_NED

    pos = np.empty((n, 3))
    vel = np.empty((n, 3))
    cs = np.empty((n, 3, 3))
    sd = np.empty((n, 18))
    bas = np.empty((n, 3))
    bgs = np.empty((n, 3))
    p_pv = np.empty((len(out_idx), 6, 6))
    pos[0] = C_ENU_NED @ pos0_enu
    vel[0] = C_ENU_NED @ vel0_enu
    cs[0] = c0
    ba = np.zeros(3)
    bg = np.zeros(3)
    gn = np.array([0.0, 0.0, G0])

    kg = np.clip(np.round(gd.t / dt).astype(int), 0, n - 1)
    gp = gd.pos @ C_ENU_NED.T
    gv = gd.vel @ C_ENU_NED.T
    nis = np.full(len(gd.t), np.nan)
    rnis = np.full(len(kr), np.nan)
    # events in time order: (sample, kind 0 = GPS / 1 = radar, index); the end of the flight
    ev = [(int(k), 0, e) for e, k in enumerate(kg) if use_gps and gd.valid[e]]
    ev += [(int(k), 1, j) for j, k in enumerate(kr)]
    ev.sort()
    ev.append((n - 1, 2, -1))

    def store(a: int, b: int) -> None:
        """record sigma / biases / pos-vel covariance for samples a..b (inclusive)"""
        sd[a:b + 1] = np.sqrt(np.maximum(np.diag(p), 0.0))
        bas[a:b + 1], bgs[a:b + 1] = ba, bg
        lo, hi = np.searchsorted(out_idx, a), np.searchsorted(out_idx, b, side="right")
        if hi > lo:
            p_pv[lo:hi] = t_blk @ p[:6, :6] @ t_blk.T

    def update(y: F64, hm: F64, rr: F64) -> tuple[F64, float]:
        nonlocal p
        s_cov = hm @ p @ hm.T + rr
        kk = np.linalg.solve(s_cov, hm @ p).T
        ikh = np.eye(18) - kk @ hm
        p = ikh @ p @ ikh.T + kk @ rr @ kk.T
        return kk @ y, float(y @ np.linalg.solve(s_cov, y))

    # whole-flight attitude increments of the raw gyro, composed once: S_k = dq_0 ... dq_(k-1).
    # A segment k0..k1 is then S_k0^-1 S_k (one batched product). The current gyro-bias estimate is
    # removed as one extra small rotation per sample; the error of splitting it out is
    # ~|w| |bg| dt^2 per step, far below the IMU noise.
    s_cum = imu.prefix_quat_product(np.array([1.0, 0.0, 0.0, 0.0]),
                                    imu.quat_from_rotvec(w_m * dt))
    s_cum /= np.linalg.norm(s_cum, axis=1, keepdims=True)

    k0 = 0
    store(0, 0)
    for k1, kind, idx in ev:
        if k1 > k0:
            # ---- nominal propagation over IMU samples k0..k1-1 (vectorised strapdown)
            fb = f_m[k0:k1] - ba
            rel = imu.quat_mul(imu.quat_conj(s_cum[k0]), s_cum[k0:k1 + 1])  # (m+1, 4)
            steps = np.arange(k1 - k0 + 1)[:, None]
            qb = imu.quat_from_rotvec(-bg[None, :] * dt * steps)
            q = imu.quat_mul(imu.dcm_to_quat(cs[k0]), imu.quat_mul(rel, qb))
            c = imu.quat_to_dcm(q)  # (m+1, 3, 3)
            fn = np.einsum("nij,nj->ni", c[:-1], fb)
            v = np.vstack([vel[k0], vel[k0] + np.cumsum((fn + gn) * dt, axis=0)])
            pp = np.vstack([pos[k0], pos[k0] + np.cumsum(0.5 * (v[:-1] + v[1:]) * dt, axis=0)])
            cs[k0 + 1:k1 + 1], vel[k0 + 1:k1 + 1], pos[k0 + 1:k1 + 1] = c[1:], v[1:], pp[1:]
            # ---- covariance over the interval (mean attitude and specific force)
            tau = (k1 - k0) * dt
            cm = c[len(c) // 2]
            fm = fn.mean(axis=0)
            f = np.zeros((15, 15))
            f[0:3, 3:6] = np.eye(3)
            f[3:6, 6:9] = _skew(fm)
            f[3:6, 9:12] = -cm
            f[6:9, 12:15] = cm
            ft = f * tau
            phi = np.eye(18)
            phi[:15, :15] += ft + 0.5 * ft @ ft
            decay = np.exp(-tau / gm_tau)
            phi[15:, 15:] = decay * np.eye(3)
            qw = gm_var * (1.0 - decay**2) / tau if tu.est_wander else np.zeros(3)
            qd = np.diag(np.r_[[0.0] * 3, [qa] * 3, [qg] * 3, [qba] * 3, [qbg] * 3, qw]) * tau
            p = phi @ (p + 0.5 * qd) @ phi.T + 0.5 * qd
            xg = decay * xg
            store(k0 + 1, k1)
        k0 = k1
        if kind == 2:
            continue
        if kind == 0:  # ---- GPS fix
            y = np.r_[gp[idx] - pos[k1] - xg, gv[idx] - vel[k1]]
            x, nis[idx] = update(y, h_gps, r_gps)
        else:  # ---- raw radar measurement (centralized fusion)
            assert rm is not None
            site = s_arr[int(rm.rid[idx])]
            pe = C_ENU_NED @ pos[k1]
            ve = C_ENU_NED @ vel[k1]
            xe = np.r_[pe, ve]
            y = rm.z[idx, :rows] - radar.h(pe, ve, site)[:rows]
            y[1] = (y[1] + np.pi) % (2 * np.pi) - np.pi
            hr = np.zeros((rows, 18))
            hr[:, :6] = -radar.h_jacobian(xe, site)[:rows] @ t_blk  # truth = estimate - error
            x, rnis[idx] = update(y, hr, r_rad)
        # ---- feed the estimated errors back (closed loop), error state back to zero
        pos[k1] -= x[0:3]
        vel[k1] -= x[3:6]
        cs[k1] = (np.eye(3) + _skew(x[6:9])) @ cs[k1]
        u, _, vt = np.linalg.svd(cs[k1])  # keep it a rotation
        cs[k1] = u @ vt
        ba = ba - x[9:12]
        bg = bg - x[12:15]
        xg = xg + x[15:18]
        store(k1, k1)

    roll, pitch, yaw = imu.dcm_to_euler_batch(cs)
    return NavSolution(pos @ C_ENU_NED.T, vel @ C_ENU_NED.T, roll, pitch, yaw, sd, bas, bgs, nis,
                       p_pv, rnis)
