"""Core BACI estimator, group summaries, parameter directionality, and time-series builders."""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

# Parameter-specific ecological directionality (NEVER assume positive = beneficial)
DIRECTIONALITY: Dict[str, Dict[str, Any]] = {
    "do": {
        "mode": "HIGHER_IS_BETTER",
        "label": "Higher dissolved oxygen generally indicates healthier aquatic habitat.",
        "unit": "mg/L",
    },
    "dissolved_oxygen": {
        "mode": "HIGHER_IS_BETTER",
        "label": "Higher dissolved oxygen generally indicates healthier aquatic habitat.",
        "unit": "mg/L",
    },
    "bod": {"mode": "LOWER_IS_BETTER", "label": "Lower BOD generally indicates reduced organic pollution load.", "unit": "mg/L"},
    "cod": {"mode": "LOWER_IS_BETTER", "label": "Lower COD generally indicates reduced chemical oxygen demand.", "unit": "mg/L"},
    "tss": {"mode": "LOWER_IS_BETTER", "label": "Lower TSS generally indicates reduced suspended sediment.", "unit": "mg/L"},
    "turbidity": {"mode": "LOWER_IS_BETTER", "label": "Lower turbidity generally indicates clearer water.", "unit": "NTU"},
    "nitrate": {"mode": "LOWER_IS_BETTER", "label": "Lower nitrate generally reduces eutrophication risk.", "unit": "mg/L"},
    "phosphate": {"mode": "LOWER_IS_BETTER", "label": "Lower phosphate generally reduces algal bloom risk.", "unit": "mg/L"},
    "tn": {"mode": "LOWER_IS_BETTER", "label": "Lower total nitrogen generally reduces nutrient enrichment.", "unit": "mg/L"},
    "tp": {"mode": "LOWER_IS_BETTER", "label": "Lower total phosphorus generally reduces eutrophication risk.", "unit": "mg/L"},
    "ammonia": {"mode": "LOWER_IS_BETTER", "label": "Lower ammonia reduces aquatic toxicity risk.", "unit": "mg/L"},
    "ecoli": {"mode": "LOWER_IS_BETTER", "label": "Lower E. coli generally indicates reduced fecal contamination.", "unit": "CFU/100mL"},
    "pm25": {"mode": "LOWER_IS_BETTER", "label": "Lower PM2.5 generally indicates improved air quality.", "unit": "ug/m3"},
    "pm10": {"mode": "LOWER_IS_BETTER", "label": "Lower PM10 generally indicates improved air quality.", "unit": "ug/m3"},
    "ph": {
        "mode": "OPTIMAL_RANGE",
        "optimalRange": [6.5, 8.5],
        "target": 7.0,
        "label": "pH is evaluated relative to the typical neutral-buffered aquatic range (6.5–8.5); higher is NOT monotonically better.",
        "unit": "pH",
    },
    "temperature": {
        "mode": "CONTEXT_DEPENDENT",
        "label": "Water temperature change is context-dependent and cannot be labeled beneficial without site-specific thermal baselines.",
        "unit": "C",
    },
    "ec": {
        "mode": "CONTEXT_DEPENDENT",
        "label": "Electrical conductivity change is context-dependent (geology, salinity, discharge).",
        "unit": "uS/cm",
    },
    "tds": {
        "mode": "LOWER_IS_BETTER",
        "label": "Lower TDS generally reduces salinity stress in freshwater systems (verify brackish baselines).",
        "unit": "mg/L",
    },
}


def get_directionality(parameter_code: str) -> Dict[str, Any]:
    key = (parameter_code or "").strip().lower()
    return DIRECTIONALITY.get(
        key,
        {
            "mode": "CONTEXT_DEPENDENT",
            "label": "Ecological directionality is not pre-classified for this parameter; interpret sign with domain expertise.",
        },
    )


