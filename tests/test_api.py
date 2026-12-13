# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
from fastapi.testclient import TestClient

from kfnav.api.app import create_app


def test_health_presets_run():
    c = TestClient(create_app())
    assert c.get("/api/health").json()["version"]
    p = c.get("/api/presets").json()
    assert {v["id"] for v in p["vehicles"]} == {"quad", "uav", "jet"}
    r = c.post("/api/run", json={"vehicle": "uav"})
    assert r.status_code == 200 and len(r.json()["truth"]["t"]) > 100
    assert c.post("/api/run", json={"route": [[1, 2]]}).status_code == 422
