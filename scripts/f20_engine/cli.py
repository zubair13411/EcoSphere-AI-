"""Secure stdin JSON -> stdout JSON CLI entry point for EcoSphere Express backend -> F20 Python engine."""

from __future__ import annotations

import base64
import hashlib
import json
import sys
from typing import Any

from . import GENERATOR_VERSION, TEMPLATE_VERSION
from .gis_engine import validate_and_profile_geometry
from .models import BlueprintRequestPayload
from .pdf_generator import generate_blueprint_pdf
from .planning_engine import compare_blueprints_for_replication, compute_blueprint_package
from .renderer import (
    render_blueprint_markdown,
    render_monitoring_protocol_markdown,
    render_replication_checklist_markdown,
    render_replication_comparison_markdown,
)


def _handle(req: dict[str, Any]) -> dict[str, Any]:
    op = req.get("op")
    if op == "health":
        import geopandas, jinja2, pydantic, pyogrio, pyproj, reportlab, shapely  # noqa: F401
        return {
            "ok": True,
            "pythonVersion": sys.version.split()[0],
            "generatorVersion": GENERATOR_VERSION,
            "templateVersion": TEMPLATE_VERSION,
            "libraries": {
                "jinja2": jinja2.__version__,
                "geopandas": geopandas.__version__,
                "shapely": shapely.__version__,
                "pyproj": pyproj.__version__,
                "pyogrio": pyogrio.__version__,
                "reportlab": reportlab.__version__,
                "pydantic": pydantic.__version__,
            },
            "supportedGisFormats": ["geojson", "zip (shapefile)", "gpkg", "coordinates"],
            "pdfEngine": "reportlab",
        }

    if op == "validate_gis":
        res = validate_and_profile_geometry(
            boundary_geojson=req.get("boundaryGeoJson"),
            latitude=req.get("latitude"),
            longitude=req.get("longitude"),
            source_crs=req.get("sourceCrs"),
            file_name=req.get("fileName"),
            file_base64=req.get("fileBase64"),
            monitoring_locations=req.get("monitoringLocations"),
            auxiliary_layers=req.get("auxiliaryLayers"),
        )
        return {"ok": True, "spatial": res}

    if op == "assess_and_generate":
        payload = BlueprintRequestPayload.model_validate(req["payload"])
        pkg = compute_blueprint_package(payload)
        md = render_blueprint_markdown(pkg)
        protocol_md = render_monitoring_protocol_markdown(pkg)
        md_sha = hashlib.sha256(md.encode("utf-8")).hexdigest()
        return {
            "ok": True,
            "package": pkg,
            "blueprintMarkdown": md,
            "monitoringProtocolMarkdown": protocol_md,
            "markdownSha256": md_sha,
        }

    if op == "render_pdf":
        pkg = req["package"]
        pdf_bytes, sha256 = generate_blueprint_pdf(pkg)
        return {
            "ok": True,
            "pdfBase64": base64.b64encode(pdf_bytes).decode("ascii"),
            "sizeBytes": len(pdf_bytes),
            "sha256": sha256,
        }

    if op == "compare_replication":
        source_payload = BlueprintRequestPayload.model_validate(req["sourcePayload"])
        target_payload = BlueprintRequestPayload.model_validate(req["targetPayload"])
        src_pkg = compute_blueprint_package(source_payload)
        tgt_pkg = compute_blueprint_package(target_payload)
        cmp_data = compare_blueprints_for_replication(src_pkg, tgt_pkg)
        cmp_md = render_replication_comparison_markdown(cmp_data)
        chk_md = render_replication_checklist_markdown(cmp_data)
        return {
            "ok": True,
            "comparison": cmp_data,
            "comparisonMarkdown": cmp_md,
            "checklistMarkdown": chk_md,
            "targetPackage": tgt_pkg,
            "targetBlueprintMarkdown": render_blueprint_markdown(tgt_pkg),
            "targetProtocolMarkdown": render_monitoring_protocol_markdown(tgt_pkg),
        }

    return {"ok": False, "error": f"Unknown operation: {op}"}


def main() -> int:
    try:
        raw = sys.stdin.read()
        if not raw.strip():
            sys.stdout.write(json.dumps({"ok": False, "error": "Empty request payload."}))
            return 1
        req = json.loads(raw)
        result = _handle(req)
        sys.stdout.write(json.dumps(result))
        return 0 if result.get("ok") else 1
    except Exception as exc:
        sys.stdout.write(json.dumps({"ok": False, "error": str(exc), "errorType": type(exc).__name__}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
