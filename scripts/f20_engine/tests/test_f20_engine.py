"""Comprehensive pytest suite for the EcoSphere F20 Python blueprint engine."""

from __future__ import annotations

import base64
import io
import zipfile

import pytest
from pyproj import Transformer
from shapely.geometry import Polygon
from shapely.ops import transform

from scripts.f20_engine.gis_engine import validate_and_profile_geometry
from scripts.f20_engine.models import BlueprintRequestPayload
from scripts.f20_engine.pdf_generator import generate_blueprint_pdf
from scripts.f20_engine.planning_engine import (
    _detect_task_cycles,
    calculate_budget,
    compare_blueprints_for_replication,
    compute_blueprint_package,
)
from scripts.f20_engine.renderer import (
    render_blueprint_markdown,
    render_monitoring_protocol_markdown,
    render_replication_checklist_markdown,
    render_replication_comparison_markdown,
)


def _sample_square_geojson(min_lon=90.35, min_lat=23.75, size_deg=0.02):
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name": "Test Reach"},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [
                        [
                            [min_lon, min_lat],
                            [min_lon + size_deg, min_lat],
                            [min_lon + size_deg, min_lat + size_deg],
                            [min_lon, min_lat + size_deg],
                            [min_lon, min_lat],
                        ]
                    ],
                },
            }
        ],
    }


def _rich_payload(site_name="Buriganga Reach A", lat=23.76, lon=90.36, currency="USD"):
    return BlueprintRequestPayload.model_validate(
        {
            "pilot": {
                "id": "pilot-test-1",
                "title": "River Water Quality Pilot",
                "description": "Baseline and monitoring pilot for urban river reach.",
                "organization": "EcoSphere Lab",
                "ownerName": "Test Lead",
                "environmentalDomain": "Water",
                "objectives": ["Establish QA/QC baseline for DO and turbidity"],
                "researchQuestions": ["Does DO fall below supplied reference bound?"],
                "intendedOutcomes": ["Operational monitoring protocol"],
                "deploymentScope": "PILOT",
                "startDate": "2026-01-15",
                "monitoringDurationMonths": 6,
            },
            "site": {
                "id": "site-1",
                "siteName": site_name,
                "country": "Bangladesh",
                "region": "Dhaka",
                "siteCategory": "RIVER",
                "environmentalDomain": "Water",
                "latitude": lat,
                "longitude": lon,
                "boundaryGeoJson": _sample_square_geojson(lon - 0.01, lat - 0.01, 0.02),
                "sourceCrs": "EPSG:4326",
            },
            "observations": [
                {
                    "id": "o1",
                    "parameterName": "Dissolved Oxygen",
                    "domain": "water",
                    "value": 3.4,
                    "unit": "mg/L",
                    "observedAt": "2025-12-01",
                    "measurementMethod": "Optical DO probe",
                    "dataSource": "field_survey",
                    "qaQcStatus": "VERIFIED",
                    "referenceMin": 5.0,
                    "referenceSource": "User reference bound",
                },
                {
                    "id": "o2",
                    "parameterName": "pH",
                    "domain": "water",
                    "value": None,
                    "unit": "pH",
                    "observedAt": None,
                    "dataSource": "manual_input",
                    "qaQcStatus": "UNAVAILABLE",
                },
            ],
            "monitoringLocations": [
                {"id": "st1", "name": "Station Inside", "latitude": lat, "longitude": lon, "stationStatus": "USER_PROPOSED"},
                {"id": "st2", "name": "Station Outside", "latitude": lat + 0.05, "longitude": lon, "stationStatus": "USER_PROPOSED"},
            ],
            "monitoringRequirements": [
                {
                    "id": "mr1",
                    "parameterName": "Dissolved Oxygen",
                    "domain": "water",
                    "unit": "mg/L",
                    "frequencyPerMonth": 4,
                    "locationIds": ["st1"],
                    "instrumentCategory": "DO probe",
                    "requiresLab": False,
                },
                {
                    "id": "mr2",
                    "parameterName": "Nitrate",
                    "domain": "water",
                    "unit": "mg/L",
                    "frequencyPerMonth": 2,
                    "locationIds": ["st1"],
                    "instrumentCategory": "Spectrophotometer",
                    "requiresLab": True,
                },
            ],
            "infrastructure": [
                {"id": "i1", "name": "DO Probe", "category": "EQUIPMENT", "quantityAvailable": 1, "quantityRequired": 2, "status": "OPERATIONAL"},
                {"id": "i2", "name": "Accredited Lab", "category": "LAB", "quantityAvailable": 0, "quantityRequired": 1, "status": "UNAVAILABLE"},
            ],
            "budgetProfile": {
                "currency": currency,
                "totalAvailableBudget": 5000.0,
                "budgetPeriodMonths": 6,
                "contingencyPercent": 10.0,
                "taxPercent": 0.0,
                "exchangeRates": {},
            },
            "budgetItems": [
                {"id": "b1", "name": "DO Probe Unit", "category": "EQUIPMENT", "expenseType": "CAPEX", "recurrence": "INITIAL", "quantity": 1, "unitPrice": 1200.0, "currency": currency, "scenarioTier": "MINIMUM"},
                {"id": "b2", "name": "Field Transport", "category": "TRANSPORT", "expenseType": "OPEX", "recurrence": "MONTHLY", "quantity": 1, "unitPrice": 200.0, "currency": currency, "scenarioTier": "STANDARD"},
                {"id": "b3", "name": "Lab Analysis Package", "category": "LABORATORY", "expenseType": "OPEX", "recurrence": "MONTHLY", "quantity": 1, "unitPrice": None, "currency": currency, "scenarioTier": "STANDARD"},
                {"id": "b4", "name": "Foreign Sensor", "category": "EQUIPMENT", "expenseType": "CAPEX", "recurrence": "INITIAL", "quantity": 1, "unitPrice": 500.0, "currency": "EUR", "scenarioTier": "EXPANDED"},
            ],
        }
    )


