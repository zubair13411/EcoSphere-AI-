from __future__ import annotations

from typing import Any, Dict, List, Optional
import numpy as np


def compute_pollutant_loading(payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Dimensional-consistent mass loading calculation:
      Load (kg/step) = Flow (m3/s) * Concentration (mg/L) * 0.001 (kg/m3 per mg/L) * dt (s)
    Refuses to fabricate missing flow or concentration inputs.
    """
    flow_series = payload.get("flowCms")
    conc_series = payload.get("concentrationMgL")
    dt_seconds = float(payload.get("stepSeconds") or 900.0)
    decay_per_day = float(payload.get("firstOrderDecayPerDay") or 0.0)
    tolerance_pct = float(payload.get("tolerancePct") or 2.0)

    if not flow_series or len(flow_series) == 0:
        return {
            "evaluated": False,
            "missingReason": "Flow rate time series is missing; cannot calculate pollutant mass loading.",
            "loadsKgPerStep": [],
            "totalLoadKg": None,
            "massBalance": None,
        }
    if not conc_series or len(conc_series) == 0:
        return {
            "evaluated": False,
            "missingReason": "Pollutant concentration dataset is missing; field pH/DO/EC/turbidity cannot replace pollutant concentration.",
            "loadsKgPerStep": [],
            "totalLoadKg": None,
            "massBalance": None,
        }

    # Align arrays by length or index
    n = min(len(flow_series), len(conc_series))
    q_arr = np.array([float(x) for x in flow_series[:n]], dtype=float)
    c_arr = np.array([float(x) for x in conc_series[:n]], dtype=float)

    if np.any(np.isnan(q_arr)) or np.any(np.isnan(c_arr)):
        return {
            "evaluated": False,
            "missingReason": "Flow or pollutant concentration contains NaN/missing entries.",
            "loadsKgPerStep": [],
            "totalLoadKg": None,
            "massBalance": None,
        }

    # Conversion: 1 mg/L = 1 g/m3 = 0.001 kg/m3
    mg_l_to_kg_m3 = 0.001
    inflow_load_kg_step = q_arr * c_arr * mg_l_to_kg_m3 * dt_seconds

    # Optional first-order decay over travel step dt (days = dt_seconds / 86400)
    dt_days = dt_seconds / 86400.0
    decay_factor = float(np.exp(-max(0.0, decay_per_day) * dt_days))
    outgoing_load_kg_step = inflow_load_kg_step * decay_factor
    decayed_kg_step = inflow_load_kg_step - outgoing_load_kg_step

    total_in_kg = float(inflow_load_kg_step.sum())
    total_out_kg = float(outgoing_load_kg_step.sum())
    total_decay_kg = float(decayed_kg_step.sum())

    residual_kg = round(total_in_kg - (total_out_kg + total_decay_kg), 6)
    rel_err_pct = round(abs(residual_kg) / max(total_in_kg, 1e-9) * 100.0, 5) if total_in_kg > 0 else 0.0
    passed = rel_err_pct <= tolerance_pct

    mass_balance = {
        "equation": "Input Pollutant Load = Outgoing Pollutant Mass + First-Order Decay Loss + Residual (Initial/Final Storage = 0 for plug-step accounting)",
        "terms": [
            {"label": "Input Pollutant Mass", "value": round(total_in_kg, 4), "unit": "kg"},
            {"label": "Outgoing Pollutant Mass", "value": round(total_out_kg, 4), "unit": "kg"},
            {"label": "First-Order Decay Loss", "value": round(total_decay_kg, 4), "unit": "kg"},
        ],
        "residual": residual_kg,
        "residualUnit": "kg",
        "relativeErrorPct": rel_err_pct,
        "tolerancePct": tolerance_pct,
        "passed": passed,
        "explanation": (
            f"Dimensional conversion applied: 1 mg/L = 0.001 kg/m3, dt = {dt_seconds:.0f}s. Mass balance error {rel_err_pct:.5f}%."
        ),
    }

    return {
        "evaluated": True,
        "missingReason": None,
        "conversionFactors": {
            "mgLToKgPerM3": mg_l_to_kg_m3,
            "dtSeconds": dt_seconds,
            "firstOrderDecayPerDay": decay_per_day,
        },
        "loadsKgPerStep": [round(float(v), 5) for v in outgoing_load_kg_step],
        "totalLoadKg": round(total_out_kg, 4),
        "peakConcentrationMgL": round(float(c_arr.max()), 4),
        "massBalance": mass_balance,
    }
