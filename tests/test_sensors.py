# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
import numpy as np
import pytest

from kfnav import service
from kfnav.core import gps, imu


@pytest.mark.parametrize("vid", ["quad", "uav", "jet"])
def test_error_free_imu_integrates_back_to_truth(vid):
    r = service.run({"vehicle": vid, "imu": {"noise": False}, "gps": {"noise": False}})
    assert max(r["ins"]["err_h"]) < 0.5 and max(abs(e) for e in r["ins"]["err_v"]) < 0.5
    for k in ("roll", "pitch"):
        assert np.allclose(r["ins"][k], r["truth"][k], atol=1e-3)


def test_prefix_product_matches_sequential():
    rng = np.random.default_rng(0)
    phi = rng.normal(0, 0.05, (37, 3))
    dq = imu.quat_from_rotvec(phi)
    q0 = np.array([1.0, 0, 0, 0])
    out = imu.prefix_quat_product(q0, dq)
    q = q0[None, :]
    for k in range(37):
        q = imu.quat_mul(q, dq[k:k + 1])
        assert np.allclose(out[k + 1], q[0], atol=1e-12)


def test_imu_white_noise_level():
    n, rate = 200_000, 100.0
    t = np.arange(n + 1) / rate
    z = np.zeros((n, 3))
    g = imu.ImuGrade(100, 0, 0, 0.3, 0, 0)
    d = imu.measure(t, z, z, g, True, 3)
    # density * sqrt(rate) per sample
    assert np.std(d.f_meas) == pytest.approx(100 * imu.UG * np.sqrt(rate), rel=0.02)
    assert np.std(d.w_meas) == pytest.approx(0.3 * imu.D2R / 60 * np.sqrt(rate), rel=0.02)


def test_gps_rate_noise_and_outage():
    t = np.arange(0, 600, 0.01)
    pos = np.zeros((len(t), 3))
    spec = gps.GpsSpec(rate_hz=5, sigma_h=1.0, gm_sigma_h=0.0, gm_sigma_v=0.0,
                       outages=((100.0, 50.0),))
    d = gps.measure(t, pos, pos, spec, True, 1)
    assert len(d.t) == 3000
    assert np.std(d.pos[:, 0]) == pytest.approx(1.0, rel=0.08)
    assert not d.valid[(d.t >= 100) & (d.t < 150)].any() and d.valid[d.t < 100].all()


def test_noise_switch_keeps_other_sensor():
    a = service.run({"imu": {"noise": True}, "gps": {"noise": True}})
    b = service.run({"imu": {"noise": False}, "gps": {"noise": True}})
    assert a["gps"]["x"] == b["gps"]["x"]
