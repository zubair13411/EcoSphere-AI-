from __future__ import annotations

import re
from typing import Any, Dict, List, Optional


def _extract_rpt_line_col2(section: str, label: str) -> Optional[float]:
    m = re.search(rf"{re.escape(label)}\s*\.+\s*[-\d.]+\s+([-\d.]+)", section)
    if m:
        return float(m.group(1))
    m1 = re.search(rf"{re.escape(label)}\s*\.+\s*([-\d.]+)", section)
    if m1:
        return float(m1.group(1))
    return None


def parse_swmm_rpt_continuity(rpt_text: str) -> Dict[str, Any]:
    """Extract official EPA SWMM continuity sections from the finalized .rpt file."""
    parsed: Dict[str, Any] = {
        "warnings": [],
        "runoffContinuityPct": None,
        "routingContinuityPct": None,
        "qualityContinuityPct": None,
        "routingVolumesM3": None,
    }

    for line in rpt_text.splitlines():
        if "WARNING" in line.upper():
            parsed["warnings"].append(line.strip())

    m_runoff = re.search(r"Runoff Quantity Continuity.*?Continuity Error \(%\)\s*\.+\s*([-\d.]+)", rpt_text, re.S)
    if m_runoff:
        parsed["runoffContinuityPct"] = float(m_runoff.group(1))

    m_flow = re.search(r"(Flow Routing Continuity.*?Continuity Error \(%\)\s*\.+\s*([-\d.]+))", rpt_text, re.S)
    if m_flow:
        flow_sec = m_flow.group(1)
        parsed["routingContinuityPct"] = float(m_flow.group(2))
        # In CMS flow units, column 2 of Flow Routing Continuity is 10^6 liters (= 1,000 m3)
        to_m3 = 1000.0 if "10^6 ltr" in flow_sec else 10000.0
        parsed["routingVolumesM3"] = {
            "dry_weather_inflow": (_extract_rpt_line_col2(flow_sec, "Dry Weather Inflow") or 0.0) * to_m3,
            "wet_weather_inflow": (_extract_rpt_line_col2(flow_sec, "Wet Weather Inflow") or 0.0) * to_m3,
            "external_inflow": (
                (_extract_rpt_line_col2(flow_sec, "External Inflow") or 0.0)
                + (_extract_rpt_line_col2(flow_sec, "Groundwater Inflow") or 0.0)
                + (_extract_rpt_line_col2(flow_sec, "RDII Inflow") or 0.0)
            ) * to_m3,
            "outflow": (_extract_rpt_line_col2(flow_sec, "External Outflow") or 0.0) * to_m3,
            "flooding": (_extract_rpt_line_col2(flow_sec, "Flooding Loss") or 0.0) * to_m3,
            "evaporation_loss": (_extract_rpt_line_col2(flow_sec, "Evaporation Loss") or 0.0) * to_m3,
            "seepage_loss": (_extract_rpt_line_col2(flow_sec, "Exfiltration Loss") or 0.0) * to_m3,
            "initial_storage": (_extract_rpt_line_col2(flow_sec, "Initial Stored Volume") or 0.0) * to_m3,
            "final_storage": (_extract_rpt_line_col2(flow_sec, "Final Stored Volume") or 0.0) * to_m3,
        }

    m_qual = re.search(r"Quality Routing Continuity.*?Continuity Error \(%\)\s*\.+\s*([-\d.]+)", rpt_text, re.S)
    if m_qual:
        parsed["qualityContinuityPct"] = float(m_qual.group(1))

    return parsed