def test_geopandas_exact_area_and_station_checks():
    geojson = _sample_square_geojson(90.35, 23.75, 0.02)
    spatial = validate_and_profile_geometry(
        boundary_geojson=geojson,
        source_crs="EPSG:4326",
        monitoring_locations=[
            {"id": "s1", "name": "Inside", "latitude": 23.76, "longitude": 90.36},
            {"id": "s2", "name": "Outside", "latitude": 23.85, "longitude": 90.36},
        ],
    )
    assert spatial["valid"] is True
    assert spatial["hasBoundary"] is True
    assert spatial["projectedCrs"] is not None

    # Independently verify area using shapely + pyproj
    poly = Polygon([(90.35, 23.75), (90.37, 23.75), (90.37, 23.77), (90.35, 23.77), (90.35, 23.75)])
    transformer = Transformer.from_crs("EPSG:4326", spatial["projectedCrs"], always_xy=True)
    expected_km2 = transform(transformer.transform, poly).area / 1_000_000.0
    assert abs(spatial["areaKm2"] - expected_km2) < 1e-3

    checks = {c["name"]: c for c in spatial["stationChecks"]}
    assert checks["Inside"]["insideBoundary"] is True
    assert checks["Outside"]["insideBoundary"] is False
    assert checks["Outside"]["distanceToBoundaryM"] > 0


def test_geopandas_rejects_zip_slip_archive():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("../../evil.txt", "malicious")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    res = validate_and_profile_geometry(file_name="bad.zip", file_base64=b64)
    assert res["valid"] is False
    assert any("Unsafe" in msg or "traversal" in msg for msg in res["issues"])


