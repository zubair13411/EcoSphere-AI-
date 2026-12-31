#!/usr/bin/env python3
"""EcoSphere AI — Real Scientific Engine Smoke Test (F06, F07, F20).

Executes the actual CLI entry points via stdin/stdout JSON using minimal valid
fixtures (no mocks, no stubbed responses) and verifies real computational outputs
and error surfacing:
  - F06 Digital Twin (src/server/digitalTwin/python/cli.py): health_check + real EPA SWMM run + invalid-op error surfacing
  - F07 Impact / BACI (src/server/impact/python/cli.py): status + exact BACI evaluation (-10.0 mg/L BOD) + error surfacing
  - F20 Deployment Blueprints (scripts/f20_engine/cli.py): health + GIS validation + blueprint package + real ReportLab PDF
"""

from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
from typing import Any, Dict

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def run_cli(cmd: list[str], request: Dict[str, Any], timeout_s: int = 60) -> tuple[int, Dict[str, Any]]:
    proc = subprocess.run(
        cmd,
        input=json.dumps(request),
        text=True,
        capture_output=True,
        cwd=REPO_ROOT,
        timeout=timeout_s,
        env={
            **os.environ,
            # Leave PROJ_DATA/PROJ_LIB unset so Rasterio and pyproj use
            # their own wheel-bundled databases (matching the production image).
            "PYTHONDONTWRITEBYTECODE": "1",
        },
    )
    raw = (proc.stdout or "").strip()
    if not raw:
        raise RuntimeError(f"Empty stdout from {cmd} (rc={proc.returncode}): {proc.stderr[:400]}")
    return proc.returncode, json.loads(raw)


def test_f06_digital_twin() -> Dict[str, Any]:
    cli_path = os.path.join(REPO_ROOT, "src", "server", "digitalTwin", "python", "cli.py")
    cmd = [sys.executable, cli_path]

    rc, health = run_cli(cmd, {"op": "health_check", "payload": {}})
    assert rc == 0 and health.get("ok") is True, f"F06 health_check failed: {health}"
    assert health["result"]["swmmAvailable"] is True, f"SWMM unavailable: {health}"

    rain = [
        {"timestamp": "2026-06-01T00:00:00Z", "value": 8.0},
        {"timestamp": "2026-06-01T00:15:00Z", "value": 24.0},
        {"timestamp": "2026-06-01T00:30:00Z", "value": 16.0},
        {"timestamp": "2026-06-01T00:45:00Z", "value": 6.0},
    ]
    sim_payload = {
        "model": {
            "name": "ContainerSmoke_SWMM",
            "config": {
                "startIso": "2026-06-01T00:00:00Z",
                "endIso": "2026-06-01T04:00:00Z",
                "rainfallStepMin": 15,
                "routingStepSec": 30,
                "reportStepMin": 15,
                "infiltrationMethod": "CURVE_NUMBER",
                "flowRoutingMethod": "KINWAVE",
                "allowPonding": True,
                "massBalanceTolerancePct": 2.0,
                "evaporationMmPerDay": 2.0,
            },
        },
        "scenario": {
            "parameterOverrides": {},
            "interventions": [],
            "pollutantConfig": {
                "pollutantCode": "TSS",
                "assumedEmcMgL": 100.0,
                "firstOrderDecayPerDay": 0.1,
                "useSwmmQualityRouting": True,
            },
        },
        "subcatchments": [
            {"subcatchmentCode": "SUB_1", "outletNodeCode": "J_UP", "areaHa": 25.0, "imperviousPct": 55.0, "widthM": 200.0, "slopePct": 0.8, "curveNumber": 82.0},
        ],
        "nodes": [
            {"nodeCode": "J_UP", "nodeType": "JUNCTION", "lat": 23.75, "lng": 90.35, "invertElevM": 5.0, "maxDepthM": 3.0},
            {"nodeCode": "OUT_1", "nodeType": "OUTFALL", "lat": 23.73, "lng": 90.37, "invertElevM": 2.0, "maxDepthM": 3.0, "boundaryCondition": "FREE"},
        ],
        "conduits": [
            {"conduitCode": "C1", "fromNodeCode": "J_UP", "toNodeCode": "OUT_1", "lengthM": 400.0, "shape": "CIRCULAR", "geom1M": 1.2, "roughness": 0.015},
        ],
        "rainfallRecords": rain,
        "pollutantRecords": [],
    }

    rc, sim = run_cli(cmd, {"op": "run_simulation", "payload": sim_payload}, timeout_s=90)
    assert rc == 0 and sim.get("ok") is True, f"F06 run_simulation failed: {sim}"
    res = sim["result"]
    # SWMM engine nests its report under results.summary / results.massBalance.
    swmm_results = res.get("results") or {}
    summary = swmm_results.get("summary") or {}
    mass_balance = swmm_results.get("massBalance")
    assert summary, f"F06 missing results.summary: {res.keys()}"
    assert mass_balance is not None, "F06 missing results.massBalance"

    # Error surfacing check: F06 CLI uses a non-zero exit code and structured JSON error.
    bad_rc, bad_res = run_cli(cmd, {"op": "nonexistent_op", "payload": {}})
    assert bad_rc != 0 and bad_res.get("ok") is False, f"F06 failed to surface error: {bad_res}"
    assert (bad_res.get("error") or {}).get("code"), f"F06 error missing code: {bad_res}"

    return {
        "ok": True,
        "swmmVersion": health["result"]["swmmVersion"],
        "peakOutflowCms": summary.get("peakOutfallDischargeCms"),
        "massBalancePassed": mass_balance.get("passed"),
        "errorSurfacingOk": True,
    }


