"""Deterministic planning, data quality, monitoring, infrastructure, budget, risk, and replication engines."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Optional

from .gis_engine import compare_site_geometries, validate_and_profile_geometry
from .models import BlueprintRequestPayload, InfrastructureItemInput


# Domain-aware recommended monitoring parameter catalog (only used as transparent suggestions, never forced)
DOMAIN_PARAMETER_CATALOG: dict[str, list[dict[str, Any]]] = {
    "RIVER": [
        {"parameterId": "do", "parameterName": "Dissolved Oxygen", "domain": "water", "unit": "mg/L", "instrumentCategory": "Multi-parameter DO probe", "requiresLab": False},
        {"parameterId": "ph", "parameterName": "pH", "domain": "water", "unit": "pH", "instrumentCategory": "Calibrated pH meter", "requiresLab": False},
        {"parameterId": "turbidity", "parameterName": "Turbidity", "domain": "water", "unit": "NTU", "instrumentCategory": "Turbidimeter", "requiresLab": False},
        {"parameterId": "ec", "parameterName": "Electrical Conductivity", "domain": "water", "unit": "uS/cm", "instrumentCategory": "Conductivity meter", "requiresLab": False},
        {"parameterId": "temp", "parameterName": "Water Temperature", "domain": "water", "unit": "C", "instrumentCategory": "Thermistor probe", "requiresLab": False},
    ],
    "LAKE": [
        {"parameterId": "do", "parameterName": "Dissolved Oxygen", "domain": "water", "unit": "mg/L", "instrumentCategory": "Multi-parameter DO probe", "requiresLab": False},
        {"parameterId": "ph", "parameterName": "pH", "domain": "water", "unit": "pH", "instrumentCategory": "Calibrated pH meter", "requiresLab": False},
        {"parameterId": "turbidity", "parameterName": "Turbidity", "domain": "water", "unit": "NTU", "instrumentCategory": "Turbidimeter", "requiresLab": False},
        {"parameterId": "nutrients", "parameterName": "Total Nitrogen / Phosphorus", "domain": "water", "unit": "mg/L", "instrumentCategory": "Spectrophotometer / Lab", "requiresLab": True},
    ],
    "WETLAND": [
        {"parameterId": "water_level", "parameterName": "Water Level", "domain": "hydrology", "unit": "m", "instrumentCategory": "Staff gauge / pressure logger", "requiresLab": False},
        {"parameterId": "do", "parameterName": "Dissolved Oxygen", "domain": "water", "unit": "mg/L", "instrumentCategory": "DO probe", "requiresLab": False},
        {"parameterId": "veg_cover", "parameterName": "Vegetation Condition", "domain": "ecology", "unit": "% cover", "instrumentCategory": "Transect quadrat / imagery", "requiresLab": False},
    ],
    "AIR": [
        {"parameterId": "pm25", "parameterName": "PM2.5", "domain": "air", "unit": "ug/m3", "instrumentCategory": "Reference or calibrated optical monitor", "requiresLab": False},
        {"parameterId": "pm10", "parameterName": "PM10", "domain": "air", "unit": "ug/m3", "instrumentCategory": "Particulate monitor", "requiresLab": False},
    ],
    "AGRICULTURAL": [
        {"parameterId": "soil_moisture", "parameterName": "Soil Moisture", "domain": "soil", "unit": "%", "instrumentCategory": "TDR/capacitance probe", "requiresLab": False},
        {"parameterId": "soil_ph", "parameterName": "Soil pH", "domain": "soil", "unit": "pH", "instrumentCategory": "Soil pH kit / lab", "requiresLab": True},
        {"parameterId": "nitrates", "parameterName": "Nitrate-Nitrogen", "domain": "soil", "unit": "mg/kg", "instrumentCategory": "Laboratory extraction", "requiresLab": True},
    ],
    "URBAN": [
        {"parameterId": "pm25", "parameterName": "PM2.5", "domain": "air", "unit": "ug/m3", "instrumentCategory": "Particulate monitor", "requiresLab": False},
        {"parameterId": "temp", "parameterName": "Ambient Temperature", "domain": "climate", "unit": "C", "instrumentCategory": "Weather station", "requiresLab": False},
    ],
}

REUSABLE_COMPONENTS = [
    "General monitoring workflow and sampling chain-of-custody structure",
    "EcoSphere data-recording schema and metadata provenance fields",
    "QA/QC framework (field blanks, duplicates, calibration records)",
    "Blueprint document template structure (Jinja2 f20-template-v1.0)",
    "Training & onboarding checklist framework for field personnel",
    "Risk register taxonomy and local-verification governance rules",
]

LOCATION_SPECIFIC_COMPONENTS = [
    "Geographic site boundary, CRS, centroid, and monitoring station coordinates",
    "Environmental baseline observations and seasonal data gaps",
    "Selected monitoring parameters and site-specific sampling frequencies",
    "Existing local equipment inventory, laboratory access, and utility gaps",
    "Local currency budget, supplier quotes, and operational cost assumptions",
    "Local administrative permissions, site access, and stakeholder coordination",
]


def _classify_quality(score_ratio: float, has_any: bool) -> str:
    if not has_any:
        return "UNAVAILABLE"
    if score_ratio >= 0.90:
        return "VERIFIED"
    if score_ratio >= 0.70:
        return "ACCEPTABLE"
    if score_ratio >= 0.45:
        return "LIMITED"
    return "INCOMPLETE"


def assess_data_quality(payload: BlueprintRequestPayload, spatial: dict[str, Any]) -> dict[str, Any]:
    """Compute transparent 3-dimension confidence assessments without merging into one misleading score."""
    obs = payload.observations
    obs_count = len(obs)
    with_values = [o for o in obs if o.value is not None or (o.textValue and o.textValue.strip())]
    with_units = [o for o in with_values if o.unit.strip()]
    with_dates = [o for o in with_values if o.observedAt]
    with_methods = [o for o in with_values if o.measurementMethod.strip()]
    with_qa = [o for o in with_values if o.qaQcStatus.upper() in ("VERIFIED", "APPROVED", "VALIDATED", "QA_PASSED")]
    with_provenance = [o for o in with_values if o.sourceRecordId or (o.dataSource and o.dataSource != "manual_input")]

    completeness = (len(with_values) / obs_count) if obs_count > 0 else 0.0
    unit_consistency = (len(with_units) / len(with_values)) if with_values else 0.0
    temporal_relevance = (len(with_dates) / len(with_values)) if with_values else 0.0
    method_availability = (len(with_methods) / len(with_values)) if with_values else 0.0
    qa_ratio = (len(with_qa) / len(with_values)) if with_values else 0.0
    prov_ratio = (len(with_provenance) / len(with_values)) if with_values else 0.0

    # Environmental condition confidence (explicit weighted formula exposed)
    env_weights = {
        "completeness": 0.25,
        "unitConsistency": 0.15,
        "temporalRelevance": 0.15,
        "methodAvailability": 0.15,
        "qaQcVerified": 0.15,
        "provenance": 0.15,
    }
    env_score = (
        completeness * env_weights["completeness"]
        + unit_consistency * env_weights["unitConsistency"]
        + temporal_relevance * env_weights["temporalRelevance"]
        + method_availability * env_weights["methodAvailability"]
        + qa_ratio * env_weights["qaQcVerified"]
        + prov_ratio * env_weights["provenance"]
    )
    env_state = _classify_quality(env_score, obs_count > 0 and len(with_values) > 0)

    # Implementation feasibility (monitoring plan + spatial + infrastructure + personnel)
    has_spatial = bool(spatial.get("valid"))
    has_boundary = bool(spatial.get("hasBoundary"))
    has_monitoring = len(payload.monitoringRequirements) > 0
    infra = payload.infrastructure
    infra_known = [i for i in infra if i.status != "UNKNOWN"]
    infra_operational = [i for i in infra if i.status == "OPERATIONAL"]
    has_personnel = any(i.category == "PERSONNEL" and i.quantityAvailable > 0 for i in infra)
    has_lab_info = any(i.category == "LAB" for i in infra)

    feasibility_components = {
        "spatialValidated": 1.0 if has_boundary else (0.5 if has_spatial else 0.0),
        "monitoringDefined": 1.0 if has_monitoring else 0.0,
        "infrastructureDocumented": (len(infra_known) / len(infra)) if infra else 0.0,
        "operationalCoverage": (len(infra_operational) / len(infra)) if infra else 0.0,
        "personnelDocumented": 1.0 if has_personnel else 0.0,
    }
    feas_score = (
        feasibility_components["spatialValidated"] * 0.25
        + feasibility_components["monitoringDefined"] * 0.25
        + feasibility_components["infrastructureDocumented"] * 0.20
        + feasibility_components["operationalCoverage"] * 0.15
        + feasibility_components["personnelDocumented"] * 0.15
    )
    feas_state = _classify_quality(feas_score, has_spatial or has_monitoring or bool(infra))

    # Budget reliability
    b_items = payload.budgetItems
    priced_items = [b for b in b_items if b.unitPrice is not None]
    verified_prices = [b for b in priced_items if b.costConfidence in ("VERIFIED_QUOTE", "INSTITUTION_PRICE")]
    budget_limit_set = payload.budgetProfile.totalAvailableBudget is not None
    price_completeness = (len(priced_items) / len(b_items)) if b_items else 0.0
    verified_ratio = (len(verified_prices) / len(priced_items)) if priced_items else 0.0
    budget_score = (
        (0.45 * price_completeness)
        + (0.35 * verified_ratio)
        + (0.20 if budget_limit_set else 0.0)
    )
    budget_state = _classify_quality(budget_score, bool(b_items) or budget_limit_set)

    # Pre-generation validation statements computed strictly from actual inputs
    validation_summary = [
        {
            "dimension": "Environmental data coverage",
            "status": env_state,
            "message": (
                f"{len(with_values)} observation(s) supplied across {len(set(o.parameterName for o in with_values))} parameter(s)."
                if with_values
                else "No environmental baseline measurements supplied — plan will mark baseline as DATA NOT AVAILABLE."
            ),
        },
        {
            "dimension": "Spatial boundary",
            "status": "VERIFIED" if has_boundary else ("LIMITED" if has_spatial else "UNAVAILABLE"),
            "message": (
                f"Validated {spatial.get('areaKm2')} km2 boundary ({spatial.get('projectedCrs')})."
                if has_boundary
                else (
                    "Point coordinates validated without polygon boundary; area calculation unavailable."
                    if has_spatial
                    else "Spatial boundary not supplied or invalid."
                )
            ),
        },
        {
            "dimension": "Monitoring equipment & infrastructure",
            "status": "ACCEPTABLE" if (infra and len(infra_known) == len(infra)) else ("INCOMPLETE" if infra else "UNAVAILABLE"),
            "message": (
                f"{len(infra_operational)}/{len(infra)} documented resource(s) operational; {len(infra) - len(infra_known)} unknown."
                if infra
                else "Monitoring equipment and facility inventory has not been supplied."
            ),
        },
        {
            "dimension": "Laboratory availability",
            "status": "ACCEPTABLE" if has_lab_info else "UNVERIFIED",
            "message": (
                "Laboratory capacity documented in infrastructure inventory."
                if has_lab_info
                else "Laboratory availability is not confirmed."
            ),
        },
        {
            "dimension": "Cost inputs",
            "status": budget_state,
            "message": (
                f"{len(priced_items)}/{len(b_items)} line item(s) priced; {len(b_items) - len(priced_items)} unknown cost(s)."
                if b_items
                else "No budget line items supplied."
            ),
        },
        {
            "dimension": "Regulatory & local permissions",
            "status": "UNVERIFIED",
            "message": "Local regulatory approvals, site access permissions, and ethics/community reviews require human verification.",
        },
    ]

    return {
        "environmentalConditionConfidence": {
            "state": env_state,
            "score": round(env_score * 100, 1) if obs_count > 0 else None,
            "formula": "weighted sum of completeness (25%), unit consistency (15%), temporal metadata (15%), method availability (15%), QA/QC verification (15%), provenance (15%)",
            "weights": env_weights,
            "components": {
                "completeness": round(completeness, 3),
                "unitConsistency": round(unit_consistency, 3),
                "temporalRelevance": round(temporal_relevance, 3),
                "methodAvailability": round(method_availability, 3),
                "qaQcVerified": round(qa_ratio, 3),
                "provenance": round(prov_ratio, 3),
            },
            "limitations": [] if env_state in ("VERIFIED", "ACCEPTABLE") else [
                "Sparse, unverified, or undated baseline observations reduce confidence in environmental conditions."
            ],
        },
        "implementationFeasibilityConfidence": {
            "state": feas_state,
            "score": round(feas_score * 100, 1) if (has_spatial or has_monitoring or infra) else None,
            "formula": "weighted sum of spatial validation (25%), monitoring definition (25%), infrastructure documentation (20%), operational coverage (15%), personnel availability (15%)",
            "components": {k: round(v, 3) for k, v in feasibility_components.items()},
            "limitations": [] if feas_state in ("VERIFIED", "ACCEPTABLE") else [
                "Unconfirmed equipment, personnel, or site boundary lowers deployment feasibility confidence."
            ],
        },
        "budgetReliabilityConfidence": {
            "state": budget_state,
            "score": round(budget_score * 100, 1) if (b_items or budget_limit_set) else None,
            "formula": "weighted sum of priced item ratio (45%), verified/institutional quote ratio (35%), available budget cap supplied (20%)",
            "components": {
                "priceCompleteness": round(price_completeness, 3),
                "verifiedQuoteRatio": round(verified_ratio, 3),
                "budgetCapSupplied": 1.0 if budget_limit_set else 0.0,
            },
            "limitations": [] if (b_items and len(priced_items) == len(b_items) and verified_ratio >= 0.5) else [
                "Missing prices or unverified user estimates mean total cost is an incomplete planning estimate, not a market quote."
            ],
        },
        "preGenerationValidation": validation_summary,
    }


def interpret_environmental_baseline(payload: BlueprintRequestPayload) -> dict[str, Any]:
    """Produce a transparent, non-causal interpretation of actual supplied observations."""
    entries = []
    concerns = []
    gaps = []
    priorities = []
    observed_names = set()

    for o in payload.observations:
        observed_names.add(o.parameterName.strip().lower())
        has_val = o.value is not None or (o.textValue is not None and o.textValue.strip() != "")
        if not has_val:
            entries.append(
                {
                    "parameterName": o.parameterName,
                    "domain": o.domain,
                    "status": "DATA NOT AVAILABLE",
                    "value": None,
                    "unit": o.unit,
                    "observedAt": o.observedAt,
                    "dataSource": o.dataSource,
                    "sourceRecordId": o.sourceRecordId,
                    "qaQcStatus": "UNAVAILABLE",
                    "interpretation": "DATA NOT AVAILABLE — collect baseline measurement before intervention.",
                    "limitations": "Missing measurement cannot be inferred or synthesized.",
                }
            )
            gaps.append(f"Baseline value missing for {o.parameterName}.")
            priorities.append(f"Establish baseline observation for {o.parameterName}.")
            continue

        interp = "Observed value recorded; no applicable reference range supplied."
        if o.value is not None and (o.referenceMin is not None or o.referenceMax is not None):
            below = o.referenceMin is not None and o.value < o.referenceMin
            above = o.referenceMax is not None and o.value > o.referenceMax
            if below or above:
                direction = "below" if below else "above"
                bound = o.referenceMin if below else o.referenceMax
                ref_label = o.referenceSource or "supplied reference range (source unverified)"
                interp = f"Single observation ({o.value} {o.unit}) is {direction} reference bound ({bound} {o.unit}) [{ref_label}]. Requires multi-sample confirmation."
                concerns.append(f"{o.parameterName} observed {direction} supplied bound ({o.value} vs {bound} {o.unit}) — requires confirmation; not causal diagnosis.")
                priorities.append(f"Prioritize repeat QA/QC-verified sampling for {o.parameterName}.")
            else:
                interp = f"Within supplied reference range ({o.referenceMin}–{o.referenceMax} {o.unit})."

        entries.append(
            {
                "parameterName": o.parameterName,
                "domain": o.domain,
                "status": o.qaQcStatus or "UNVERIFIED",
                "value": o.value if o.value is not None else o.textValue,
                "unit": o.unit,
                "observedAt": o.observedAt or "Undated",
                "samplingLocation": o.samplingLocation or "Unspecified",
                "measurementMethod": o.measurementMethod or "Unspecified",
                "dataSource": o.dataSource,
                "sourceModule": o.sourceModule,
                "sourceRecordId": o.sourceRecordId,
                "instrumentRef": o.instrumentRef,
                "uncertainty": o.uncertainty or "Not supplied",
                "referenceRange": (
                    f"{o.referenceMin if o.referenceMin is not None else '—'} to {o.referenceMax if o.referenceMax is not None else '—'} {o.unit}"
                    if (o.referenceMin is not None or o.referenceMax is not None)
                    else "Not supplied"
                ),
                "referenceSource": o.referenceSource or "None supplied",
                "interpretation": interp,
                "limitations": "Correlation or single observations do not establish causation; seasonal coverage requires multi-period records.",
            }
        )

    # Identify candidate variables absent for the site category
    candidate_list = DOMAIN_PARAMETER_CATALOG.get(payload.site.siteCategory, DOMAIN_PARAMETER_CATALOG.get(payload.site.environmentalDomain.upper(), []))
    for cand in candidate_list:
        if cand["parameterName"].lower() not in observed_names:
            gaps.append(f"Candidate parameter '{cand['parameterName']}' ({cand['unit']}) has no supplied baseline record.")

    if len(payload.observations) == 0:
        gaps.append("No baseline environmental observations supplied yet — baseline status is DATA NOT AVAILABLE.")
        priorities.append("Conduct initial baseline survey or link verified EcoSphere source records before finalizing monitoring thresholds.")

    if payload.unavailableModules:
        gaps.append(f"EcoSphere source module(s) unavailable in current environment: {', '.join(payload.unavailableModules)}.")

    return {
        "entries": entries,
        "potentialConcerns": concerns,
        "dataGaps": gaps,
        "monitoringPriorities": priorities,
        "causalDisclaimer": "Baseline observations describe recorded conditions only; causal attribution requires structured experimental design (e.g., F07 BACI evaluation) and adequate temporal coverage.",
    }


def build_monitoring_plan(payload: BlueprintRequestPayload, spatial: dict[str, Any]) -> dict[str, Any]:
    """Generate operational monitoring plan, schedule, and QA/QC protocol."""
    locs_by_id = {loc.id: loc for loc in payload.monitoringLocations}
    duration_months = payload.pilot.monitoringDurationMonths or 6
    requirements_out = []
    schedule_out = []
    has_lab_req = False

    for req in payload.monitoringRequirements:
        if req.requiresLab:
            has_lab_req = True
        freq_pm = req.frequencyPerMonth or 1.0
        total_events = int(round(freq_pm * duration_months))
        loc_names = [locs_by_id[lid].name for lid in req.locationIds if lid in locs_by_id]
        if not loc_names and payload.monitoringLocations:
            loc_names = [l.name for l in payload.monitoringLocations]

        freq_label = req.frequencyLabel or (
            f"{req.frequencyPerMonth:g}x / month" if req.frequencyPerMonth else "Frequency pending confirmation"
        )
        method_note = (
            req.methodReference
            if req.methodReferenceStatus == "VERIFIED" and req.methodReference
            else "Requires expert confirmation of approved standard method"
        )
        qa_notes = req.qaQcNotes or (
            "Calibration log, field blank (10% batches), duplicate sample, chain-of-custody record, unit verification."
            if req.requiresLab
            else "Pre/post-deployment calibration check, sensor drift check, metadata & unit validation, missing-data flag."
        )
        requirements_out.append(
            {
                "parameterId": req.parameterId or req.parameterName.lower().replace(" ", "_"),
                "parameterName": req.parameterName,
                "domain": req.domain,
                "unit": req.unit or "TBD",
                "objective": req.objective or f"Monitor {req.parameterName} against pilot objectives",
                "measurementMethod": req.measurementMethod or "Method not yet confirmed",
                "samplingMethod": req.samplingMethod or ("Grab sample with preserved transport" if req.requiresLab else "In-situ reading"),
                "frequencyLabel": freq_label,
                "frequencyPerMonth": req.frequencyPerMonth,
                "estimatedEventsOverPilot": total_events,
                "monitoringPeriodMonths": duration_months,
                "locations": loc_names or ["Location pending site verification"],
                "instrumentCategory": req.instrumentCategory or "Unspecified instrument",
                "requiresLab": req.requiresLab,
                "responsibleRole": req.responsibleRole,
                "qaQcRequirement": qa_notes,
                "methodReferenceStatus": req.methodReferenceStatus,
                "methodReference": method_note,
                "expectedOutput": f"QA/QC-flagged {req.parameterName} time series logged to EcoSphere.",
                "limitations": "Proposed frequency reflects planning inputs, not a mandatory regulatory standard.",
            }
        )
        schedule_out.append(
            {
                "activity": f"Sample & record {req.parameterName}",
                "parameter": req.parameterName,
                "location": ", ".join(loc_names) if loc_names else "TBD",
                "frequency": freq_label,
                "estimatedSessions": total_events,
                "responsibleTeam": req.responsibleRole,
                "requiredEquipment": req.instrumentCategory or "TBD",
                "fieldRecords": "Timestamp (ISO-8601), operator, coordinates, instrument ID, calibration ID, raw value + unit",
                "laboratoryProcessing": "Required — confirm turnaround & chain of custody" if req.requiresLab else "Field measurement only",
                "expectedResult": f"{req.parameterName} record imported via EcoSphere F05/Monitoring",
            }
        )

    qa_qc_checklist = [
        "Pre-deployment instrument calibration verified and logged",
        "Consistent measurement units enforced against EcoSphere registry",
        "Missing or suspect readings explicitly flagged (never replaced with zeros or guesses)",
        "Uncertainty estimates and detection limits recorded where available",
        "Independent reviewer check before marking records VERIFIED",
    ]
    if has_lab_req:
        qa_qc_checklist.extend([
            "Field blanks and duplicate samples collected per laboratory method",
            "Chain-of-custody forms signed from field collection through lab receipt",
        ])

    suggested_alternatives = []
    if not requirements_out:
        cat_items = DOMAIN_PARAMETER_CATALOG.get(payload.site.siteCategory, DOMAIN_PARAMETER_CATALOG["RIVER"])
        suggested_alternatives = [
            f"{c['parameterName']} ({c['unit']}) — {c['instrumentCategory']}" for c in cat_items
        ]

    return {
        "requirements": requirements_out,
        "schedule": schedule_out,
        "locations": spatial.get("stationChecks", []),
        "qaQcProtocol": qa_qc_checklist,
        "requiresLaboratory": has_lab_req,
        "suggestedParametersIfEmpty": suggested_alternatives,
        "disclaimer": "Generated protocols are proposed operational planning procedures and do not constitute officially certified laboratory or regulatory standards.",
    }


def analyze_infrastructure_gaps(items: list[InfrastructureItemInput]) -> dict[str, Any]:
    """Compare required vs available infrastructure inventory honestly across 6 categories."""
    gaps = []
    summary_by_category: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"documented": 0, "operational": 0, "gaps": 0}
    )
    alternatives = []

    for it in items:
        summary_by_category[it.category]["documented"] += 1
        if it.status == "OPERATIONAL":
            summary_by_category[it.category]["operational"] += 1

        effective_avail = it.quantityAvailable if it.status == "OPERATIONAL" else 0.0
        shortfall = max(0.0, it.quantityRequired - effective_avail)
        needs_action = shortfall > 0 or it.status in ("NEEDS_MAINTENANCE", "INSUFFICIENT_CAPACITY", "UNAVAILABLE", "PLANNED_PROCUREMENT", "UNKNOWN")

        if needs_action:
            summary_by_category[it.category]["gaps"] += 1
            if it.status == "NEEDS_MAINTENANCE":
                resolution = "Schedule calibration/maintenance before deployment; verify spare parts."
                priority = "HIGH"
            elif it.status == "UNKNOWN":
                resolution = "Complete physical inventory inspection before procurement."
                priority = "MEDIUM"
            elif it.category == "LAB":
                resolution = "Confirm partner or external accredited laboratory capacity and turnaround."
                priority = "HIGH"
                alternatives.append(
                    f"{it.name}: External laboratory service can substitute temporarily — trade-off: higher per-sample transport cost and longer turnaround."
                )
            elif it.category == "EQUIPMENT":
                resolution = f"Procure or borrow {shortfall:g} {it.unit}(s) of {it.name}."
                priority = "HIGH" if shortfall > 0 else "MEDIUM"
                alternatives.append(
                    f"{it.name}: Manual grab sampling may cover baseline while automated units are procured — trade-off: lower temporal resolution and higher labor."
                )
            elif it.category == "PERSONNEL":
                resolution = f"Assign or train {shortfall:g} additional {it.name} role(s)."
                priority = "HIGH"
            else:
                resolution = f"Address shortfall of {shortfall:g} {it.unit}(s) or confirm backup arrangement."
                priority = "MEDIUM"

            gaps.append(
                {
                    "itemId": it.id,
                    "name": it.name,
                    "category": it.category,
                    "status": it.status,
                    "required": it.quantityRequired,
                    "availableOperational": effective_avail,
                    "shortfall": round(shortfall, 2),
                    "unit": it.unit,
                    "priority": priority,
                    "proposedResolution": resolution,
                    "budgetDependency": "Cost verification required" if it.unitCost is None else f"Estimated unit cost {it.unitCost} {it.currency or ''}",
                    "responsibleRole": "Project Coordinator",
                }
            )

    return {
        "totalDocumentedItems": len(items),
        "operationalCount": sum(1 for i in items if i.status == "OPERATIONAL"),
        "gapCount": len(gaps),
        "gaps": gaps,
        "summaryByCategory": dict(summary_by_category),
        "alternatives": alternatives,
    }


def calculate_budget(payload: BlueprintRequestPayload) -> dict[str, Any]:
    """Deterministic multi-currency-safe budget calculation treating missing prices as incomplete, NEVER zero."""
    profile = payload.budgetProfile
    base_currency = profile.currency.upper()
    months = profile.budgetPeriodMonths
    rates = {k.upper(): float(v) for k, v in profile.exchangeRates.items() if v and v > 0}

    known_items = []
    unknown_items = []
    totals_by_category: dict[str, float] = defaultdict(float)
    totals_by_type: dict[str, float] = defaultdict(float)
    unconverted_currencies: dict[str, float] = defaultdict(float)
    recurring_monthly = 0.0
    initial_total = 0.0
    total_known_base = 0.0

    for item in payload.budgetItems:
        item_curr = item.currency.upper()
        multiplier = months if item.recurrence == "MONTHLY" else (months / 12.0 if item.recurrence == "ANNUAL" else 1.0)
        if item.unitPrice is None:
            unknown_items.append(
                {
                    "id": item.id,
                    "name": item.name,
                    "category": item.category,
                    "quantity": item.quantity,
                    "unit": item.unit,
                    "currency": item_curr,
                    "scenarioTier": item.scenarioTier,
                    "reason": "Unit price not supplied — NOT treated as zero.",
                }
            )
            continue

        line_total = round(item.quantity * item.unitPrice * multiplier, 2)
        converted = None
        conversion_note = None
        if item_curr == base_currency:
            converted = line_total
        elif item_curr in rates:
            converted = round(line_total * rates[item_curr], 2)
            conversion_note = f"Converted {item_curr}->{base_currency} at user-supplied rate {rates[item_curr]}"
        else:
            unconverted_currencies[item_curr] = round(unconverted_currencies[item_curr] + line_total, 2)
            conversion_note = f"Kept separate in {item_curr} (no exchange rate configured to {base_currency})"

        entry = {
            "id": item.id,
            "name": item.name,
            "category": item.category,
            "expenseType": item.expenseType,
            "recurrence": item.recurrence,
            "quantity": item.quantity,
            "unit": item.unit,
            "unitPrice": item.unitPrice,
            "currency": item_curr,
            "lineTotal": line_total,
            "convertedTotalBase": converted,
            "conversionNote": conversion_note,
            "costConfidence": item.costConfidence,
            "supplierOrSource": item.supplierOrSource or "Unspecified",
            "scenarioTier": item.scenarioTier,
        }
        known_items.append(entry)

        if converted is not None:
            total_known_base += converted
            totals_by_category[item.category] = round(totals_by_category[item.category] + converted, 2)
            totals_by_type[item.expenseType] = round(totals_by_type[item.expenseType] + converted, 2)
            if item.recurrence == "MONTHLY":
                recurring_monthly += round(item.quantity * item.unitPrice * (rates[item_curr] if item_curr in rates else 1.0), 2)
            elif item.recurrence == "INITIAL":
                initial_total += converted

    contingency = round(total_known_base * (profile.contingencyPercent / 100.0), 2)
    tax = round((total_known_base + contingency) * (profile.taxPercent / 100.0), 2)
    grand_known_total = round(total_known_base + contingency + tax, 2)

    cap = profile.totalAvailableBudget
    remaining = round(cap - grand_known_total, 2) if cap is not None else None
    deficit = round(max(0.0, grand_known_total - cap), 2) if cap is not None else None
    coverage_pct = round((cap / grand_known_total) * 100.0, 1) if (cap is not None and grand_known_total > 0) else None

    is_incomplete = len(unknown_items) > 0 or len(unconverted_currencies) > 0
    estimate_status = (
        "INCOMPLETE_ESTIMATE"
        if is_incomplete
        else ("NO_ITEMS_SUPPLIED" if len(known_items) == 0 else "COMPLETE_USER_ESTIMATE")
    )

    # Scenario analysis (minimum viable / standard / expanded) strictly derived from tagged items
    def _scenario_sum(allowed_tiers: set[str]) -> dict[str, Any]:
        sub_known = sum(
            e["convertedTotalBase"]
            for e in known_items
            if e["scenarioTier"] in allowed_tiers and e["convertedTotalBase"] is not None
        )
        sub_unknown = sum(1 for u in unknown_items if u["scenarioTier"] in allowed_tiers)
        sub_items = [e["name"] for e in known_items if e["scenarioTier"] in allowed_tiers] + [
            u["name"] for u in unknown_items if u["scenarioTier"] in allowed_tiers
        ]
        return {
            "knownTotalBase": round(sub_known, 2),
            "unknownItemCount": sub_unknown,
            "itemCount": len(sub_items),
            "currency": base_currency,
            "estimateComplete": sub_unknown == 0,
        }

    scenarios = {
        "MINIMUM": {
            "label": "Minimum Viable Pilot",
            "tradeOff": "Includes only MINIMUM-tagged core safety/monitoring items; reduced spatial or temporal coverage.",
            **_scenario_sum({"MINIMUM"}),
        },
        "STANDARD": {
            "label": "Standard Pilot",
            "tradeOff": "Includes MINIMUM + STANDARD items matching baseline monitoring requirements.",
            **_scenario_sum({"MINIMUM", "STANDARD"}),
        },
        "EXPANDED": {
            "label": "Expanded Pilot",
            "tradeOff": "Includes all MINIMUM, STANDARD, and EXPANDED items for broader stations or automation.",
            **_scenario_sum({"MINIMUM", "STANDARD", "EXPANDED"}),
        },
    }

    recommendations = []
    if deficit and deficit > 0:
        recommendations.append(
            f"Funding gap of {deficit:,.2f} {base_currency} detected — review phasing non-essential EXPANDED items or securing partner cost-sharing."
        )
    if unknown_items:
        recommendations.append(
            f"{len(unknown_items)} line item(s) lack supplied unit prices; obtain supplier quotes before committing procurement."
        )
    if unconverted_currencies:
        recommendations.append(
            f"Unconverted currency totals present ({', '.join(unconverted_currencies.keys())}); supply explicit exchange rates to merge totals."
        )
    if not recommendations:
        recommendations.append(
            "Verify user-supplied cost estimates against formal supplier quotations prior to procurement approval."
        )

    return {
        "baseCurrency": base_currency,
        "budgetPeriodMonths": months,
        "totalAvailableBudget": cap,
        "fundingSource": profile.fundingSource or "Not specified",
        "subtotalKnownBase": round(total_known_base, 2),
        "contingencyPercent": profile.contingencyPercent,
        "contingencyAmount": contingency,
        "taxPercent": profile.taxPercent,
        "taxAmount": tax,
        "grandKnownTotalBase": grand_known_total,
        "budgetRemainingBase": remaining,
        "budgetDeficitBase": deficit,
        "budgetCoveragePercent": coverage_pct,
        "initialImplementationTotalBase": round(initial_total, 2),
        "recurringMonthlyTotalBase": round(recurring_monthly, 2),
        "totalsByCategory": dict(totals_by_category),
        "totalsByExpenseType": dict(totals_by_type),
        "unconvertedCurrencies": dict(unconverted_currencies),
        "knownItems": known_items,
        "unknownItems": unknown_items,
        "estimateStatus": estimate_status,
        "scenarios": scenarios,
        "recommendations": recommendations,
    }


def _detect_task_cycles(tasks: list[dict[str, Any]]) -> list[str]:
    graph = {t["id"]: list(t.get("dependsOn", [])) for t in tasks}
    state: dict[str, int] = {}
    errors: list[str] = []

    def dfs(node: str) -> None:
        state[node] = 1
        for nxt in graph.get(node, []):
            if nxt == node:
                errors.append(f"Task '{node}' cannot depend on itself.")
            elif state.get(nxt) == 1:
                errors.append(f"Circular dependency detected involving '{node}' -> '{nxt}'.")
            elif state.get(nxt, 0) == 0 and nxt in graph:
                dfs(nxt)
        state[node] = 2

    for t in tasks:
        if state.get(t["id"], 0) == 0:
            dfs(t["id"])
    return errors


def build_deployment_plan(
    payload: BlueprintRequestPayload,
    infra: dict[str, Any],
    budget: dict[str, Any],
) -> dict[str, Any]:
    """Generate ordered, actionable deployment phases and cycle-checked task dependencies."""
    has_start = bool(payload.pilot.startDate)
    duration_months = payload.pilot.monitoringDurationMonths or 6
    needs_procurement = any(g["category"] == "EQUIPMENT" for g in infra["gaps"])
    needs_lab = any(r.requiresLab for r in payload.monitoringRequirements)

    tasks: list[dict[str, Any]] = [
        {
            "id": "T1",
            "phase": "1. Site Preparation & Baseline Review",
            "title": "Verify site access, safety conditions, and reference coordinates",
            "description": f"Field-confirm {payload.site.siteName} boundary, safe access paths, and existing site assets.",
            "responsibleRole": "Project Coordinator",
            "durationDays": 5,
            "dependsOn": [],
            "completionCriteria": "Documented site reconnaissance note with verified coordinates.",
            "status": "PLANNED",
        },
        {
            "id": "T2",
            "phase": "2. Permissions & Stakeholder Coordination",
            "title": "Verify local regulatory approvals and institutional permissions (human verification required)",
            "description": "Confirm landowner, institutional, environmental agency, and community permissions required locally.",
            "responsibleRole": "Organization Administrator",
            "durationDays": 10,
            "dependsOn": ["T1"],
            "completionCriteria": "Signed local approval checklist attached by responsible authority.",
            "status": "REQUIRES_VERIFICATION",
        },
    ]

    prev_ready = "T2"
    if needs_procurement:
        tasks.append(
            {
                "id": "T3",
                "phase": "3. Procurement & Logistics",
                "title": "Procure missing monitoring equipment and consumables",
                "description": f"Address {len([g for g in infra['gaps'] if g['category'] == 'EQUIPMENT'])} equipment gap(s) after verifying supplier quotations.",
                "responsibleRole": "Financial Contributor",
                "durationDays": 14,
                "dependsOn": ["T2"],
                "completionCriteria": "Purchase orders verified against approved budget.",
                "status": "PLANNED",
            }
        )
        prev_ready = "T3"

    if needs_lab:
        tasks.append(
            {
                "id": "T4",
                "phase": "3. Procurement & Logistics",
                "title": "Confirm laboratory analytical capacity and chain-of-custody agreement",
                "description": "Verify detection limits, sample containers, turnaround time, and pricing with laboratory.",
                "responsibleRole": "Monitoring Coordinator",
                "durationDays": 7,
                "dependsOn": ["T1"],
                "completionCriteria": "Written lab confirmation with method references.",
                "status": "PLANNED",
            }
        )

    tasks.extend([
        {
            "id": "T5",
            "phase": "4. Installation & Calibration",
            "title": "Install stations and calibrate field instruments",
            "description": "Verify station placement, mounting stability, power/connectivity, and record baseline calibration logs.",
            "responsibleRole": "Field Technician",
            "durationDays": 5,
            "dependsOn": [prev_ready],
            "completionCriteria": "Calibration certificates/logs recorded for all active instruments.",
            "status": "PLANNED",
        },
        {
            "id": "T6",
            "phase": "5. Pilot Execution & Data Collection",
            "title": f"Execute scheduled environmental monitoring ({duration_months} month cycle)",
            "description": "Collect observations according to the F20 Monitoring Protocol and upload to EcoSphere.",
            "responsibleRole": "Monitoring Coordinator",
            "durationDays": duration_months * 30,
            "dependsOn": ["T5", "T4"] if needs_lab else ["T5"],
            "completionCriteria": "Scheduled sampling records submitted with complete metadata.",
            "status": "PLANNED",
        },
        {
            "id": "T7",
            "phase": "6. QA/QC Review & Replication Readiness",
            "title": "Audit QA/QC flags, evaluate pilot outcomes, and assess replication readiness",
            "description": "Review data completeness, budget variance, and prepare F20 replication template lessons learned.",
            "responsibleRole": "Research Lead",
            "durationDays": 10,
            "dependsOn": ["T6"],
            "completionCriteria": "QA/QC summary signed off by Research Lead before marking pilot ready to replicate.",
            "status": "PLANNED",
        },
    ])

    cycle_errors = _detect_task_cycles(tasks)
    if cycle_errors:
        raise ValueError("; ".join(cycle_errors))

    phases = []
    seen_phases = []
    for t in tasks:
        if t["phase"] not in seen_phases:
            seen_phases.append(t["phase"])
    for ph in seen_phases:
        ph_tasks = [t for t in tasks if t["phase"] == ph]
        phases.append(
            {
                "phase": ph,
                "taskCount": len(ph_tasks),
                "estimatedDurationDays": sum(t["durationDays"] for t in ph_tasks),
                "tasks": ph_tasks,
            }
        )

    return {
        "startDate": payload.pilot.startDate,
        "calendarDatesAssigned": has_start,
        "dateNote": (
            f"Relative durations anchored to supplied start date {payload.pilot.startDate}."
            if has_start
            else "No start date supplied — tasks use relative day estimates rather than fabricated calendar dates."
        ),
        "phases": phases,
        "tasks": tasks,
        "criticalDependencies": [
            "Local permissions and site access approval must be verified by humans prior to physical installation.",
            "Equipment calibration must precede operational data collection.",
        ] + (["Budget deficit must be resolved prior to procurement."] if (budget.get("budgetDeficitBase") or 0) > 0 else []),
    }


def assess_risks(
    payload: BlueprintRequestPayload,
    quality: dict[str, Any],
    infra: dict[str, Any],
    budget: dict[str, Any],
) -> dict[str, Any]:
    """Explainable 1–9 (Likelihood 1-3 × Impact 1-3) risk register grounded in actual project gaps."""
    risks: list[dict[str, Any]] = []

    def add(rid: str, category: str, desc: str, evidence: str, likelihood: int, impact: int, mitigation: str, role: str) -> None:
        score = likelihood * impact
        priority = "HIGH" if score >= 6 else ("MEDIUM" if score >= 3 else "LOW")
        risks.append(
            {
                "id": rid,
                "category": category,
                "description": desc,
                "supportingInput": evidence,
                "likelihood": likelihood,
                "impact": impact,
                "riskScore": score,
                "priority": priority,
                "mitigation": mitigation,
                "responsibleRole": role,
                "status": "OPEN",
            }
        )

    if quality["environmentalConditionConfidence"]["state"] in ("UNAVAILABLE", "INCOMPLETE", "LIMITED"):
        add(
            "R-ENV-01",
            "Environmental Data Gaps",
            "Incomplete or unverified environmental baseline may distort monitoring priorities.",
            f"Environmental confidence: {quality['environmentalConditionConfidence']['state']}",
            3,
            2,
            "Conduct preliminary baseline sampling and link verified EcoSphere source records before scaling.",
            "Research Lead",
        )

    if infra["gapCount"] > 0:
        add(
            "R-INF-01",
            "Infrastructure Shortfalls",
            "Documented equipment, laboratory, utility, or staffing gaps could delay deployment.",
            f"{infra['gapCount']} infrastructure gap(s) identified",
            3,
            3,
            "Address high-priority gaps via procurement, maintenance, or documented partner laboratory alternatives.",
            "Project Coordinator",
        )

    if (budget.get("budgetDeficitBase") or 0) > 0 or budget["estimateStatus"] == "INCOMPLETE_ESTIMATE":
        add(
            "R-FIN-01",
            "Funding & Cost Uncertainty",
            "Budget deficit or unpriced items may prevent procurement completion.",
            f"Status: {budget['estimateStatus']}; deficit: {budget.get('budgetDeficitBase')}",
            2,
            3,
            "Obtain verified supplier quotations and evaluate phasing or Minimum Viable Pilot scope.",
            "Financial Contributor",
        )

    add(
        "R-REG-01",
        "Permissions & Regulatory Uncertainty",
        "Jurisdiction-specific permits, landowner access, and ethics approvals are unverified.",
        "Automated system cannot verify legal compliance.",
        2,
        3,
        "Complete human legal/regulatory verification with local authorities before site installation.",
        "Organization Administrator",
    )

    add(
        "R-OPS-01",
        "Seasonal & Field Variability",
        "Weather extremes or seasonal access constraints may interrupt sampling schedule.",
        f"Site category: {payload.site.siteCategory}",
        2,
        2,
        "Schedule buffer field windows and document missed sampling events explicitly.",
        "Monitoring Coordinator",
    )

    safeguards = [
        "Minimize physical disturbance to habitats and drainage channels during installation.",
        "Prevent cross-contamination between sites using rinsed/dedicated sampling containers.",
        "Manage expended calibration reagents and sample waste responsibly.",
        "Protect sensitive institutional coordinates and personal contributor data per EcoSphere privacy rules.",
        "Brief local stakeholders and maintain field safety check-in protocols.",
    ]

    return {
        "scoringMethod": "Risk Score = Likelihood (1=Low, 2=Moderate, 3=High) × Impact (1=Low, 2=Moderate, 3=High); Priority: 6–9 HIGH, 3–4 MEDIUM, 1–2 LOW. Mitigations reduce but do not guarantee elimination of risk.",
        "risks": risks,
        "regulatoryNote": "This blueprint is NOT legally approved. All statutory, land-access, and institutional approvals require verification by the responsible human organization.",
        "environmentalSafeguards": safeguards,
    }


def compute_blueprint_package(payload: BlueprintRequestPayload) -> dict[str, Any]:
    """Run the full deterministic F20 pipeline from validated request payload."""
    generated_at = payload.generatedAtIso or datetime.now(timezone.utc).isoformat()
    spatial = validate_and_profile_geometry(
        boundary_geojson=payload.site.boundaryGeoJson,
        latitude=payload.site.latitude,
        longitude=payload.site.longitude,
        source_crs=payload.site.sourceCrs,
        monitoring_locations=[m.model_dump() for m in payload.monitoringLocations],
        auxiliary_layers=payload.auxiliaryLayers,
    )
    quality = assess_data_quality(payload, spatial)
    baseline = interpret_environmental_baseline(payload)
    monitoring = build_monitoring_plan(payload, spatial)
    infra = analyze_infrastructure_gaps(payload.infrastructure)
    budget = calculate_budget(payload)
    deployment = build_deployment_plan(payload, infra, budget)
    risks = assess_risks(payload, quality, infra, budget)

    checklist = [
        {"category": "Site Profiling", "item": "Site boundary and CRS verified in the field", "owner": "GIS Analyst", "status": "PENDING"},
        {"category": "Permissions", "item": "Local regulatory & access approvals signed by human authority", "owner": "Organization Administrator", "status": "PENDING"},
        {"category": "Environmental Baseline", "item": "Baseline parameter gaps reviewed and accepted", "owner": "Research Lead", "status": "PENDING"},
        {"category": "Monitoring", "item": "Approved monitoring methods & calibration logs confirmed", "owner": "Monitoring Coordinator", "status": "PENDING"},
        {"category": "Infrastructure", "item": f"Resolve {infra['gapCount']} documented infrastructure gap(s)", "owner": "Project Coordinator", "status": "PENDING"},
        {"category": "Budget", "item": f"Confirm funding & verify {len(budget['unknownItems'])} unpriced item(s)", "owner": "Financial Contributor", "status": "PENDING"},
        {"category": "Safeguards", "item": "Field safety and environmental safeguard briefing complete", "owner": "Project Coordinator", "status": "PENDING"},
    ]

    assumptions = [
        "Generated blueprints represent planning documentation only — NOT approved, funded, or physically deployed projects.",
        "Missing environmental observations are explicitly marked DATA NOT AVAILABLE and never synthesized.",
        "Missing budget unit prices are excluded from totals and flagged as INCOMPLETE_ESTIMATE — never treated as zero.",
        "Standard monitoring methods require expert confirmation against locally approved laboratory protocols.",
        "Regulatory compliance and permissions require independent verification by local authorities.",
    ]

    references = [
        {
            "sourceModule": r.sourceModule,
            "sourceRecordId": r.sourceRecordId,
            "title": r.title or r.sourceRecordId,
            "observedAt": r.observedAt or "Undated",
            "qualityStatus": r.qualityStatus,
            "availability": r.availability,
        }
        for r in payload.sourceReferences
    ]

    return {
        "meta": {
            "pilotId": payload.pilot.id,
            "pilotTitle": payload.pilot.title,
            "organization": payload.pilot.organization or "Unspecified organization",
            "ownerName": payload.pilot.ownerName or "Unspecified owner",
            "environmentalDomain": payload.pilot.environmentalDomain,
            "blueprintVersion": payload.blueprintVersion,
            "templateVersion": payload.templateVersion,
            "generatorVersion": payload.generatorVersion,
            "status": payload.blueprintStatus,
            "authorName": payload.authorName or payload.pilot.ownerName or "EcoSphere User",
            "generatedAt": generated_at,
            "changeSummary": payload.changeSummary,
        },
        "pilot": payload.pilot.model_dump(),
        "site": payload.site.model_dump(),
        "spatial": spatial,
        "quality": quality,
        "baseline": baseline,
        "monitoring": monitoring,
        "infrastructure": infra,
        "budget": budget,
        "deployment": deployment,
        "risks": risks,
        "replicationReadiness": {
            "reusableComponents": REUSABLE_COMPONENTS,
            "locationSpecificComponents": LOCATION_SPECIFIC_COMPONENTS,
            "prerequisites": [
                "Independent target-site environmental profile and validated GIS boundary",
                "Local currency budget and supplier cost verification",
                "Confirmed institutional ownership and human-verified local permissions",
            ],
        },
        "checklist": checklist,
        "assumptions": assumptions,
        "references": references,
        "sectionOverrides": payload.sectionOverrides,
    }


def compare_blueprints_for_replication(
    source_pkg: dict[str, Any],
    target_pkg: dict[str, Any],
) -> dict[str, Any]:
    """Transparent source-vs-target comparison distinguishing reusable vs location-specific elements."""
    src_site = source_pkg["site"]
    tgt_site = target_pkg["site"]
    spatial_cmp = compare_site_geometries(source_pkg["spatial"], target_pkg["spatial"])

    src_params = {r["parameterName"].lower() for r in source_pkg["monitoring"]["requirements"]}
    tgt_params = {r["parameterName"].lower() for r in target_pkg["monitoring"]["requirements"]}
    shared_params = sorted(src_params & tgt_params)
    added_params = sorted(tgt_params - src_params)
    removed_params = sorted(src_params - tgt_params)

    same_category = src_site["siteCategory"] == tgt_site["siteCategory"]
    same_domain = src_site["environmentalDomain"].lower() == tgt_site["environmentalDomain"].lower()
    has_src_obs = len(source_pkg["baseline"]["entries"]) > 0
    has_tgt_obs = len(target_pkg["baseline"]["entries"]) > 0

    criteria = [
        {
            "criterion": "Environmental domain & site category",
            "status": "MATCH" if (same_category and same_domain) else ("PARTIAL" if same_domain else "DIFFERENT"),
            "detail": f"{src_site['siteCategory']} ({src_site['environmentalDomain']}) -> {tgt_site['siteCategory']} ({tgt_site['environmentalDomain']})",
        },
        {
            "criterion": "Spatial area comparability",
            "status": (
                "INSUFFICIENT_DATA"
                if spatial_cmp["areaRatioTargetToSource"] is None
                else ("SIMILAR" if 0.25 <= spatial_cmp["areaRatioTargetToSource"] <= 4.0 else "SCALING_REQUIRED")
            ),
            "detail": (
                f"Area ratio (target/source): {spatial_cmp['areaRatioTargetToSource']}x; centroid distance: {spatial_cmp['centroidDistanceKm']} km."
                if spatial_cmp["areaRatioTargetToSource"] is not None
                else f"Missing polygon area on one or both sites. Centroid distance: {spatial_cmp['centroidDistanceKm']} km."
            ),
        },
        {
            "criterion": "Baseline data availability",
            "status": "COMPARABLE" if (has_src_obs and has_tgt_obs) else "INSUFFICIENT_DATA",
            "detail": f"Source observations: {len(source_pkg['baseline']['entries'])}; target observations: {len(target_pkg['baseline']['entries'])}.",
        },
        {
            "criterion": "Monitoring parameter overlap",
            "status": "MATCH" if (src_params and not removed_params and not added_params) else ("PARTIAL" if shared_params else "DIFFERENT"),
            "detail": f"Shared: {len(shared_params)}, Added: {len(added_params)}, Removed: {len(removed_params)}.",
        },
        {
            "criterion": "Infrastructure gap delta",
            "status": "RECALCULATED",
            "detail": f"Source gaps: {source_pkg['infrastructure']['gapCount']} -> Target gaps: {target_pkg['infrastructure']['gapCount']}.",
        },
        {
            "criterion": "Budget delta",
            "status": "SEPARATE_CURRENCIES"
            if source_pkg["budget"]["baseCurrency"] != target_pkg["budget"]["baseCurrency"]
            else "RECALCULATED",
            "detail": (
                f"Source: {source_pkg['budget']['grandKnownTotalBase']:,.2f} {source_pkg['budget']['baseCurrency']} ({source_pkg['budget']['estimateStatus']}) -> "
                f"Target: {target_pkg['budget']['grandKnownTotalBase']:,.2f} {target_pkg['budget']['baseCurrency']} ({target_pkg['budget']['estimateStatus']})."
            ),
        },
    ]

    if not (has_src_obs and has_tgt_obs) or spatial_cmp["centroidDistanceKm"] is None:
        compatibility_verdict = "INSUFFICIENT DATA FOR RELIABLE COMPARISON"
    elif same_category and same_domain:
        compatibility_verdict = "COMPATIBLE WITH LOCAL RECALCULATION"
    elif same_domain:
        compatibility_verdict = "PARTIALLY COMPATIBLE — ADAPT METHODS"
    else:
        compatibility_verdict = "LOW SIMILARITY — MAJOR REDESIGN REQUIRED"

    checklist = [
        {"category": "Environmental profiling", "item": f"Confirm target baseline profile for {tgt_site['siteName']}", "responsibleRole": "Research Lead", "evidenceRequired": "Linked EcoSphere observation or survey log", "status": "PENDING"},
        {"category": "Site verification", "item": "Validate target polygon boundary, CRS, and access points", "responsibleRole": "GIS Analyst", "evidenceRequired": "Validated GeoJSON/Shapefile/GeoPackage", "status": "PENDING"},
        {"category": "Monitoring requirements", "item": f"Confirm adapted parameter list ({len(shared_params)} reused, {len(added_params)} added)", "responsibleRole": "Monitoring Coordinator", "evidenceRequired": "Signed monitoring protocol", "status": "PENDING"},
        {"category": "Infrastructure", "item": f"Resolve {target_pkg['infrastructure']['gapCount']} target-site infrastructure gap(s)", "responsibleRole": "Project Coordinator", "evidenceRequired": "Updated inventory & maintenance logs", "status": "PENDING"},
        {"category": "Budget", "item": f"Verify target-site prices ({len(target_pkg['budget']['unknownItems'])} unpriced item(s))", "responsibleRole": "Financial Contributor", "evidenceRequired": "Supplier quotations", "status": "PENDING"},
        {"category": "Permissions", "item": "Obtain local regulatory and landowner approvals for target area", "responsibleRole": "Organization Administrator", "evidenceRequired": "Signed local approval", "status": "PENDING"},
        {"category": "Quality assurance", "item": "Calibrate instruments and verify chain-of-custody before commencement", "responsibleRole": "Field Technician", "evidenceRequired": "Calibration records", "status": "PENDING"},
    ]

    return {
        "compatibilityVerdict": compatibility_verdict,
        "sourcePilot": {"id": source_pkg["meta"]["pilotId"], "title": source_pkg["meta"]["pilotTitle"], "siteName": src_site["siteName"]},
        "targetPilot": {"id": target_pkg["meta"]["pilotId"], "title": target_pkg["meta"]["pilotTitle"], "siteName": tgt_site["siteName"]},
        "spatialComparison": spatial_cmp,
        "reusableComponents": REUSABLE_COMPONENTS,
        "recalculatedComponents": LOCATION_SPECIFIC_COMPONENTS,
        "parameters": {
            "unchanged": shared_params,
            "added": added_params,
            "removed": removed_params,
        },
        "criteria": criteria,
        "checklist": checklist,
        "limitations": [
            "Site compatibility does not imply identical ecological dynamics or regulatory rules.",
            "Target-site budget, permissions, and infrastructure must always be independently verified by humans.",
        ],
    }
