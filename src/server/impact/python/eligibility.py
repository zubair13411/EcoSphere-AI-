"""Observation eligibility, unit/QA/QC/calibration/duplicate/outlier screening for F07 BACI."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

# Supported canonical unit conversion factors to canonical unit per parameter
CANONICAL_UNITS: Dict[str, str] = {
    "do": "mg/L",
    "dissolved_oxygen": "mg/L",
    "bod": "mg/L",
    "cod": "mg/L",
    "tss": "mg/L",
    "turbidity": "NTU",
    "nitrate": "mg/L",
    "no3": "mg/L",
    "phosphate": "mg/L",
    "po4": "mg/L",
    "tn": "mg/L",
    "tp": "mg/L",
    "ammonia": "mg/L",
    "nh3": "mg/L",
    "ph": "pH",
    "temperature": "C",
    "water_temp": "C",
    "ec": "uS/cm",
    "conductivity": "uS/cm",
    "tds": "mg/L",
    "pm25": "ug/m3",
    "pm10": "ug/m3",
    "ecoli": "CFU/100mL",
}

UNIT_CONVERSIONS: Dict[Tuple[str, str], float] = {
    ("ug/L", "mg/L"): 0.001,
    ("ug/l", "mg/L"): 0.001,
    ("ppm", "mg/L"): 1.0,
    ("g/L", "mg/L"): 1000.0,
    ("g/m3", "mg/L"): 1.0,
    ("mg/m3", "ug/m3"): 1000.0,
    ("mS/cm", "uS/cm"): 1000.0,
    ("dS/m", "uS/cm"): 1000.0,
}

PHYSICAL_BOUNDS: Dict[str, Tuple[float, float]] = {
    "ph": (0.0, 14.0),
    "do": (0.0, 30.0),
    "dissolved_oxygen": (0.0, 30.0),
    "bod": (0.0, 5000.0),
    "cod": (0.0, 15000.0),
    "tss": (0.0, 50000.0),
    "turbidity": (0.0, 10000.0),
    "temperature": (-5.0, 60.0),
    "water_temp": (-5.0, 60.0),
    "ec": (0.0, 100000.0),
    "conductivity": (0.0, 100000.0),
    "pm25": (0.0, 5000.0),
    "pm10": (0.0, 10000.0),
}

EXCLUDED_QA_STATUSES = {"REJECTED", "INVALID", "FAILED", "ERROR", "QUARANTINED"}
EXCLUDED_CALIBRATION_STATUSES = {"OUT_OF_TOLERANCE", "FAILED"}


def normalize_parameter(raw: str) -> str:
    key = (raw or "").strip().lower().replace("-", "_").replace(" ", "_")
    aliases = {
        "dissolved_oxygen": "do",
        "no3": "nitrate",
        "po4": "phosphate",
        "nh3": "ammonia",
        "water_temp": "temperature",
        "conductivity": "ec",
        "pm2_5": "pm25",
    }
    return aliases.get(key, key)


def parse_utc(iso_str: str) -> Optional[datetime]:
    if not iso_str or not isinstance(iso_str, str):
        return None
    s = iso_str.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def convert_to_canonical(value: float, unit: str, target_unit: str) -> Tuple[Optional[float], Optional[str]]:
    u = (unit or "").strip()
    t = (target_unit or "").strip()
    if not t:
        return value, None
    if not u:
        return None, "MISSING_UNIT"
    if u.lower() == t.lower():
        return value, None
    if (u, t) in UNIT_CONVERSIONS:
        return value * UNIT_CONVERSIONS[(u, t)], None
    if (u.lower(), t) in UNIT_CONVERSIONS:
        return value * UNIT_CONVERSIONS[(u.lower(), t)], None
    if t == "C" and u.upper() in ("F", "DEG_F"):
        return (value - 32.0) * (5.0 / 9.0), None
    if t == "C" and u.upper() in ("K", "KELVIN"):
        return value - 273.15, None
    if t == "pH" and u.lower() in ("ph", "su", "ph_units", "standard_units", "unitless"):
        return value, None
    return None, f"INCOMPATIBLE_UNIT:{u}->{t}"


def screen_observations(
    observations: List[Dict[str, Any]],
    site_assignments: Dict[str, Dict[str, Any]],
    study_periods: Dict[str, Any],
    parameter_code: str,
    target_unit: str,
    options: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Screen raw observations into INCLUDED vs EXCLUDED records with explicit provenance."""
    opts = options or {}
    norm_param = normalize_parameter(parameter_code)
    canonical_unit = target_unit or CANONICAL_UNITS.get(norm_param, "")

    exclude_warnings = bool(opts.get("excludeWarnings", False))
    exclude_expired_cal = bool(opts.get("excludeExpiredCalibration", False))
    outlier_method = str(opts.get("outlierMethod", "NONE")).upper()  # NONE | IQR | ZSCORE
    outlier_threshold = float(opts.get("outlierThreshold", 1.5 if outlier_method == "IQR" else 3.0))
    manual_exclusions = set(str(x) for x in (opts.get("manualExcludeIds") or []))

    before_start = parse_utc(str(study_periods.get("beforeStart") or ""))
    before_end = parse_utc(str(study_periods.get("beforeEnd") or ""))
    after_start = parse_utc(str(study_periods.get("afterStart") or ""))
    after_end = parse_utc(str(study_periods.get("afterEnd") or ""))
    transition_windows: List[Tuple[datetime, datetime, str]] = []
    for tw in study_periods.get("transitionPeriods") or []:
        ts = parse_utc(str(tw.get("startAt") or ""))
        te = parse_utc(str(tw.get("endAt") or ""))
        if ts and te and te >= ts:
            transition_windows.append((ts, te, str(tw.get("label") or "Transition period")))

    # Validate study window ordering
    if not (before_start and before_end and after_start and after_end):
        raise ValueError("All four study window bounds (beforeStart, beforeEnd, afterStart, afterEnd) must be valid ISO timestamps.")
    if before_end < before_start:
        raise ValueError("beforeEnd must not precede beforeStart.")
    if after_end < after_start:
        raise ValueError("afterEnd must not precede afterStart.")
    if after_start <= before_end:
        raise ValueError("Before and After study periods must not overlap (afterStart must be strictly after beforeEnd).")

    included: List[Dict[str, Any]] = []
    excluded: List[Dict[str, Any]] = []
    seen_keys: Dict[Tuple[str, str, str], str] = {}
    exclusion_counts: Dict[str, int] = {}

    def record_exclusion(obs: Dict[str, Any], reason_code: str, detail: str, site_group: str = "UNASSIGNED", period_role: str = "OUTSIDE_WINDOW", canonical_val: Optional[float] = None) -> None:
        exclusion_counts[reason_code] = exclusion_counts.get(reason_code, 0) + 1
        excluded.append({
            "sourceTable": str(obs.get("sourceTable") or "unknown"),
            "sourceRecordId": str(obs.get("id") or obs.get("sourceRecordId") or ""),
            "siteId": str(obs.get("siteId") or ""),
            "siteGroup": site_group,
            "periodRole": period_role,
            "measuredAtUtc": str(obs.get("measuredAtUtc") or obs.get("measuredAt") or ""),
            "originalValue": obs.get("value"),
            "originalUnit": str(obs.get("unit") or ""),
            "canonicalValue": canonical_val,
            "canonicalUnit": canonical_unit,
            "uncertaintySd": obs.get("uncertaintySd"),
            "qaStatus": str(obs.get("qaStatus") or "UNKNOWN").upper(),
            "calibrationStatus": str(obs.get("calibrationStatus") or "UNKNOWN").upper(),
            "isSyntheticTestData": bool(obs.get("isSyntheticTestData", False)),
            "status": "EXCLUDED",
            "exclusionReason": f"{reason_code}: {detail}",
            "reasonCode": reason_code,
            "flags": list(obs.get("flags") or []),
        })

    preliminary_included: List[Dict[str, Any]] = []

    for obs in observations:
        obs_id = str(obs.get("id") or obs.get("sourceRecordId") or "")
        site_id = str(obs.get("siteId") or "")
        assignment = site_assignments.get(site_id)
        if not assignment:
            record_exclusion(obs, "UNASSIGNED_SITE", f"Site '{site_id}' is not assigned to Treatment or Control.")
            continue

        site_group = str(assignment.get("siteGroup") or "").upper()
        if site_group not in ("TREATMENT", "CONTROL"):
            record_exclusion(obs, "INVALID_SITE_GROUP", f"Site group '{site_group}' must be TREATMENT or CONTROL.")
            continue

        if obs_id in manual_exclusions:
            record_exclusion(obs, "MANUAL_EXCLUSION", "Manually excluded by analyst.", site_group)
            continue

        obs_param = normalize_parameter(str(obs.get("parameter") or ""))
        if obs_param != norm_param:
            record_exclusion(obs, "PARAMETER_MISMATCH", f"Observation parameter '{obs_param}' does not match '{norm_param}'.", site_group)
            continue

        dt = parse_utc(str(obs.get("measuredAtUtc") or obs.get("measuredAt") or ""))
        if dt is None:
            record_exclusion(obs, "INVALID_TIMESTAMP", "Timestamp could not be parsed as ISO-8601 UTC.", site_group)
            continue

        # Check transition period exclusion first
        in_transition = next((lbl for ts, te, lbl in transition_windows if ts <= dt <= te), None)
        if in_transition is not None:
            record_exclusion(obs, "TRANSITION_PERIOD", f"Observation falls within excluded transition window '{in_transition}'.", site_group, "TRANSITION")
            continue

        if before_start <= dt <= before_end:
            period_role = "BEFORE"
        elif after_start <= dt <= after_end:
            period_role = "AFTER"
        else:
            record_exclusion(obs, "OUTSIDE_STUDY_WINDOW", "Observation timestamp is outside configured Before/After windows.", site_group, "OUTSIDE_WINDOW")
            continue

        raw_val = obs.get("value")
        if raw_val is None or raw_val == "":
            record_exclusion(obs, "MISSING_VALUE", "Observation value is missing; never imputed as zero.", site_group, period_role)
            continue
        try:
            fval = float(raw_val)
        except (TypeError, ValueError):
            record_exclusion(obs, "NON_NUMERIC_VALUE", f"Non-numeric value '{raw_val}'.", site_group, period_role)
            continue
        if not math.isfinite(fval):
            record_exclusion(obs, "NON_FINITE_VALUE", "Value is NaN or infinite.", site_group, period_role)
            continue

        canon_val, unit_err = convert_to_canonical(fval, str(obs.get("unit") or ""), canonical_unit)
        if unit_err or canon_val is None:
            record_exclusion(obs, "UNIT_ERROR", str(unit_err), site_group, period_role)
            continue

        bounds = PHYSICAL_BOUNDS.get(norm_param)
        if bounds and (canon_val < bounds[0] or canon_val > bounds[1]):
            record_exclusion(obs, "PHYSICAL_IMPOSSIBILITY", f"Value {canon_val} {canonical_unit} outside physical range [{bounds[0]}, {bounds[1]}].", site_group, period_role, canon_val)
            continue

        qa_status = str(obs.get("qaStatus") or "UNVALIDATED").upper()
        if qa_status in EXCLUDED_QA_STATUSES:
            record_exclusion(obs, "QA_REJECTED", f"Measurement QA status is '{qa_status}'.", site_group, period_role, canon_val)
            continue
        if exclude_warnings and qa_status in ("WARNING", "REVIEW_REQUIRED"):
            record_exclusion(obs, "QA_WARNING_EXCLUDED", f"Analyst excluded QA status '{qa_status}'.", site_group, period_role, canon_val)
            continue

        cal_status = str(obs.get("calibrationStatus") or "UNKNOWN").upper()
        if cal_status in EXCLUDED_CALIBRATION_STATUSES:
            record_exclusion(obs, "CALIBRATION_FAILED", f"Instrument calibration status is '{cal_status}'.", site_group, period_role, canon_val)
            continue
        if exclude_expired_cal and cal_status == "EXPIRED":
            record_exclusion(obs, "CALIBRATION_EXPIRED", "Analyst excluded measurements from expired calibrations.", site_group, period_role, canon_val)
            continue

        # Exact duplicate detection on (siteId, timestamp, sampleId)
        sample_key = str(obs.get("sampleId") or "")
        dup_key = (site_id, dt.isoformat(), sample_key)
        if dup_key in seen_keys:
            record_exclusion(obs, "DUPLICATE_OBSERVATION", f"Duplicate of record '{seen_keys[dup_key]}'.", site_group, period_role, canon_val)
            continue
        seen_keys[dup_key] = obs_id

        unc_sd = None
        if obs.get("uncertaintySd") is not None:
            try:
                u = float(obs["uncertaintySd"])
                if math.isfinite(u) and u >= 0:
                    unc_sd = u
            except (TypeError, ValueError):
                unc_sd = None

        preliminary_included.append({
            "sourceTable": str(obs.get("sourceTable") or "unknown"),
            "sourceRecordId": obs_id,
            "siteId": site_id,
            "siteGroup": site_group,
            "periodRole": period_role,
            "measuredAtUtc": dt.isoformat(),
            "epochSeconds": dt.timestamp(),
            "originalValue": fval,
            "originalUnit": str(obs.get("unit") or canonical_unit),
            "canonicalValue": float(canon_val),
            "canonicalUnit": canonical_unit,
            "uncertaintySd": unc_sd,
            "qaStatus": qa_status,
            "calibrationStatus": cal_status,
            "isSyntheticTestData": bool(obs.get("isSyntheticTestData", False)),
            "status": "INCLUDED",
            "exclusionReason": None,
            "flags": list(obs.get("flags") or []),
            "isPaired": bool(assignment.get("isPaired", False)),
            "pairGroupKey": assignment.get("pairGroupKey"),
        })

    # Optional documented statistical outlier screening (never silent!)
    outlier_flags: List[Dict[str, Any]] = []
    if outlier_method in ("IQR", "ZSCORE") and len(preliminary_included) >= 8:
        # Screen within each (siteGroup, periodRole) cell to preserve real treatment effects
        cells: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
        for rec in preliminary_included:
            cells.setdefault((rec["siteGroup"], rec["periodRole"]), []).append(rec)

        for cell_key, recs in cells.items():
            vals = np.array([r["canonicalValue"] for r in recs], dtype=float)
            if len(vals) < 4:
                included.extend(recs)
                continue
            if outlier_method == "IQR":
                q1, q3 = np.percentile(vals, [25, 75])
                iqr = q3 - q1
                low = q1 - outlier_threshold * iqr
                high = q3 + outlier_threshold * iqr
                is_out = (vals < low) | (vals > high) if iqr > 0 else np.zeros(len(vals), dtype=bool)
            else:
                med = np.median(vals)
                mad = np.median(np.abs(vals - med))
                if mad > 0:
                    mod_z = 0.6745 * (vals - med) / mad
                    is_out = np.abs(mod_z) > outlier_threshold
                else:
                    std = np.std(vals, ddof=1)
                    is_out = np.abs((vals - np.mean(vals)) / std) > outlier_threshold if std > 0 else np.zeros(len(vals), dtype=bool)

            for rec, flagged in zip(recs, is_out):
                if flagged:
                    rec_out = dict(rec)
                    rec_out["status"] = "EXCLUDED"
                    rec_out["reasonCode"] = f"OUTLIER_{outlier_method}"
                    rec_out["exclusionReason"] = f"OUTLIER_{outlier_method}: Value {rec['canonicalValue']:.4g} {canonical_unit} flagged within {cell_key[0]}/{cell_key[1]} (threshold={outlier_threshold})."
                    excluded.append(rec_out)
                    exclusion_counts[f"OUTLIER_{outlier_method}"] = exclusion_counts.get(f"OUTLIER_{outlier_method}", 0) + 1
                    outlier_flags.append({
                        "sourceRecordId": rec["sourceRecordId"],
                        "cell": f"{cell_key[0]}_{cell_key[1]}",
                        "value": rec["canonicalValue"],
                        "method": outlier_method,
                    })
                else:
                    included.append(rec)
    else:
        included = preliminary_included

    included.sort(key=lambda r: (r["epochSeconds"], r["siteId"], r["sourceRecordId"]))

    synthetic_count = sum(1 for r in included if r["isSyntheticTestData"])
    real_count = len(included) - synthetic_count
    if len(included) == 0:
        origin_summary = "NO_ELIGIBLE_DATA"
    elif synthetic_count == len(included):
        origin_summary = "SYNTHETIC_TEST_DATA"
    elif synthetic_count > 0:
        origin_summary = "MIXED_REAL_AND_SYNTHETIC"
    else:
        origin_summary = "IMPORTED_OR_F05_OBSERVATIONS"

    return {
        "parameterCode": norm_param,
        "canonicalUnit": canonical_unit,
        "included": included,
        "excluded": excluded,
        "counts": {
            "totalSubmitted": len(observations),
            "included": len(included),
            "excluded": len(excluded),
            "syntheticIncluded": synthetic_count,
            "realIncluded": real_count,
            "byReason": exclusion_counts,
        },
        "dataOriginSummary": origin_summary,
        "isSyntheticTestData": synthetic_count > 0,
        "outlierFlags": outlier_flags,
    }
