# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Fusing two finished estimates (skills.md 5, estimate 3 of 3).

Both inputs are [position, velocity] in ENU with a 6x6 covariance, on the same time grid:
estimate 1 = the onboard IMU + GPS filter, estimate 2 = the ground radar tracker.

* track-to-track (information weighting): P = (P1^-1 + P2^-1)^-1, x = P (P1^-1 x1 + P2^-1 x2).
  Optimal only if the two errors are independent. They are not quite (both filters model the
  same aircraft motion, and the onboard one is smoothed over time), so the result is a little
  overconfident.
* covariance intersection: P^-1 = w P1^-1 + (1 - w) P2^-1 with w chosen to minimise the
  position uncertainty. Never overconfident whatever the (unknown) correlation; the price is a
  more pessimistic P.

The centralized alternative (one filter given IMU + GPS + raw radar) is ins_gps.run with rm=...
"""

from __future__ import annotations

import numpy as np

from kfnav.core.frames import F64

_W = np.linspace(0.0, 1.0, 41)


def _inv(p: F64) -> F64:
    return np.linalg.inv(p + 1e-9 * np.eye(p.shape[-1]))


def _fill(x1: F64, p1: F64, x2: F64, p2: F64) -> tuple[np.ndarray, F64, F64]:
    """where estimate 2 is missing (no track), fall back to estimate 1"""
    ok = np.all(np.isfinite(x2), axis=1) & np.all(np.isfinite(p2), axis=(1, 2))
    x2 = np.where(ok[:, None], x2, x1)
    p2 = np.where(ok[:, None, None], p2, p1 * 1e12)  # infinite uncertainty = no information
    return ok, x2, p2


def track_to_track(x1: F64, p1: F64, x2: F64, p2: F64) -> tuple[F64, F64]:
    _, x2, p2 = _fill(x1, p1, x2, p2)
    i1, i2 = _inv(p1), _inv(p2)
    p = _inv(i1 + i2)
    info = np.einsum("nij,nj->ni", i1, x1) + np.einsum("nij,nj->ni", i2, x2)
    x = np.einsum("nij,nj->ni", p, info)
    return x, p


def covariance_intersection(x1: F64, p1: F64, x2: F64, p2: F64) -> tuple[F64, F64, F64]:
    """returns x, P and the weight w given to estimate 1"""
    _, x2, p2 = _fill(x1, p1, x2, p2)
    i1, i2 = _inv(p1), _inv(p2)
    best = np.full(len(x1), np.inf)
    w_best = np.ones(len(x1))
    for w in _W:
        tr = np.trace(_inv(w * i1 + (1 - w) * i2)[:, :3, :3], axis1=1, axis2=2)
        better = tr < best
        best = np.where(better, tr, best)
        w_best = np.where(better, w, w_best)
    info = w_best[:, None, None] * i1 + (1 - w_best)[:, None, None] * i2
    p = _inv(info)
    x = np.einsum("nij,nj->ni", p, w_best[:, None] * np.einsum("nij,nj->ni", i1, x1)
                  + (1 - w_best)[:, None] * np.einsum("nij,nj->ni", i2, x2))
    return x, p, w_best


def nees(err: F64, p: F64) -> F64:
    """normalised estimation error squared, one value per row (NaN where undefined)"""
    out = np.full(len(err), np.nan)
    ok = np.all(np.isfinite(err), axis=1) & np.all(np.isfinite(p), axis=(1, 2))
    if ok.any():
        out[ok] = np.einsum("ni,ni->n", err[ok], np.linalg.solve(p[ok], err[ok][..., None])[..., 0])
    return out