def test_f07_baci() -> Dict[str, Any]:
    cli_path = os.path.join(REPO_ROOT, "src", "server", "impact", "python", "cli.py")
    cmd = [sys.executable, cli_path]

    rc, status = run_cli(cmd, {"op": "status", "payload": {}})
    assert rc == 0 and status.get("ok") is True, f"F07 status failed: {status}"

    def obs(obs_id: str, site: str, ts: str, val: float) -> Dict[str, Any]:
        return {
            "id": obs_id,
            "sourceTable": "container_smoke",
            "siteId": site,
            "parameter": "bod",
            "measuredAtUtc": ts,
            "value": val,
            "unit": "mg/L",
            "qaStatus": "VALIDATED",
            "calibrationStatus": "VALID",
            "isSyntheticTestData": True,
        }

    eval_payload = {
        "parameterCode": "bod",
        "canonicalUnit": "mg/L",
        "observations": [
            obs("t1", "T1", "2025-01-05T00:00:00Z", 29.0),
            obs("t2", "T1", "2025-01-12T00:00:00Z", 31.0),
            obs("t3", "T1", "2025-01-19T00:00:00Z", 30.0),
            obs("t4", "T1", "2025-01-26T00:00:00Z", 30.0),
            obs("t5", "T1", "2025-03-05T00:00:00Z", 17.5),
            obs("t6", "T1", "2025-03-12T00:00:00Z", 18.5),
            obs("t7", "T1", "2025-03-19T00:00:00Z", 18.0),
            obs("t8", "T1", "2025-03-26T00:00:00Z", 18.0),
            obs("c1", "C1", "2025-01-05T00:00:00Z", 27.5),
            obs("c2", "C1", "2025-01-12T00:00:00Z", 28.5),
            obs("c3", "C1", "2025-01-19T00:00:00Z", 28.0),
            obs("c4", "C1", "2025-01-26T00:00:00Z", 28.0),
            obs("c5", "C1", "2025-03-05T00:00:00Z", 25.5),
            obs("c6", "C1", "2025-03-12T00:00:00Z", 26.5),
            obs("c7", "C1", "2025-03-19T00:00:00Z", 26.0),
            obs("c8", "C1", "2025-03-26T00:00:00Z", 26.0),
        ],
        "siteAssignments": {"T1": {"siteGroup": "TREATMENT"}, "C1": {"siteGroup": "CONTROL"}},
        "studyPeriods": {
            "beforeStart": "2025-01-01T00:00:00Z",
            "beforeEnd": "2025-01-31T23:59:59Z",
            "afterStart": "2025-03-01T00:00:00Z",
            "afterEnd": "2025-03-31T23:59:59Z",
        },
        "options": {"randomSeed": 42, "nPermutations": 200, "nBootstrap": 200},
    }

    rc, evaluated = run_cli(cmd, {"op": "evaluate", "payload": eval_payload})
    assert rc == 0 and evaluated.get("ok") is True, f"F07 evaluate failed: {evaluated}"
    baci = evaluated["result"]["groupSummaries"]["baciEstimate"]
    assert abs(baci - (-10.0)) < 1e-6, f"Expected BACI=-10.0, got {baci}"

    # Error surfacing check: the F07 CLI deliberately returns structured JSON
    # with exit code 0 for both success and validation errors; verify the JSON contract.
    bad_rc, bad_res = run_cli(cmd, {"op": "evaluate", "payload": {}})
    assert bad_res.get("ok") is False, f"F07 failed to surface an error result: {bad_res}"
    error = bad_res.get("error") or {}
    assert error.get("code") == "BACI_ENGINE_ERROR", f"F07 error code missing: {bad_res}"
    assert "parameterCode is required" in str(error.get("message", "")), f"F07 validation message missing: {bad_res}"

    return {
        "ok": True,
        "engineVersion": status["result"]["engineVersion"],
        "baciEstimate": baci,
        "interpretation": evaluated["result"]["interpretationCategory"],
        "errorSurfacingOk": True,
    }


