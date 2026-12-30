from __future__ import annotations

import copy
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from scipy.optimize import minimize

from swmm_runner import run_swmm_simulation


def _parse_ts(ts: str) -> float:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()


def _align_series(
    sim_ts: List[str],
    sim_vals: List[float],
    obs_records: List[Dict[str, Any]],
    period_start: Optional[str] = None,
    period_end: Optional[str] = None,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Interpolate simulated values onto observed timestamps within optional [start, end] window."""
    sim_t = np.array([_parse_ts(t) for t in sim_ts], dtype=float)
    sim_y = np.array(sim_vals, dtype=float)

    t_min = _parse_ts(period_start) if period_start else sim_t[0]
    t_max = _parse_ts(period_end) if period_end else sim_t[-1]

    obs_t_list: List[float] = []
    obs_y_list: List[float] = []
    for r in obs_records:
        try:
            t_val = _parse_ts(r["timestamp"])
            y_val = float(r["value"])
            if np.isfinite(y_val) and t_min <= t_val <= t_max and sim_t[0] <= t_val <= sim_t[-1]:
                obs_t_list.append(t_val)
                obs_y_list.append(y_val)
        except Exception:
            continue

    if len(obs_t_list) == 0:
        return np.array([]), np.array([]), np.array([]), np.array([])

    obs_t = np.array(obs_t_list, dtype=float)
    obs_y = np.array(obs_y_list, dtype=float)
    order = np.argsort(obs_t)
    obs_t = obs_t[order]
    obs_y = obs_y[order]
    sim_interp = np.interp(obs_t, sim_t, sim_y)
    return obs_t, obs_y, sim_interp, sim_t


def compute_goodness_of_fit(
    obs_t: np.ndarray,
    obs_y: np.ndarray,
    sim_y: np.ndarray,
) -> Dict[str, Any]:
    """Compute RMSE, MAE, NSE, R2, PBIAS, peak-flow error, timing error with applicability checks."""
    n = int(len(obs_y))
    notes: List[str] = []

    if n < 2:
        return {
            "observationCount": n,
            "rmse": None,
            "mae": None,
            "nse": None,
            "rSquared": None,
            "percentBias": None,
            "peakFlowErrorPct": None,
            "timingErrorMinutes": None,
            "applicabilityNotes": [
                "Fewer than 2 time-aligned observations; error metrics cannot be computed reliably."
            ],
        }

    diff = sim_y - obs_y
    rmse = round(float(np.sqrt(np.mean(diff ** 2))), 5)
    mae = round(float(np.mean(np.abs(diff))), 5)

    obs_sum = float(np.sum(obs_y))
    pbias = round(float(np.sum(diff) / obs_sum * 100.0), 3) if abs(obs_sum) > 1e-9 else None
    if pbias is None:
        notes.append("Percent bias omitted because observed sum is zero.")

    obs_var = float(np.sum((obs_y - np.mean(obs_y)) ** 2))
    nse: Optional[float] = None
    r2: Optional[float] = None
    if n < 3 or obs_var <= 1e-12:
        notes.append(
            "NSE and R-squared omitted: requires >= 3 observations and non-zero observed variance."
        )
    else:
        nse = round(float(1.0 - (np.sum(diff ** 2) / obs_var)), 4)
        if np.std(sim_y) <= 1e-12:
            notes.append("R-squared omitted because simulated series has zero variance.")
        else:
            corr = float(np.corrcoef(obs_y, sim_y)[0, 1])
            r2 = round(corr ** 2, 4)

    obs_peak_idx = int(np.argmax(obs_y))
    sim_peak_idx = int(np.argmax(sim_y))
    obs_peak = float(obs_y[obs_peak_idx])
    sim_peak = float(sim_y[sim_peak_idx])
    peak_err_pct = round(((sim_peak - obs_peak) / obs_peak) * 100.0, 3) if abs(obs_peak) > 1e-9 else None
    timing_err_min = round(float((obs_t[sim_peak_idx] - obs_t[obs_peak_idx]) / 60.0), 2)

    return {
        "observationCount": n,
        "rmse": rmse,
        "mae": mae,
        "nse": nse,
        "rSquared": r2,
        "percentBias": pbias,
        "peakFlowErrorPct": peak_err_pct,
        "timingErrorMinutes": timing_err_min,
        "applicabilityNotes": notes,
    }


def run_calibration(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Calibrate bounded SWMM parameters against time-aligned observed flow or node depth."""
    obs_records = payload.get("observationRecords") or []
    target_var = str(payload.get("targetVariable") or "OUTFALL_FLOW_CMS")
    params_to_cal = payload.get("calibrateParameters") or ["curveNumberDelta", "conduitRoughnessMultiplier"]
    cal_period = payload.get("calibrationPeriod") or {}
    period_start = cal_period.get("startIso")
    period_end = cal_period.get("endIso")
    max_iter = min(25, max(5, int(payload.get("maxIterations") or 14)))

    if len(obs_records) < 3:
        return {
            "status": "INSUFFICIENT_DATA",
            "metrics": compute_goodness_of_fit(np.array([]), np.array([]), np.array([])),
            "initialParameters": {},
            "optimizedParameters": {},
            "iterations": [],
            "limitations": ["Calibration requires at least 3 time-aligned field observations."],
        }

    allowed = {
        "curveNumberDelta": (-15.0, 15.0, 0.0),
        "imperviousPctDelta": (-25.0, 25.0, 0.0),
        "conduitRoughnessMultiplier": (0.5, 2.0, 1.0),
    }
    selected = [p for p in params_to_cal if p in allowed]
    if not selected:
        raise ValueError("No valid calibratable parameters selected. Supported: curveNumberDelta, imperviousPctDelta, conduitRoughnessMultiplier.")

    x0 = np.array([allowed[p][2] for p in selected], dtype=float)
    bounds = [(allowed[p][0], allowed[p][1]) for p in selected]

    iterations: List[Dict[str, Any]] = []

    def evaluate(vec: np.ndarray) -> float:
        sim_payload = copy.deepcopy(payload["simulationInput"])
        scen = sim_payload.setdefault("scenario", {})
        ov = dict(scen.get("parameterOverrides") or {})
        param_dict: Dict[str, float] = {}
        for i, pname in enumerate(selected):
            lo, hi, _ = allowed[pname]
            clamped = float(max(lo, min(hi, vec[i])))
            ov[pname] = round(clamped, 4)
            param_dict[pname] = round(clamped, 4)
        scen["parameterOverrides"] = ov

        out = run_swmm_simulation(sim_payload)
        ts = out["results"]["timeSeries"]
        sim_vals = ts["maxNodeDepthM"] if target_var == "MAX_NODE_DEPTH_M" else ts["outfallDischargeCms"]
        obs_t, obs_y, sim_y, _ = _align_series(ts["timestamps"], sim_vals, obs_records, period_start, period_end)
        if len(obs_y) < 3:
            raise ValueError("Fewer than 3 observations fall inside the simulation/calibration time window.")
        rmse = float(np.sqrt(np.mean((sim_y - obs_y) ** 2)))
        iterations.append({
            "iteration": len(iterations) + 1,
            "objectiveRmse": round(rmse, 5),
            "params": param_dict,
        })
        return rmse

    res = minimize(evaluate, x0, method="Powell", bounds=bounds, options={"maxfev": max_iter, "ftol": 1e-4})

    best_vec = res.x
    best_params = {
        pname: round(float(max(allowed[pname][0], min(allowed[pname][1], best_vec[i]))), 4)
        for i, pname in enumerate(selected)
    }

    # Final evaluation with optimal parameters
    final_payload = copy.deepcopy(payload["simulationInput"])
    scen = final_payload.setdefault("scenario", {})
    ov = dict(scen.get("parameterOverrides") or {})
    ov.update(best_params)
    scen["parameterOverrides"] = ov
    final_out = run_swmm_simulation(final_payload)
    ts = final_out["results"]["timeSeries"]
    sim_vals = ts["maxNodeDepthM"] if target_var == "MAX_NODE_DEPTH_M" else ts["outfallDischargeCms"]
    obs_t, obs_y, sim_y, _ = _align_series(ts["timestamps"], sim_vals, obs_records, period_start, period_end)
    metrics = compute_goodness_of_fit(obs_t, obs_y, sim_y)

    return {
        "status": "COMPLETED",
        "initialParameters": {p: allowed[p][2] for p in selected},
        "optimizedParameters": best_params,
        "iterations": iterations[:30],
        "metrics": metrics,
        "limitations": [
            "Calibration fit was evaluated on the calibration period only; independent validation on a disjoint observation period is required before claiming INDEPENDENTLY_VALIDATED status."
        ],
    }


def run_independent_validation(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Evaluate model against an observation window strictly disjoint from any calibration period."""
    obs_records = payload.get("observationRecords") or []
    target_var = str(payload.get("targetVariable") or "OUTFALL_FLOW_CMS")
    cal_period = payload.get("calibrationPeriod")
    val_period = payload.get("validationPeriod") or {}
    val_start = val_period.get("startIso")
    val_end = val_period.get("endIso")

    if not val_start or not val_end:
        raise ValueError("Validation requires explicit validationPeriod {startIso, endIso}.")

    is_disjoint = True
    limitations: List[str] = []
    if cal_period and cal_period.get("startIso") and cal_period.get("endIso"):
        cs = _parse_ts(cal_period["startIso"])
        ce = _parse_ts(cal_period["endIso"])
        vs = _parse_ts(val_start)
        ve = _parse_ts(val_end)
        if not (ve < cs or vs > ce):
            is_disjoint = False
            limitations.append(
                "Validation period overlaps calibration period; cannot grant INDEPENDENTLY_VALIDATED status."
            )

    out = run_swmm_simulation(payload["simulationInput"])
    ts = out["results"]["timeSeries"]
    sim_vals = ts["maxNodeDepthM"] if target_var == "MAX_NODE_DEPTH_M" else ts["outfallDischargeCms"]
    obs_t, obs_y, sim_y, _ = _align_series(ts["timestamps"], sim_vals, obs_records, val_start, val_end)
    metrics = compute_goodness_of_fit(obs_t, obs_y, sim_y)

    if len(obs_y) < 3:
        limitations.append("Validation period contains fewer than 3 time-aligned observations.")

    passed_indep = bool(is_disjoint and len(obs_y) >= 3)
    return {
        "status": "INDEPENDENTLY_VALIDATED" if passed_indep else "INSUFFICIENT_OR_OVERLAPPING_DATA",
        "isDisjointFromCalibration": is_disjoint,
        "metrics": metrics,
        "limitations": limitations,
    }
