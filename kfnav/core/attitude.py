# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Attitude derived from the motion vectors, no 6DOF dynamics (skills.md 3.3).

Fixed-wing (no angle of attack, no sideslip, coordinated flight):
- yaw = course of the velocity, pitch = flight-path angle,
- roll = the angle, around the velocity, of the "lift" direction: the part of (a - g_vec) normal
  to the velocity. In a level coordinated turn this is atan(V chi_dot / g).
Quadcopter: yaw = course of the horizontal velocity (held while hovering); roll and pitch tilt the
thrust axis along (a - g_vec).

The same functions turn an estimated (v, a) from the Kalman filter into an estimated attitude.
"""

from __future__ import annotations

import numpy as np

from kfnav.core.frames import F64, G0, euler_rates_to_body

_EPS = 1e-9


def _hold_course(vel: F64, min_speed: float, initial: float) -> F64:
    """Course from the horizontal velocity; where slower than min_speed, hold the last value."""
    vh = np.hypot(vel[:, 0], vel[:, 1])
    ok = vh >= min_speed
    course = np.arctan2(vel[:, 0], vel[:, 1])
    idx = np.where(ok, np.arange(len(vel)), -1)
    idx = np.maximum.accumulate(idx)
    return np.where(idx >= 0, course[np.clip(idx, 0, None)], initial)


def fixed_wing(vel: F64, acc: F64, initial_yaw: float = 0.0,
               min_speed: float = 0.5) -> tuple[F64, F64, F64]:
    """(roll, pitch, yaw) in radians from ENU velocity and kinematic acceleration, shape (N,)."""
    yaw = _hold_course(vel, min_speed, initial_yaw)
    vh = np.hypot(vel[:, 0], vel[:, 1])
    pitch = np.arctan2(vel[:, 2], vh)
    speed = np.linalg.norm(vel, axis=1)
    moving = speed >= min_speed
    # body x = velocity direction (or the held heading, level, when too slow to define it)
    fwd = np.stack([np.sin(yaw) * np.cos(pitch), np.cos(yaw) * np.cos(pitch), np.sin(pitch)], 1)
    up = np.array([0.0, 0.0, 1.0])
    n = up - (fwd @ up)[:, None] * fwd  # "up" in the vertical plane through the velocity
    n /= np.linalg.norm(n, axis=1, keepdims=True) + _EPS
    right = np.cross(fwd, n)  # ENU right-handed: forward x up = right
    lift = acc + np.array([0.0, 0.0, G0])  # specific force direction = a - g_vec
    lift -= np.sum(lift * fwd, axis=1, keepdims=True) * fwd
    roll = np.arctan2(np.sum(lift * right, axis=1), np.sum(lift * n, axis=1))
    roll = np.where(moving, roll, 0.0)
    return roll, pitch, yaw


def quad(vel: F64, acc: F64, initial_yaw: float = 0.0,
         min_speed: float = 0.5) -> tuple[F64, F64, F64]:
    """(roll, pitch, yaw) of a multirotor whose thrust axis follows a - g_vec."""
    yaw = _hold_course(vel, min_speed, initial_yaw)
    t = acc + np.array([0.0, 0.0, G0])
    f = t[:, 0] * np.sin(yaw) + t[:, 1] * np.cos(yaw)  # forward component
    r = t[:, 0] * np.cos(yaw) - t[:, 1] * np.sin(yaw)  # right component
    tn = np.linalg.norm(t, axis=1) + _EPS
    roll = np.arcsin(np.clip(r / tn, -1.0, 1.0))
    pitch = np.arctan2(-f, t[:, 2])
    return roll, pitch, yaw


def body_rates(t: F64, roll: F64, pitch: F64, yaw: F64) -> F64:
    """Body rates (p, q, r) in rad/s from Euler-angle histories, shape (N, 3)."""
    dr = np.gradient(roll, t)
    dp = np.gradient(pitch, t)
    dy = np.gradient(np.unwrap(yaw), t)
    return euler_rates_to_body(roll, pitch, dr, dp, dy)


def from_velocity(t: F64, vel: F64, valid: np.ndarray, smooth_s: float = 1.0,
                  min_speed: float = 1.0) -> tuple[F64, F64, F64]:
    """(roll, pitch, yaw) in radians from a sampled velocity alone (GPS fixes, a radar track).

    yaw = course over ground, pitch = climb angle, roll = coordinated-turn bank
    atan(V * turn_rate / g), the turn rate from the course change smoothed over ``smooth_s``
    (differencing amplifies noise, so this roll is noisy and lags slightly). NaN where invalid.
    """
    vh = np.hypot(vel[:, 0], vel[:, 1])
    ok = (vh > min_speed) & valid & np.all(np.isfinite(vel), axis=1)
    course = np.arctan2(vel[:, 0], vel[:, 1])
    pitch = np.arctan2(vel[:, 2], vh)
    roll = np.full(len(t), np.nan)
    if ok.sum() >= 3:
        tt, cc = t[ok], np.unwrap(course[ok])
        rate = np.gradient(cc, tt)
        n = max(1, round(smooth_s / float(np.median(np.diff(tt)))))
        if n > 1:
            rate = np.convolve(rate, np.ones(n) / n, mode="same")
        roll[ok] = np.arctan(vh[ok] * rate / G0)
    nan = np.nan
    return roll, np.where(ok, pitch, nan), np.where(ok, course, nan)
