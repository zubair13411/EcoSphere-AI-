"""Sensitivity analysis suite comparing BACI stability across analytical decisions."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from .baci_core import compute_baci_groups
from .eligibility import screen_observations
from .statistical_models import (
    fit_cluster_robust_did,
    fit_four_cell_welch,
    fit_lmm_random_intercept,
    fit_ols_did_hc3,
)


def run_sensitivity_suite(
    observations: List[Dict[str, Any]],
    site_assignments: Dict[str, Dict[str, Any]],
    study_periods: Dict[str, Any],
    parameter_code: str,
    target_unit: str,
    base_options: Dict[str, Any],
    primary_estimate: Optional[float],
    primary_model_type: str,
    scenarios: Optional[List[Dict[str, Any]]] = None,
) -> List[Dict[str, Any]]:
    """Run deterministic sensitivity variants and compare direction/magnitude vs primary result."""
    results: List[Dict[str, Any]] = []

    def _sign(val: Optional[float]) -> int:
        if val is None or abs(val) < 1e-12:
            return 0
        return 1 if val > 0 else -1

    base_screen = screen_observations(observations, site_assignments, study_periods, parameter_code, target_unit, base_options)
    base_included = base_screen["included"]
    base_groups = compute_baci_groups(base_included)

    def _record(label: str, stype: str, config: Dict[str, Any], fit: Dict[str, Any], inc_n: int) -> None:
        est = fit.get("estimate")
        delta = (est - primary_estimate) if (est is not None and primary_estimate is not None) else None
        consistent = (_sign(est) == _sign(primary_estimate)) if (est is not None and primary_estimate is not None) else None
        results.append({
            "scenarioLabel": label,
            "scenarioType": stype,
            "config": config,
            "estimate": est,
            "standardError": fit.get("standardError"),
            "ciLower95": fit.get("ciLower95"),
            "ciUpper95": fit.get("ciUpper95"),
            "pValue": fit.get("pValue"),
            "deltaFromPrimary": delta,
            "directionConsistent": consistent,
            "includedN": inc_n,
            "status": fit.get("status", "UNKNOWN"),
            "details": fit,
        })

    # Built-in model comparison variants
    welch = fit_four_cell_welch(base_groups)
    ols = fit_ols_did_hc3(base_included)
    cr1 = fit_cluster_robust_did(base_included)
    lmm = fit_lmm_random_intercept(base_included)
    _record("Model: Independent 4-Cell Welch", "MODEL_SPECIFICATION", {"model": "BACI_FOUR_CELL_WELCH"}, welch, len(base_included))
    _record("Model: OLS DiD (HC3 Robust SE)", "MODEL_SPECIFICATION", {"model": "OLS_DID_HC3"}, ols, len(base_included))
    if cr1.get("status") == "COMPUTED":
        _record("Model: Cluster-Robust DiD (CR1)", "MODEL_SPECIFICATION", {"model": "CLUSTER_ROBUST_DID"}, cr1, len(base_included))
    if lmm.get("status") == "COMPUTED":
        _record("Model: Linear Mixed-Effects (REML)", "MODEL_SPECIFICATION", {"model": "LMM_RANDOM_INTERCEPT"}, lmm, len(base_included))

    # Built-in IQR outlier exclusion check
    iqr_opts = {**base_options, "outlierMethod": "IQR", "outlierThreshold": 1.5}
    iqr_screen = screen_observations(observations, site_assignments, study_periods, parameter_code, target_unit, iqr_opts)
    iqr_fit = fit_ols_did_hc3(iqr_screen["included"])
    _record("Outliers: Exclude 1.5×IQR per cell", "OUTLIER_EXCLUSION", {"outlierMethod": "IQR", "threshold": 1.5}, iqr_fit, len(iqr_screen["included"]))

    # Built-in drop-transition check (if transitionPeriods were configured)
    if study_periods.get("transitionPeriods"):
        no_tr_periods = {**study_periods, "transitionPeriods": []}
        tr_screen = screen_observations(observations, site_assignments, no_tr_periods, parameter_code, target_unit, base_options)
        tr_fit = fit_ols_did_hc3(tr_screen["included"])
        _record("Window: Retain Transition Observations", "TRANSITION_INCLUSION", {"dropTransition": False}, tr_fit, len(tr_screen["included"]))

    # Built-in drop-one control site sensitivity when >= 2 control sites exist
    ctrl_sites = base_groups["siteCounts"]["controlSiteIds"]
    if len(ctrl_sites) >= 2:
        for cid in ctrl_sites:
            sub_assign = {k: v for k, v in site_assignments.items() if k != cid}
            sub_screen = screen_observations(observations, sub_assign, study_periods, parameter_code, target_unit, base_options)
            sub_fit = fit_ols_did_hc3(sub_screen["included"])
            _record(f"Leave-One-Control-Out: drop {cid}", "DROP_CONTROL_SITE", {"droppedSiteId": cid}, sub_fit, len(sub_screen["included"]))

    # Custom user-specified scenarios (e.g., alternative time windows, exclude warnings)
    for sc in scenarios or []:
        label = str(sc.get("label") or "Custom sensitivity")
        stype = str(sc.get("scenarioType") or "CUSTOM")
        sc_periods = sc.get("studyPeriods") or study_periods
        sc_opts = {**base_options, **(sc.get("options") or {})}
        try:
            sc_screen = screen_observations(observations, site_assignments, sc_periods, parameter_code, target_unit, sc_opts)
            sc_fit = fit_ols_did_hc3(sc_screen["included"])
            _record(label, stype, {"options": sc_opts, "studyPeriods": sc_periods}, sc_fit, len(sc_screen["included"]))
        except ValueError as exc:
            results.append({
                "scenarioLabel": label,
                "scenarioType": stype,
                "config": sc,
                "estimate": None,
                "standardError": None,
                "ciLower95": None,
                "ciUpper95": None,
                "pValue": None,
                "deltaFromPrimary": None,
                "directionConsistent": None,
                "includedN": 0,
                "status": "INVALID_CONFIGURATION",
                "details": {"error": str(exc)},
            })

    return results