def summarize_array(values: List[float], uncertainties: Optional[List[Optional[float]]] = None) -> Dict[str, Any]:
    n = len(values)
    if n == 0:
        return {
            "n": 0,
            "mean": None,
            "median": None,
            "sd": None,
            "se": None,
            "iqr": None,
            "min": None,
            "max": None,
            "propagatedMeasurementSe": None,
        }
    arr = np.array(values, dtype=float)
    mean = float(np.mean(arr))
    median = float(np.median(arr))
    sd = float(np.std(arr, ddof=1)) if n > 1 else None
    se = float(sd / math.sqrt(n)) if sd is not None else None
    q1, q3 = np.percentile(arr, [25, 75]) if n > 1 else (arr[0], arr[0])
    prop_se = None
    if uncertainties:
        valid_u = [float(u) for u in uncertainties if u is not None and math.isfinite(float(u)) and float(u) >= 0]
        if len(valid_u) == n:
            prop_se = float(math.sqrt(sum(u * u for u in valid_u)) / n)
    return {
        "n": n,
        "mean": mean,
        "median": median,
        "sd": sd,
        "se": se,
        "iqr": float(q3 - q1) if n > 1 else 0.0,
        "min": float(np.min(arr)),
        "max": float(np.max(arr)),
        "propagatedMeasurementSe": prop_se,
    }


