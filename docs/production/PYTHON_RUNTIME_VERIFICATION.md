# EcoSphere AI — Python Scientific Runtime Verification (Phase 1)

## 1. Changes Implemented

### A. Unified Requirements (`requirements-scientific.txt`)
Created `/requirements-scientific.txt` consolidating all three scientific Python engines:
- **F20 Deployment Blueprints (`scripts/f20_engine/requirements.txt`)**: referenced via `-r scripts/f20_engine/requirements.txt` (`jinja2`, `geopandas`, `shapely`, `pyproj`, `pyogrio`, `reportlab`, `pydantic`, `pytest`).
- **F06 Digital Twin (`src/server/digitalTwin/python/`)**: `numpy>=1.26,<3.0`, `pandas>=2.2,<3.0`, `scipy>=1.13,<2.0`, `pyswmm>=2.0,<3.0`, `swmm-toolkit>=0.15,<1.0` (plus `shapely`, `pyproj` via F20 requirements).
- **F07 Impact / BACI (`src/server/impact/python/`)**: `numpy`, `pandas`, `scipy` (optional `statsmodels` checked defensively in `cli.py`).

### B. Production Dockerfile (`Dockerfile` & `.dockerignore`)
Rebuilt `/Dockerfile` from `node:22-alpine` to a multi-stage `node:22-bookworm-slim` build:
- **Stage 1 (`builder`)**: Installs npm dependencies and runs `npm run build`.
- **Stage 2 (`runner`)**:
  - Installs Python 3 (`python3`, `python3-venv`, `python3-pip`, `python3-dev`), compiler toolchain (purged after venv install), `libgeos-dev`, `libproj-dev`, `proj-data`, `proj-bin`, `libgdal-dev`, and `ca-certificates`.
  - Creates virtual environment at `/opt/ecosphere-py` and installs `requirements-scientific.txt`.
  - Verifies at image build time that `numpy`, `pandas`, `scipy`, `pyswmm`, `swmm.toolkit.solver`, `geopandas`, `shapely`, `pyproj`, `pyogrio`, `jinja2`, `reportlab`, and `pydantic` import cleanly and that `PROJ_DATA=/usr/share/proj` exists.
  - Sets `PYTHON_EXECUTABLE`, `ECOSPHERE_PYTHON_BIN`, and `F20_PYTHON_BIN` to `/opt/ecosphere-py/bin/python`.
  - Copies built `dist/`, `server.ts`, `src/`, `scripts/`, and `firebase-applet-config.json`.
  - Runs as non-root `USER node`, exposes port `3000`, and starts via `CMD ["npm", "start"]`.
- Updated `.dockerignore` to exclude `*.pyc` and `.venv`.

### C. Unified Bridge Binary Resolution
Updated all three bridges to check candidates in identical priority order:
1. `PYTHON_EXECUTABLE`
2. `ECOSPHERE_PYTHON_BIN`
3. `F20_PYTHON_BIN` *(F20 bridge)*
4. `.ecosphere-data/f20-venv/bin/python`
5. `.venv/bin/python`
6. `/opt/ecosphere-py/bin/python`
7. `python3`

Updated files:
- `src/server/digitalTwin/pythonBridge.ts`
- `src/server/impact/pythonBridge.ts`
- `src/server/blueprints/pythonBridge.ts` (also now propagates `PROJ_DATA`)

## 2. Actual Container Environment Inspection (Verbatim Results)
Executed inside `/app/applet`:
- `node`: `v22.24.0`
- `python3`: `Python 3.11.2`
- `docker`: `NOT_INSTALLED`
- `/usr/share/proj`: `MISSING`
- Python module probe:
  - `numpy`: `MISSING (ModuleNotFoundError)`
  - `pandas`: `MISSING (ModuleNotFoundError)`
  - `scipy`: `MISSING (ModuleNotFoundError)`
  - `pyswmm`: `MISSING (ModuleNotFoundError)`
  - `swmm.toolkit`: `MISSING (ModuleNotFoundError)`
  - `geopandas`: `MISSING (ModuleNotFoundError)`
  - `shapely`: `MISSING (ModuleNotFoundError)`
  - `pyproj`: `MISSING (ModuleNotFoundError)`
  - `pyogrio`: `MISSING (ModuleNotFoundError)`
  - `jinja2`: `MISSING (ModuleNotFoundError)`
  - `reportlab`: `MISSING (ModuleNotFoundError)`
  - `pydantic`: `MISSING (ModuleNotFoundError)`

## 3. Verification Status & Blockers
- **Docker image build**: **NOT RUN (BLOCKED)** — `docker` CLI is not installed in this container.
- **F06 (`src/server/digitalTwin/digitalTwin.test.ts`)**: **0/1 pass (FAILED)** — blocked by missing `numpy`/`pandas`/`scipy`/`pyswmm`/`swmm-toolkit`.
- **F07 (`src/server/impact/impact.test.ts`)**: **0/1 pass (FAILED)** — blocked by missing `numpy`/`pandas`/`scipy`.
- **F20 (`src/server/blueprints/blueprints.test.ts`)**: **0/1 pass (FAILED)** — blocked by missing `geopandas`/`shapely`/`pyproj`/`pyogrio`/`jinja2`/`reportlab`/`pydantic`.

## 4. Required Next Verification Step (Outside This Container)
Run on a host with Docker installed:
```bash
docker build -t ecosphere-api:phase1 .
docker run --rm ecosphere-api:phase1 /opt/ecosphere-py/bin/python -c "import numpy, pandas, scipy, pyswmm, swmm.toolkit.solver, geopandas, shapely, pyproj, pyogrio, jinja2, reportlab, pydantic; print('OK')"
```
Note: In Debian Bookworm, purging `libgdal-dev`/`libproj-dev` is NOT done so runtime shared libraries stay present; verify final image size and `ldd` linkage during the real Cloud Build / local Docker build.
