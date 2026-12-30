"""Assumption diagnostics (parallel trends, spillover, comparability, confounders, missingness)."""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

import numpy as np
from scipy import stats


def assess_parallel_trends(included: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Pre-intervention differential linear slope test: y ~ time + treated + time*treated.

    IMPORTANT: Non-significance (p >= 0.05) NEVER proves parallel trends!
    """
    pre = [r for r in included if r["periodRole"] == "BEFORE"]
    t_pre = [r for r in pre if r["siteGroup"] == "TREATMENT"]
    c_pre = [r for r in pre if r["siteGroup"] == "CONTROL"]

    t_times = len(set(r["epochSeconds"] for r in t_pre))
    c_times = len(set(r["epochSeconds"] for r in c_pre))

    if len(t_pre) < 4 or len(c_pre) < 4 or t_times < 3 or c_times < 3:
        return {
            "assumptionCode": "PARALLEL_TRENDS",
            "title": "Pre-intervention Parallel Trends",
            "status": "INSUFFICIENT_PRE_PERIOD_DATA",
            "evidenceSummary": (
                f"Pre-period has {len(t_pre)} treatment ({t_times} unique timestamps) and {len(c_pre)} control "
                f"({c_times} unique timestamps) observations; at least 4 observations and 3 distinct timestamps per group are needed."
            ),
            "metrics": {
                "treatmentPreN": len(t_pre),
                "controlPreN": len(c_pre),
                "treatmentUniqueTimes": t_times,
                "controlUniqueTimes": c_times,
            },
            "limitations": [
                "Parallel trends could not be formally tested due to limited pre-intervention time points.",
                "Even with adequate data, statistical non-significance does not prove parallel trends.",
            ],
        }

    # Scale time to days relative to earliest pre-period timestamp for numerical conditioning
    t0 = min(r["epochSeconds"] for r in pre)
    days = np.array([(r["epochSeconds"] - t0) / 86400.0 for r in pre], dtype=float)
    treated = np.array([1.0 if r["siteGroup"] == "TREATMENT" else 0.0 for r in pre], dtype=float)
    y = np.array([float(r["canonicalValue"]) for r in pre], dtype=float)

    X = np.column_stack([np.ones(len(y)), days, treated, days * treated])
    if int(np.linalg.matrix_rank(X)) < 4:
        return {
            "assumptionCode": "PARALLEL_TRENDS",
            "title": "Pre-intervention Parallel Trends",
            "status": "INSUFFICIENT_PRE_PERIOD_DATA",
            "evidenceSummary": "Pre-intervention design matrix is rank-deficient for testing differential slopes.",
            "metrics": {},
            "limitations": ["Provide non-collinear pre-intervention timestamps in both groups."],
        }

    XtX_inv = np.linalg.inv(X.T @ X)
    beta = XtX_inv @ (X.T @ y)
    resid = y - X @ beta
    df = len(y) - 4

    # HC3 robust SE for differential slope
    h = np.sum((X @ XtX_inv) * X, axis=1)
    w = (resid / np.maximum(1.0 - h, 1e-4)) ** 2
    cov_hc3 = XtX_inv @ (X.T @ (X * w[:, None])) @ XtX_inv
    slope_diff = float(beta[3])
    slope_se = float(math.sqrt(max(0.0, cov_hc3[3, 3])))
    t_stat = float(slope_diff / slope_se) if slope_se > 1e-12 else 0.0
    p_val = float(2.0 * stats.t.sf(abs(t_stat), max(1, df))) if df >= 1 else 1.0

    # Also run a placebo mid-point DiD inside the pre-period
    med_day = float(np.median(days))
    post_placebo = (days >= med_day).astype(float)
    placebo_p = None
    placebo_est = None
    Xp = np.column_stack([np.ones(len(y)), treated, post_placebo, treated * post_placebo])
    if int(np.linalg.matrix_rank(Xp)) == 4 and df >= 1:
        Xp_inv = np.linalg.inv(Xp.T @ Xp)
        bp = Xp_inv @ (Xp.T @ y)
        rp = y - Xp @ bp
        s2p = float((rp @ rp) / max(1, len(y) - 4))
        sep = math.sqrt(max(0.0, s2p * Xp_inv[3, 3]))
        placebo_est = float(bp[3])
        placebo_p = float(2.0 * stats.t.sf(abs(placebo_est / sep), max(1, len(y) - 4))) if sep > 1e-12 else None

    if p_val < 0.05:
        status = "DIVERGENCE_DETECTED"
        summary = (
            f"Pre-intervention slopes differ between treatment and control ({slope_diff:+.4g} units/day, "
            f"SE={slope_se:.4g}, p={p_val:.4g}). This challenges the parallel-trends assumption; interpret BACI cautiously."
        )
    else:
        status = "NO_STRONG_DIVERGENCE_DETECTED"
        summary = (
            f"Differential pre-intervention slope is {slope_diff:+.4g} units/day (SE={slope_se:.4g}, p={p_val:.4g}). "
            "No strong divergence detected, though non-significance does NOT prove the parallel-trends assumption holds."
        )

    return {
        "assumptionCode": "PARALLEL_TRENDS",
        "title": "Pre-intervention Parallel Trends",
        "status": status,
        "evidenceSummary": summary,
        "metrics": {
            "controlSlopePerDay": float(beta[1]),
            "treatmentSlopePerDay": float(beta[1] + beta[3]),
            "differentialSlopePerDay": slope_diff,
            "differentialSlopeSe": slope_se,
            "pValue": p_val,
            "placeboMidpointEstimate": placebo_est,
            "placeboMidpointPValue": placebo_p,
        },
        "limitations": [
            "Non-significance (p >= 0.05) never proves parallel trends; low power or non-linear trajectories can mask divergence.",
            "Unobserved shocks occurring at intervention onset cannot be ruled out by pre-period trend checks alone.",
        ],
    }


def build_assumption_assessments(
    included: List[Dict[str, Any]],
    excluded: List[Dict[str, Any]],
    group_info: Dict[str, Any],
    diagnostics: Dict[str, Any],
    connectivity_context: Optional[Dict[str, Any]] = None,
    confounders: Optional[List[Dict[str, Any]]] = None,
    is_synthetic: bool = False,
) -> List[Dict[str, Any]]:
    assessments: List[Dict[str, Any]] = []

    # 1. Parallel trends
    assessments.append(assess_parallel_trends(included))

    # 2. Spillover / SUTVA check (F04 hydrological connectivity)
    conn = connectivity_context or {}
    downstream_controls = conn.get("controlDownstreamOfTreatment") or []
    shared_watershed = conn.get("sharedWatershedControls") or []
    if len(downstream_controls) > 0:
        spill_status = "CONFIRMED_DOWNSTREAM_SPILLOVER"
        spill_summary = (
            f"F04 hydrological connectivity flags {len(downstream_controls)} control site(s) downstream of treatment "
            f"({', '.join(downstream_controls)}). Potential spillover violates SUTVA / control independence."
        )
        spill_lim = ["Downstream control sites can receive treated water or altered pollutant loads.", "Consider selecting independent upstream or paired-watershed control sites."]
    elif len(shared_watershed) > 0:
        spill_status = "HIGH_RISK_SHARED_WATERSHED"
        spill_summary = f"Control site(s) ({', '.join(shared_watershed)}) share a watershed with treatment; verify absence of flow mixing."
        spill_lim = ["Shared hydrological basin increases risk of unobserved connectivity or shared local shocks."]
    elif conn.get("hasF04ConnectivityEvidence"):
        spill_status = "NO_CONNECTIVITY_FLAGGED"
        spill_summary = "Linked F04 hydrological connectivity check shows no downstream linkage from treatment to control sites."
        spill_lim = ["Absence of surface DEM connectivity does not exclude subsurface groundwater or atmospheric spillover."]
    else:
        spill_status = "UNASSESSED_NO_F04_LINK"
        spill_summary = "No F04 hydrological connectivity analysis is linked to this evaluation; spillover risk remains unverified."
        spill_lim = ["Link an F04 watershed connectivity run or document hydrological independence manually."]

    assessments.append({
        "assumptionCode": "SUTVA_SPILLOVER",
        "title": "No Spillover / Control Independence (F04 Check)",
        "status": spill_status,
        "evidenceSummary": spill_summary,
        "metrics": {
            "downstreamControlSiteIds": downstream_controls,
            "sharedWatershedControlSiteIds": shared_watershed,
            "hasF04ConnectivityEvidence": bool(conn.get("hasF04ConnectivityEvidence")),
        },
        "limitations": spill_lim,
    })

    # 3. Sample balance & missingness
    balance = group_info.get("balanceRatio", 0.0)
    miss_cells = group_info.get("missingCells", [])
    if miss_cells:
        miss_status = "CRITICAL_MISSING_CELLS"
        miss_msg = f"Missing observations in cell(s): {', '.join(miss_cells)}. Missing data are never filled with zeros."
    elif balance < 0.4:
        miss_status = "IMBALANCED_DESIGN"
        miss_msg = f"Substantial sample-size imbalance across 2×2 cells (min/max ratio={balance:.2f})."
    else:
        miss_status = "ADEQUATE_BALANCE"
        miss_msg = f"All 4 BACI cells populated with min/max sample ratio={balance:.2f} ({len(excluded)} excluded records documented)."

    assessments.append({
        "assumptionCode": "MISSINGNESS_BALANCE",
        "title": "Cell Completeness & Balance",
        "status": miss_status,
        "evidenceSummary": miss_msg,
        "metrics": {
            "balanceRatio": balance,
            "missingCells": miss_cells,
            "includedCount": len(included),
            "excludedCount": len(excluded),
        },
        "limitations": ["Missing sampling intervals are preserved as gaps and never imputed as zero."],
    })

    # 4. Autocorrelation / repeated measures
    if diagnostics.get("status") == "COMPUTED":
        ac = diagnostics.get("lag1Autocorrelation")
        ac_concern = diagnostics.get("autocorrelationConcern", False)
        assessments.append({
            "assumptionCode": "TEMPORAL_AUTOCORRELATION",
            "title": "Within-Site Temporal Independence",
            "status": "AUTOCORRELATION_DETECTED" if ac_concern else "LOW_LAG1_AUTOCORRELATION",
            "evidenceSummary": (
                f"Within-site lag-1 residual correlation r={ac:.3f}" if ac is not None else "Insufficient sequential pairs for lag-1 autocorrelation."
            ) + ("; prefer cluster-robust or mixed-effects inference." if ac_concern else "."),
            "metrics": {
                "durbinWatson": diagnostics.get("durbinWatsonWithinSite"),
                "lag1Autocorrelation": ac,
                "normalityConcern": diagnostics.get("normalityConcern"),
                "heteroskedasticityConcern": diagnostics.get("heteroskedasticityConcern"),
            },
            "limitations": ["High-frequency monitoring can exhibit seasonal or serial autocorrelation beyond lag-1."],
        })

    # 5. Confounders documentation
    conf_list = confounders or []
    assessments.append({
        "assumptionCode": "CONFOUNDERS",
        "title": "Documented Confounders & External Shocks",
        "status": "DOCUMENTED_CONFOUNDERS_PRESENT" if conf_list else "UNASSESSED_CONFOUNDERS",
        "evidenceSummary": (
            f"{len(conf_list)} potential confounder(s) documented (e.g., rainfall anomalies, upstream discharges, seasonality)."
            if conf_list
            else "No external confounders recorded; unobserved time-varying confounders may still bias BACI estimates."
        ),
        "metrics": {"confounderCount": len(conf_list)},
        "limitations": [c.get("note", str(c)) if isinstance(c, dict) else str(c) for c in conf_list] or [
            "BACI cannot automatically rule out concurrent rainfall, industrial discharge, or policy shocks."
        ],
    })

    # 6. Data origin & synthetic safeguard
    if is_synthetic:
        assessments.append({
            "assumptionCode": "DATA_ORIGIN",
            "title": "Data Origin & Real-World Validity",
            "status": "SYNTHETIC_TEST_DATA_ONLY",
            "evidenceSummary": "Evaluation includes synthetic test observations. Outputs validate software math only and must NOT be cited as real-world intervention impact.",
            "metrics": {"isSyntheticTestData": True},
            "limitations": ["Replace synthetic records with QA/QC-validated field measurements before making environmental policy decisions."],
        })

    return assessments
