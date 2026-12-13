# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Truth flight: simple guidance + 3DOF point-mass motion (skills.md 3.2).

Fixed-wing state: position (E, N, U), airspeed V, course chi (from North, clockwise), flight-path
angle gamma, bank phi. Coordinated turn: chi_dot = g tan(phi) / V.
Quadcopter state: position and velocity (ENU); acceleration follows a velocity command, limited by
the tilt limit (horizontal) and the climb/descent rates (vertical).

Guidance (the "G" in GNC, kept simple):
- lateral: straight-line path following with a vector field (Beard & McLain 2012, ch. 10) on the
  current leg; switch to the next leg early enough to fly a turn of the minimum radius;
- vertical: climb to cruise, start descending when the remaining distance equals the glide
  distance, follow the glide slope, flare, touch down, roll out (fixed-wing); vertical take-off and
  landing (quad).

The loop is plain Python on floats at the truth rate (fast enough: ~1 us per op); derivatives used
for each Euler step are stored, so the recorded acceleration is exactly consistent with the
recorded velocity / position (a noise-free IMU integrates back to the truth).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from kfnav.core.frames import F64, G0
from kfnav.core.vehicles import Vehicle

PHASES = ("ground", "takeoff", "climb", "cruise", "descent", "landing", "rollout", "hover")


@dataclass
class Route:
    """ENU waypoints (metres, horizontal only): first = departure, last = destination."""

    xy: F64  # (n, 2)

    def __post_init__(self) -> None:
        self.xy = np.asarray(self.xy, dtype=float).reshape(-1, 2)
        if len(self.xy) < 2:
            raise ValueError("a route needs a departure and a destination")
        seg = np.diff(self.xy, axis=0)
        self.leg_len = np.hypot(seg[:, 0], seg[:, 1])
        if np.any(self.leg_len < 1.0):
            raise ValueError("two consecutive waypoints are at the same place")
        self.leg_course = np.arctan2(seg[:, 0], seg[:, 1])  # from North, clockwise
        self.length = float(self.leg_len.sum())


@dataclass
class Truth:
    t: F64
    pos: F64  # (N, 3) ENU m
    vel: F64  # (N, 3) ENU m/s
    acc: F64  # (N, 3) ENU m/s^2 (kinematic acceleration, gravity not included)
    roll: F64  # rad (fixed-wing: bank state; quad: from thrust tilt), filled by attitude module
    pitch: F64
    yaw: F64
    phase: list[int]  # index into PHASES
    cruise_alt: float
    notes: list[str] = field(default_factory=list)


def _wrap(a: float) -> float:
    return (a + math.pi) % (2.0 * math.pi) - math.pi


def _clamp(x: float, lo: float, hi: float) -> float:
    return lo if x < lo else hi if x > hi else x


class _Lateral:
    """Leg sequencing + vector-field course command for straight legs."""

    def __init__(self, route: Route, turn_radius: float, k_path: float) -> None:
        self.r = route
        self.leg = 0
        self.turn_radius = turn_radius
        self.k = k_path  # 1/m: how sharply the vector field turns toward the line
        self.chi_inf = math.radians(60.0)

    def update(self, x: float, y: float) -> tuple[float, float, float]:
        """Return (course command, cross-track error, remaining path distance)."""
        r = self.r
        while True:
            a = r.xy[self.leg]
            c = float(r.leg_course[self.leg])
            ux, uy = math.sin(c), math.cos(c)
            along = (x - a[0]) * ux + (y - a[1]) * uy
            to_go = float(r.leg_len[self.leg]) - along
            if self.leg < len(r.leg_len) - 1:
                c2 = float(r.leg_course[self.leg + 1])
                dchi = abs(_wrap(c2 - c))
                lead = self.turn_radius * math.tan(min(dchi, math.radians(150.0)) / 2.0)
                if to_go <= lead:
                    self.leg += 1
                    continue
            break
        e = -(x - a[0]) * uy + (y - a[1]) * ux  # cross-track, + = left of track
        chi_c = c + self.chi_inf * (2.0 / math.pi) * math.atan(self.k * e)
        remaining = max(to_go, 0.0) + float(r.leg_len[self.leg + 1:].sum())
        return chi_c, e, remaining


def _cap_altitude(v: Vehicle, route_len: float, notes: list[str]) -> float:
    """Lower the cruise altitude when the route is too short to climb and descend."""
    h = v.cruise_alt
    if v.kind == "quad":
        return h
    climb_gamma = math.asin(min(v.climb_rate / v.cruise_speed, 0.5))
    desc_gamma = math.radians(v.descent_angle_deg)
    takeoff_run = (v.rotate_frac * v.cruise_speed) ** 2 / (2.0 * v.accel)
    usable = 0.85 * route_len - takeoff_run
    need = h / math.tan(climb_gamma) + h / math.tan(desc_gamma)
    if usable <= 0:
        raise ValueError("route too short for this vehicle to take off and land")
    if need > usable:
        h = usable / (1.0 / math.tan(climb_gamma) + 1.0 / math.tan(desc_gamma))
        notes.append(f"route short for a climb to {v.cruise_alt:.0f} m: cruise altitude "
                     f"capped at {h:.0f} m")
    return h


