# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Coordinate frames and attitude conventions (skills.md 3.1). NumPy only.

- Nav frame: local ENU tangent plane at a reference point (x East, y North, z Up, metres).
- Geodetic: WGS-84 latitude / longitude in degrees, height in metres above the ellipsoid.
- Body frame: FRD (x forward, y right wing, z down).
- Euler angles: aerospace 3-2-1 sequence (yaw psi, pitch theta, roll phi) of body w.r.t. NED.
  psi = heading clockwise from North, theta nose up, phi right wing down. Radians.
"""

from __future__ import annotations

import math

import numpy as np
from numpy.typing import ArrayLike, NDArray

F64 = NDArray[np.float64]

# WGS-84 (NIMA TR8350.2)
WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_E2 = WGS84_F * (2.0 - WGS84_F)
G0 = 9.80665  # standard gravity, m/s^2

# ENU <-> NED is a fixed permutation with a sign flip (its own inverse)
C_ENU_NED: F64 = np.array([[0.0, 1.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, -1.0]])


def geodetic_to_ecef(lat_deg: ArrayLike, lon_deg: ArrayLike, h_m: ArrayLike) -> F64:
    """WGS-84 geodetic -> ECEF, shape (..., 3)."""
    lat = np.radians(np.asarray(lat_deg, dtype=float))
    lon = np.radians(np.asarray(lon_deg, dtype=float))
    h = np.asarray(h_m, dtype=float)
    n = WGS84_A / np.sqrt(1.0 - WGS84_E2 * np.sin(lat) ** 2)
    x = (n + h) * np.cos(lat) * np.cos(lon)
    y = (n + h) * np.cos(lat) * np.sin(lon)
    z = (n * (1.0 - WGS84_E2) + h) * np.sin(lat)
    return np.stack([x, y, z], axis=-1)


def ecef_to_geodetic(ecef: ArrayLike) -> tuple[F64, F64, F64]:
    """ECEF -> WGS-84 (lat_deg, lon_deg, h_m). Iterative, converges to < 1 mm in 5 passes."""
    e = np.asarray(ecef, dtype=float)
    x, y, z = e[..., 0], e[..., 1], e[..., 2]
    lon = np.arctan2(y, x)
    p = np.hypot(x, y)
    lat = np.arctan2(z, p * (1.0 - WGS84_E2))
    h = np.zeros_like(p)
    for _ in range(6):
        n = WGS84_A / np.sqrt(1.0 - WGS84_E2 * np.sin(lat) ** 2)
        h = p / np.cos(lat) - n
        lat = np.arctan2(z, p * (1.0 - WGS84_E2 * n / (n + h)))
    return np.degrees(lat), np.degrees(lon), h


def _r_ecef_enu(lat0_deg: float, lon0_deg: float) -> F64:
    """Rotation matrix whose rows are the E, N, U unit vectors in ECEF."""
    la, lo = math.radians(lat0_deg), math.radians(lon0_deg)
    sl, cl, so, co = math.sin(la), math.cos(la), math.sin(lo), math.cos(lo)
    return np.array([[-so, co, 0.0], [-sl * co, -sl * so, cl], [cl * co, cl * so, sl]])


class LocalFrame:
    """ENU tangent frame anchored at a geodetic reference point."""

    def __init__(self, lat0_deg: float, lon0_deg: float, h0_m: float = 0.0) -> None:
        self.lat0, self.lon0, self.h0 = float(lat0_deg), float(lon0_deg), float(h0_m)
        self._r = _r_ecef_enu(self.lat0, self.lon0)
        self._o = geodetic_to_ecef(self.lat0, self.lon0, self.h0)

    def to_enu(self, lat_deg: ArrayLike, lon_deg: ArrayLike, h_m: ArrayLike = 0.0) -> F64:
        d = geodetic_to_ecef(lat_deg, lon_deg, h_m) - self._o
        return d @ self._r.T

    def to_geodetic(self, enu: ArrayLike) -> tuple[F64, F64, F64]:
        ecef = np.asarray(enu, dtype=float) @ self._r + self._o
        return ecef_to_geodetic(ecef)


def wrap_pi(a: ArrayLike) -> F64:
    """Wrap angles to (-pi, pi]."""
    x = np.asarray(a, dtype=float)
    return np.asarray(-((-x + np.pi) % (2.0 * np.pi) - np.pi))


def euler_to_dcm(roll: float, pitch: float, yaw: float) -> F64:
    """C_nb (body FRD -> NED) for 3-2-1 Euler angles in radians."""
    cr, sr = math.cos(roll), math.sin(roll)
    cp, sp = math.cos(pitch), math.sin(pitch)
    cy, sy = math.cos(yaw), math.sin(yaw)
    return np.array([
        [cp * cy, sr * sp * cy - cr * sy, cr * sp * cy + sr * sy],
        [cp * sy, sr * sp * sy + cr * cy, cr * sp * sy - sr * cy],
        [-sp, sr * cp, cr * cp],
    ])


def dcm_to_euler(c: ArrayLike) -> tuple[float, float, float]:
    """(roll, pitch, yaw) in radians from C_nb (body FRD -> NED)."""
    m = np.asarray(c, dtype=float)
    roll = math.atan2(m[2, 1], m[2, 2])
    pitch = -math.asin(max(-1.0, min(1.0, m[2, 0])))
    yaw = math.atan2(m[1, 0], m[0, 0])
    return roll, pitch, yaw


def euler_rates_to_body(roll: F64, pitch: F64, droll: F64, dpitch: F64, dyaw: F64) -> F64:
    """Body angular rates (p, q, r) in rad/s from 3-2-1 Euler angles and their time derivatives.

    Shape (N, 3). Exact kinematic relation (no small-angle approximation).
    """
    sr, cr = np.sin(roll), np.cos(roll)
    sp, cp = np.sin(pitch), np.cos(pitch)
    p = droll - dyaw * sp
    q = dpitch * cr + dyaw * sr * cp
    r = -dpitch * sr + dyaw * cr * cp
    return np.stack([p, q, r], axis=-1)