def test_f20_blueprints() -> Dict[str, Any]:
    cmd = [sys.executable, "-m", "scripts.f20_engine.cli"]

    rc, health = run_cli(cmd, {"op": "health"})
    assert rc == 0 and health.get("ok") is True, f"F20 health failed: {health}"

    geojson = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name": "Smoke Reach"},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[90.35, 23.75], [90.37, 23.75], [90.37, 23.77], [90.35, 23.77], [90.35, 23.75]]],
                },
            }
        ],
    }

    payload = {
        "pilot": {
            "id": "pilot-smoke-1",
            "title": "Container Smoke Water Pilot",
            "description": "Minimal smoke test blueprint generation.",
            "organization": "EcoSphere Lab",
            "ownerName": "Smoke Test",
            "environmentalDomain": "Water",
            "objectives": ["Verify blueprint generation inside production container"],
            "researchQuestions": ["Does PDF rendering succeed?"],
            "intendedOutcomes": ["Valid PDF and markdown blueprint"],
            "deploymentScope": "PILOT",
            "startDate": "2026-01-15",
            "monitoringDurationMonths": 6,
        },
        "site": {
            "id": "site-smoke-1",
            "siteName": "Buriganga Smoke Reach",
            "country": "Bangladesh",
            "region": "Dhaka",
            "siteCategory": "RIVER",
            "environmentalDomain": "Water",
            "latitude": 23.76,
            "longitude": 90.36,
            "boundaryGeoJson": geojson,
            "sourceCrs": "EPSG:4326",
        },
        "observations": [],
        "monitoringLocations": [
            {"id": "st1", "name": "Station Inside", "latitude": 23.76, "longitude": 90.36, "stationStatus": "USER_PROPOSED"}
        ],
        "monitoringRequirements": [
            {"id": "mr1", "parameterName": "Dissolved Oxygen", "domain": "water", "unit": "mg/L", "frequencyPerMonth": 4, "locationIds": ["st1"], "instrumentCategory": "DO probe", "requiresLab": False}
        ],
        "infrastructure": [
            {"id": "i1", "name": "DO Probe", "category": "EQUIPMENT", "quantityAvailable": 1, "quantityRequired": 2, "status": "OPERATIONAL"}
        ],
        "budgetProfile": {
            "currency": "USD",
            "totalAvailableBudget": 5000.0,
            "budgetPeriodMonths": 6,
            "contingencyPercent": 10.0,
            "taxPercent": 0.0,
            "exchangeRates": {},
        },
        "budgetItems": [
            {"id": "b1", "name": "DO Probe Unit", "category": "EQUIPMENT", "expenseType": "CAPEX", "recurrence": "INITIAL", "quantity": 1, "unitPrice": 1200.0, "currency": "USD", "scenarioTier": "MINIMUM"}
        ],
    }

    rc, gen = run_cli(cmd, {"op": "assess_and_generate", "payload": payload})
    assert rc == 0 and gen.get("ok") is True, f"F20 assess_and_generate failed: {gen}"
    assert len(gen.get("blueprintMarkdown", "")) > 200, "F20 blueprint markdown too short"

    rc, pdf_res = run_cli(cmd, {"op": "render_pdf", "package": gen["package"]})
    assert rc == 0 and pdf_res.get("ok") is True, f"F20 render_pdf failed: {pdf_res}"
    pdf_bytes = base64.b64decode(pdf_res["pdfBase64"])
    assert pdf_bytes.startswith(b"%PDF-") and len(pdf_bytes) > 1000, "F20 produced invalid PDF"

    # Error surfacing check
    bad_rc, bad_res = run_cli(cmd, {"op": "unknown_op"})
    assert bad_rc != 0 and bad_res.get("ok") is False, f"F20 failed to surface error: {bad_res}"

    return {
        "ok": True,
        "generatorVersion": health.get("generatorVersion"),
        "markdownLength": len(gen["blueprintMarkdown"]),
        "pdfSizeBytes": len(pdf_bytes),
        "pdfSha256": pdf_res.get("sha256"),
        "errorSurfacingOk": True,
    }


def main() -> int:
    results: Dict[str, Any] = {}
    failed = False

    for name, fn in [
        ("F06_digital_twin", test_f06_digital_twin),
        ("F07_baci_impact", test_f07_baci),
        ("F20_blueprints", test_f20_blueprints),
    ]:
        try:
            results[name] = fn()
        except Exception as exc:
            failed = True
            results[name] = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}

    summary = {"ok": not failed, "pythonExecutable": sys.executable, "engines": results}
    print(json.dumps(summary, indent=2))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
