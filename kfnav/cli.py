# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""Command line: ``kfnav serve`` (local web app) and ``kfnav run`` (one simulation -> JSON)."""

from __future__ import annotations

import argparse
import json
import sys

from kfnav import __version__
from kfnav._branding import APP_NAME, APP_SLUG

DEFAULT_PORT = 8785  # InSAR Studio 8765, psfest 8775: all can run side by side


def _serve(a: argparse.Namespace) -> None:
    import uvicorn

    from kfnav.api.app import create_app

    host = "0.0.0.0" if a.lan else a.host
    if a.lan:
        print(f"{APP_NAME}: listening on ALL interfaces (LAN access enabled) port {a.port}")
    uvicorn.run(create_app(), host=host, port=a.port, log_level="info")


def _run(a: argparse.Namespace) -> None:
    from pathlib import Path

    from kfnav import service

    cfg = json.loads(Path(a.config).read_text()) if a.config else {"vehicle": a.vehicle}
    res = service.run(cfg)
    m = res["meta"]
    print(f"{m['vehicle']}: {m['route_len_m'] / 1000:.1f} km, {m['duration_s']:.0f} s, "
          f"cruise {m['cruise_alt_m']:.0f} m, {m['timing_ms']}")
    for n in m["notes"]:
        print("note:", n)
    if a.output:
        Path(a.output).write_text(json.dumps(res))


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog=APP_SLUG, description=f"{APP_NAME} command line")
    p.add_argument("--version", action="version", version=f"{APP_NAME} {__version__}")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve", help="run the local web app")
    s.add_argument("--host", default="127.0.0.1")
    s.add_argument("--port", type=int, default=DEFAULT_PORT)
    s.add_argument("--lan", action="store_true", help="listen on all interfaces (home network)")
    s.set_defaults(func=_serve)
    r = sub.add_parser("run", help="simulate one mission and print a summary")
    r.add_argument("--config", help="JSON config file (as sent by the web app)")
    r.add_argument("--vehicle", default="uav", choices=["quad", "uav", "jet"])
    r.add_argument("-o", "--output", help="write the full result as JSON")
    r.set_defaults(func=_run)
    return p


def main(argv: list[str] | None = None) -> None:
    a = build_parser().parse_args(argv)
    a.func(a)


if __name__ == "__main__":
    main(sys.argv[1:])
