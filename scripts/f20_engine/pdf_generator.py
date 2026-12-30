"""Open-source ReportLab PDF generator for F20 with real projected vector GIS boundary map."""

from __future__ import annotations

import hashlib
import io
from typing import Any

from reportlab.graphics.shapes import Circle, Drawing, Line, Polygon, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

# Field Atlas restrained scientific palette
FOREST_GREEN = colors.HexColor("#1F4A38")
MOSS_MUTED = colors.HexColor("#4B6B5B")
WARM_IVORY = colors.HexColor("#F5F2EB")
BORDER_STONE = colors.HexColor("#D2CCC0")
TEXT_DARK = colors.HexColor("#1B1E1C")
TEXT_MUTED = colors.HexColor("#5B625D")
AMBER_WARN = colors.HexColor("#946200")


def _extract_polygon_rings(geojson: dict[str, Any]) -> list[list[tuple[float, float]]]:
    rings: list[list[tuple[float, float]]] = []
    if not isinstance(geojson, dict):
        return rings
    for feat in geojson.get("features", []):
        geom = feat.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates") or []
        if gtype == "Polygon" and coords:
            rings.append([(float(p[0]), float(p[1])) for p in coords[0] if len(p) >= 2])
        elif gtype == "MultiPolygon":
            for poly in coords:
                if poly:
                    rings.append([(float(p[0]), float(p[1])) for p in poly[0] if len(p) >= 2])
    return rings


def _build_real_gis_drawing(spatial: dict[str, Any]) -> Drawing | None:
    """Render an actual vector site boundary + station coordinate map directly from GeoPandas output."""
    geojson = spatial.get("normalizedGeoJson")
    bounds = spatial.get("bounds")
    if not geojson or not bounds:
        return None

    rings = _extract_polygon_rings(geojson)
    stations = [s for s in spatial.get("stationChecks", []) if "latitude" in s and "longitude" in s]
    if not rings and not stations:
        return None

    width, height = 470, 200
    pad = 26
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=WARM_IVORY, strokeColor=BORDER_STONE, strokeWidth=0.75))

    minx, maxx = float(bounds["minLon"]), float(bounds["maxLon"])
    miny, maxy = float(bounds["minLat"]), float(bounds["maxLat"])
    for st in stations:
        minx = min(minx, float(st["longitude"]))
        maxx = max(maxx, float(st["longitude"]))
        miny = min(miny, float(st["latitude"]))
        maxy = max(maxy, float(st["latitude"]))

    spanx = max(maxx - minx, 0.001)
    spany = max(maxy - miny, 0.001)
    scale = min((width - 2 * pad) / spanx, (height - 2 * pad - 18) / spany)
    ox = (width - spanx * scale) / 2.0
    oy = (height - 18 - spany * scale) / 2.0 + 18

    def proj(lon: float, lat: float) -> tuple[float, float]:
        return (ox + (lon - minx) * scale, oy + (lat - miny) * scale)

    # Subtle graticule crosshair lines
    d.add(Line(pad, oy + spany * scale / 2, width - pad, oy + spany * scale / 2, strokeColor=BORDER_STONE, strokeWidth=0.35))
    d.add(Line(ox + spanx * scale / 2, pad, ox + spanx * scale / 2, height - pad, strokeColor=BORDER_STONE, strokeWidth=0.35))

    for ring in rings:
        pts: list[float] = []
        for lon, lat in ring:
            px, py = proj(lon, lat)
            pts.extend([px, py])
        if len(pts) >= 6:
            d.add(Polygon(pts, fillColor=colors.HexColor("#DCE8E1"), strokeColor=FOREST_GREEN, strokeWidth=1.5))

    for st in stations:
        px, py = proj(float(st["longitude"]), float(st["latitude"]))
        d.add(Circle(px, py, 3.8, fillColor=FOREST_GREEN, strokeColor=colors.white, strokeWidth=1.0))
        d.add(String(px + 6, py - 2, str(st.get("name", "Station"))[:22], fontSize=7, fillColor=TEXT_DARK))

    centroid = spatial.get("centroid")
    if centroid and not rings:
        px, py = proj(float(centroid["longitude"]), float(centroid["latitude"]))
        d.add(Circle(px, py, 4.5, fillColor=MOSS_MUTED, strokeColor=colors.white, strokeWidth=1.0))

    caption = f"Projected: {spatial.get('projectedCrs') or 'WGS84'}  |  Bounds: [{minx:.4f}, {miny:.4f}] to [{maxx:.4f}, {maxy:.4f}]"
    d.add(String(10, 6, caption, fontSize=7, fillColor=TEXT_MUTED))
    return d


