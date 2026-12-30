from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

SUPPORTED_RAINFALL_UNITS = {
    "mm": ("DEPTH", 1.0),
    "cm": ("DEPTH", 10.0),
    "m": ("DEPTH", 1000.0),
    "in": ("DEPTH", 25.4),
    "mm/h": ("INTENSITY", 1.0),
    "mm/hr": ("INTENSITY", 1.0),
    "mm/hour": ("INTENSITY", 1.0),
    "m/hr": ("INTENSITY", 1000.0),
    "m/hour": ("INTENSITY", 1000.0),
    "in/hr": ("INTENSITY", 25.4),
    "in/h": ("INTENSITY", 25.4),
}


def process_rainfall_series(payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Validate rainfall series units (depth vs intensity), temporal consistency,
    missing intervals, duplicate timestamps, and optional explicit interpolation.
    """
    raw_records = payload.get("records") or []
    unit_raw = str(payload.get("unit") or "mm/hr").strip().lower()
    expected_step_min = payload.get("temporalResolutionMin")
    allow_interpolation = bool(payload.get("allowInterpolation", False))

    if unit_raw not in SUPPORTED_RAINFALL_UNITS:
        raise ValueError(
            f"Unsupported rainfall unit '{payload.get('unit')}'. Supported: mm, cm, m, in, mm/hr, m/hr, in/hr."
        )

    measure_kind, factor_to_mm = SUPPORTED_RAINFALL_UNITS[unit_raw]
    warnings: List[str] = []
    invalid_values = 0
    parsed_rows: List[Tuple[pd.Timestamp, float]] = []

    for idx, row in enumerate(raw_records):
        ts_raw = row.get("timestamp")
        val_raw = row.get("value")
        try:
            ts = pd.to_datetime(ts_raw, utc=True)
            if pd.isna(ts):
                invalid_values += 1
                continue
        except Exception:
            invalid_values += 1
            continue
        try:
            val = float(val_raw)
        except Exception:
            invalid_values += 1
            continue
        if not math.isfinite(val) or val < 0 or val > 600.0:
            invalid_values += 1
            continue
        parsed_rows.append((ts, val * factor_to_mm))

    if len(parsed_rows) < 2:
        raise ValueError("Rainfall series must contain at least 2 valid finite non-negative records.")

    df = pd.DataFrame(parsed_rows, columns=["ts", "val_mm_raw"]).sort_values("ts")
    duplicate_count = int(df.duplicated(subset=["ts"]).sum())
    if duplicate_count > 0:
        warnings.append(f"Detected {duplicate_count} duplicate rainfall timestamp(s); retained first chronological entry.")
        df = df.drop_duplicates(subset=["ts"], keep="first")

    deltas_min = df["ts"].diff().dropna().dt.total_seconds() / 60.0
    positive_deltas = deltas_min[deltas_min > 0]
    detected_res_min = float(positive_deltas.median()) if len(positive_deltas) > 0 else 15.0
    step_min = float(expected_step_min) if expected_step_min and float(expected_step_min) > 0 else detected_res_min

    if expected_step_min and abs(float(expected_step_min) - detected_res_min) > 0.5:
        warnings.append(
            f"Declared resolution ({expected_step_min} min) differs from median observed spacing ({detected_res_min:.2f} min)."
        )

    # Convert DEPTH (mm per interval) into INTENSITY (mm/hr) explicitly without losing distinction
    if measure_kind == "DEPTH":
        step_hours = step_min / 60.0
        df["intensity_mm_hr"] = df["val_mm_raw"] / step_hours
        canonical_note = f"Converted depth ({unit_raw}) to canonical intensity (mm/hr) using {step_min:.1f}-min step."
    else:
        df["intensity_mm_hr"] = df["val_mm_raw"]
        canonical_note = f"Converted intensity ({unit_raw}) to canonical mm/hr."

    start_ts = df["ts"].iloc[0]
    end_ts = df["ts"].iloc[-1]
    coverage_hours = float((end_ts - start_ts).total_seconds() / 3600.0)
    freq_str = f"{max(1, int(round(step_min * 60)))}s"
    expected_index = pd.date_range(start=start_ts, end=end_ts, freq=freq_str, tz="UTC")
    expected_count = len(expected_index)

    # Align observed timestamps onto expected regular grid (tolerance = 10% of step)
    aligned_series = pd.Series(index=expected_index, dtype=float)
    tol = pd.Timedelta(seconds=max(1.0, step_min * 6.0))
    for ts, inten in zip(df["ts"], df["intensity_mm_hr"]):
        pos = expected_index.get_indexer([ts], method="nearest", tolerance=tol)[0]
        if pos >= 0:
            aligned_series.iloc[pos] = float(inten)

    missing_mask = aligned_series.isna()
    missing_intervals = int(missing_mask.sum())

    temporal_gaps: List[Dict[str, Any]] = []
    if missing_intervals > 0:
        in_gap = False
        gap_start = None
        gap_len = 0
        for idx_ts, is_na in missing_mask.items():
            if is_na and not in_gap:
                in_gap = True
                gap_start = idx_ts
                gap_len = 1
            elif is_na and in_gap:
                gap_len += 1
            elif not is_na and in_gap:
                temporal_gaps.append({
                    "from": gap_start.isoformat().replace("+00:00", "Z"),
                    "to": idx_ts.isoformat().replace("+00:00", "Z"),
                    "missingSteps": gap_len,
                })
                in_gap = False
        if in_gap and gap_start is not None:
            temporal_gaps.append({
                "from": gap_start.isoformat().replace("+00:00", "Z"),
                "to": expected_index[-1].isoformat().replace("+00:00", "Z"),
                "missingSteps": gap_len,
            })

    completeness_pct = round(((expected_count - missing_intervals) / max(1, expected_count)) * 100.0, 2)
    interpolated_count = 0
    interp_method: Optional[str] = None
    interp_note: Optional[str] = None

    if missing_intervals > 0:
        if allow_interpolation and completeness_pct >= 50.0:
            aligned_series = aligned_series.interpolate(method="linear", limit_direction="both")
            interpolated_count = missing_intervals
            interp_method = "EXPLICIT_LINEAR_TEMPORAL_INTERPOLATION"
            interp_note = (
                f"Interpolated {missing_intervals} missing interval(s) upon explicit user request; peak intensity and timing carry elevated uncertainty across gaps."
            )
            warnings.append(interp_note)
        else:
            warnings.append(
                f"Rainfall dataset has {missing_intervals} missing interval(s) ({100.0 - completeness_pct:.1f}% gap). Simulation refuses silent gap-filling unless explicit interpolation is requested (and completeness >= 50%)."
            )

    valid_for_simulation = (missing_intervals == 0 or (allow_interpolation and completeness_pct >= 50.0)) and invalid_values == 0

    canonical_records: List[Dict[str, Any]] = []
    for idx_ts, inten in aligned_series.items():
        if pd.isna(inten):
            continue
        canonical_records.append({
            "timestamp": idx_ts.isoformat().replace("+00:00", "Z"),
            "value": round(float(inten), 4),
            "unit": "mm/hr",
        })

    return {
        "canonicalUnit": "mm/hr",
        "measureKind": measure_kind,
        "canonicalConversionNote": canonical_note,
        "detectedResolutionMin": round(step_min, 2),
        "records": canonical_records,
        "qualitySummary": {
            "recordCount": len(df),
            "expectedIntervals": expected_count,
            "missingIntervals": missing_intervals,
            "duplicateTimestamps": duplicate_count,
            "invalidValues": invalid_values,
            "temporalGaps": temporal_gaps,
            "coverageDurationHours": round(coverage_hours, 2),
            "completenessPct": completeness_pct,
            "detectedResolutionMin": round(step_min, 2),
            "interpolatedCount": interpolated_count,
            "interpolationMethod": interp_method,
            "interpolationUncertaintyNote": interp_note,
            "warnings": warnings,
            "validForSimulation": valid_for_simulation,
        },
    }


def generate_hypothetical_hyetograph(defn: Dict[str, Any], start_iso: str) -> List[Dict[str, Any]]:
    """Build deterministic intensity series (mm/hr) for an explicitly labeled hypothetical storm scenario."""
    duration_min = max(15, int(defn.get("durationMinutes", 180)))
    step_min = max(5, int(defn.get("stepMinutes", 15)))
    total_depth_mm = float(defn.get("totalDepthMm", 45.0))
    profile = str(defn.get("distributionProfile", "TRIANGULAR_CHICAGO")).upper()

    n_steps = max(2, int(math.ceil(duration_min / step_min)))
    t_frac = np.linspace(0.0, 1.0, n_steps)

    if profile == "UNIFORM":
        weights = np.ones(n_steps)
    elif profile == "FRONT_LOADED":
        weights = np.exp(-3.0 * t_frac)
    elif profile == "BACK_LOADED":
        weights = np.exp(-3.0 * (1.0 - t_frac))
    else:  # TRIANGULAR_CHICAGO peak at 0.35 duration
        peak = 0.35
        weights = np.where(t_frac <= peak, t_frac / max(0.05, peak), (1.0 - t_frac) / max(0.05, 1.0 - peak))
        weights = np.maximum(weights, 0.08)

    weights = weights / weights.sum()
    step_hours = step_min / 60.0
    depths_mm = weights * total_depth_mm
    intensities = depths_mm / step_hours

    start_dt = datetime.fromisoformat(start_iso.replace("Z", "+00:00")).astimezone(timezone.utc)
    out = []
    for i in range(n_steps):
        ts = (start_dt + timedelta(minutes=i * step_min)).isoformat().replace("+00:00", "Z")
        out.append({
            "timestamp": ts,
            "value": round(float(intensities[i]), 4),
            "unit": "mm/hr",
        })
    return out
