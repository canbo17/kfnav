# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Vehicle presets (skills.md 3.4). All values SI; every field can be overridden from the UI."""

from __future__ import annotations

from dataclasses import asdict, dataclass, replace
from typing import Any, Literal

Kind = Literal["fixed_wing", "quad"]


@dataclass(frozen=True)
class Vehicle:
    id: str
    label: str
    kind: Kind
    cruise_speed: float  # m/s (airspeed = ground speed, no wind in v1)
    cruise_alt: float  # m above departure ground
    max_bank_deg: float  # fixed-wing bank / quad tilt limit
    roll_rate_deg: float  # max roll rate (fixed-wing) or yaw rate (quad), deg/s
    pitch_rate_deg: float  # max flight-path-angle rate, deg/s (fixed-wing)
    climb_rate: float  # m/s
    descent_angle_deg: float  # glide slope (fixed-wing) / unused (quad)
    descent_rate: float  # m/s (quad vertical descent)
    accel: float  # m/s^2 speed change limit
    rotate_frac: float  # takeoff rotation speed as a fraction of cruise (fixed-wing)
    approach_frac: float  # approach speed as a fraction of cruise
    max_route_km: float  # beyond this the flat-earth model is questionable / flight too long
    length_m: float  # display size of the 3D model


PRESETS: dict[str, Vehicle] = {
    v.id: v
    for v in (
        Vehicle("quad", "Quadcopter", "quad", 12.0, 120.0, 25.0, 60.0, 0.0, 3.0, 0.0, 2.0,
                3.0, 0.0, 0.0, 8.0, 0.5),
        Vehicle("uav", "Fixed-wing UAV", "fixed_wing", 25.0, 400.0, 30.0, 30.0, 4.0, 4.0, 5.0,
                0.0, 1.5, 0.75, 0.8, 60.0, 3.0),
        Vehicle("jet", "Business jet", "fixed_wing", 200.0, 9000.0, 25.0, 6.0, 1.5, 15.0, 3.0,
                0.0, 2.0, 0.40, 0.40, 350.0, 20.0),
    )
}
DEFAULT_VEHICLE = "uav"


def get(vid: str, overrides: dict[str, Any] | None = None) -> Vehicle:
    if vid not in PRESETS:
        raise ValueError(f"unknown vehicle {vid!r}; choose one of {sorted(PRESETS)}")
    v = PRESETS[vid]
    if overrides:
        allowed = set(asdict(v)) - {"id", "label", "kind"}
        bad = set(overrides) - allowed
        if bad:
            raise ValueError(f"unknown vehicle fields {sorted(bad)}")
        v = replace(v, **{k: float(x) for k, x in overrides.items()})  # type: ignore[arg-type]
    return v


def as_dicts() -> list[dict[str, Any]]:
    return [asdict(v) for v in PRESETS.values()]


__all__ = ["DEFAULT_VEHICLE", "PRESETS", "Vehicle", "as_dicts", "asdict", "get"]
