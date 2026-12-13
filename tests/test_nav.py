# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Onboard INS/GPS error-state EKF."""

import numpy as np

from kfnav import service


def _a(x: list) -> np.ndarray:
    return np.array([np.nan if v is None else v for v in x], dtype=float)


def test_nav_beats_imu_only_and_is_consistent() -> None:
    r = service.run({"vehicle": "uav"})
    n = r["nav"]
    assert n["stats"]["rms_h"] < 3.0 < r["ins"]["err_h"][-1]
    # NIS mean of a chi-square with 6 dof is 6
    assert 4.5 < n["stats"]["mean_nis"] < 7.5
    eh, sh = _a(n["err_h"]), _a(n["sig_h"])
    # the horizontal error stays mostly inside its own 3-sigma (2 axes: 3 sigma radial ~ 99 %)
    assert np.mean(eh < 3 * sh) > 0.9
    assert np.sqrt(np.mean(_a(n["err_roll"]) ** 2)) < 0.2


def test_nav_outage_grows_then_recovers() -> None:
    r = service.run({"vehicle": "uav", "gps": {"outages": [[200, 60]]}})
    eh, sh = _a(r["nav"]["err_h"]), _a(r["nav"]["sig_h"])
    rate = r["meta"]["display_rate_hz"]
    i_in, i_after = int(258 * rate), int(290 * rate)
    assert sh[i_in] > 4 * sh[int(195 * rate)]  # the filter knows it is coasting
    assert eh[i_after] < 5.0 and sh[i_after] < 3.0


def test_nav_perfect_sensors() -> None:
    r = service.run({"vehicle": "quad", "imu": {"noise": False}, "gps": {"noise": False}})
    assert r["nav"]["stats"]["rms_h"] < 0.5
