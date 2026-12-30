#!/usr/bin/env python3
"""JSON stdin/stdout CLI entry point for EcoSphere AI F07 BACI Statistical Engine."""

from __future__ import annotations

import hashlib
import json
import os
import sys
import traceback
from typing import Any, Dict

# Allow direct execution as script from repo root or module path
_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
_PKG_PARENT = os.path.dirname(_THIS_DIR)
if _PKG_PARENT not in sys.path:
    sys.path.insert(0, _PKG_PARENT)

from python import ENGINE_NAME, ENGINE_VERSION  # type: ignore[no-redef]
from python.assumptions import build_assumption_assessments  # type: ignore[no-redef]
from python.baci_core import (  # type: ignore[no-redef]
    build_time_series,
    compute_baci_groups,
    get_directionality,
    interpret_baci_result,
)
from python.eligibility import screen_observations  # type: ignore[no-redef]
from python.sensitivity import run_sensitivity_suite  # type: ignore[no-redef]
from python.statistical_models import (  # type: ignore[no-redef]
    compute_residual_diagnostics,
    fit_cluster_robust_did,
    fit_four_cell_welch,
    fit_lmm_random_intercept,
    fit_nonparametric_and_resampling,
    fit_ols_did_hc3,
    select_primary_model,
)


def _sha256_canonical(obj: Any) -> str:
    data = json.dumps(obj, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def op_status(_payload: Dict[str, Any]) -> Dict[str, Any]:
    import numpy
    import pandas
    import scipy

    has_statsmodels = False
    try:
        import statsmodels  # noqa: F401
        has_statsmodels = True
    except ImportError:
        has_statsmodels = False

    return {
        "engineName": ENGINE_NAME,
        "engineVersion": ENGINE_VERSION,
        "pythonVersion": sys.version.split()[0],
        "packages": {
            "numpy": numpy.__version__,
            "scipy": scipy.__version__,
            "pandas": pandas.__version__,
            "statsmodels": has_statsmodels,
        },
        "linearAlgebraBackend": "NumPy/SciPy exact OLS-HC3, CR1 cluster-robust & Woodbury REML LMM",
    }


def op_evaluate(payload: Dict[str, Any]) -> Dict[str, Any]:
    observations = payload.get("observations") or []
    site_assignments = payload.get("siteAssignments") or {}
    study_periods = payload.get("studyPeriods") or {}
    parameter_code = str(payload.get("parameterCode") or "")
    target_unit = str(payload.get("canonicalUnit") or "")
    options = payload.get("options") or {}
    preferred_model = str(options.get("preferredModel") or "AUTO")
    alpha = float(options.get("alpha", 0.05))
    random_seed = int(options.get("randomSeed", 42))
    time_series_freq = str(options.get("timeSeriesFrequency") or "W")
    connectivity_context = payload.get("connectivityContext") or {}
    confounders = payload.get("confounders") or []
    run_sensitivity = bool(options.get("runSensitivity", True))
    sensitivity_scenarios = payload.get("sensitivityScenarios") or []

    if not parameter_code:
        raise ValueError("parameterCode is required.")
    if not site_assignments:
        raise ValueError("At least one Treatment and one Control site assignment are required.")

    snapshot_sha256 = _sha256_canonical({
        "parameterCode": parameter_code,
        "canonicalUnit": target_unit,
        "siteAssignments": site_assignments,
        "studyPeriods": study_periods,
        "options": options,
        "observations": sorted(
            [
                {
                    "id": str(o.get("id") or o.get("sourceRecordId") or ""),
                    "siteId": str(o.get("siteId") or ""),
                    "measuredAtUtc": str(o.get("measuredAtUtc") or o.get("measuredAt") or ""),
                    "value": o.get("value"),
                    "unit": str(o.get("unit") or ""),
                    "qaStatus": str(o.get("qaStatus") or ""),
                }
                for o in observations
            ],
            key=lambda x: (x["siteId"], x["measuredAtUtc"], x["id"]),
        ),
    })

    screen = screen_observations(observations, site_assignments, study_periods, parameter_code, target_unit, options)
    included = screen["included"]
    excluded = screen["excluded"]
    group_info = compute_baci_groups(included)

    welch = fit_four_cell_welch(group_info, alpha=alpha)
    ols = fit_ols_did_hc3(included, alpha=alpha)
    cr1 = fit_cluster_robust_did(included, alpha=alpha)
    lmm = fit_lmm_random_intercept(included, alpha=alpha)
    nonparam = fit_nonparametric_and_resampling(
        included,
        random_seed=random_seed,
        n_perm=int(options.get("nPermutations", 1000)),
        n_boot=int(options.get("nBootstrap", 1000)),
        alpha=alpha,
    )

    models_map = {
        "BACI_FOUR_CELL_WELCH": welch,
        "OLS_DID_HC3": ols,
        "CLUSTER_ROBUST_DID": cr1,
        "LMM_RANDOM_INTERCEPT": lmm,
        "NONPARAMETRIC_RESAMPLING": nonparam,
    }

    primary_model_type, primary_fit = select_primary_model(models_map, preferred_model, group_info)
    diagnostics = compute_residual_diagnostics(included, ols.get("residuals"))

    # Strip large raw residual vectors from persisted model summary (keep clean diagnostics)
    ols_slim = {k: v for k, v in ols.items() if k not in ("residuals", "fitted")}
    models_map["OLS_DID_HC3"] = ols_slim

    assumptions = build_assumption_assessments(
        included=included,
        excluded=excluded,
        group_info=group_info,
        diagnostics=diagnostics,
        connectivity_context=connectivity_context,
        confounders=confounders,
        is_synthetic=screen["isSyntheticTestData"],
    )

    spill_rec = next((a for a in assumptions if a["assumptionCode"] == "SUTVA_SPILLOVER"), {})
    pt_rec = next((a for a in assumptions if a["assumptionCode"] == "PARALLEL_TRENDS"), {})

    interp_cat, interp_summary, causal_qual = interpret_baci_result(
        parameter_code=screen["parameterCode"],
        baci_estimate=group_info["baciEstimate"],
        ci_lower=primary_fit.get("ciLower95"),
        ci_upper=primary_fit.get("ciUpper95"),
        p_value=primary_fit.get("pValue"),
        group_info=group_info,
        alpha=alpha,
        spillover_risk=str(spill_rec.get("status") or "UNKNOWN"),
        parallel_trends_status=str(pt_rec.get("status") or "NOT_ASSESSED"),
    )

    time_series = build_time_series(included, freq=time_series_freq)

    warnings = []
    if screen["isSyntheticTestData"]:
        warnings.append("SYNTHETIC_TEST_DATA: Dataset includes synthetic observations intended for software verification only.")
    if group_info["missingCells"]:
        warnings.append(f"MISSING_CELLS: No eligible observations in {', '.join(group_info['missingCells'])}.")
    if diagnostics.get("autocorrelationConcern"):
        warnings.append("AUTOCORRELATION_DETECTED: Within-site lag-1 residual correlation exceeds 0.35.")
    if spill_rec.get("status") == "CONFIRMED_DOWNSTREAM_SPILLOVER":
        warnings.append("DOWNSTREAM_SPILLOVER_RISK: F04 connectivity indicates a control site is downstream of a treatment site.")
    if pt_rec.get("status") == "DIVERGENCE_DETECTED":
        warnings.append("PARALLEL_TRENDS_DIVERGENCE: Pre-intervention trend slopes differ significantly (p < 0.05).")
    for w in primary_fit.get("warnings") or []:
        warnings.append(str(w))

    limitations = [
        "BACI / Difference-in-Differences estimates a quasi-experimental association and cannot alone prove causality.",
        "Non-significant pre-intervention parallel-trends tests never prove parallel trends hold.",
        "Unobserved time-varying confounders (rainfall, industrial surges, land-use changes) can bias estimates.",
        "Missing sampling intervals are preserved as gaps and never imputed as zero.",
    ]

    sensitivity_runs = []
    if run_sensitivity and len(group_info["missingCells"]) == 0:
        sensitivity_runs = run_sensitivity_suite(
            observations=observations,
            site_assignments=site_assignments,
            study_periods=study_periods,
            parameter_code=parameter_code,
            target_unit=target_unit,
            base_options=options,
            primary_estimate=group_info["baciEstimate"],
            primary_model_type=primary_model_type,
            scenarios=sensitivity_scenarios,
        )

    return {
        "engineName": ENGINE_NAME,
        "engineVersion": ENGINE_VERSION,
        "inputSnapshotSha256": snapshot_sha256,
        "randomSeed": random_seed,
        "parameterCode": screen["parameterCode"],
        "canonicalUnit": screen["canonicalUnit"],
        "dataOriginSummary": screen["dataOriginSummary"],
        "isSyntheticTestData": screen["isSyntheticTestData"],
        "eligibilityCounts": screen["counts"],
        "includedObservations": included,
        "excludedObservations": excluded,
        "outlierFlags": screen["outlierFlags"],
        "directionality": get_directionality(screen["parameterCode"]),
        "groupSummaries": group_info,
        "primaryModelType": primary_model_type,
        "primaryModel": {k: v for k, v in primary_fit.items() if k not in ("residuals", "fitted")},
        "models": models_map,
        "diagnostics": diagnostics,
        "assumptions": assumptions,
        "ecologicalDirection": get_directionality(screen["parameterCode"])["mode"],
        "interpretationCategory": interp_cat,
        "interpretationSummary": interp_summary,
        "causalQualification": causal_qual,
        "timeSeries": time_series,
        "warnings": warnings,
        "limitations": limitations,
        "sensitivityRuns": sensitivity_runs,
    }


def _sanitize_json(obj: Any) -> Any:
    import math
    if isinstance(obj, float):
        return obj if math.isfinite(obj) else None
    if isinstance(obj, dict):
        return {k: _sanitize_json(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_sanitize_json(v) for v in obj]
    if isinstance(obj, tuple):
        return [_sanitize_json(v) for v in obj]
    return obj


def main() -> None:
    try:
        raw = sys.stdin.read()
        req = json.loads(raw) if raw.strip() else {}
        op = req.get("op")
        payload = req.get("payload") or {}
        if op == "status":
            res = op_status(payload)
        elif op == "evaluate":
            res = op_evaluate(payload)
        else:
            raise ValueError(f"Unsupported operation '{op}'.")
        sys.stdout.write(json.dumps({"ok": True, "result": _sanitize_json(res)}, default=str, allow_nan=False))
    except Exception as exc:
        sys.stdout.write(
            json.dumps(
                {
                    "ok": False,
                    "error": {
                        "code": "BACI_ENGINE_ERROR",
                        "message": str(exc),
                        "trace": traceback.format_exc(limit=4),
                    },
                },
                allow_nan=False,
            )
        )
        sys.exit(0)


if __name__ == "__main__":
    main()
