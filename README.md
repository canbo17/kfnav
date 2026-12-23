# kfNavTool by CALE

**Kalman filters for navigation and tracking, checked against truth.**

Live demo: **https://kalman.calefamily.org**

Fly a simulated drone, UAV or jet along a route picked on a map, measure it with noisy sensors, and watch Kalman filters estimate where it really is. Every estimate is compared with the true flight and with its own claimed uncertainty, so you can see how accurate a filter is and whether its confidence is justified.

## What it does

| Tab | Purpose |
|---|---|
| **Mission** | Choose a vehicle and click departure, stops and arrival on a 2D or 3D map |
| **Flight** | IMU and GPS with configurable error models, and the onboard IMU + GPS filter |
| **Tracker** | Place up to 6 ground radars and track the aircraft from their measurements |
| **Kalman Filter** | Compare the onboard, ground and central filters, plus two track-fusion methods |
| **Prediction** | Predict ahead of the current time and compare with what actually happened |
| **Guide** | Plain-language explanation of each model and filter, with references |

## Methods

- **Truth flight:** 3DOF point-mass motion in a local East-North-Up frame, with roll, pitch and yaw derived from the motion.
- **IMU:** 100 Hz strapdown accelerometers and gyros with turn-on bias, bias random walk and white noise, in grades from ideal to consumer MEMS.
- **GPS:** position and velocity fixes with white noise, slowly varying (Gauss-Markov) error and outages.
- **Radar:** range, azimuth, elevation and Doppler, with range limits, radar horizon and missed detections.
- **Onboard filter:** 18-state error-state extended Kalman filter (EKF), loosely coupling IMU and GPS.
- **Ground tracker:** interacting multiple model (IMM) EKF with quiet and maneuvering modes.
- **Fusion:** centralized filtering of all raw data, track-to-track fusion and covariance intersection.
- **Consistency checks:** NIS, NEES and 3-sigma error bounds.

## Tech stack

Python and NumPy for the simulation and filters, FastAPI for the API, and React, TypeScript, Vite, Plotly, three.js and MapLibre for the interface. Hosted on Vercel.

```
kfnav/core/      flight, sensor models, filters and fusion (NumPy only)
kfnav/service.py one entry point: configuration in, results out
kfnav/api/       FastAPI app
frontend/        React + TypeScript interface
api/index.py     Vercel function entry point
tests/           pytest suite
```

## Development setup

Requires conda and Node.js. Use of the code is subject to the [license](#license) below.

```bash
conda env create -f environment.yml
conda activate kfnav
pip install -e . --no-deps

cd frontend && npm ci && npm run build && cd ..
kfnav serve              # http://127.0.0.1:8785
```

Run one simulation from the command line, or the tests:

```bash
kfnav run --vehicle uav  # quad, uav or jet
python -m pytest -q
```

## Built with Claude Code

I built this tool working with [Claude Code](https://claude.com/product/claude-code), Anthropic's agentic coding tool.

## Limitations

This is a research and teaching tool. The vehicle, sensor and radar models are simplified, the numbers are illustrative, and the output is not for navigation or any operational use.

## License

© 2026 Ali Can Bakir. All rights reserved. The source is public to view, but it is **not open source**: no permission is granted to use, copy, modify or distribute it without prior written permission. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Contact and other projects: [alicanbakir.calefamily.org](https://alicanbakir.calefamily.org)
