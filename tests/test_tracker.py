# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Radar network measurements and the tracker EKF."""

import numpy as np

from kfnav import service
from kfnav.core import radar, tracker


def _line(n_s: float = 600.0) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    t = np.arange(0.0, n_s, 0.01)
    pos = np.c_[25.0 * t, np.full_like(t, 1000.0), np.full_like(t, 400.0)]
    vel = np.tile([25.0, 0.0, 0.0], (len(t), 1))
    return t, pos, vel


SITES = [radar.Site((0.0, -3000.0, 10.0)), radar.Site((15000.0, 3000.0, 10.0))]


def test_jacobian_matches_finite_difference() -> None:
    rng = np.random.default_rng(0)
    s = np.array([100.0, -200.0, 10.0])
    for _ in range(5):
        x = np.r_[rng.normal(0, 5000, 3) + np.array([0, 0, 3000]), rng.normal(0, 50, 3)]
        jn = np.zeros((4, 6))
        for i in range(6):
            e = np.zeros(6)
            e[i] = 1e-4
            jn[:, i] = (radar.h(x[:3] + e[:3], x[3:] + e[3:], s)
                        - radar.h(x[:3] - e[:3], x[3:] - e[3:], s)) / 2e-4
        assert np.abs(radar.h_jacobian(x, s) - jn).max() < 1e-6


def test_noise_free_measurements_are_exact() -> None:
    t, pos, vel = _line()
    m = radar.measure(t, pos, vel, SITES, radar.RadarSpec(pd=1.0), False, 1)
    assert np.allclose(m.z, m.z_true)
    k = np.searchsorted(t, m.t)
    assert np.allclose(m.pos, pos[k], atol=1e-6)


def test_tracker_accurate_and_consistent() -> None:
    t, pos, vel = _line()
    spec = radar.RadarSpec()
    m = radar.measure(t, pos, vel, SITES, spec, True, 1)
    tr = tracker.run(t[::10], m, SITES, spec, tracker.TrackerSpec())
    e = tr.x[100:, :3] - pos[::10][100:]
    assert np.sqrt(np.mean(np.sum(e**2, 1))) < 20.0
    # NIS: mean of a chi-square with 4 dof is 4; a consistent filter lands near it
    assert 2.0 < np.nanmean(tr.nis) < 6.0
    nees = np.mean([ei @ np.linalg.solve(p, ei) for ei, p in zip(e, tr.p_pos[100:], strict=True)])
    assert 1.5 < nees < 5.0


def test_track_dropped_in_coverage_gap() -> None:
    t, pos, vel = _line()
    # one radar, 6 km range: the target leaves coverage after ~4 min
    site = [radar.Site((0.0, 0.0, 10.0))]
    spec = radar.RadarSpec(max_range_km=6.0)
    m = radar.measure(t, pos, vel, site, spec, True, 1)
    tr = tracker.run(t[::10], m, site, spec, tracker.TrackerSpec())
    assert tr.status[-1] == 0 and np.isnan(tr.x[-1, 0])
    assert (tr.status == 2).any()


def test_service_tracker_output() -> None:
    r = service.run({"vehicle": "uav"})
    trk = r["tracker"]
    assert len(trk["sites"]) == 2 and trk["stats"]["rms_h"] < 30
    r2 = service.run({"vehicle": "uav", "tracker": {
        "radars": [[35.06, -117.75]], "radar": {"sigma_r": 1.0}, "noise": False}})
    assert len(r2["tracker"]["sites"]) == 1 and r2["meta"]["radar_spec"]["sigma_r"] == 1.0


def test_imm_quieter_than_single_model_and_consistent() -> None:
    def vz_rms(trk: dict, r: dict) -> float:
        a = np.array([np.nan if v is None else v for v in trk["track"]["vz"]], float)
        return float(np.sqrt(np.nanmean((a - np.array(r["truth"]["vz"])) ** 2)))

    imm = service.run({"vehicle": "uav"})
    cv = service.run({"vehicle": "uav", "tracker": {"tracker": {"model": "cv", "sigma_a": 3.0}}})
    assert vz_rms(imm["tracker"], imm) < 0.6 * vz_rms(cv["tracker"], cv)
    assert 2.5 < imm["tracker"]["stats"]["mean_nis"] < 5.5
    mu = [m for m in imm["tracker"]["track"]["mu_maneuver"] if m is not None]
    assert max(mu) > 0.5 and min(mu) < 0.2  # it does switch between the models
