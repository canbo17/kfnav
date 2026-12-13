# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Fusion of the onboard and tracker estimates."""

import numpy as np

from kfnav import service
from kfnav.core import fusion


def test_t2t_and_ci_formulas() -> None:
    p1 = np.diag([1.0, 4.0, 1.0, 1.0, 1.0, 1.0])[None]
    p2 = np.diag([4.0, 1.0, 1.0, 1.0, 1.0, 1.0])[None]
    x1 = np.zeros((1, 6))
    x2 = np.ones((1, 6))
    x, p = fusion.track_to_track(x1, p1, x2, p2)
    assert np.allclose(np.diag(p[0])[:2], [0.8, 0.8])
    assert np.allclose(x[0, :2], [0.2, 0.8])
    _xc, pc, _w = fusion.covariance_intersection(x1, p1, x2, p2)
    assert np.trace(pc[0, :3, :3]) >= np.trace(p[0, :3, :3])  # CI is never tighter than t2t
    # missing track: falls back to estimate 1
    x, p = fusion.track_to_track(x1, p1, np.full((1, 6), np.nan), np.full((1, 6, 6), np.nan))
    assert np.allclose(x, x1)


def test_fusion_scenarios() -> None:
    r = service.run({"vehicle": "uav", "gps": {"outages": [[150, 300]]}})
    f = r["fusion"]
    # long GPS outage: the onboard filter drifts, every fused estimate holds on the radars
    assert f["onboard"]["stats"]["rms_h"] > 20
    for k in ("central", "t2t", "ci"):
        assert f[k]["stats"]["rms_h"] < 6, k
    # GPS denied for the centralized filter: INS + radar alone still beats the tracker
    r2 = service.run({"vehicle": "uav", "fusion": {"gps": False, "radar": True}})
    assert r2["fusion"]["central"]["stats"]["rms_h"] < r2["fusion"]["tracker"]["stats"]["rms_h"]


def test_tuning_knobs() -> None:
    base = service.run({"vehicle": "uav", "fusion": {"central": False}})
    no_w = service.run({"vehicle": "uav", "fusion": {"central": False},
                        "nav": {"est_wander": False}})
    # without the wander states the filter becomes badly overconfident
    assert no_w["fusion"]["onboard"]["stats"]["mean_nees"] > 10 * base["fusion"]["onboard"][
        "stats"]["mean_nees"]