def test_geopandas_flags_self_intersecting_polygon():
    bowtie = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[0, 0], [2, 2], [2, 0], [0, 2], [0, 0]]],
                },
            }
        ],
    }
    res = validate_and_profile_geometry(boundary_geojson=bowtie, source_crs="EPSG:4326")
    # Either repaired with warning OR flagged invalid — never silently assumed pristine
    assert (res["valid"] is False) or (len(res["warnings"]) > 0)


def test_budget_multicurrency_and_missing_price_never_zero():
    payload = _rich_payload()
    budget = calculate_budget(payload)
    # Known USD items: 1200 (initial) + 200*6 (monthly) = 2400; contingency 10% = 240; grand = 2640
    assert budget["subtotalKnownBase"] == 2400.0
    assert budget["contingencyAmount"] == 240.0
    assert budget["grandKnownTotalBase"] == 2640.0
    assert budget["estimateStatus"] == "INCOMPLETE_ESTIMATE"
    assert len(budget["unknownItems"]) == 1
    assert budget["unknownItems"][0]["name"] == "Lab Analysis Package"
    # Unconverted EUR must remain separated
    assert budget["unconvertedCurrencies"] == {"EUR": 500.0}
    assert budget["scenarios"]["MINIMUM"]["knownTotalBase"] == 1200.0
    assert budget["scenarios"]["STANDARD"]["knownTotalBase"] == 2400.0
    assert budget["scenarios"]["STANDARD"]["unknownItemCount"] == 1


def test_cycle_detection_catches_circular_dependencies():
    tasks = [
        {"id": "A", "dependsOn": ["B"]},
        {"id": "B", "dependsOn": ["A"]},
    ]
    errors = _detect_task_cycles(tasks)
    assert any("Circular" in e for e in errors)


def test_full_pipeline_jinja2_strict_and_reportlab_pdf():
    payload = _rich_payload()
    pkg = compute_blueprint_package(payload)
    assert pkg["quality"]["environmentalConditionConfidence"]["state"] in ("LIMITED", "ACCEPTABLE", "INCOMPLETE", "VERIFIED")
    assert any(e["status"] == "DATA NOT AVAILABLE" for e in pkg["baseline"]["entries"])

    md = render_blueprint_markdown(pkg)
    proto = render_monitoring_protocol_markdown(pkg)
    assert "## 1. Executive Summary" in md
    assert "## 15. References and Data Sources" in md
    assert "INCOMPLETE_ESTIMATE" in md
    assert "DATA NOT AVAILABLE" in md
    assert "20. Protocol Limitations & Revision Control" in proto

    pdf_bytes, sha256 = generate_blueprint_pdf(pkg)
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 2000
    assert len(sha256) == 64


def test_replication_comparison_and_sparse_guard():
    src = compute_blueprint_package(_rich_payload("Source Reach", 23.76, 90.36, "USD"))
    tgt = compute_blueprint_package(_rich_payload("Target Reach", 22.84, 89.54, "BDT"))
    cmp_ok = compare_blueprints_for_replication(src, tgt)
    assert cmp_ok["compatibilityVerdict"] == "COMPATIBLE WITH LOCAL RECALCULATION"
    assert cmp_ok["spatialComparison"]["centroidDistanceKm"] > 100
    assert "SEPARATE_CURRENCIES" in [c["status"] for c in cmp_ok["criteria"]]

    cmp_md = render_replication_comparison_markdown(cmp_ok)
    chk_md = render_replication_checklist_markdown(cmp_ok)
    assert "Replication Comparison Report" in cmp_md
    assert "Replication Checklist" in chk_md

    # Sparse target without observations must emit INSUFFICIENT DATA verdict
    sparse_raw = _rich_payload("Empty Target", 22.84, 89.54, "BDT").model_dump()
    sparse_raw["observations"] = []
    sparse_tgt = compute_blueprint_package(BlueprintRequestPayload.model_validate(sparse_raw))
    cmp_sparse = compare_blueprints_for_replication(src, sparse_tgt)
    assert cmp_sparse["compatibilityVerdict"] == "INSUFFICIENT DATA FOR RELIABLE COMPARISON"
