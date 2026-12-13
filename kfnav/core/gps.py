# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Onboard GPS receiver (skills.md 4.2): position + velocity fixes at a low rate.

Error model per axis (ENU), switchable:
- white noise (receiver noise, multipath at short time scales),
- a slowly wandering error, first-order Gauss-Markov with time constant tau (satellite geometry,
  atmosphere): the reason GPS positions drift by metres over minutes even when standing still,
- velocity white noise (Doppler-based velocity is much better than differenced positions),
- outage windows (jamming, tunnels, antenna masking): no fixes inside them.
Horizontal and vertical sigmas differ (vertical is typically ~1.5x worse: no satellites below).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from kfnav.core.frames import F64, G0


@dataclass(frozen=True)
class GpsSpec:
    rate_hz: float = 5.0
    sigma_h: float = 1.0  # white position noise, horizontal, m
    sigma_v: float = 1.5  # white position noise, vertical, m
    gm_sigma_h: float = 2.0  # wandering error, horizontal, m (steady-state sigma)
    gm_sigma_v: float = 3.0
    gm_tau: float = 300.0  # s
    sigma_vel_h: float = 0.05  # velocity noise, m/s
    sigma_vel_v: float = 0.1
    outages: tuple[tuple[float, float], ...] = ()  # (start s, duration s)


@dataclass
class GpsData:
    t: F64
    pos: F64  # (M, 3) ENU measured
    vel: F64
    pos_true: F64
    vel_true: F64
    valid: NDArray[np.bool_]  # False inside outages


def measure(t: F64, pos: F64, vel: F64, spec: GpsSpec, noise: bool, seed: int) -> GpsData:
    if not 0.1 <= spec.rate_hz <= 20.0:
        raise ValueError("GPS rate must be within 0.1..20 Hz")
    dt_truth = float(t[1] - t[0])
    step = max(1, round(1.0 / (spec.rate_hz * dt_truth)))
    idx = np.arange(0, len(t), step)
    tg = t[idx]
    m = len(idx)
    rng = np.random.default_rng(seed)
    sig = np.array([spec.sigma_h, spec.sigma_h, spec.sigma_v])
    gms = np.array([spec.gm_sigma_h, spec.gm_sigma_h, spec.gm_sigma_v])
    sv = np.array([spec.sigma_vel_h, spec.sigma_vel_h, spec.sigma_vel_v])
    white = rng.standard_normal((m, 3)) * sig
    dv = rng.standard_normal((m, 3)) * sv
    # Gauss-Markov: x_k+1 = phi x_k + sqrt(1 - phi^2) sigma w_k (steady state from the start)
    dtg = step * dt_truth
    phi = np.exp(-dtg / spec.gm_tau) if spec.gm_tau > 0 else 0.0
    w = rng.standard_normal((m, 3))
    gm = np.empty((m, 3))
    gm[0] = w[0] * gms
    q = np.sqrt(max(1.0 - phi * phi, 0.0)) * gms
    for k in range(1, m):  # M is small (a few thousand)
        gm[k] = phi * gm[k - 1] + q * w[k]
    valid = np.ones(m, dtype=bool)
    for start, dur in spec.outages:
        valid &= ~((tg >= start) & (tg < start + dur))
    p_true, v_true = pos[idx], vel[idx]
    if noise:
        p_meas, v_meas = p_true + white + gm, v_true + dv
    else:
        p_meas, v_meas = p_true.copy(), v_true.copy()
    return GpsData(tg, p_meas, v_meas, p_true, v_true, valid)


def derived_attitude(d: GpsData, smooth_s: float = 1.0,
                     min_speed: float = 1.0) -> tuple[F64, F64, F64]:
    """(roll, pitch, yaw) in radians from GPS velocity alone, NaN where too slow.

    yaw = course over ground, pitch = climb angle, roll = coordinated-turn bank
    atan(V * turn_rate / g), the turn rate from the course change smoothed over ``smooth_s``
    (differencing amplifies noise, so this roll is noisy and lags slightly).
    """
    vh = np.hypot(d.vel[:, 0], d.vel[:, 1])
    ok = vh > min_speed
    course = np.arctan2(d.vel[:, 0], d.vel[:, 1])
    pitch = np.arctan2(d.vel[:, 2], vh)
    if len(d.t) < 3:
        nan = np.full(len(d.t), np.nan)
        return nan, np.where(ok, pitch, np.nan), np.where(ok, course, np.nan)
    rate = np.gradient(np.unwrap(course), d.t)
    n = max(1, round(smooth_s / float(d.t[1] - d.t[0])))
    if n > 1:
        rate = np.convolve(rate, np.ones(n) / n, mode="same")
    roll = np.arctan(vh * rate / G0)
    bad = ~ok | ~d.valid
    return (np.where(bad, np.nan, roll), np.where(bad, np.nan, pitch),
            np.where(bad, np.nan, course))