def _make_table(headers: list[str], rows: list[list[str]], col_widths: list[float]) -> Table:
    styles = getSampleStyleSheet()
    th = ParagraphStyle("th", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=8, leading=10, textColor=colors.white)
    td = ParagraphStyle("td", parent=styles["Normal"], fontName="Helvetica", fontSize=8, leading=10, textColor=TEXT_DARK)
    data = [[Paragraph(str(h), th) for h in headers]]
    for r in rows:
        data.append([Paragraph(str(c).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"), td) for c in r])
    tbl = Table(data, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), FOREST_GREEN),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, WARM_IVORY]),
                ("GRID", (0, 0), (-1, -1), 0.35, BORDER_STONE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return tbl


def generate_blueprint_pdf(pkg: dict[str, Any]) -> tuple[bytes, str]:
    """Generate a polished multi-page ReportLab PDF blueprint and return (pdf_bytes, sha256_hex)."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=1.8 * cm,
        rightMargin=1.8 * cm,
        topMargin=2.0 * cm,
        bottomMargin=2.0 * cm,
        title=f"EcoSphere F20 Blueprint — {pkg['meta']['pilotTitle']}",
        author=pkg["meta"]["authorName"],
        subject="Self-Replicating Environmental Pilot & Deployment Blueprint",
    )

    styles = getSampleStyleSheet()
    h_title = ParagraphStyle("F20Title", parent=styles["Title"], fontName="Times-Bold", fontSize=24, leading=28, textColor=FOREST_GREEN, alignment=0)
    h_sub = ParagraphStyle("F20Sub", parent=styles["Normal"], fontName="Helvetica", fontSize=11, leading=15, textColor=TEXT_MUTED)
    h2 = ParagraphStyle("F20H2", parent=styles["Heading2"], fontName="Times-Bold", fontSize=14, leading=18, textColor=FOREST_GREEN, spaceBefore=14, spaceAfter=6)
    body = ParagraphStyle("F20Body", parent=styles["Normal"], fontName="Helvetica", fontSize=9.2, leading=13, textColor=TEXT_DARK, spaceAfter=5)
    mono = ParagraphStyle("F20Mono", parent=styles["Normal"], fontName="Courier", fontSize=7.5, leading=10, textColor=TEXT_MUTED)
    warn_box = ParagraphStyle("F20Warn", parent=styles["Normal"], fontName="Helvetica", fontSize=8.5, leading=12, textColor=AMBER_WARN)

    meta = pkg["meta"]
    site = pkg["site"]
    spatial = pkg["spatial"]
    quality = pkg["quality"]
    budget = pkg["budget"]
    infra = pkg["infrastructure"]
    mon = pkg["monitoring"]
    dep = pkg["deployment"]
    risks = pkg["risks"]

    story: list[Any] = []

    # Cover Page
    story.append(Spacer(1, 2.2 * cm))
    story.append(Paragraph("ECOSPHERE AI — FEATURE 20", mono))
    story.append(Spacer(1, 0.4 * cm))
    story.append(Paragraph(meta["pilotTitle"], h_title))
    story.append(Spacer(1, 0.4 * cm))
    story.append(Paragraph(f"Localized Environmental Pilot &amp; Deployment Blueprint · {site['siteName']}", h_sub))
    story.append(Spacer(1, 1.0 * cm))

    meta_rows = [
        ["Organization", meta["organization"]],
        ["Project Owner", meta["ownerName"]],
        ["Environmental Domain", f"{meta['environmentalDomain']} ({site['siteCategory']})"],
        ["Blueprint Version", f"v{meta['blueprintVersion']} ({meta['status']})"],
        ["Template / Generator", f"{meta['templateVersion']} / {meta['generatorVersion']}"],
        ["Generated At (UTC)", meta["generatedAt"]],
        ["Author", meta["authorName"]],
    ]
    story.append(_make_table(["Field", "Value"], meta_rows, [5.2 * cm, 12.2 * cm]))
    story.append(Spacer(1, 0.8 * cm))
    story.append(
        Paragraph(
            "<b>PLANNING NOTICE:</b> This document is an engineering-oriented deployment blueprint generated from supplied inputs and available EcoSphere source references. It is NOT an approved, funded, legally permitted, or executed physical deployment.",
            warn_box,
        )
    )
    story.append(Spacer(1, 0.6 * cm))
    story.append(Paragraph("<b>Contents</b>", body))
    toc_items = [
        "1. Executive Summary &amp; Confidence Dimensions",
        "2. Site Profile &amp; Environmental Baseline",
        "3. Geospatial Assessment (GeoPandas)",
        "4. Monitoring Requirements &amp; Schedule",
        "5. Infrastructure Inventory &amp; Gap Analysis",
        "6. Budget &amp; Financial Plan",
        "7. Deployment Phases &amp; Dependencies",
        "8. Environmental &amp; Operational Risk Register",
        "9. Replication Readiness, Checklist &amp; Limitations",
        "10. References &amp; Evidence Provenance",
    ]
    for item in toc_items:
        story.append(Paragraph(item, body))
    story.append(PageBreak())

    # 1. Executive Summary & 3 Confidence Dimensions
    story.append(Paragraph("1. Executive Summary &amp; Confidence Dimensions", h2))
    story.append(Paragraph(pkg["pilot"].get("description") or "No pilot summary supplied.", body))
    conf_rows = [
        ["Environmental Condition Confidence", quality["environmentalConditionConfidence"]["state"], str(quality["environmentalConditionConfidence"]["score"] or "N/A")],
        ["Implementation Feasibility", quality["implementationFeasibilityConfidence"]["state"], str(quality["implementationFeasibilityConfidence"]["score"] or "N/A")],
        ["Budget Reliability", quality["budgetReliabilityConfidence"]["state"], str(quality["budgetReliabilityConfidence"]["score"] or "N/A")],
    ]
    story.append(_make_table(["Confidence Dimension", "State", "Score (%)"], conf_rows, [7.6 * cm, 5.2 * cm, 4.6 * cm]))

    # 2. Environmental Baseline
    story.append(Paragraph("2. Site Profile &amp; Environmental Baseline", h2))
    loc_text = ", ".join(x for x in [site.get("locality"), site.get("district"), site.get("region"), site.get("country")] if x) or "Unspecified location"
    story.append(Paragraph(f"<b>Site:</b> {site['siteName']} ({site['siteCategory']}) — {loc_text}", body))
    entries = pkg["baseline"]["entries"]
    if entries:
        b_rows = [
            [e["parameterName"], f"{e['value']} {e['unit']}" if e["value"] is not None else "DATA NOT AVAILABLE", e["status"], str(e.get("observedAt") or "Undated")[:10], e.get("dataSource", "")]
            for e in entries
        ]
        story.append(_make_table(["Parameter", "Value", "Quality", "Date", "Source"], b_rows, [4.2 * cm, 3.8 * cm, 3.0 * cm, 2.6 * cm, 3.8 * cm]))
    else:
        story.append(Paragraph("DATA NOT AVAILABLE — No baseline environmental observations supplied.", body))
    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph(pkg["baseline"]["causalDisclaimer"], mono))

    # 3. Spatial Assessment
    story.append(Paragraph("3. Geospatial Assessment (GeoPandas)", h2))
    sp_rows = [
        ["Validation Status", spatial.get("status", "UNAVAILABLE")],
        ["Source CRS", str(spatial.get("sourceCrs") or "Not supplied")],
        ["Projected Metric CRS", str(spatial.get("projectedCrs") or "Not computed")],
        ["Area (km2 / ha)", f"{spatial['areaKm2']} km2 / {spatial['areaHa']} ha" if spatial.get("areaKm2") is not None else "Not available (no polygon)"],
        ["Perimeter (km)", f"{spatial['perimeterKm']} km" if spatial.get("perimeterKm") is not None else "N/A"],
        ["Centroid (lat, lon)", f"{spatial['centroid']['latitude']}, {spatial['centroid']['longitude']}" if spatial.get("centroid") else "N/A"],
    ]
    story.append(_make_table(["Metric", "Result"], sp_rows, [6.0 * cm, 11.4 * cm]))
    drawing = _build_real_gis_drawing(spatial)
    if drawing:
        story.append(Spacer(1, 0.35 * cm))
        story.append(drawing)

    # 4. Monitoring
    story.append(Paragraph("4. Monitoring Requirements &amp; Schedule", h2))
    if mon["requirements"]:
        m_rows = [
            [r["parameterName"], r["unit"], r["frequencyLabel"], r["instrumentCategory"], r["responsibleRole"], r["methodReferenceStatus"]]
            for r in mon["requirements"]
        ]
        story.append(_make_table(["Parameter", "Unit", "Frequency", "Instrument", "Role", "Method Ref"], m_rows, [3.2 * cm, 1.8 * cm, 2.6 * cm, 3.4 * cm, 3.0 * cm, 3.4 * cm]))
    else:
        story.append(Paragraph("No monitoring requirements defined yet.", body))

    # 5. Infrastructure
    story.append(Paragraph("5. Infrastructure Inventory &amp; Gap Analysis", h2))
    if infra["gaps"]:
        g_rows = [[g["name"], g["category"], g["status"], f"{g['shortfall']} {g['unit']}", g["priority"], g["proposedResolution"]] for g in infra["gaps"]]
        story.append(_make_table(["Resource", "Category", "Status", "Shortfall", "Priority", "Resolution"], g_rows, [3.2 * cm, 2.3 * cm, 2.8 * cm, 2.0 * cm, 1.6 * cm, 5.5 * cm]))
    else:
        story.append(Paragraph(f"Documented items: {infra['totalDocumentedItems']} (operational: {infra['operationalCount']}). No open gaps flagged from current inputs.", body))

    # 6. Budget
    story.append(Paragraph("6. Budget &amp; Financial Plan", h2))
    bud_summary = [
        ["Base Currency / Period", f"{budget['baseCurrency']} / {budget['budgetPeriodMonths']} month(s)"],
        ["Estimate Status", budget["estimateStatus"]],
        ["Known Subtotal", f"{budget['subtotalKnownBase']:,.2f} {budget['baseCurrency']}"],
        ["Contingency + Tax", f"{budget['contingencyAmount']:,.2f} + {budget['taxAmount']:,.2f} {budget['baseCurrency']}"],
        ["Grand Known Total", f"{budget['grandKnownTotalBase']:,.2f} {budget['baseCurrency']}"],
        ["Available Budget", f"{budget['totalAvailableBudget']:,.2f} {budget['baseCurrency']}" if budget["totalAvailableBudget"] is not None else "Not supplied"],
        ["Deficit / Remaining", f"Deficit {budget['budgetDeficitBase']:,.2f}" if (budget.get("budgetDeficitBase") or 0) > 0 else (f"Remaining {budget['budgetRemainingBase']:,.2f}" if budget.get("budgetRemainingBase") is not None else "N/A")],
        ["Unpriced Items (NOT zero)", str(len(budget["unknownItems"]))],
    ]
    story.append(_make_table(["Financial Metric", "Value"], bud_summary, [6.5 * cm, 10.9 * cm]))
    if budget["knownItems"]:
        story.append(Spacer(1, 0.25 * cm))
        li_rows = [[i["name"], i["category"], f"{i['quantity']} {i['unit']}", f"{i['unitPrice']:,.2f} {i['currency']}", f"{i['lineTotal']:,.2f}", i["costConfidence"]] for i in budget["knownItems"]]
        story.append(_make_table(["Item", "Category", "Qty", "Unit Price", "Total", "Confidence"], li_rows, [4.2 * cm, 2.4 * cm, 2.0 * cm, 2.8 * cm, 2.6 * cm, 3.4 * cm]))

    # 7. Deployment Plan
    story.append(Paragraph("7. Deployment Phases &amp; Dependencies", h2))
    t_rows = [[t["id"], t["phase"], t["title"], f"{t['durationDays']} d", ", ".join(t["dependsOn"]) or "None", t["responsibleRole"]] for t in dep["tasks"]]
    story.append(_make_table(["ID", "Phase", "Activity", "Dur.", "Deps", "Role"], t_rows, [1.1 * cm, 3.8 * cm, 5.5 * cm, 1.5 * cm, 1.8 * cm, 3.7 * cm]))
    story.append(Paragraph(dep["dateNote"], mono))

    # 8. Risks
    story.append(Paragraph("8. Environmental &amp; Operational Risk Register", h2))
    r_rows = [[r["id"], r["category"], r["priority"], f"{r['riskScore']}", r["mitigation"]] for r in risks["risks"]]
    story.append(_make_table(["ID", "Category", "Priority", "Score", "Mitigation"], r_rows, [2.0 * cm, 3.6 * cm, 2.0 * cm, 1.4 * cm, 8.4 * cm]))
    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph(risks["regulatoryNote"], warn_box))

    # 9. Checklist & Limitations
    story.append(Paragraph("9. Final Deployment Checklist &amp; Limitations", h2))
    c_rows = [[c["category"], c["item"], c["owner"], c["status"]] for c in pkg["checklist"]]
    story.append(_make_table(["Category", "Checklist Item", "Owner", "Status"], c_rows, [3.2 * cm, 8.4 * cm, 3.6 * cm, 2.2 * cm]))
    story.append(Spacer(1, 0.25 * cm))
    for a in pkg["assumptions"]:
        story.append(Paragraph(f"• {a}", body))

    # 10. References
    story.append(Paragraph("10. References &amp; Evidence Provenance", h2))
    if pkg["references"]:
        ref_rows = [[r["sourceModule"], r["sourceRecordId"], r["title"], r["observedAt"], r["qualityStatus"]] for r in pkg["references"]]
        story.append(_make_table(["Module", "Record ID", "Title", "Observed", "Quality"], ref_rows, [2.6 * cm, 3.4 * cm, 6.2 * cm, 2.6 * cm, 2.6 * cm]))
    else:
        story.append(Paragraph("No external EcoSphere source records linked to this blueprint version.", body))

    def _draw_footer(canvas: Any, doc_obj: Any) -> None:
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(TEXT_MUTED)
        canvas.drawString(1.8 * cm, 1.15 * cm, f"EcoSphere AI F20 Blueprint · {meta['pilotTitle'][:48]} · v{meta['blueprintVersion']} ({meta['status']})")
        canvas.drawRightString(A4[0] - 1.8 * cm, 1.15 * cm, f"Page {doc_obj.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    pdf_bytes = buf.getvalue()
    sha256 = hashlib.sha256(pdf_bytes).hexdigest()
    return pdf_bytes, sha256