def compute_baci_groups(included: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Compute exact 2x2 cell summaries, deltas, BACI estimate, and measurement-uncertainty propagation."""
    cells: Dict[str, List[Dict[str, Any]]] = {
        "treatment_before": [],
        "treatment_after": [],
        "control_before": [],
        "control_after": [],
    }
    for rec in included:
        grp = "treatment" if rec["siteGroup"] == "TREATMENT" else "control"
        per = "before" if rec["periodRole"] == "BEFORE" else "after"
        cells[f"{grp}_{per}"].append(rec)

    summaries: Dict[str, Dict[str, Any]] = {}
    for k, recs in cells.items():
        s = summarize_array(
            [r["canonicalValue"] for r in recs],
            [r.get("uncertaintySd") for r in recs],
        )
        s["siteCount"] = len(set(r["siteId"] for r in recs))
        s["syntheticCount"] = sum(1 for r in recs if r.get("isSyntheticTestData"))
        summaries[k] = s

    tb = summaries["treatment_before"]
    ta = summaries["treatment_after"]
    cb = summaries["control_before"]
    ca = summaries["control_after"]

    missing_cells = [k for k, v in summaries.items() if v["n"] == 0]
    treatment_delta = (ta["mean"] - tb["mean"]) if (ta["mean"] is not None and tb["mean"] is not None) else None
    control_delta = (ca["mean"] - cb["mean"]) if (ca["mean"] is not None and cb["mean"] is not None) else None
    baci_estimate = (
        (treatment_delta - control_delta)
        if (treatment_delta is not None and control_delta is not None)
        else None
    )

    # Propagated measurement uncertainty across 4 cells if present in all 4 cells
    prop_parts = [tb["propagatedMeasurementSe"], ta["propagatedMeasurementSe"], cb["propagatedMeasurementSe"], ca["propagatedMeasurementSe"]]
    propagated_baci_unc = (
        float(math.sqrt(sum(p * p for p in prop_parts)))
        if all(p is not None for p in prop_parts)
        else None
    )

    # Relative change vs treatment baseline (only meaningful when |tb_mean| > epsilon)
    relative_change_pct = None
    if baci_estimate is not None and tb["mean"] is not None and abs(tb["mean"]) > 1e-6:
        relative_change_pct = float((baci_estimate / abs(tb["mean"])) * 100.0)

    # Expected counterfactual after value: T_before + (C_after - C_before)
    counterfactual_after = (
        float(tb["mean"] + control_delta)
        if (tb["mean"] is not None and control_delta is not None)
        else None
    )

    all_sites = sorted(set(r["siteId"] for r in included))
    treatment_sites = sorted(set(r["siteId"] for r in included if r["siteGroup"] == "TREATMENT"))
    control_sites = sorted(set(r["siteId"] for r in included if r["siteGroup"] == "CONTROL"))

    return {
        "cells": summaries,
        "missingCells": missing_cells,
        "treatmentDelta": treatment_delta,
        "controlDelta": control_delta,
        "baciEstimate": baci_estimate,
        "relativeChangePct": relative_change_pct,
        "counterfactualTreatmentAfter": counterfactual_after,
        "propagatedMeasurementUncertaintySe": propagated_baci_unc,
        "siteCounts": {
            "total": len(all_sites),
            "treatment": len(treatment_sites),
            "control": len(control_sites),
            "treatmentSiteIds": treatment_sites,
            "controlSiteIds": control_sites,
        },
        "balanceRatio": (
            float(min(tb["n"], ta["n"], cb["n"], ca["n"]) / max(tb["n"], ta["n"], cb["n"], ca["n"]))
            if max(tb["n"], ta["n"], cb["n"], ca["n"]) > 0
            else 0.0
        ),
    }


def interpret_baci_result(
    parameter_code: str,
    baci_estimate: Optional[float],
    ci_lower: Optional[float],
    ci_upper: Optional[float],
    p_value: Optional[float],
    group_info: Dict[str, Any],
    alpha: float = 0.05,
    spillover_risk: str = "LOW",
    parallel_trends_status: str = "NOT_ASSESSED",
) -> Tuple[str, str, str]:
    """Produce scientifically cautious interpretation category, summary, and causal qualification."""
    if baci_estimate is None:
        return (
            "INSUFFICIENT_DATA",
            "BACI estimate could not be calculated because one or more Treatment/Control × Before/After cells lack eligible observations.",
            "NO_CAUSAL_CLAIM_POSSIBLE",
        )

    dir_info = get_directionality(parameter_code)
    mode = dir_info["mode"]
    sig = p_value is not None and p_value < alpha
    ci_excludes_zero = ci_lower is not None and ci_upper is not None and (ci_lower > 0 or ci_upper < 0)

    if mode == "OPTIMAL_RANGE":
        tb_mean = group_info["cells"]["treatment_before"]["mean"]
        ta_mean = group_info["cells"]["treatment_after"]["mean"]
        target = float(dir_info.get("target", 7.0))
        lo, hi = dir_info.get("optimalRange", [6.5, 8.5])
        if sig and ci_excludes_zero:
            if tb_mean is not None and ta_mean is not None:
                dist_before = abs(tb_mean - target)
                dist_after = abs(ta_mean - target)
                if dist_after < dist_before and lo <= ta_mean <= hi:
                    cat = "STATISTICALLY_SUPPORTED_MOVEMENT_TOWARD_OPTIMAL_RANGE"
                    msg = f"Observed BACI shift of {baci_estimate:+.3f} pH units moved treatment mean toward the typical optimal range ({lo}–{hi})."
                elif lo <= ta_mean <= hi:
                    cat = "OBSERVED_SHIFT_WITHIN_OPTIMAL_RANGE"
                    msg = f"Observed BACI shift of {baci_estimate:+.3f} pH units occurred while post-intervention mean remained within {lo}–{hi}."
                else:
                    cat = "STATISTICALLY_SUPPORTED_SHIFT_OUTSIDE_OPTIMAL_RANGE"
                    msg = f"Observed BACI shift of {baci_estimate:+.3f} pH units moved treatment mean away from the typical {lo}–{hi} range."
            else:
                cat = "DIRECTION_REQUIRES_DOMAIN_REVIEW"
                msg = f"Observed BACI shift of {baci_estimate:+.3f} pH units; inspect proximity to neutral range ({lo}–{hi})."
        else:
            cat = "INCONCLUSIVE_NOT_SIGNIFICANT"
            msg = f"Estimated BACI shift is {baci_estimate:+.3f} pH units, but the 95% confidence interval spans zero (no statistically conclusive change at alpha={alpha})."
    elif mode == "CONTEXT_DEPENDENT":
        if sig and ci_excludes_zero:
            cat = "STATISTICALLY_SUPPORTED_CHANGE_CONTEXT_DEPENDENT"
            msg = f"Observed BACI change of {baci_estimate:+.3f} is statistically distinguishable from zero, but ecological benefit/harm depends on local baselines."
        else:
            cat = "INCONCLUSIVE_NOT_SIGNIFICANT"
            msg = f"Estimated BACI change of {baci_estimate:+.3f} is not statistically distinguishable from zero at alpha={alpha}."
    else:
        beneficial_sign = 1.0 if mode == "HIGHER_IS_BETTER" else -1.0
        if not sig or not ci_excludes_zero:
            cat = "INCONCLUSIVE_NOT_SIGNIFICANT"
            msg = (
                f"Estimated BACI difference is {baci_estimate:+.3f} ({dir_info.get('unit', '')}), "
                f"but uncertainty spans zero (p={p_value:.4g} vs alpha={alpha}). "
                "Do not interpret non-significance as proof of zero intervention effect."
            )
        elif baci_estimate * beneficial_sign > 0:
            cat = "ASSOCIATED_IMPROVEMENT"
            msg = (
                f"Relative to the control change, the treatment group shifted by {baci_estimate:+.3f} ({dir_info.get('unit', '')}), "
                f"consistent with potential improvement ({dir_info['label']})"
            )
        else:
            cat = "ASSOCIATED_DETERIORATION"
            msg = (
                f"Relative to the control change, the treatment group shifted by {baci_estimate:+.3f} ({dir_info.get('unit', '')}), "
                f"opposite the expected improvement direction ({dir_info['label']})"
            )

    # Strict causal qualification (NEVER claim definitive proof!)
    if spillover_risk in ("HIGH", "CONFIRMED_DOWNSTREAM_SPILLOVER") or parallel_trends_status == "DIVERGENCE_DETECTED":
        qual = "OBSERVATIONAL_WITH_MAJOR_ASSUMPTION_CONCERNS"
    elif parallel_trends_status == "INSUFFICIENT_PRE_PERIOD_DATA":
        qual = "QUASI_EXPERIMENTAL_PRE_TRENDS_UNVERIFIED"
    else:
        qual = "QUASI_EXPERIMENTAL_ASSOCIATION_NOT_PROOF"

    return cat, msg, qual


def build_time_series(included: List[Dict[str, Any]], freq: str = "W") -> Dict[str, Any]:
    """Aggregate included observations into regular time bins WITHOUT filling gaps with zero."""
    if not included:
        return {"frequency": freq, "buckets": [], "gapCount": 0}

    df = pd.DataFrame(included)
    df["dt"] = pd.to_datetime(df["measuredAtUtc"], utc=True).dt.tz_localize(None)
    freq_map = {"D": "1D", "W": "1W", "M": "1MS", "Q": "1QS"}
    pd_freq = freq_map.get(freq.upper(), "1W")
    if pd_freq == "1W":
        df["bucket"] = df["dt"].dt.to_period("W-SUN").dt.start_time
    else:
        df["bucket"] = df["dt"].dt.to_period(pd_freq.replace("1", "").replace("MS", "M").replace("QS", "Q")).dt.start_time

    # Build full timeline index to expose explicit missing-data gaps
    min_b = df["bucket"].min()
    max_b = df["bucket"].max()
    if pd_freq == "1D":
        full_idx = pd.date_range(min_b, max_b, freq="D")
    elif pd_freq == "1MS":
        full_idx = pd.date_range(min_b, max_b, freq="MS")
    elif pd_freq == "1QS":
        full_idx = pd.date_range(min_b, max_b, freq="QS")
    else:
        full_idx = pd.date_range(min_b, max_b, freq="W-MON")

    buckets: List[Dict[str, Any]] = []
    gap_count = 0

    for b_ts in full_idx:
        b_iso = b_ts.strftime("%Y-%m-%d")
        sub = df[df["bucket"] == b_ts]
        t_vals = sub[sub["siteGroup"] == "TREATMENT"]["canonicalValue"].tolist()
        c_vals = sub[sub["siteGroup"] == "CONTROL"]["canonicalValue"].tolist()
        period_roles = sorted(set(sub["periodRole"].tolist())) if len(sub) > 0 else []

        def _ci_stats(vals: List[float]) -> Dict[str, Any]:
            if not vals:
                return {"n": 0, "mean": None, "sd": None, "ciLow": None, "ciHigh": None}
            a = np.array(vals, dtype=float)
            m = float(np.mean(a))
            if len(a) > 1:
                sd = float(np.std(a, ddof=1))
                se = sd / math.sqrt(len(a))
                return {"n": len(a), "mean": m, "sd": sd, "ciLow": m - 1.96 * se, "ciHigh": m + 1.96 * se}
            return {"n": 1, "mean": m, "sd": None, "ciLow": m, "ciHigh": m}

        if len(t_vals) == 0 or len(c_vals) == 0:
            gap_count += 1

        buckets.append({
            "bucket": b_iso,
            "periodRole": period_roles[0] if len(period_roles) == 1 else ("MIXED" if period_roles else "GAP"),
            "treatment": _ci_stats(t_vals),
            "control": _ci_stats(c_vals),
            "isMissingBoth": len(t_vals) == 0 and len(c_vals) == 0,
            "isMissingOneGroup": (len(t_vals) == 0) ^ (len(c_vals) == 0),
        })

    return {
        "frequency": freq.upper(),
        "buckets": buckets,
        "gapCount": gap_count,
        "totalBuckets": len(buckets),
    }