def fly(route: Route, v: Vehicle, dt: float = 0.01, t_max: float = 4 * 3600.0) -> Truth:
    """Integrate the truth flight from the departure to the destination."""
    notes: list[str] = []
    if route.length > v.max_route_km * 1000.0:
        notes.append(f"route {route.length / 1000:.0f} km is longer than the {v.label} preset's "
                     f"{v.max_route_km:.0f} km: flat-earth model and run time suffer")
    h_cruise = _cap_altitude(v, route.length, notes)
    if v.kind == "quad":
        return _fly_quad(route, v, h_cruise, dt, t_max, notes)
    return _fly_fixed_wing(route, v, h_cruise, dt, t_max, notes)


def _fly_fixed_wing(route: Route, v: Vehicle, h_cruise: float, dt: float, t_max: float,
                    notes: list[str]) -> Truth:
    phi_max = math.radians(v.max_bank_deg)
    p_max = math.radians(v.roll_rate_deg)
    q_max = math.radians(v.pitch_rate_deg)
    g_desc = math.radians(v.descent_angle_deg)
    v_rot = v.rotate_frac * v.cruise_speed
    v_app = v.approach_frac * v.cruise_speed
    radius = v.cruise_speed ** 2 / (G0 * math.tan(phi_max))
    lat = _Lateral(route, radius, k_path=2.0 / radius)
    flare_h = max(3.0, 0.15 * v_app ** 2 / G0)

    x, y, h = float(route.xy[0, 0]), float(route.xy[0, 1]), 0.0
    V, chi, gam, phi = 0.0, float(route.leg_course[0]), 0.0, 0.0
    phase = PHASES.index("ground")
    n_max = int(t_max / dt) + 1
    out = np.zeros((n_max, 12))
    ph: list[int] = []
    k = 0
    for k in range(n_max):
        chi_c, _, remaining = lat.update(x, y)
        name = PHASES[phase]
        # ---- phase logic and commands ----
        if name == "ground":
            phase = PHASES.index("takeoff")
            name = "takeoff"
        if name == "takeoff":
            v_c, gam_c, phi_c = v.cruise_speed, 0.0, 0.0
            chi_c = chi  # runway heading
            if V >= v_rot:
                phase = PHASES.index("climb")
                name = "climb"
        if name in ("climb", "cruise"):
            v_c = v.cruise_speed
            if h >= h_cruise - 1.0 and name == "climb":
                phase = PHASES.index("cruise")
            if remaining <= h / math.tan(g_desc):
                phase = PHASES.index("descent")
                name = "descent"
        if name in ("climb", "cruise"):
            g_up = math.asin(min(v.climb_rate / max(V, 1.0), 0.5))
            gam_c = _clamp(0.5 * (h_cruise - h) / max(V, 1.0), -g_desc, g_up)
        if name == "descent":
            v_c = v_app if remaining < 3.0 * v_app ** 2 / v.accel + 2000.0 else v.cruise_speed
            h_ref = remaining * math.tan(g_desc)
            gam_c = _clamp(-g_desc + 0.5 * (h_ref - h) / max(V, 1.0), -1.5 * g_desc, 0.5 * g_desc)
            if h <= flare_h:
                phase = PHASES.index("landing")
                name = "landing"
        if name == "landing":
            v_c = v_app
            gam_c = _clamp(-h / max(V, 1.0) * 0.5, -g_desc, 0.0) - math.radians(0.3)
            if h <= 0.0:
                h, gam = 0.0, 0.0
                phase = PHASES.index("rollout")
                name = "rollout"
        if name == "rollout":
            v_c, gam_c, phi_c = 0.0, 0.0, 0.0
            chi_c = chi
        if name in ("climb", "cruise", "descent", "landing"):
            # course loop -> coordinated-turn bank command (bank limited near the ground)
            chi_dot_c = 0.6 * _wrap(chi_c - chi)
            phi_lim = phi_max if h > 30.0 else phi_max * max(h, 0.0) / 30.0
            phi_c = _clamp(math.atan(V * chi_dot_c / G0), -phi_lim, phi_lim)
        # ---- dynamics (rates limited) ----
        dec = 2.0 * v.accel if name == "rollout" else v.accel
        v_dot = _clamp(1.0 * (v_c - V), -dec, v.accel)
        phi_dot = _clamp(3.0 * (phi_c - phi), -p_max, p_max)
        gam_dot = _clamp(2.0 * (gam_c - gam), -q_max, q_max)
        if name in ("takeoff", "rollout"):
            gam_dot, gam, phi_dot, phi = 0.0, 0.0, 0.0, 0.0
        chi_dot = G0 * math.tan(phi) / V if V > 1.0 else 0.0
        cg, sg, cc, sc = math.cos(gam), math.sin(gam), math.cos(chi), math.sin(chi)
        vel = (V * cg * sc, V * cg * cc, V * sg)
        # a = d/dt [V u(chi, gamma)]
        acc = (v_dot * cg * sc + V * (-gam_dot * sg * sc + chi_dot * cg * cc),
               v_dot * cg * cc + V * (-gam_dot * sg * cc - chi_dot * cg * sc),
               v_dot * sg + V * gam_dot * cg)
        out[k] = (k * dt, x, y, h, *vel, *acc, phi, 0.0)
        ph.append(phase)
        if name == "rollout" and V < 0.5:
            break
        # ---- Euler step (position from vel and half the acc: exact for constant acc) ----
        x += vel[0] * dt + 0.5 * acc[0] * dt * dt
        y += vel[1] * dt + 0.5 * acc[1] * dt * dt
        h += vel[2] * dt + 0.5 * acc[2] * dt * dt
        if name in ("takeoff", "rollout"):
            h = 0.0
        V = max(V + v_dot * dt, 0.0)
        chi = _wrap(chi + chi_dot * dt)
        gam += gam_dot * dt
        phi += phi_dot * dt
    else:
        notes.append("flight stopped at the time limit before landing")
    out = out[: k + 1]
    return Truth(t=out[:, 0], pos=out[:, 1:4], vel=out[:, 4:7], acc=out[:, 7:10],
                 roll=out[:, 10], pitch=np.zeros(len(out)), yaw=np.zeros(len(out)),
                 phase=ph, cruise_alt=h_cruise, notes=notes)


