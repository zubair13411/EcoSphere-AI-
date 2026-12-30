from __future__ import annotations

import math
import os
import tempfile
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from pyswmm import Links, Nodes, Simulation, Subcatchments, SystemStats

from mass_balance import parse_swmm_rpt_continuity, verify_mass_balance
from pollutant_engine import compute_pollutant_loading


def _fmt_swmm_dt(iso_str: str) -> Tuple[str, str]:
    dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00")).astimezone(timezone.utc)
    return dt.strftime("%m/%d/%Y"), dt.strftime("%H:%M:%S")


def _apply_scenario_and_interventions(
    subcatchments: List[Dict[str, Any]],
    nodes: List[Dict[str, Any]],
    conduits: List[Dict[str, Any]],
    scenario: Dict[str, Any],
    base_config: Dict[str, Any],
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]], Dict[str, Any], List[str]]:
    """Apply scenario parameter overrides and physical interventions cleanly without mutating originals."""
    overrides = scenario.get("parameterOverrides") or {}
    interventions = scenario.get("interventions") or []
    warnings: List[str] = []

    subs = [dict(s) for s in subcatchments]
    nds = [dict(n) for n in nodes]
    cnds = [dict(c) for c in conduits]
    cfg = dict(base_config)

    imperv_delta = float(overrides.get("imperviousPctDelta") or 0.0)
    cn_delta = float(overrides.get("curveNumberDelta") or 0.0)
    rough_mult = float(overrides.get("conduitRoughnessMultiplier") or 1.0)
    diam_scale = float(overrides.get("conduitDiameterScale") or 1.0)
    if overrides.get("evaporationMmPerDay") is not None:
        cfg["evaporationMmPerDay"] = float(overrides["evaporationMmPerDay"])

    for s in subs:
        s["imperviousPct"] = max(0.0, min(100.0, float(s["imperviousPct"]) + imperv_delta))
        s["curveNumber"] = max(30.0, min(98.0, float(s.get("curveNumber", 75.0)) + cn_delta))

    for c in cnds:
        c["roughness"] = max(0.008, float(c["roughness"]) * rough_mult)
        c["geom1M"] = max(0.15, float(c["geom1M"]) * diam_scale)

    source_load_multiplier = 1.0

    for iv in interventions:
        itype = str(iv.get("interventionType") or "")
        target = str(iv.get("targetId") or "").strip()
        params = iv.get("parameters") or {}

        if itype == "DETENTION_STORAGE":
            # Convert/expand target node into a STORAGE unit or add retention area
            area_m2 = max(50.0, float(params.get("storageAreaM2", 1500.0)))
            extra_depth = max(0.0, float(params.get("extraDepthM", 0.0)))
            target_depth = float(params["depthM"]) if params.get("depthM") is not None else None
            matched = False
            for n in nds:
                if n["nodeCode"] == target and n["nodeType"] != "OUTFALL":
                    n["nodeType"] = "STORAGE"
                    n["storageAreaM2"] = float(n.get("storageAreaM2") or 0.0) + area_m2
                    if target_depth is not None:
                        n["maxDepthM"] = max(float(n["maxDepthM"]), target_depth)
                    else:
                        n["maxDepthM"] = float(n["maxDepthM"]) + extra_depth
                    matched = True
            if not matched:
                # Apply to first non-outfall node if target='ALL' or fallback requested explicitly
                for n in nds:
                    if n["nodeType"] != "OUTFALL":
                        n["nodeType"] = "STORAGE"
                        n["storageAreaM2"] = float(n.get("storageAreaM2") or 0.0) + area_m2
                        if target_depth is not None:
                            n["maxDepthM"] = max(float(n["maxDepthM"]), target_depth)
                        else:
                            n["maxDepthM"] = float(n["maxDepthM"]) + extra_depth
                        warnings.append(
                            f"Detention intervention target '{target}' mapped to non-outfall node '{n['nodeCode']}'."
                        )
                        matched = True
                        break
            if not matched:
                raise ValueError("DETENTION_STORAGE intervention requires at least one non-outfall node in drainage network.")

        elif itype in ("IMPERVIOUS_REDUCTION", "PERMEABLE_PAVEMENT"):
            pct_red = float(params.get("reductionPctPoints", params.get("imperviousReductionPct", 15.0)))
            cn_drop = float(params.get("curveNumberReduction", 4.0))
            for s in subs:
                if not target or target in ("ALL", "ALL_SUBCATCHMENTS") or s["subcatchmentCode"] == target:
                    s["imperviousPct"] = max(0.0, float(s["imperviousPct"]) - pct_red)
                    s["curveNumber"] = max(35.0, float(s.get("curveNumber", 75.0)) - cn_drop)

        elif itype == "VEGETATED_BUFFER":
            cn_drop = float(params.get("curveNumberReduction", 5.0))
            perv_ds = float(params.get("depressionStorageIncreaseMm", 3.0))
            for s in subs:
                if not target or target in ("ALL", "ALL_SUBCATCHMENTS") or s["subcatchmentCode"] == target:
                    s["curveNumber"] = max(35.0, float(s.get("curveNumber", 75.0)) - cn_drop)
                    s["depressionStoragePervMm"] = float(s.get("depressionStoragePervMm", 4.0)) + perv_ds

        elif itype == "DRAINAGE_CONDUIT_UPGRADE":
            scale = max(1.0, float(params.get("diameterScale", 1.35)))
            for c in cnds:
                if not target or target in ("ALL", "ALL_CONDUITS") or c["conduitCode"] == target:
                    c["geom1M"] = float(c["geom1M"]) * scale

        elif itype == "POLLUTANT_SOURCE_REDUCTION":
            red_pct = max(0.0, min(95.0, float(params.get("reductionPct", 25.0))))
            source_load_multiplier *= (1.0 - red_pct / 100.0)
        else:
            raise ValueError(f"Unsupported intervention type '{itype}'.")

    cfg["_pollutantSourceMultiplier"] = source_load_multiplier
    return subs, nds, cnds, cfg, warnings


