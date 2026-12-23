# Third-party methods and software

© 2026 Ali Can Bakir. All rights reserved. The Software itself is proprietary (see `LICENSE`).
It relies on the following third-party works, each under its own terms.

## Methods (implemented natively; no third-party code copied)

- Kalman filter: Kalman, R. E. (1960), A new approach to linear filtering and prediction problems,
  J. Basic Eng. 82(1), 35-45, doi:10.1115/1.3662552.
- WGS-84 geodetic / ECEF / ENU conversions: NIMA TR8350.2, Department of Defense World Geodetic
  System 1984.
- (Added as implemented: IMU error models, EKF, consistency tests; see the Guide's "References and credits".)

## Software (runtime and build; used as libraries, not modified)

| Component | Licence |
|---|---|
| Python | PSF License |
| NumPy | BSD-3-Clause |
| SciPy (tests) | BSD-3-Clause |
| FastAPI, Starlette | MIT, BSD-3-Clause |
| Uvicorn | BSD-3-Clause |
| pydantic | MIT |
| React, React DOM | MIT |
| Vite | MIT |
| TypeScript | Apache-2.0 |
| plotly.js | MIT |
| three.js | MIT |
| MapLibre GL JS | BSD-3-Clause |
| lucide-react | ISC |

## Data and services

- Map tiles: OpenTopoMap (CC-BY-SA), map data © OpenStreetMap contributors (ODbL). Attribution
  shown on the map.