def _fly_quad(route: Route, v: Vehicle, h_cruise: float, dt: float, t_max: float,
              notes: list[str]) -> Truth:
    a_h_max = G0 * math.tan(math.radians(v.max_bank_deg))
    lat = _Lateral(route, turn_radius=v.cruise_speed ** 2 / a_h_max, k_path=0.05)
    p = [float(route.xy[0, 0]), float(route.xy[0, 1]), 0.0]
    vel = [0.0, 0.0, 0.0]
    dest = route.xy[-1]
    phase = PHASES.index("takeoff")
    n_max = int(t_max / dt) + 1
    out = np.zeros((n_max, 12))
    ph: list[int] = []
    k = 0
    for k in range(n_max):
        name = PHASES[phase]
        chi_c, _, remaining = lat.update(p[0], p[1])
        d_dest = math.hypot(dest[0] - p[0], dest[1] - p[1])
        vh_c = [0.0, 0.0]
        if name == "takeoff":
            vz_c = v.climb_rate if p[2] < h_cruise - 0.5 else 0.0
            vz_c = min(vz_c, 1.0 * (h_cruise - p[2]))
            if p[2] >= h_cruise - 1.0:
                phase = PHASES.index("cruise")
        else:
            vz_c = _clamp(0.8 * (h_cruise - p[2]), -v.descent_rate, v.climb_rate)
        if name == "cruise":
            last_leg = lat.leg == len(route.leg_len) - 1
            if last_leg and d_dest < 3.0 * v.cruise_speed:
                # final approach: fly straight at the destination, braking to stop over it
                spd = min(v.cruise_speed, 0.8 * d_dest, math.sqrt(a_h_max * d_dest))
                chi_c = math.atan2(dest[0] - p[0], dest[1] - p[1])
            else:
                spd = min(v.cruise_speed, math.sqrt(a_h_max * max(remaining, 0.0)))
            vh_c = [spd * math.sin(chi_c), spd * math.cos(chi_c)]
            if d_dest < 0.5 and math.hypot(vel[0], vel[1]) < 0.3:
                phase = PHASES.index("landing")
        if name == "landing":
            vh_c = [0.8 * (dest[0] - p[0]), 0.8 * (dest[1] - p[1])]
            vz_c = -min(v.descent_rate, 0.3 + 0.5 * p[2])
        az = _clamp(1.5 * (vz_c - vel[2]), -0.3 * G0, 0.3 * G0)
        # tilt limit: horizontal acceleration <= (g + az) tan(tilt_max)
        ah_lim = (G0 + az) * math.tan(math.radians(v.max_bank_deg))
        a = [1.2 * (vh_c[0] - vel[0]), 1.2 * (vh_c[1] - vel[1]), az]
        ah = math.hypot(a[0], a[1])
        if ah > ah_lim:
            a[0], a[1] = a[0] * ah_lim / ah, a[1] * ah_lim / ah
        out[k] = (k * dt, *p, *vel, *a, 0.0, 0.0)
        ph.append(phase)
        if name == "landing" and p[2] <= 0.0:
            break
        for i in range(3):
            p[i] += vel[i] * dt + 0.5 * a[i] * dt * dt
            vel[i] += a[i] * dt
    else:
        notes.append("flight stopped at the time limit before landing")
    out = out[: k + 1]
    out[-1, 3] = max(out[-1, 3], 0.0)
    return Truth(t=out[:, 0], pos=out[:, 1:4], vel=out[:, 4:7], acc=out[:, 7:10],
                 roll=np.zeros(len(out)), pitch=np.zeros(len(out)), yaw=np.zeros(len(out)),
                 phase=ph, cruise_alt=h_cruise, notes=notes)
