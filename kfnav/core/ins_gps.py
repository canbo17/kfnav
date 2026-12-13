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
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from kfnav.core import imu
from kfnav.core.frames import C_ENU_NED, F64, G0
from kfnav.core.gps import GpsData, GpsSpec

D2R = np.pi / 180.0


def _skew(v: F64) -> F64:
    return np.array([[0.0, -v[2], v[1]], [v[2], 0.0, -v[0]], [-v[1], v[0], 0.0]])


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
    nis: F64  # (M,) per GPS epoch (NaN when no fix)


def run(im: imu.ImuData, g: imu.ImuGrade, gd: GpsData, gspec: GpsSpec, c0: F64,
        pos0_enu: F64, vel0_enu: F64) -> NavSolution:
    dt = im.dt
    n = len(im.f_meas) + 1
    f_m, w_m = im.f_meas, im.w_meas

    # ---- noise model the filter assumes (from the IMU grade / GPS spec: its "tuning")
    qa = (g.accel_noise_ug * imu.UG) ** 2  # (m/s^2)^2 / Hz
    qg = (g.gyro_arw_deg * D2R / 60.0) ** 2  # rad^2 / s
    qba = (g.accel_bias_rw_mg * imu.MG / 60.0) ** 2
    qbg = (g.gyro_bias_rw_degh * D2R / 3600.0 / 60.0) ** 2
    qa, qg = max(qa, 1e-8), max(qg, 1e-12)  # floor: keep the filter open even for ideal IMUs
    r_diag = np.array([gspec.sigma_h**2] * 2 + [gspec.sigma_v**2] + [gspec.sigma_vel_h**2] * 2
                      + [gspec.sigma_vel_v**2])
    r_mat = np.diag(np.maximum(r_diag, 1e-4))
    h = np.zeros((6, 18))
    h[:3, :3] = h[3:, 3:6] = -np.eye(3)
    h[:3, 15:18] = np.eye(3)
    gm_tau = max(gspec.gm_tau, 1.0)
    gm_var = np.array([gspec.gm_sigma_h**2] * 2 + [gspec.gm_sigma_v**2])
    xg = np.zeros(3)  # GPS wander estimate (NED)

    p = np.diag(np.r_[[1.0] * 3, [0.1**2] * 3, [(0.5 * D2R) ** 2] * 2, [(1.0 * D2R) ** 2],
                      [(max(g.accel_bias_mg, 0.1) * imu.MG) ** 2] * 3,
                      [(max(g.gyro_bias_degh, 0.1) * D2R / 3600.0) ** 2] * 3,
                      np.maximum(gm_var, 1e-4)])

    pos = np.empty((n, 3))
    vel = np.empty((n, 3))
    cs = np.empty((n, 3, 3))
    sd = np.empty((n, 18))
    bas = np.empty((n, 3))
    bgs = np.empty((n, 3))
    pos[0] = C_ENU_NED @ pos0_enu
    vel[0] = C_ENU_NED @ vel0_enu
    cs[0] = c0
    ba = np.zeros(3)
    bg = np.zeros(3)
    gn = np.array([0.0, 0.0, G0])

    # GPS epochs on the IMU grid
    kg = np.clip(np.round(gd.t / dt).astype(int), 0, n - 1)
    gp = gd.pos @ C_ENU_NED.T
    gv = gd.vel @ C_ENU_NED.T
    nis = np.full(len(gd.t), np.nan)
    stops = np.r_[kg, n - 1]
    k0 = 0
    sd[0] = np.sqrt(np.diag(p))
    bas[0], bgs[0] = ba, bg
    for e, k1 in enumerate(stops):
        k1 = int(k1)
        if k1 > k0:
            # ---- nominal propagation over IMU samples k0..k1-1 (vectorised strapdown)
            fb = f_m[k0:k1] - ba
            wb = w_m[k0:k1] - bg
            q = imu.prefix_quat_product(imu.dcm_to_quat(cs[k0]), imu.quat_from_rotvec(wb * dt))
            c = imu.quat_to_dcm(q)  # (m+1, 3, 3)
            fn = np.einsum("nij,nj->ni", c[:-1], fb)
            v = np.vstack([vel[k0], vel[k0] + np.cumsum((fn + gn) * dt, axis=0)])
            pp = np.vstack([pos[k0], pos[k0] + np.cumsum(0.5 * (v[:-1] + v[1:]) * dt, axis=0)])
            cs[k0 + 1:k1 + 1], vel[k0 + 1:k1 + 1], pos[k0 + 1:k1 + 1] = c[1:], v[1:], pp[1:]
            # ---- covariance over the interval (mean attitude and specific force)
            tau = (k1 - k0) * dt
            cm = c[len(c) // 2]
            fm = fn.mean(axis=0)
            f = np.zeros((18, 18))
            f[0:3, 3:6] = np.eye(3)
            f[3:6, 6:9] = _skew(fm)
            f[3:6, 9:12] = -cm
            f[6:9, 12:15] = cm
            ft = f[:15, :15] * tau
            phi = np.eye(18)
            phi[:15, :15] += ft + 0.5 * ft @ ft
            decay = np.exp(-tau / gm_tau)
            phi[15:, 15:] = decay * np.eye(3)
            qd = np.diag(np.r_[[0.0] * 3, [qa] * 3, [qg] * 3, [qba] * 3, [qbg] * 3,
                               gm_var * (1.0 - decay**2) / tau]) * tau
            p = phi @ (p + 0.5 * qd) @ phi.T + 0.5 * qd
            xg = decay * xg
            sd[k0 + 1:k1 + 1] = np.sqrt(np.diag(p))
            bas[k0 + 1:k1 + 1], bgs[k0 + 1:k1 + 1] = ba, bg
        k0 = k1
        if e >= len(kg) or not gd.valid[e]:
            continue
        # ---- GPS update at sample k1
        y = np.r_[gp[e] - pos[k1] - xg, gv[e] - vel[k1]]
        s = h @ p @ h.T + r_mat
        kk = np.linalg.solve(s, h @ p).T
        x = kk @ y
        ikh = np.eye(18) - kk @ h
        p = ikh @ p @ ikh.T + kk @ r_mat @ kk.T
        nis[e] = float(y @ np.linalg.solve(s, y))
        # ---- feed the estimated errors back (closed loop), error state back to zero
        pos[k1] -= x[0:3]
        vel[k1] -= x[3:6]
        cs[k1] = (np.eye(3) + _skew(x[6:9])) @ cs[k1]
        u, _, vt = np.linalg.svd(cs[k1])  # keep it a rotation
        cs[k1] = u @ vt
        ba = ba - x[9:12]
        bg = bg - x[12:15]
        xg = xg + x[15:18]
        sd[k1] = np.sqrt(np.diag(p))
        bas[k1], bgs[k1] = ba, bg

    roll, pitch, yaw = imu.dcm_to_euler_batch(cs)
    return NavSolution(pos @ C_ENU_NED.T, vel @ C_ENU_NED.T, roll, pitch, yaw, sd, bas, bgs, nis)
