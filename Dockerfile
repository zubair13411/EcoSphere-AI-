# EcoSphere AI — Production Container (Node.js 22 LTS + Python 3.11 Scientific Runtime)
# Target: Google Cloud Run (Express API + WebSocket + Vite SPA + F06/F07/F20 Python engines)
# Also supports running the dedicated MQTT worker via command override:
#   ["./node_modules/.bin/tsx", "src/server/mqttWorkerMain.ts"]
# Lockfile note: This repository ships `bun.lock` (no `package-lock.json`).
# We install Bun in build stages solely for reproducible frozen-lockfile dependency installs
# while executing the production runtime on Node.js 22 LTS.

# ---- Stage 1: Frontend Vite build (reproducible install from bun.lock) ----
FROM node:22-bookworm-slim AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates unzip \
    && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL https://bun.sh/install | bash
ENV PATH="/root/.bun/bin:${PATH}"

COPY package.json bun.lock* package-lock.json* ./
RUN if [ -f bun.lock ]; then \
      bun install --frozen-lockfile; \
    elif [ -f package-lock.json ]; then \
      npm ci --no-audit --no-fund; \
    else \
      npm install --no-audit --no-fund; \
    fi

COPY . .
RUN npm run build

# ---- Stage 2: Production runtime (Node.js 22 + Python 3.11 scientific venv) ----
FROM node:22-bookworm-slim AS runner

WORKDIR /app

# Install Python 3.11, venv tooling, and native GIS/numerical libraries required by
# GeoPandas, Shapely, PyProj, PyOGRIO, Rasterio, ReportLab, NumPy, SciPy, Pandas, and PySWMM.
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 \
      python3-venv \
      python3-pip \
      python3-dev \
      gcc \
      g++ \
      libc6-dev \
      libgeos-dev \
      libproj-dev \
      proj-data \
      proj-bin \
      libgdal-dev \
      gdal-bin \
      ca-certificates \
      curl \
      unzip \
    && rm -rf /var/lib/apt/lists/*

# Copy Python requirement manifests first for optimal Docker layer caching
COPY scripts/f20_engine/requirements.txt ./scripts/f20_engine/requirements.txt
COPY requirements-scientific.txt ./requirements-scientific.txt

ENV VIRTUAL_ENV=/opt/ecosphere-py
ENV PATH="${VIRTUAL_ENV}/bin:${PATH}"
ENV PYTHON_EXECUTABLE=/opt/ecosphere-py/bin/python
ENV ECOSPHERE_PYTHON_BIN=/opt/ecosphere-py/bin/python
ENV F20_PYTHON_BIN=/opt/ecosphere-py/bin/python
# Do not set PROJ_DATA/PROJ_LIB globally: Rasterio's PyPI wheel bundles
# a PROJ database matched to its GDAL build, while pyproj locates its own
# bundled database. A shared override makes their database schema versions conflict.
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# Build dedicated venv, purge build-only compilers, then verify all imports & PROJ_DATA
# against the final stripped runtime filesystem.
RUN python3 -m venv "${VIRTUAL_ENV}" \
    && "${VIRTUAL_ENV}/bin/pip" install --no-cache-dir --upgrade pip setuptools wheel \
    && "${VIRTUAL_ENV}/bin/pip" install --no-cache-dir -r requirements-scientific.txt \
    && apt-get purge -y --auto-remove gcc g++ libc6-dev python3-dev \
    && rm -rf /var/lib/apt/lists/* \
    && "${VIRTUAL_ENV}/bin/python" -c "import os, sys, numpy, pandas, scipy, pyswmm, swmm.toolkit.solver, geopandas, shapely, pyproj, pyogrio, rasterio, jinja2, reportlab, pydantic; assert sys.version_info[:2] == (3, 11), f'Expected Python 3.11, got {sys.version}'; assert os.path.isdir(pyproj.datadir.get_data_dir()), 'pyproj bundled PROJ data missing'; print('Verified Python', sys.version.split()[0], 'pyproj PROJ:', pyproj.datadir.get_data_dir())"

ENV NODE_ENV=production
ENV PORT=3000
ENV ECOSPHERE_DATA_DIR=/app/data

# Reproducible production dependency install matching repo lockfile (bun.lock -> frozen-lockfile).
COPY package.json bun.lock* package-lock.json* ./
RUN curl -fsSL https://bun.sh/install | bash \
    && if [ -f bun.lock ]; then \
         /root/.bun/bin/bun install --frozen-lockfile --production; \
       elif [ -f package-lock.json ]; then \
         npm ci --omit=dev --no-audit --no-fund; \
       else \
         npm install --omit=dev --no-audit --no-fund; \
       fi \
    && rm -rf /root/.bun \
    && apt-get purge -y --auto-remove curl unzip \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/dist /app/dist
COPY --from=builder /app/server.ts /app/server.ts
COPY --from=builder /app/src /app/src
COPY --from=builder /app/scripts /app/scripts
COPY --from=builder /app/migrations /app/migrations
COPY --from=builder /app/tests /app/tests
COPY --from=builder /app/firebase-applet-config.json ./firebase-applet-config.json

RUN mkdir -p /app/data && chown -R node:node /app /opt/ecosphere-py

USER node

EXPOSE 3000

CMD ["./node_modules/.bin/tsx", "server.ts"]