def build_swmm_inp(
    model_name: str,
    config: Dict[str, Any],
    subcatchments: List[Dict[str, Any]],
    nodes: List[Dict[str, Any]],
    conduits: List[Dict[str, Any]],
    rainfall_records: List[Dict[str, Any]],
    pollutant_cfg: Optional[Dict[str, Any]] = None,
    emc_mg_l: Optional[float] = None,
) -> Tuple[str, str, str, int]:
    """Generate a valid EPA SWMM 5.2 .inp text and return (inp_text, start_iso, end_iso, report_step_sec)."""
    sorted_rain = sorted(rainfall_records, key=lambda r: r["timestamp"])
    if len(sorted_rain) < 2:
        raise ValueError("Simulation requires at least 2 valid rainfall timestamps.")

    rain_start_iso = sorted_rain[0]["timestamp"]
    rain_end_iso = sorted_rain[-1]["timestamp"]
    start_iso = config.get("startIso") or rain_start_iso
    end_iso = config.get("endIso") or rain_end_iso

    # Ensure end > start and spans at least rainfall horizon
    t0 = datetime.fromisoformat(start_iso.replace("Z", "+00:00"))
    t1 = datetime.fromisoformat(end_iso.replace("Z", "+00:00"))
    tr1 = datetime.fromisoformat(rain_end_iso.replace("Z", "+00:00"))
    if t1 <= t0:
        t1 = tr1 if tr1 > t0 else t0
        end_iso = t1.isoformat().replace("+00:00", "Z")
    if t1 <= t0:
        raise ValueError("Simulation endIso must be strictly after startIso.")

    start_date, start_time = _fmt_swmm_dt(start_iso)
    end_date, end_time = _fmt_swmm_dt(end_iso)

    rain_step_min = max(1, int(round(float(config.get("rainfallStepMin", 15)))))
    report_step_min = max(1, int(round(float(config.get("reportStepMin", 15)))))
    routing_step_sec = max(5, min(300, int(round(float(config.get("routingStepSec", 30))))))

    rain_hh = f"{rain_step_min // 60:02d}:{rain_step_min % 60:02d}"
    rep_hh_mm_ss = f"{report_step_min // 60:02d}:{report_step_min % 60:02d}:00"
    wet_min = max(1, min(rain_step_min, 5))
    wet_hh_mm_ss = f"00:{wet_min:02d}:00"
    route_hh_mm_ss = f"00:{routing_step_sec // 60:02d}:{routing_step_sec % 60:02d}"

    infil = str(config.get("infiltrationMethod") or "CURVE_NUMBER")
    if infil not in ("CURVE_NUMBER", "HORTON", "GREEN_AMPT"):
        infil = "CURVE_NUMBER"
    routing = str(config.get("flowRoutingMethod") or "KINWAVE")
    if routing not in ("KINWAVE", "DYNWAVE", "STEADY"):
        routing = "KINWAVE"
    allow_ponding = "YES" if config.get("allowPonding") else "NO"
    evap_mm_day = max(0.0, float(config.get("evaporationMmPerDay", 0.0)))

    lines: List[str] = [
        "[TITLE]",
        f"EcoSphere Digital Twin - {model_name[:60]}",
        "",
        "[OPTIONS]",
        "FLOW_UNITS           CMS",
        f"INFILTRATION         {infil}",
        f"FLOW_ROUTING         {routing}",
        f"START_DATE           {start_date}",
        f"START_TIME           {start_time}",
        f"REPORT_START_DATE    {start_date}",
        f"REPORT_START_TIME    {start_time}",
        f"END_DATE             {end_date}",
        f"END_TIME             {end_time}",
        f"WET_STEPS            {wet_hh_mm_ss}",
        "DRY_STEPS            00:15:00",
        f"ROUTING_STEP         {route_hh_mm_ss}",
        f"REPORT_STEP          {rep_hh_mm_ss}",
        f"ALLOW_PONDING        {allow_ponding}",
        "",
        "[EVAPORATION]",
        f"CONSTANT             {evap_mm_day:.4f}",
        "",
        "[RAINGAGES]",
        f"RG_MAIN          INTENSITY  {rain_hh}     1.0      TIMESERIES TS_RAIN",
        "",
        "[SUBCATCHMENTS]",
    ]

    for s in subcatchments:
        lines.append(
            f"{s['subcatchmentCode']:<16} RG_MAIN          {s['outletNodeCode']:<16} "
            f"{float(s['areaHa']):<10.4f} {float(s['imperviousPct']):<8.2f} {float(s['widthM']):<10.2f} {float(s['slopePct']):<8.3f} 0"
        )

    lines += ["", "[SUBAREAS]"]
    for s in subcatchments:
        ds_imp = float(s.get("depressionStorageImpervMm", 1.5))
        ds_perv = float(s.get("depressionStoragePervMm", 4.0))
        lines.append(
            f"{s['subcatchmentCode']:<16} 0.015      0.14       {ds_imp:<10.2f} {ds_perv:<10.2f} 25         OUTLET"
        )

    lines += ["", "[INFILTRATION]"]
    for s in subcatchments:
        cn = float(s.get("curveNumber", 75.0))
        if infil == "CURVE_NUMBER":
            lines.append(f"{s['subcatchmentCode']:<16} {cn:<8.2f} 0.5        4.0")
        elif infil == "HORTON":
            max_rate = max(10.0, 120.0 - cn)
            min_rate = max(1.0, (100.0 - cn) * 0.25)
            lines.append(f"{s['subcatchmentCode']:<16} {max_rate:<8.2f} {min_rate:<8.2f} 4.0        7.0        0.0")
        else:
            suction = 110.0
            ksat = max(0.5, (100.0 - cn) * 0.35)
            lines.append(f"{s['subcatchmentCode']:<16} {suction:<8.2f} {ksat:<8.2f} 0.25")

    junctions = [n for n in nodes if n["nodeType"] == "JUNCTION"]
    outfalls = [n for n in nodes if n["nodeType"] == "OUTFALL"]
    storages = [n for n in nodes if n["nodeType"] == "STORAGE"]

    if junctions:
        lines += ["", "[JUNCTIONS]"]
        for n in junctions:
            lines.append(
                f"{n['nodeCode']:<16} {float(n['invertElevM']):<10.3f} {float(n['maxDepthM']):<10.3f} {float(n.get('initDepthM') or 0):<8.3f} 0.0        0.0"
            )

    lines += ["", "[OUTFALLS]"]
    for n in outfalls:
        bc = str(n.get("boundaryCondition") or "FREE")
        if bc not in ("FREE", "NORMAL", "FIXED"):
            bc = "FREE"
        if bc == "FIXED":
            lines.append(f"{n['nodeCode']:<16} {float(n['invertElevM']):<10.3f} FIXED      {float(n['invertElevM']) + 0.5:<8.3f} NO")
        else:
            lines.append(f"{n['nodeCode']:<16} {float(n['invertElevM']):<10.3f} {bc:<10}            NO")

    if storages:
        lines += ["", "[STORAGE]"]
        for n in storages:
            area_m2 = max(25.0, float(n.get("storageAreaM2") or 500.0))
            lines.append(
                f"{n['nodeCode']:<16} {float(n['invertElevM']):<10.3f} {float(n['maxDepthM']):<10.3f} {float(n.get('initDepthM') or 0):<8.3f} FUNCTIONAL 0.0        0.0        {area_m2:<10.2f} 0.0        0.0"
            )

    if conduits:
        lines += ["", "[CONDUITS]"]
        for c in conduits:
            lines.append(
                f"{c['conduitCode']:<16} {c['fromNodeCode']:<16} {c['toNodeCode']:<16} "
                f"{float(c['lengthM']):<10.2f} {float(c['roughness']):<8.4f} 0.0        0.0        0.0        0.0"
            )

        lines += ["", "[XSECTIONS]"]
        for c in conduits:
            shape = str(c.get("shape") or "CIRCULAR")
            g1 = max(0.1, float(c.get("geom1M", 1.0)))
            g2 = float(c.get("geom2M") or (g1 * 1.5 if shape != "CIRCULAR" else 0.0))
            if shape == "RECT_OPEN":
                lines.append(f"{c['conduitCode']:<16} RECT_OPEN    {g1:<8.3f} {g2:<8.3f} 0          0          1")
            elif shape == "TRAPEZOIDAL":
                lines.append(f"{c['conduitCode']:<16} TRAPEZOIDAL  {g1:<8.3f} {g2:<8.3f} 1.5        1.5        1")
            else:
                lines.append(f"{c['conduitCode']:<16} CIRCULAR     {g1:<8.3f} 0          0          0          1")

    # Optional SWMM water quality routing when pollutant config & EMC/concentration exist
    if pollutant_cfg and emc_mg_l is not None and pollutant_cfg.get("useSwmmQualityRouting", True):
        pcode = str(pollutant_cfg.get("pollutantCode") or "TSS")[:12]
        decay = max(0.0, float(pollutant_cfg.get("firstOrderDecayPerDay") or 0.0))
        lines += [
            "",
            "[POLLUTANTS]",
            f"{pcode:<16} MG/L       0.0        0.0        {decay:<8.4f} 0.0        NO         0.0",
            "",
            "[LANDUSES]",
            "WATERSHED_LU     0.0        0.0        0.0",
            "",
            "[COVERAGES]",
        ]
        for s in subcatchments:
            lines.append(f"{s['subcatchmentCode']:<16} WATERSHED_LU 100.0")
        lines += [
            "",
            "[BUILDUP]",
            f"WATERSHED_LU     {pcode:<16} NONE       0.0        0.0        0.0        AREA",
            "",
            "[WASHOFF]",
            f"WATERSHED_LU     {pcode:<16} EMC        {float(emc_mg_l):<10.4f} 0.0        0.0        0.0",
        ]

    lines += ["", "[TIMESERIES]"]
    for r in sorted_rain:
        dt_str = datetime.fromisoformat(r["timestamp"].replace("Z", "+00:00")).astimezone(timezone.utc)
        lines.append(f"TS_RAIN          {dt_str.strftime('%m/%d/%Y %H:%M')}    {float(r['value']):.4f}")

    lines += [
        "",
        "[REPORT]",
        "INPUT      NO",
        "CONTROLS   NO",
        "SUBCATCHMENTS ALL",
        "NODES ALL",
        "LINKS ALL",
        "",
    ]

    return "\n".join(lines), start_iso, end_iso, report_step_min * 60


