# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Strapdown IMU: body-frame accelerometers + gyros, error model, and IMU-only dead reckoning
(skills.md 4.1). NumPy only, fully vectorised (the attitude chain uses a parallel prefix product of
quaternions), so it is fast in Pyodide too.

Like a real strapdown IMU, each sample is an increment over one interval [t_k, t_k+1]:
- delta-angle: the rotation vector of C_k^T C_k+1 (body frame); gyro = delta-angle / dt
- delta-velocity: body-frame specific force f_b = C_k^T (dv_n / dt - g_n); accel = f_b
Defined this way, an error-free IMU integrates back to the truth exactly (up to rounding).
Flat, non-rotating earth (no earth rate / transport rate), consistent with the truth model.
Internally NED (Euler angles are defined w.r.t. NED); inputs/outputs ENU where noted.
"""

from __future__ import annotations

from dataclasses import dataclass, fields
from typing import Any

import numpy as np

from kfnav.core.frames import C_ENU_NED, F64, G0

UG = G0 * 1e-6  # micro-g in m/s^2
MG = G0 * 1e-3
D2R = np.pi / 180.0


@dataclass(frozen=True)
class ImuGrade:
    """Datasheet-style error parameters (per axis, 1 sigma)."""

    accel_noise_ug: float  # white noise density, micro-g / sqrt(Hz)   (velocity random walk)
    accel_bias_mg: float  # turn-on bias, mg
    accel_bias_rw_mg: float  # bias random walk, mg / sqrt(h)          (bias instability proxy)
    gyro_arw_deg: float  # angle random walk, deg / sqrt(h)
    gyro_bias_degh: float  # turn-on bias, deg / h
    gyro_bias_rw_degh: float  # bias random walk, deg / h / sqrt(h)


# Typical orders of magnitude for each class (to be refined with datasheet references, skills 13).
GRADES: dict[str, tuple[str, ImuGrade]] = {
    "ideal": ("Ideal (no errors)", ImuGrade(0, 0, 0, 0, 0, 0)),
    "navigation": ("Navigation grade (airliner INS)",
                   ImuGrade(10, 0.03, 0.003, 0.003, 0.01, 0.001)),
    "tactical": ("Tactical grade (missiles, survey)", ImuGrade(50, 1.0, 0.05, 0.1, 1.0, 0.1)),
    "industrial": ("Industrial MEMS (good drone)", ImuGrade(100, 5.0, 0.3, 0.3, 10.0, 2.0)),
    "consumer": ("Consumer MEMS (phone, toy drone)", ImuGrade(250, 30.0, 2.0, 0.6, 500.0, 30.0)),
}
DEFAULT_GRADE = "industrial"


def grade(name: str, overrides: dict[str, Any] | None = None) -> ImuGrade:
    if name not in GRADES:
        raise ValueError(f"unknown IMU grade {name!r}; choose one of {sorted(GRADES)}")
    g = GRADES[name][1]
    if overrides:
        names = {f.name for f in fields(ImuGrade)}
        bad = set(overrides) - names
        if bad:
            raise ValueError(f"unknown IMU fields {sorted(bad)}")
        g = ImuGrade(**{**g.__dict__, **{k: float(v) for k, v in overrides.items()}})
    return g


# ------------------------------------------------------------------ rotations (batched)

def euler_to_dcm_batch(roll: F64, pitch: F64, yaw: F64) -> F64:
    """C_nb (body FRD -> NED), shape (N, 3, 3)."""
    cr, sr, cp, sp, cy, sy = (np.cos(roll), np.sin(roll), np.cos(pitch), np.sin(pitch),
                              np.cos(yaw), np.sin(yaw))
    c = np.empty((len(roll), 3, 3))
    c[:, 0, 0] = cp * cy
    c[:, 0, 1] = sr * sp * cy - cr * sy
    c[:, 0, 2] = cr * sp * cy + sr * sy
    c[:, 1, 0] = cp * sy
    c[:, 1, 1] = sr * sp * sy + cr * cy
    c[:, 1, 2] = cr * sp * sy - sr * cy
    c[:, 2, 0] = -sp
    c[:, 2, 1] = sr * cp
    c[:, 2, 2] = cr * cp
    return c


def dcm_to_euler_batch(c: F64) -> tuple[F64, F64, F64]:
    roll = np.arctan2(c[:, 2, 1], c[:, 2, 2])
    pitch = -np.arcsin(np.clip(c[:, 2, 0], -1.0, 1.0))
    yaw = np.arctan2(c[:, 1, 0], c[:, 0, 0])
    return roll, pitch, yaw


def dcm_log(r: F64) -> F64:
    """Rotation vectors of rotation matrices, shape (N, 3)."""
    tr = np.clip((np.trace(r, axis1=1, axis2=2) - 1.0) / 2.0, -1.0, 1.0)
    th = np.arccos(tr)
    v = 0.5 * np.stack([r[:, 2, 1] - r[:, 1, 2], r[:, 0, 2] - r[:, 2, 0],
                        r[:, 1, 0] - r[:, 0, 1]], axis=1)
    s = np.sin(th)
    k = np.where(th < 1e-8, 1.0 + th * th / 6.0, th / np.where(s == 0, 1.0, s))
    return v * k[:, None]


def quat_from_rotvec(phi: F64) -> F64:
    th = np.linalg.norm(phi, axis=1)
    half = 0.5 * th
    k = np.where(th < 1e-10, 0.5 - th * th / 48.0, np.sin(half) / np.where(th == 0, 1.0, th))
    return np.concatenate([np.cos(half)[:, None], phi * k[:, None]], axis=1)


def quat_mul(a: F64, b: F64) -> F64:
    w1, x1, y1, z1 = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    w2, x2, y2, z2 = b[..., 0], b[..., 1], b[..., 2], b[..., 3]
    out = np.empty(np.broadcast_shapes(a.shape, b.shape))
    out[..., 0] = w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2
    out[..., 1] = w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2
    out[..., 2] = w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2
    out[..., 3] = w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2
    return out


def quat_conj(q: F64) -> F64:
    return q * np.array([1.0, -1.0, -1.0, -1.0])


def quat_to_dcm(q: F64) -> F64:
    q = q / np.linalg.norm(q, axis=1, keepdims=True)
    w, x, y, z = q[:, 0], q[:, 1], q[:, 2], q[:, 3]
    c = np.empty((len(q), 3, 3))
    c[:, 0, 0] = 1 - 2 * (y * y + z * z)
    c[:, 0, 1] = 2 * (x * y - w * z)
    c[:, 0, 2] = 2 * (x * z + w * y)
    c[:, 1, 0] = 2 * (x * y + w * z)
    c[:, 1, 1] = 1 - 2 * (x * x + z * z)
    c[:, 1, 2] = 2 * (y * z - w * x)
    c[:, 2, 0] = 2 * (x * z - w * y)
    c[:, 2, 1] = 2 * (y * z + w * x)
    c[:, 2, 2] = 1 - 2 * (x * x + y * y)
    return c


def dcm_to_quat(c: F64) -> F64:
    """Single DCM -> quaternion (w, x, y, z), robust branch."""
    m = c
    tr = m[0, 0] + m[1, 1] + m[2, 2]
    if tr > 0:
        s = 2.0 * np.sqrt(tr + 1.0)
        q = [0.25 * s, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s]
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = 2.0 * np.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2])
        q = [(m[2, 1] - m[1, 2]) / s, 0.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s]
    elif m[1, 1] > m[2, 2]:
        s = 2.0 * np.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2])
        q = [(m[0, 2] - m[2, 0]) / s, (m[0, 1] + m[1, 0]) / s, 0.25 * s, (m[1, 2] + m[2, 1]) / s]
    else:
        s = 2.0 * np.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1])
        q = [(m[1, 0] - m[0, 1]) / s, (m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, 0.25 * s]
    return np.array(q)


def prefix_quat_product(q0: F64, dq: F64) -> F64:
    """q_k = q0 * dq_0 * ... * dq_(k-1) for k = 0..N (Hillis-Steele scan, log2 N batched steps)."""
    p = dq.copy()
    d = 1
    while d < len(p):
        p[d:] = quat_mul(p[:-d], p[d:])
        d *= 2
    out = np.empty((len(dq) + 1, 4))
    out[0] = q0
    out[1:] = quat_mul(np.repeat(q0[None, :], len(dq), axis=0), p)
    return out


# ------------------------------------------------------------------ IMU generation

@dataclass
class ImuData:
    t: F64  # (N-1,) start time of each interval
    dt: float
    f_true: F64  # (N-1, 3) body specific force, m/s^2
    w_true: F64  # (N-1, 3) body rate, rad/s
    f_meas: F64
    w_meas: F64
    accel_bias: F64  # (N-1, 3) true bias history (for the KF later)
    gyro_bias: F64


def ideal(t: F64, vel_enu: F64, roll: F64, pitch: F64, yaw: F64) -> tuple[F64, F64, F64]:
    """(f_b, w_b, C_nb) of an error-free IMU over each interval."""
    dt = float(t[1] - t[0])
    c = euler_to_dcm_batch(roll, pitch, yaw)
    dc = np.einsum("nji,njk->nik", c[:-1], c[1:])  # C_k^T C_k+1
    w = dcm_log(dc) / dt
    v_n = vel_enu @ C_ENU_NED.T
    a_n = np.diff(v_n, axis=0) / dt
    g_n = np.array([0.0, 0.0, G0])
    f = np.einsum("nji,nj->ni", c[:-1], a_n - g_n)  # C_k^T (a - g)
    return f, w, c


def measure(t: F64, f: F64, w: F64, g: ImuGrade, noise: bool, seed: int) -> ImuData:
    """Add the IMU errors (turn-on bias + bias random walk + white noise) to ideal increments."""
    dt = float(t[1] - t[0])
    n = len(f)
    rng = np.random.default_rng(seed)
    # draw everything even when noise is off, so other switches keep the same realisation
    b_a0 = rng.standard_normal(3) * g.accel_bias_mg * MG
    b_g0 = rng.standard_normal(3) * g.gyro_bias_degh * D2R / 3600.0
    rw_a = np.cumsum(rng.standard_normal((n, 3)), axis=0) * (g.accel_bias_rw_mg * MG / 60.0
                                                            * np.sqrt(dt))
    rw_g = np.cumsum(rng.standard_normal((n, 3)), axis=0) * (g.gyro_bias_rw_degh * D2R / 3600.0
                                                            / 60.0 * np.sqrt(dt))
    wn_a = rng.standard_normal((n, 3)) * g.accel_noise_ug * UG / np.sqrt(dt)
    wn_g = rng.standard_normal((n, 3)) * g.gyro_arw_deg * D2R / 60.0 / np.sqrt(dt)
    if not noise:
        z = np.zeros((n, 3))
        return ImuData(t[:-1], dt, f, w, f.copy(), w.copy(), z, z.copy())
    b_a = b_a0 + rw_a
    b_g = b_g0 + rw_g
    return ImuData(t[:-1], dt, f, w, f + b_a + wn_a, w + b_g + wn_g, b_a, b_g)


@dataclass
class DeadReckoning:
    pos: F64  # (N, 3) ENU
    vel: F64  # (N, 3) ENU
    roll: F64
    pitch: F64
    yaw: F64


def dead_reckon(f_b: F64, w_b: F64, dt: float, c0: F64, pos0_enu: F64,
                vel0_enu: F64) -> DeadReckoning:
    """Strapdown mechanisation from IMU data alone (no aiding): what the IMU says, uncorrected."""
    q = prefix_quat_product(dcm_to_quat(c0), quat_from_rotvec(w_b * dt))
    c = quat_to_dcm(q)
    a_n = np.einsum("nij,nj->ni", c[:-1], f_b) + np.array([0.0, 0.0, G0])
    v0 = C_ENU_NED @ vel0_enu
    v = np.vstack([v0, v0 + np.cumsum(a_n * dt, axis=0)])
    p0 = C_ENU_NED @ pos0_enu
    p = np.vstack([p0, p0 + np.cumsum(0.5 * (v[:-1] + v[1:]) * dt, axis=0)])
    roll, pitch, yaw = dcm_to_euler_batch(c)
    return DeadReckoning(p @ C_ENU_NED.T, v @ C_ENU_NED.T, roll, pitch, yaw)
