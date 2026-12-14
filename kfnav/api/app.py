# Copyright (c) 2026 Ali Can Bakir. All rights reserved. Proprietary; see LICENSE.
"""FastAPI development server: a thin wrapper around ``kfnav.service`` (skills.md 6).

Production runs the same service functions in the browser (Pyodide), so keep logic out of here.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from kfnav import __version__, service
from kfnav._branding import APP_FULL_NAME, APP_NAME

STATIC = Path(__file__).resolve().parents[1] / "ui" / "static"


def create_app() -> FastAPI:
    app = FastAPI(title=APP_FULL_NAME, version=__version__)
    # a run result is 3-11 MB of JSON; gzip keeps it ~4x smaller (and under Vercel's 4.5 MB limit)
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {"app": APP_NAME, "version": __version__}

    @app.get("/api/presets")
    def presets() -> dict[str, Any]:
        return service.presets()

    @app.post("/api/run")
    def run(cfg: dict[str, Any]) -> dict[str, Any]:
        try:
            return service.run(cfg)
        except ValueError as e:
            raise HTTPException(422, str(e)) from None

    if STATIC.is_dir():
        app.mount("/", StaticFiles(directory=STATIC, html=True), name="ui")
    return app
