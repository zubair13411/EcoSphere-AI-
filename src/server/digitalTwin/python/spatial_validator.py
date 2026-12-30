from __future__ import annotations

import os
from typing import Any, Dict, List, Optional, Set, Tuple

import pyproj
from shapely.geometry import shape
from shapely.ops import transform

try:
    import rasterio
except Exception:  # pragma: no cover
    rasterio = None


def validate_spatial_inputs(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Validate watershed boundary GeoJSON, CRS, DEM alignment (if referenced), and drainage linkage."""
    errors: List[str] = []
    warnings: List[str] = []
    transformations: List[str] = []

    crs_epsg = int(payload.get("crsEpsg") or 4326)
    boundary_geojson = payload.get("boundaryGeoJson")
    dem_path = payload.get("demPath")
    f04_linked = bool(payload.get("f04WatershedId") or payload.get("f04AnalysisRunId"))
    f03_linked = bool(payload.get("f03AnalysisRunId"))

    try:
        crs_obj = pyproj.CRS.from_epsg(crs_epsg)
    except Exception as exc:
        errors.append(f"Invalid coordinate reference system EPSG:{crs_epsg}: {exc}")
        crs_obj = None

    area_km2: Optional[float] = None
    geom_wgs84 = None

    if boundary_geojson:
        try:
            geom_raw = boundary_geojson.get("geometry", boundary_geojson)
            geom = shape(geom_raw)
            if not geom.is_valid:
                errors.append("Watershed boundary polygon geometry is invalid (self-intersection or unclosed ring).")
            elif geom.is_empty:
                errors.append("Watershed boundary geometry is empty.")
            else:
                geom_wgs84 = geom
                if crs_obj and crs_epsg != 4326:
                    to_wgs84 = pyproj.Transformer.from_crs(crs_obj, pyproj.CRS.from_epsg(4326), always_xy=True).transform
                    geom_wgs84 = transform(to_wgs84, geom)
                    transformations.append(f"Reprojected boundary EPSG:{crs_epsg} -> EPSG:4326 for geodesic check.")
                geod = pyproj.Geod(ellps="WGS84")
                area_m2, _ = geod.geometry_area_perimeter(geom_wgs84)
                area_km2 = round(abs(area_m2) / 1_000_000.0, 6)
                if area_km2 <= 0:
                    errors.append("Calculated watershed boundary area is zero.")
        except Exception as exc:
            errors.append(f"Unable to parse watershed boundary GeoJSON: {exc}")
    else:
        warnings.append("No watershed polygon supplied; using subcatchment summed areas without external boundary clip.")

    dem_aligned = True
    dem_resolution_m: Optional[float] = payload.get("demResolutionM")
    dem_nodata_pct: Optional[float] = payload.get("demNoDataPct")

    if dem_path and os.path.exists(dem_path) and rasterio is not None:
        try:
            with rasterio.open(dem_path) as ds:
                dem_crs = ds.crs
                if dem_crs is None:
                    warnings.append("DEM GeoTIFF lacks an embedded CRS tag.")
                else:
                    transformations.append(f"Inspected DEM raster CRS {dem_crs.to_string()} ({ds.width}x{ds.height} px).")
                arr = ds.read(1, masked=True)
                total = arr.size
                masked_cnt = int(arr.mask.sum()) if hasattr(arr, "mask") else 0
                dem_nodata_pct = round((masked_cnt / max(1, total)) * 100.0, 2)
                if dem_nodata_pct > 25.0:
                    warnings.append(f"DEM contains {dem_nodata_pct}% NoData cells; terrain slopes may be uncertain.")
                res_x, res_y = ds.res
                if dem_crs and dem_crs.is_geographic:
                    dem_resolution_m = round(((abs(res_x) + abs(res_y)) / 2.0) * 111_320.0, 2)
                else:
                    dem_resolution_m = round((abs(res_x) + abs(res_y)) / 2.0, 2)
                if geom_wgs84 is not None:
                    b_dem = ds.bounds
                    b_poly = geom_wgs84.bounds
                    if (
                        b_poly[2] < b_dem.left
                        or b_poly[0] > b_dem.right
                        or b_poly[3] < b_dem.bottom
                        or b_poly[1] > b_dem.top
                    ):
                        dem_aligned = False
                        errors.append("DEM spatial extent does not intersect watershed boundary.")
        except Exception as exc:
            dem_aligned = False
            errors.append(f"Failed inspecting referenced DEM raster: {exc}")

    return {
        "valid": len(errors) == 0,
        "crsEpsg": crs_epsg,
        "areaKm2": area_km2,
        "demAligned": dem_aligned,
        "demResolutionM": dem_resolution_m,
        "demNoDataPct": dem_nodata_pct,
        "f04WatershedLinked": f04_linked,
        "f03RemoteSensingLinked": f03_linked,
        "errors": errors,
        "warnings": warnings,
        "transformationsRecorded": transformations,
    }


def validate_drainage_topology(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Validate directed drainage network graph: nodes, outfalls, conduits, cycles, subcatchments."""
    nodes = payload.get("nodes") or []
    conduits = payload.get("conduits") or []
    subcatchments = payload.get("subcatchments") or []
    origin_type = str(payload.get("originType") or "CONCEPTUAL_USER_NETWORK")

    errors: List[str] = []
    warnings: List[str] = []

    node_map: Dict[str, Dict[str, Any]] = {}
    outfall_codes: Set[str] = set()
    for n in nodes:
        code = str(n.get("nodeCode") or "").strip()
        if not code:
            errors.append("Every drainage node requires a non-empty nodeCode.")
            continue
        if code in node_map:
            errors.append(f"Duplicate drainage nodeCode '{code}'.")
            continue
        node_map[code] = n
        if str(n.get("nodeType")) == "OUTFALL":
            outfall_codes.add(code)
        if float(n.get("maxDepthM", 0)) <= 0 and str(n.get("nodeType")) != "OUTFALL":
            errors.append(f"Node '{code}' must have maxDepthM > 0.")

    if len(nodes) == 0:
        errors.append("Drainage network has no nodes.")
    if len(outfall_codes) == 0:
        errors.append("Drainage network requires at least one OUTFALL boundary node.")

    adj: Dict[str, List[str]] = {c: [] for c in node_map}
    rev_adj: Dict[str, List[str]] = {c: [] for c in node_map}
    seen_conduits: Set[str] = set()
    for c in conduits:
        ccode = str(c.get("conduitCode") or "").strip()
        u = str(c.get("fromNodeCode") or "").strip()
        v = str(c.get("toNodeCode") or "").strip()
        if not ccode or ccode in seen_conduits:
            errors.append(f"Invalid or duplicate conduitCode '{ccode}'.")
            continue
        seen_conduits.add(ccode)
        if u not in node_map:
            errors.append(f"Conduit '{ccode}' references unknown upstream node '{u}'.")
        if v not in node_map:
            errors.append(f"Conduit '{ccode}' references unknown downstream node '{v}'.")
        if u == v and u:
            errors.append(f"Conduit '{ccode}' forms a self-loop on node '{u}'.")
        if float(c.get("lengthM", 0)) <= 0:
            errors.append(f"Conduit '{ccode}' lengthM must be > 0.")
        if float(c.get("roughness", 0)) <= 0:
            errors.append(f"Conduit '{ccode}' Manning's roughness must be > 0.")
        if u in node_map and v in node_map:
            adj[u].append(v)
            rev_adj[v].append(u)
            if float(node_map[u].get("invertElevM", 0)) < float(node_map[v].get("invertElevM", 0)):
                warnings.append(
                    f"Conduit '{ccode}' has adverse invert slope ({u} {node_map[u].get('invertElevM')}m -> {v} {node_map[v].get('invertElevM')}m)."
                )

    # Cycle detection via DFS coloring
    color: Dict[str, int] = {k: 0 for k in node_map}
    has_cycles = False

    def dfs(u: str) -> None:
        nonlocal has_cycles
        color[u] = 1
        for nxt in adj.get(u, []):
            if color[nxt] == 1:
                has_cycles = True
            elif color[nxt] == 0:
                dfs(nxt)
        color[u] = 2

    for k in node_map:
        if color[k] == 0:
            dfs(k)
    if has_cycles:
        errors.append("Drainage conduit network contains a directed cycle; gravity drainage topology must be acyclic.")

    # Reachability to any outfall
    reachable_to_outfall: Set[str] = set()
    stack = list(outfall_codes)
    while stack:
        cur = stack.pop()
        if cur in reachable_to_outfall:
            continue
        reachable_to_outfall.add(cur)
        for prev in rev_adj.get(cur, []):
            if prev not in reachable_to_outfall:
                stack.append(prev)

    orphan_nodes = sorted([k for k in node_map if k not in reachable_to_outfall])
    if orphan_nodes:
        errors.append(
            f"Nodes cannot drain to any OUTFALL: {', '.join(orphan_nodes[:8])}."
        )

    disconnected_subs: List[str] = []
    if len(subcatchments) == 0:
        errors.append("Model requires at least one subcatchment.")
    for s in subcatchments:
        scode = str(s.get("subcatchmentCode") or "").strip()
        outlet = str(s.get("outletNodeCode") or "").strip()
        area_ha = float(s.get("areaHa", 0))
        imperv = float(s.get("imperviousPct", -1))
        slope = float(s.get("slopePct", -1))
        width = float(s.get("widthM", 0))
        cn = float(s.get("curveNumber", 75))
        if area_ha <= 0:
            errors.append(f"Subcatchment '{scode}' areaHa must be > 0.")
        if imperv < 0 or imperv > 100:
            errors.append(f"Subcatchment '{scode}' imperviousPct must be in [0, 100].")
        if slope <= 0:
            errors.append(f"Subcatchment '{scode}' slopePct must be > 0.")
        if width <= 0:
            errors.append(f"Subcatchment '{scode}' widthM must be > 0.")
        if cn < 20 or cn > 99:
            errors.append(f"Subcatchment '{scode}' curveNumber must be in [20, 99].")
        if outlet not in node_map:
            disconnected_subs.append(scode)

    if disconnected_subs:
        errors.append(f"Subcatchments reference missing outlet nodes: {', '.join(disconnected_subs)}.")

    if origin_type == "DEM_DERIVED_DRAINAGE_NETWORK":
        warnings.append(
            "Drainage topology is derived from surface DEM channels; underground storm sewers, culverts, and manholes are not represented unless explicitly surveyed or imported."
        )
    elif origin_type == "CONCEPTUAL_USER_NETWORK":
        warnings.append(
            "Drainage network is marked as a conceptual user-constructed model rather than a surveyed municipal drainage network."
        )

    return {
        "valid": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "nodeCount": len(node_map),
        "conduitCount": len(seen_conduits),
        "subcatchmentCount": len(subcatchments),
        "outfallCount": len(outfall_codes),
        "hasCycles": has_cycles,
        "orphanNodeCodes": orphan_nodes,
        "disconnectedSubcatchments": disconnected_subs,
    }
