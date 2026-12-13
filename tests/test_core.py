# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
import math

import numpy as np
import pytest

from kfnav import service
from kfnav.core import attitude, flight, frames, vehicles


def test_geodetic_enu_round_trip():
    f = frames.LocalFrame(35.05, -117.8, 700.0)
    lat = np.array([35.05, 35.2, 34.9])
    lon = np.array([-117.8, -117.5, -118.1])
    h = np.array([700.0, 5000.0, 10.0])
    enu = f.to_enu(lat, lon, h)
    assert np.allclose(enu[0], 0.0, atol=1e-6)
    la, lo, hh = f.to_geodetic(enu)
    assert np.allclose(la, lat, atol=1e-9) and np.allclose(lo, lon, atol=1e-9)
    assert np.allclose(hh, h, atol=1e-3)


def test_enu_axes():
    f = frames.LocalFrame(35.0, -117.0)
    n = f.to_enu(35.01, -117.0)
    e = f.to_enu(35.0, -116.99)
    assert n[1] > 1100 and abs(n[0]) < 1e-3  # 0.01 deg latitude ~ 1109 m north
    assert e[0] > 900 and abs(e[1]) < 1.0


def test_euler_dcm_round_trip():
    rng = np.random.default_rng(1)
    for _ in range(50):
        r, p, y = rng.uniform(-3, 3), rng.uniform(-1.5, 1.5), rng.uniform(-3, 3)
        c = frames.euler_to_dcm(r, p, y)
        assert np.allclose(c @ c.T, np.eye(3), atol=1e-12)
        r2, p2, y2 = frames.dcm_to_euler(c)
        assert np.allclose([r2, p2], [r, p]) and abs(frames.wrap_pi(y2 - y)) < 1e-9


@pytest.mark.parametrize("vid", ["quad", "uav", "jet"])
def test_flight_lands_at_destination(vid):
    res = service.run({"vehicle": vid})
    t = res["truth"]
    dest = res["route"]["enu"][-1]
    assert t["z"][-1] <= 0.5 and min(t["z"]) >= -1e-6
    tol = 2.0 if vid == "quad" else 0.05 * res["meta"]["route_len_m"]
    assert math.hypot(t["x"][-1] - dest[0], t["y"][-1] - dest[1]) < tol
    assert not any("time limit" in n for n in res["meta"]["notes"])


def test_derived_roll_matches_bank_state():
    """The attitude-from-vectors rule reproduces the coordinated-turn bank of the truth model."""
    v = vehicles.get("uav")
    route = flight.Route(np.array([[0, 0], [5000, 5000], [10000, -2000]]))
    tr = flight.fly(route, v)
    roll, _, yaw = attitude.fixed_wing(tr.vel, tr.acc)
    air = tr.pos[:, 2] > 50.0
    assert np.max(np.abs(roll[air] - tr.roll[air])) < math.radians(0.5)
    # coordinated turn: tan(phi) = V chi_dot / g in level flight
    level = air & (np.abs(tr.vel[:, 2]) < 0.01)
    chi_dot = np.gradient(np.unwrap(yaw), tr.t)
    V = np.hypot(tr.vel[:, 0], tr.vel[:, 1])
    pred = np.arctan(V * chi_dot / frames.G0)
    assert np.max(np.abs(pred[level][5:-5] - tr.roll[level][5:-5])) < math.radians(0.5)


def test_quad_tilt_within_limit():
    res = service.run({"vehicle": "quad"})
    tilt = np.degrees(np.arccos(np.cos(np.radians(res["truth"]["roll"]))
                                * np.cos(np.radians(res["truth"]["pitch"]))))
    assert tilt.max() <= vehicles.get("quad").max_bank_deg + 0.5


def test_bad_route():
    with pytest.raises(ValueError):
        service.run({"route": [[35.0, -117.0]]})
