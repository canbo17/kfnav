# Python environment of this project

One source of truth: `../environment.yml`. Exact build list: `kfnav.lock.txt` (created at first setup).
The web front end is pinned by `frontend/package-lock.json`. Node.js comes from the system
(same as InSAR Studio).

## First setup (once)

```
cd ~/05_projects/03_KF
conda env create -f environment.yml
conda activate kfnav
python -c "import numpy, scipy, fastapi; print('ok')"
conda list -n kfnav --explicit > envs/kfnav.lock.txt
```
Then replace every `>=` line in `environment.yml` with the installed version (`conda list -n kfnav
<name>`), so the file is fully pinned. Once `pyproject.toml` exists: `pip install -e . --no-deps`.

## Adding a library

1. Add it to `../environment.yml` with its version and a short comment on why.
2. `conda install -n kfnav -c conda-forge name=1.2.3`
3. `conda run -n kfnav python -m pytest -q`
4. `conda list -n kfnav --explicit > envs/kfnav.lock.txt`
5. Commit `environment.yml` and the lock file together.
Anything used by `kfnav/core` must also exist in Pyodide (check first).

## Re-creating the env exactly

```
conda create -n kfnav --file envs/kfnav.lock.txt   # same platform (macOS arm64)
```
Other platforms: `conda env create -f environment.yml`.

## Never

- install into `base`;
- `pip install` a library into the env (pip only for `pip install -e .`);
- upgrade a library without changing its pin in `environment.yml`.
