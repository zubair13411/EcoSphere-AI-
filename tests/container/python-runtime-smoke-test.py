#!/usr/bin/env python3
"""EcoSphere AI — Python 3.11 Container Runtime Smoke Test.

Verifies:
- Python version is 3.11.x
- All required scientific/geospatial/PDF packages import cleanly
- Real NumPy/SciPy numerical computation executes correctly
- Real GeoPandas/Shapely/PyProj geospatial reprojection & area calculation execute
- Rasterio memory raster read/write works
- Jinja2 template rendering & ReportLab PDF generation work
"""

from __future__ import annotations

import importlib
import io
import json
import os
import sys
from typing import Any, Dict

REQUIRED_MODULES = [
    "numpy",
    "scipy",
    "pandas",
    "pyswmm",
    "swmm.toolkit.solver",
    "geopandas",
    "shapely",
    "pyproj",
    "pyogrio",
    "rasterio",
    "jinja2",
    "reportlab",
    "pydantic",
]


def main() -> int:
    report: Dict[str, Any] = {
        "pythonExecutable": sys.executable,
        "pythonVersion": sys.version.split()[0],
        "projData": os.environ.get("PROJ_DATA"),
        "packages": {},
        "checks": {},
    }

    if sys.version_info[:2] != (3, 11):
        report["error"] = f"Expected Python 3.11.x, found {sys.version.split()[0]}"
        print(json.dumps(report, indent=2))
        return 1

    missing = []
    for mod_name in REQUIRED_MODULES:
        try:
            mod = importlib.import_module(mod_name)
            top_name = mod_name.split(".")[0]
            top_mod = importlib.import_module(top_name) if top_name != mod_name else mod
            report["packages"][mod_name] = getattr(top_mod, "__version__", "installed")
        except Exception as exc:
            report["packages"][mod_name] = None
            missing.append(f"{mod_name}: {type(exc).__name__}: {exc}")

    if missing:
        report["ok"] = False
        report["missing"] = missing
        print(json.dumps(report, indent=2))
        return 1

    # 1. Real NumPy + SciPy computation (linear regression & t-test)
    import numpy as np
    from scipy import stats

    x = np.linspace(0.0, 10.0, 21)
    y = 2.5 * x + 1.0
    slope, intercept, r_value, p_value, _ = stats.linregress(x, y)
    assert abs(slope - 2.5) < 1e-9, f"Unexpected slope: {slope}"
    assert abs(intercept - 1.0) < 1e-9, f"Unexpected intercept: {intercept}"
    assert abs(r_value - 1.0) < 1e-9, f"Unexpected r: {r_value}"
    report["checks"]["numpyScipyLinregress"] = {"ok": True, "slope": float(slope), "pValue": float(p_value)}

    # 2. Real Pandas dataframe aggregation
    import pandas as pd

    df = pd.DataFrame({"site": ["T1", "T1", "C1", "C1"], "val": [10.0, 14.0, 8.0, 10.0]})
    means = df.groupby("site")["val"].mean().to_dict()
    assert abs(means["T1"] - 12.0) < 1e-9 and abs(means["C1"] - 9.0) < 1e-9
    report["checks"]["pandasGroupby"] = {"ok": True, "means": {k: float(v) for k, v in means.items()}}

    # 3. Real GeoPandas + Shapely + PyProj reprojection & area computation
    import geopandas as gpd
    import pyproj
    from shapely.geometry import Polygon

    proj_dir = pyproj.datadir.get_data_dir()
    assert os.path.isdir(proj_dir), f"PROJ data dir does not exist: {proj_dir}"
    poly = Polygon([(90.35, 23.75), (90.37, 23.75), (90.37, 23.77), (90.35, 23.77), (90.35, 23.75)])
    gdf = gpd.GeoDataFrame({"name": ["smoke_aoi"]}, geometry=[poly], crs="EPSG:4326")
    gdf_utm = gdf.to_crs("EPSG:32646")
    area_km2 = float(gdf_utm.geometry.area.iloc[0]) / 1_000_000.0
    assert 4.0 < area_km2 < 5.0, f"Unexpected UTM area_km2: {area_km2}"
    report["checks"]["geopandasReprojection"] = {
        "ok": True,
        "projDataDir": proj_dir,
        "areaKm2": round(area_km2, 4),
    }

    # 4. Real Rasterio in-memory GeoTIFF write/read round-trip
    import rasterio
    from rasterio.io import MemoryFile
    from rasterio.transform import from_origin

    arr = np.full((1, 4, 4), 42.0, dtype=np.float32)
    with MemoryFile() as memfile:
        with memfile.open(
            driver="GTiff",
            height=4,
            width=4,
            count=1,
            dtype=arr.dtype,
            crs="EPSG:4326",
            transform=from_origin(90.35, 23.77, 0.005, 0.005),
        ) as dst:
            dst.write(arr)
        with memfile.open() as src:
            read_back = src.read(1)
            assert abs(float(read_back.mean()) - 42.0) < 1e-6
    report["checks"]["rasterioMemoryGeoTiff"] = {"ok": True, "mean": 42.0}

    # 5. Real Jinja2 + ReportLab PDF generation
    from jinja2 import Environment, StrictUndefined
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas

    rendered = Environment(undefined=StrictUndefined, autoescape=True).from_string("Pilot: {{ name }}").render(name="EcoSphere")
    assert rendered == "Pilot: EcoSphere"

    pdf_buf = io.BytesIO()
    c = canvas.Canvas(pdf_buf, pagesize=A4)
    c.drawString(72, 720, rendered)
    c.save()
    pdf_bytes = pdf_buf.getvalue()
    assert pdf_bytes.startswith(b"%PDF-") and len(pdf_bytes) > 500
    report["checks"]["jinja2ReportlabPdf"] = {"ok": True, "pdfBytes": len(pdf_bytes)}

    report["ok"] = True
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
