from __future__ import annotations

import json
import sys
import traceback
from typing import Any, Dict

from calibration_engine import run_calibration, run_independent_validation
from pollutant_engine import compute_pollutant_loading
from rainfall_processor import generate_hypothetical_hyetograph, process_rainfall_series
from spatial_validator import validate_drainage_topology, validate_spatial_inputs
from swmm_runner import run_swmm_simulation


def check_environment() -> Dict[str, Any]:
    libs: Dict[str, Any] = {}
    for mod in ["numpy", "scipy", "pandas", "geopandas", "rasterio", "shapely", "pyproj", "pyswmm", "swmm.toolkit"]:
        try:
            m = __import__(mod, fromlist=["__version__"])
            libs[mod] = getattr(m, "__version__", "installed")
        except Exception:
            libs[mod] = None

    swmm_ver = None
    swmm_ok = False
    try:
        import swmm.toolkit.solver as solver  # noqa: F401
        swmm_ok = True
        swmm_ver = libs.get("swmm.toolkit") or "5.2.x"
    except Exception:
        swmm_ok = False

    return {
        "available": True,
        "pythonVersion": sys.version.split()[0],
        "swmmAvailable": swmm_ok,
        "swmmVersion": str(swmm_ver) if swmm_ver else None,
        "libraries": libs,
    }


def main() -> int:
    try:
        raw = sys.stdin.read()
        req = json.loads(raw) if raw.strip() else {}
        op = req.get("op")
        payload = req.get("payload") or {}

        if op == "health_check":
            result = check_environment()
        elif op == "validate_spatial":
            result = validate_spatial_inputs(payload)
        elif op == "validate_drainage":
            result = validate_drainage_topology(payload)
        elif op == "process_rainfall":
            result = process_rainfall_series(payload)
        elif op == "generate_hypothetical_rainfall":
            result = {
                "records": generate_hypothetical_hyetograph(
                    payload.get("definition") or {}, str(payload.get("startIso") or "2026-06-01T00:00:00Z")
                )
            }
        elif op == "compute_pollutant_load":
            result = compute_pollutant_loading(payload)
        elif op == "run_simulation":
            result = run_swmm_simulation(payload)
        elif op == "run_calibration":
            result = run_calibration(payload)
        elif op == "run_validation":
            result = run_independent_validation(payload)
        else:
            raise ValueError(f"Unsupported digital twin operation '{op}'.")

        sys.stdout.write(json.dumps({"ok": True, "result": result}))
        return 0
    except Exception as exc:
        sys.stdout.write(
            json.dumps({
                "ok": False,
                "error": {
                    "code": type(exc).__name__,
                    "message": str(exc),
                    "trace": traceback.format_exc(limit=4),
                },
            })
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