def verify_mass_balance(
    runoff_stats: Dict[str, float],
    routing_stats: Dict[str, float],
    total_subcatchment_area_m2: float,
    tolerance_pct: float,
    pollutant_balance: Optional[Dict[str, Any]] = None,
    rpt_parsed: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Evaluate hydrological runoff balance, hydraulic routing continuity,
    and optional pollutant mass balance with explicit equations & residual diagnostics.
    """
    # 1. Surface Runoff Water Balance (depth in mm over total subcatchment area)
    init_st_mm = float(runoff_stats.get("init_storage", 0.0))
    rain_mm = float(runoff_stats.get("rainfall", 0.0))
    runon_mm = float(runoff_stats.get("runon", 0.0))
    infil_mm = float(runoff_stats.get("infiltration", 0.0))
    evap_mm = float(runoff_stats.get("evaporation", 0.0))
    runoff_mm = float(runoff_stats.get("runoff", 0.0))
    final_st_mm = float(runoff_stats.get("final_storage", 0.0))

    inflow_mm = init_st_mm + rain_mm + runon_mm
    outflow_and_losses_mm = infil_mm + evap_mm + runoff_mm + final_st_mm
    residual_mm = round(inflow_mm - outflow_and_losses_mm, 5)
    denom_mm = max(inflow_mm, 1e-6)
    runoff_rel_err_pct = round(abs(residual_mm) / denom_mm * 100.0, 4) if inflow_mm > 0 else 0.0
    runoff_passed = runoff_rel_err_pct <= tolerance_pct

    runoff_block = {
        "equation": "Initial Storage + Precipitation + Runon = Infiltration + Evaporation + Surface Runoff + Final Storage + Residual",
        "terms": [
            {"label": "Initial Surface Storage", "value": round(init_st_mm, 4), "unit": "mm"},
            {"label": "Total Precipitation", "value": round(rain_mm, 4), "unit": "mm"},
            {"label": "Runon", "value": round(runon_mm, 4), "unit": "mm"},
            {"label": "Infiltration Loss", "value": round(infil_mm, 4), "unit": "mm"},
            {"label": "Evaporation Loss", "value": round(evap_mm, 4), "unit": "mm"},
            {"label": "Surface Runoff", "value": round(runoff_mm, 4), "unit": "mm"},
            {"label": "Final Surface Storage", "value": round(final_st_mm, 4), "unit": "mm"},
        ],
        "residual": residual_mm,
        "residualUnit": "mm",
        "relativeErrorPct": runoff_rel_err_pct,
        "tolerancePct": tolerance_pct,
        "passed": runoff_passed,
        "explanation": (
            f"SWMM Runoff continuity error {runoff_rel_err_pct:.4f}% is within {tolerance_pct:.2f}% tolerance."
            if runoff_passed
            else f"Runoff continuity error {runoff_rel_err_pct:.4f}% exceeds {tolerance_pct:.2f}% tolerance."
        ),
    }

    # 2. Hydraulic Routing Water Balance (volumes in m3; prefer finalized .rpt section over pre-close pyswmm routing_stats)
    r_src = (rpt_parsed or {}).get("routingVolumesM3") or routing_stats
    r_init_m3 = float(r_src.get("initial_storage", 0.0))
    r_wet_m3 = float(r_src.get("wet_weather_inflow", 0.0))
    r_ext_m3 = float(r_src.get("external_inflow", 0.0))
    r_dry_m3 = float(r_src.get("dry_weather_inflow", 0.0))
    r_out_m3 = float(r_src.get("outflow", 0.0))
    r_flood_m3 = float(r_src.get("flooding", 0.0))
    r_evap_m3 = float(r_src.get("evaporation_loss", 0.0))
    r_seep_m3 = float(r_src.get("seepage_loss", 0.0))
    r_final_m3 = float(r_src.get("final_storage", 0.0))

    total_in_m3 = r_init_m3 + r_wet_m3 + r_ext_m3 + r_dry_m3
    total_out_m3 = r_out_m3 + r_flood_m3 + r_evap_m3 + r_seep_m3 + r_final_m3
    residual_m3 = round(total_in_m3 - total_out_m3, 4)
    routing_rel_err_pct = (
        round(abs(residual_m3) / max(total_in_m3, 1e-6) * 100.0, 4) if total_in_m3 > 0 else 0.0
    )
    routing_passed = routing_rel_err_pct <= tolerance_pct

    routing_block = {
        "equation": "Initial Storage + Wet/External Inflow = Outfall Outflow + Flooding Loss + Evap/Seepage + Final Storage + Residual",
        "terms": [
            {"label": "Initial System Storage", "value": round(r_init_m3, 3), "unit": "m3"},
            {"label": "Wet-Weather Runoff Inflow", "value": round(r_wet_m3, 3), "unit": "m3"},
            {"label": "External Inflow", "value": round(r_ext_m3, 3), "unit": "m3"},
            {"label": "Outfall Discharge", "value": round(r_out_m3, 3), "unit": "m3"},
            {"label": "Surface Flooding Loss", "value": round(r_flood_m3, 3), "unit": "m3"},
            {"label": "Evaporation + Seepage Loss", "value": round(r_evap_m3 + r_seep_m3, 3), "unit": "m3"},
            {"label": "Final System Storage", "value": round(r_final_m3, 3), "unit": "m3"},
        ],
        "residual": residual_m3,
        "residualUnit": "m3",
        "relativeErrorPct": routing_rel_err_pct,
        "tolerancePct": tolerance_pct,
        "passed": routing_passed,
        "explanation": (
            f"Hydraulic routing continuity error {routing_rel_err_pct:.4f}% is within {tolerance_pct:.2f}% tolerance."
            if routing_passed
            else f"Hydraulic routing continuity error {routing_rel_err_pct:.4f}% exceeds {tolerance_pct:.2f}% tolerance; consider shorter routing step."
        ),
    }

    poll_passed = True if pollutant_balance is None else bool(pollutant_balance.get("passed", False))
    return {
        "runoffWaterBalance": runoff_block,
        "routingWaterBalance": routing_block,
        "pollutantMassBalance": pollutant_balance,
        "overallVerified": bool(runoff_passed and routing_passed and poll_passed),
    }