def run_swmm_simulation(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Execute real EPA SWMM 5.2.4 simulation via pyswmm and return verified outputs + mass balance."""
    model = payload.get("model") or {}
    scenario = payload.get("scenario") or {}
    base_config = model.get("config") or {}
    subcatchments_raw = payload.get("subcatchments") or []
    nodes_raw = payload.get("nodes") or []
    conduits_raw = payload.get("conduits") or []
    rainfall_records = payload.get("rainfallRecords") or []
    pollutant_records = payload.get("pollutantRecords") or []
    pollutant_cfg = scenario.get("pollutantConfig")

    rain_mult = float((scenario.get("parameterOverrides") or {}).get("rainfallMultiplier") or 1.0)
    if rain_mult != 1.0:
        rainfall_records = [
            {**r, "value": round(float(r["value"]) * rain_mult, 4)} for r in rainfall_records
        ]

    subs, nds, cnds, cfg, scen_warnings = _apply_scenario_and_interventions(
        subcatchments_raw, nodes_raw, conduits_raw, scenario, base_config
    )

    source_mult = float(cfg.pop("_pollutantSourceMultiplier", 1.0))

    # Determine EMC or time-aligned concentration series if pollutant config present
    emc_mg_l: Optional[float] = None
    poll_code: Optional[str] = None
    if pollutant_cfg:
        poll_code = str(pollutant_cfg.get("pollutantCode") or "TSS")
        if pollutant_records:
            vals = [float(r["value"]) * source_mult for r in pollutant_records if r.get("value") is not None]
            if vals:
                emc_mg_l = float(np.mean(vals))
        elif pollutant_cfg.get("assumedEmcMgL") is not None:
            emc_mg_l = float(pollutant_cfg["assumedEmcMgL"]) * source_mult

    inp_text, start_iso, end_iso, report_step_sec = build_swmm_inp(
        model_name=str(model.get("name") or "EcoSphere_Twin"),
        config=cfg,
        subcatchments=subs,
        nodes=nds,
        conduits=cnds,
        rainfall_records=rainfall_records,
        pollutant_cfg=pollutant_cfg,
        emc_mg_l=emc_mg_l,
    )

    timestamps: List[str] = []
    rain_series: List[float] = []
    runoff_series: List[float] = []
    outfall_series: List[float] = []
    max_depth_series: List[float] = []
    storage_vol_series: List[float] = []
    poll_conc_series: List[Optional[float]] = []

    outfall_codes = [n["nodeCode"] for n in nds if n["nodeType"] == "OUTFALL"]
    storage_codes = [n["nodeCode"] for n in nds if n["nodeType"] == "STORAGE"]

    with tempfile.TemporaryDirectory(prefix="ecosphere_swmm_") as tmpdir:
        inp_path = os.path.join(tmpdir, "model.inp")
        rpt_path = os.path.join(tmpdir, "model.rpt")
        out_path = os.path.join(tmpdir, "model.out")
        with open(inp_path, "w", encoding="utf-8") as fh:
            fh.write(inp_text)

        conduit_peak_flow: Dict[str, float] = {c["conduitCode"]: 0.0 for c in cnds}
        conduit_peak_vel: Dict[str, float] = {c["conduitCode"]: 0.0 for c in cnds}
        engine_version = "5.2.4"

        with Simulation(inp_path, reportfile=rpt_path, outputfile=out_path) as sim:
            engine_version = str(sim.engine_version)
            sim.step_advance(report_step_sec)
            swmm_subs = {s["subcatchmentCode"]: Subcatchments(sim)[s["subcatchmentCode"]] for s in subs}
            swmm_nodes = {n["nodeCode"]: Nodes(sim)[n["nodeCode"]] for n in nds}
            swmm_links = {c["conduitCode"]: Links(sim)[c["conduitCode"]] for c in cnds}

            for _ in sim:
                cur_dt = sim.current_time
                if cur_dt.tzinfo is None:
                    cur_dt = cur_dt.replace(tzinfo=timezone.utc)
                timestamps.append(cur_dt.isoformat().replace("+00:00", "Z"))

                step_rain = float(np.mean([swmm_subs[k].rainfall for k in swmm_subs])) if swmm_subs else 0.0
                step_runoff = float(sum(swmm_subs[k].runoff for k in swmm_subs))
                step_outflow = float(sum(swmm_nodes[oc].total_inflow for oc in outfall_codes))
                step_max_d = float(max((swmm_nodes[nc].depth for nc in swmm_nodes), default=0.0))
                step_storage = float(sum(swmm_nodes[sc].volume for sc in storage_codes))

                rain_series.append(round(step_rain, 4))
                runoff_series.append(round(step_runoff, 5))
                outfall_series.append(round(step_outflow, 5))
                max_depth_series.append(round(step_max_d, 4))
                storage_vol_series.append(round(step_storage, 3))

                if pollutant_cfg and poll_code and emc_mg_l is not None:
                    # Outfall flow-weighted concentration from SWMM quality solver
                    q_tot = 0.0
                    qc_tot = 0.0
                    for oc in outfall_codes:
                        q_oc = float(swmm_nodes[oc].total_inflow)
                        c_oc = float((swmm_nodes[oc].pollut_quality or {}).get(poll_code, 0.0))
                        q_tot += q_oc
                        qc_tot += q_oc * c_oc
                    poll_conc_series.append(round(qc_tot / q_tot, 4) if q_tot > 1e-9 else 0.0)
                else:
                    poll_conc_series.append(None)

                for ccode, lnk in swmm_links.items():
                    q_abs = abs(float(lnk.flow))
                    if q_abs > conduit_peak_flow[ccode]:
                        conduit_peak_flow[ccode] = q_abs
                    # approximate velocity = Q / A_full if depth>0
                    c_meta = next((x for x in cnds if x["conduitCode"] == ccode), None)
                    if c_meta:
                        g1 = max(0.1, float(c_meta["geom1M"]))
                        area_est = math.pi * (g1 / 2.0) ** 2 if c_meta["shape"] == "CIRCULAR" else g1 * float(c_meta.get("geom2M") or g1)
                        vel = q_abs / max(0.01, area_est)
                        if vel > conduit_peak_vel[ccode]:
                            conduit_peak_vel[ccode] = vel

            sys_stats = SystemStats(sim)
            runoff_stats = dict(sys_stats.runoff_stats)
            routing_stats = dict(sys_stats.routing_stats)

            nodes_summary = []
            for n in nds:
                ns = swmm_nodes[n["nodeCode"]].statistics
                flood_vol = float(ns.get("flooding_volume", 0.0))
                flood_hrs = float(ns.get("flooding_duration", 0.0))
                max_d = float(ns.get("max_depth", 0.0))
                nodes_summary.append({
                    "nodeCode": n["nodeCode"],
                    "nodeType": n["nodeType"],
                    "maxDepthM": round(max_d, 4),
                    "peakInflowCms": round(float(ns.get("peak_total_inflow", 0.0)), 5),
                    "floodingHours": round(flood_hrs, 3),
                    "floodingVolumeM3": round(flood_vol, 3),
                    "surcharged": bool(ns.get("surcharge_duration", 0.0) > 0 or flood_vol > 0),
                })

        rpt_text = ""
        if os.path.exists(rpt_path):
            with open(rpt_path, "r", encoding="utf-8", errors="replace") as rpt_fh:
                rpt_text = rpt_fh.read()

    rpt_parsed = parse_swmm_rpt_continuity(rpt_text)
    total_area_m2 = sum(float(s["areaHa"]) * 10_000.0 for s in subs)
    tol_pct = float(cfg.get("massBalanceTolerancePct", 2.0))

    # Pollutant loading & mass balance
    poll_eval = False
    poll_total_kg: Optional[float] = None
    poll_peak_conc: Optional[float] = None
    poll_missing_reason: Optional[str] = None
    poll_load_series: List[Optional[float]] = [None] * len(timestamps)
    poll_balance_block: Optional[Dict[str, Any]] = None

    if pollutant_cfg:
        if emc_mg_l is None:
            poll_missing_reason = (
                "Pollutant scenario configured without a valid concentration dataset or assumed EMC value; no concentration was fabricated."
            )
        else:
            # If user supplied explicit pollutant concentration series, align it; else use SWMM outfall concentration series
            if pollutant_records and len(pollutant_records) >= 2:
                vals = [float(r["value"]) * source_mult for r in pollutant_records]
                # Resample/align onto simulation step count
                idx_obs = np.linspace(0, 1, len(vals))
                idx_sim = np.linspace(0, 1, max(1, len(outfall_series)))
                conc_for_load = np.interp(idx_sim, idx_obs, vals).tolist()
                poll_conc_series = [round(v, 4) for v in conc_for_load]
            else:
                conc_for_load = [c if c is not None else 0.0 for c in poll_conc_series]

            poll_res = compute_pollutant_loading({
                "flowCms": outfall_series,
                "concentrationMgL": conc_for_load,
                "stepSeconds": report_step_sec,
                "firstOrderDecayPerDay": float(pollutant_cfg.get("firstOrderDecayPerDay") or 0.0),
                "tolerancePct": tol_pct,
            })
            poll_eval = bool(poll_res["evaluated"])
            poll_total_kg = poll_res["totalLoadKg"]
            poll_peak_conc = poll_res.get("peakConcentrationMgL")
            poll_missing_reason = poll_res.get("missingReason")
            if poll_eval:
                poll_load_series = poll_res["loadsKgPerStep"]
                poll_balance_block = poll_res["massBalance"]
    else:
        poll_missing_reason = "No pollutant loading configuration attached to this scenario."

    mass_balance = verify_mass_balance(
        runoff_stats=runoff_stats,
        routing_stats=routing_stats,
        total_subcatchment_area_m2=total_area_m2,
        tolerance_pct=tol_pct,
        pollutant_balance=poll_balance_block,
        rpt_parsed=rpt_parsed,
    )

    conduits_summary = []
    for c in cnds:
        q_max = conduit_peak_flow[c["conduitCode"]]
        g1 = max(0.1, float(c["geom1M"]))
        rough = max(0.008, float(c["roughness"]))
        # Manning full-pipe reference capacity estimate
        n_from = next((n for n in nds if n["nodeCode"] == c["fromNodeCode"]), None)
        n_to = next((n for n in nds if n["nodeCode"] == c["toNodeCode"]), None)
        slope = 0.005
        if n_from and n_to and float(c["lengthM"]) > 0:
            slope = max(0.0005, (float(n_from["invertElevM"]) - float(n_to["invertElevM"])) / float(c["lengthM"]))
        if c["shape"] == "CIRCULAR":
            area_f = math.pi * (g1 / 2.0) ** 2
            rh_f = g1 / 4.0
        else:
            w = max(0.1, float(c.get("geom2M") or g1))
            area_f = g1 * w
            rh_f = area_f / (w + 2.0 * g1)
        q_full = (1.0 / rough) * area_f * (rh_f ** (2.0 / 3.0)) * (slope ** 0.5)
        conduits_summary.append({
            "conduitCode": c["conduitCode"],
            "fromNodeCode": c["fromNodeCode"],
            "toNodeCode": c["toNodeCode"],
            "maxFlowCms": round(q_max, 5),
            "maxVelocityMs": round(conduit_peak_vel[c["conduitCode"]], 3),
            "capacityRatio": round(q_max / max(1e-5, q_full), 3),
        })

    peak_out_idx = int(np.argmax(outfall_series)) if outfall_series else 0
    peak_out_cms = float(outfall_series[peak_out_idx]) if outfall_series else 0.0
    time_to_peak_iso = timestamps[peak_out_idx] if timestamps else None
    t_peak_min = None
    if time_to_peak_iso and timestamps:
        dt0 = datetime.fromisoformat(timestamps[0].replace("Z", "+00:00"))
        dtp = datetime.fromisoformat(time_to_peak_iso.replace("Z", "+00:00"))
        t_peak_min = round((dtp - dt0).total_seconds() / 60.0, 2)

    all_warnings = list(dict.fromkeys(scen_warnings + rpt_parsed["warnings"][:12]))

    return {
        "engineName": "EPA SWMM (pyswmm / swmm.toolkit)",
        "engineVersion": engine_version,
        "inpText": inp_text,
        "rptText": rpt_text,
        "warnings": all_warnings,
        "results": {
            "summary": {
                "totalRainfallMm": round(float(runoff_stats.get("rainfall", 0.0)), 3),
                "totalInfiltrationMm": round(float(runoff_stats.get("infiltration", 0.0)), 3),
                "totalEvaporationMm": round(float(runoff_stats.get("evaporation", 0.0)), 3),
                "totalRunoffMm": round(float(runoff_stats.get("runoff", 0.0)), 3),
                "totalRunoffVolumeM3": round(float(routing_stats.get("wet_weather_inflow", 0.0)), 2),
                "peakOutfallDischargeCms": round(peak_out_cms, 5),
                "peakRunoffRateCms": round(float(max(runoff_series, default=0.0)), 5),
                "timeToPeakIso": time_to_peak_iso,
                "timeToPeakMinutes": t_peak_min,
                "floodedNodesCount": sum(1 for n in nodes_summary if n["floodingVolumeM3"] > 0),
                "totalFloodingVolumeM3": round(float(routing_stats.get("flooding", 0.0)), 3),
                "maxNodeDepthM": round(float(max((n["maxDepthM"] for n in nodes_summary), default=0.0)), 4),
                "maxStorageVolumeM3": round(float(max(storage_vol_series, default=0.0)), 3),
                "pollutantEvaluated": poll_eval,
                "pollutantCode": poll_code if poll_eval else None,
                "totalPollutantLoadKg": poll_total_kg,
                "peakPollutantConcentrationMgL": poll_peak_conc,
                "pollutantMissingReason": poll_missing_reason,
            },
            "timeSeries": {
                "timestamps": timestamps,
                "rainfallIntensityMmHr": rain_series,
                "runoffCms": runoff_series,
                "outfallDischargeCms": outfall_series,
                "maxNodeDepthM": max_depth_series,
                "storageVolumeM3": storage_vol_series,
                "pollutantConcentrationMgL": poll_conc_series,
                "pollutantLoadKgPerStep": poll_load_series,
            },
            "nodesSummary": nodes_summary,
            "conduitsSummary": conduits_summary,
            "massBalance": mass_balance,
            "swmmReportExcerpt": rpt_text[-3500:] if rpt_text else "",
        },
    }
