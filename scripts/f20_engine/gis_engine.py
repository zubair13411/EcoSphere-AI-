"""Real GeoPandas / Shapely / pyproj / pyogrio geospatial intelligence engine for F20."""

from __future__ import annotations

import base64
import io
import json
import math
import os
import tempfile
import zipfile
from typing import Any, Optional

import geopandas as gpd
from pyproj import CRS
from shapely.geometry import Point, shape, mapping
from shapely.validation import explain_validity


SUPPORTED_EXTENSIONS = {".geojson", ".json", ".zip", ".gpkg"}
MAX_GIS_BYTES = 10 * 1024 * 1024  # 10 MB


def _choose_utm_crs(lon: float, lat: float) -> CRS:
    """Select an appropriate projected UTM CRS for accurate metric area/distance calculations."""
    if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
        raise ValueError(f"Coordinates out of WGS84 bounds: lon={lon}, lat={lat}")
    if lat >= 84.0:
        return CRS.from_epsg(3413)
    if lat <= -80.0:
        return CRS.from_epsg(3031)
    zone = int(math.floor((lon + 180.0) / 6.0)) + 1
    epsg = (32600 if lat >= 0 else 32700) + min(max(zone, 1), 60)
    return CRS.from_epsg(epsg)


def _extract_crs_from_geojson(obj: dict[str, Any], explicit_crs: Optional[str]) -> tuple[Optional[CRS], str]:
    """Detect CRS explicitly instead of blindly assuming WGS84."""
    if explicit_crs and explicit_crs.strip():
        try:
            crs = CRS.from_user_input(explicit_crs.strip())
            return crs, f"explicit:{crs.to_string()}"
        except Exception as exc:
            raise ValueError(f"Invalid explicit CRS '{explicit_crs}': {exc}") from exc

    crs_member = obj.get("crs")
    if isinstance(crs_member, dict):
        props = crs_member.get("properties")
        if isinstance(props, dict) and isinstance(props.get("name"), str):
            try:
                crs = CRS.from_user_input(props["name"])
                return crs, f"geojson_crs:{crs.to_string()}"
            except Exception as exc:
                raise ValueError(f"Invalid GeoJSON CRS member '{props['name']}': {exc}") from exc

    return None, "missing_crs"


def _load_gdf_from_file_bytes(file_name: str, raw_bytes: bytes, explicit_crs: Optional[str]) -> tuple[gpd.GeoDataFrame, str, list[str]]:
    """Safely load GeoJSON, zipped Shapefile, or GeoPackage into a GeoDataFrame."""
    warnings: list[str] = []
    if len(raw_bytes) == 0:
        raise ValueError("Uploaded spatial file is empty.")
    if len(raw_bytes) > MAX_GIS_BYTES:
        raise ValueError("Spatial file exceeds the 10 MB limit.")

    lower = os.path.basename(file_name).lower()
    ext = os.path.splitext(lower)[1]
    if ext not in SUPPORTED_EXTENSIONS:
        raise ValueError(
            f"Unsupported spatial file format '{ext or 'unknown'}'. Supported formats: GeoJSON (.geojson/.json), zipped Shapefile (.zip), GeoPackage (.gpkg)."
        )

    if ext in (".geojson", ".json"):
        try:
            parsed = json.loads(raw_bytes.decode("utf-8"))
        except Exception as exc:
            raise ValueError(f"Corrupted GeoJSON file: {exc}") from exc
        if not isinstance(parsed, dict) or parsed.get("type") not in ("FeatureCollection", "Feature", "Polygon", "MultiPolygon", "Point", "MultiPoint", "LineString", "MultiLineString"):
            raise ValueError("GeoJSON root must be a FeatureCollection, Feature, or valid GeoJSON Geometry.")

        detected_crs, crs_note = _extract_crs_from_geojson(parsed, explicit_crs)
        if parsed["type"] == "FeatureCollection":
            features = parsed.get("features") or []
            if not isinstance(features, list) or len(features) == 0:
                raise ValueError("GeoJSON FeatureCollection contains no features.")
            gdf = gpd.GeoDataFrame.from_features(features)
        elif parsed["type"] == "Feature":
            gdf = gpd.GeoDataFrame.from_features([parsed])
        else:
            geom = shape(parsed)
            gdf = gpd.GeoDataFrame(geometry=[geom])

        if detected_crs is not None:
            gdf = gdf.set_crs(detected_crs, allow_override=True)
        else:
            # Verify whether coordinates fall inside geographic bounds; flag missing CRS explicitly
            warnings.append(
                "No CRS declared in GeoJSON; explicit source CRS is recommended before operational deployment."
            )
            bounds = gdf.total_bounds if not gdf.empty else None
            if bounds is not None and all(math.isfinite(x) for x in bounds):
                minx, miny, maxx, maxy = bounds
                if -180.0 <= minx <= 180.0 and -180.0 <= maxx <= 180.0 and -90.0 <= miny <= 90.0 and -90.0 <= maxy <= 90.0:
                    gdf = gdf.set_crs(CRS.from_epsg(4326))
                    crs_note = "inferred_rfc7946_wgs84_with_warning"
                else:
                    raise ValueError(
                        "Missing CRS and coordinates lie outside WGS84 bounds (-180..180, -90..90). Supply an explicit source CRS."
                    )
        return gdf, crs_note, warnings

    # Binary formats: .zip (Shapefile) or .gpkg (GeoPackage)
    with tempfile.TemporaryDirectory(prefix="f20_gis_") as tmp_dir:
        if ext == ".zip":
            zip_path = os.path.join(tmp_dir, "upload.zip")
            with open(zip_path, "wb") as f:
                f.write(raw_bytes)
            try:
                with zipfile.ZipFile(zip_path, "r") as zf:
                    total_uncompressed = 0
                    shp_names = []
                    for info in zf.infolist():
                        # Block zip-slip traversal
                        safe_target = os.path.realpath(os.path.join(tmp_dir, "shp", info.filename))
                        if not safe_target.startswith(os.path.realpath(os.path.join(tmp_dir, "shp")) + os.sep):
                            raise ValueError("Unsafe archive path detected in Shapefile ZIP.")
                        total_uncompressed += info.file_size
                        if total_uncompressed > 50 * 1024 * 1024:
                            raise ValueError("Extracted Shapefile archive exceeds 50 MB limit.")
                        if info.filename.lower().endswith(".shp"):
                            shp_names.append(info.filename)
                    if not shp_names:
                        raise ValueError("ZIP archive does not contain a .shp Shapefile.")
                    zf.extractall(os.path.join(tmp_dir, "shp"))
                    shp_path = os.path.join(tmp_dir, "shp", shp_names[0])
            except zipfile.BadZipFile as exc:
                raise ValueError(f"Corrupted ZIP archive: {exc}") from exc
            try:
                gdf = gpd.read_file(shp_path)
            except Exception as exc:
                raise ValueError(f"Failed to read Shapefile: {exc}") from exc
        else:
            gpkg_path = os.path.join(tmp_dir, "upload.gpkg")
            with open(gpkg_path, "wb") as f:
                f.write(raw_bytes)
            try:
                gdf = gpd.read_file(gpkg_path)
            except Exception as exc:
                raise ValueError(f"Corrupted or unsupported GeoPackage: {exc}") from exc

    if explicit_crs and explicit_crs.strip():
        try:
            gdf = gdf.set_crs(CRS.from_user_input(explicit_crs.strip()), allow_override=True)
            crs_note = f"explicit:{gdf.crs.to_string()}"
        except Exception as exc:
            raise ValueError(f"Invalid explicit CRS '{explicit_crs}': {exc}") from exc
    elif gdf.crs is not None:
        crs_note = f"embedded:{gdf.crs.to_string()}"
    else:
        raise ValueError("Spatial file is missing a CRS (.prj / SRS). Please provide an explicit source CRS.")

    return gdf, crs_note, warnings


def validate_and_profile_geometry(
    boundary_geojson: Optional[dict[str, Any]] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    source_crs: Optional[str] = None,
    file_name: Optional[str] = None,
    file_base64: Optional[str] = None,
    monitoring_locations: Optional[list[dict[str, Any]]] = None,
    auxiliary_layers: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Perform genuine GeoPandas validation, CRS transformation, area/extent/centroid computation, and station checks."""
    issues: list[str] = []
    warnings: list[str] = []
    monitoring_locations = monitoring_locations or []
    auxiliary_layers = auxiliary_layers or []

    gdf: Optional[gpd.GeoDataFrame] = None
    crs_note = "none"
    source_crs_str: Optional[str] = None
    projected_crs_str: Optional[str] = None

    try:
        if file_base64 and file_name:
            raw_bytes = base64.b64decode(file_base64, validate=True)
            gdf, crs_note, load_warnings = _load_gdf_from_file_bytes(file_name, raw_bytes, source_crs)
            warnings.extend(load_warnings)
        elif boundary_geojson is not None:
            raw_bytes = json.dumps(boundary_geojson).encode("utf-8")
            gdf, crs_note, load_warnings = _load_gdf_from_file_bytes("boundary.geojson", raw_bytes, source_crs)
            warnings.extend(load_warnings)
        elif latitude is not None and longitude is not None:
            if not (-90.0 <= latitude <= 90.0 and -180.0 <= longitude <= 180.0):
                return {
                    "valid": False,
                    "status": "INVALID",
                    "issues": [f"Coordinates out of range: lat={latitude}, lon={longitude}."],
                    "warnings": [],
                }
            gdf = gpd.GeoDataFrame(
                [{"source": "site_point"}],
                geometry=[Point(longitude, latitude)],
                crs=CRS.from_epsg(4326),
            )
            crs_note = "explicit_wgs84_point"
            warnings.append("Point coordinate supplied without a site boundary polygon; area cannot be computed.")
        else:
            return {
                "valid": False,
                "status": "UNAVAILABLE",
                "hasBoundary": False,
                "sourceCrs": None,
                "projectedCrs": None,
                "geometryTypes": [],
                "featureCount": 0,
                "areaKm2": None,
                "areaHa": None,
                "perimeterKm": None,
                "centroid": None,
                "bounds": None,
                "issues": ["No spatial boundary file, GeoJSON, or site coordinates supplied."],
                "warnings": [],
                "stationChecks": [],
                "layerIntersections": [],
                "normalizedGeoJson": None,
            }
    except Exception as exc:
        return {
            "valid": False,
            "status": "INVALID",
            "hasBoundary": False,
            "issues": [str(exc)],
            "warnings": warnings,
            "stationChecks": [],
            "layerIntersections": [],
            "normalizedGeoJson": None,
        }

    if gdf is None or gdf.empty:
        return {
            "valid": False,
            "status": "INVALID",
            "hasBoundary": False,
            "issues": ["Spatial input contains zero geometries."],
            "warnings": warnings,
            "stationChecks": [],
            "layerIntersections": [],
            "normalizedGeoJson": None,
        }

    # Check empty/null/invalid geometries explicitly
    null_count = int(gdf.geometry.isna().sum())
    empty_count = int(gdf.geometry.is_empty.sum())
    if null_count > 0:
        issues.append(f"{null_count} feature(s) have missing/null geometry.")
    if empty_count > 0:
        issues.append(f"{empty_count} feature(s) have empty geometry.")

    non_empty = gdf[~gdf.geometry.isna() & ~gdf.geometry.is_empty].copy()
    if non_empty.empty:
        return {
            "valid": False,
            "status": "INVALID",
            "hasBoundary": False,
            "issues": issues or ["All geometries are empty or null."],
            "warnings": warnings,
            "stationChecks": [],
            "layerIntersections": [],
            "normalizedGeoJson": None,
        }

    # Detect duplicate geometries
    dup_count = int(non_empty.geometry.duplicated().sum())
    if dup_count > 0:
        warnings.append(f"Detected {dup_count} duplicate geometry feature(s).")

    # Validate geometry topology explicitly
    invalid_details: list[str] = []
    for idx, geom in enumerate(non_empty.geometry):
        if not geom.is_valid:
            invalid_details.append(f"Feature {idx}: {explain_validity(geom)}")
    if invalid_details:
        issues.extend(invalid_details)
        return {
            "valid": False,
            "status": "INVALID",
            "hasBoundary": False,
            "sourceCrs": gdf.crs.to_string() if gdf.crs else None,
            "geometryTypes": sorted(set(non_empty.geometry.geom_type.tolist())),
            "featureCount": int(len(non_empty)),
            "issues": issues,
            "warnings": warnings,
            "stationChecks": [],
            "layerIntersections": [],
            "normalizedGeoJson": None,
        }

    source_crs_str = non_empty.crs.to_string() if non_empty.crs else None
    gdf_wgs84 = non_empty.to_crs(epsg=4326)
    minx, miny, maxx, maxy = [float(v) for v in gdf_wgs84.total_bounds]
    if not (-180.0 <= minx <= 180.0 and -180.0 <= maxx <= 180.0 and -90.0 <= miny <= 90.0 and -90.0 <= maxy <= 90.0):
        issues.append(
            "Transformed WGS84 bounds fall outside valid latitude/longitude ranges. Check coordinate order (lon, lat) and source CRS."
        )
        return {
            "valid": False,
            "status": "INVALID",
            "hasBoundary": False,
            "sourceCrs": source_crs_str,
            "issues": issues,
            "warnings": warnings,
            "stationChecks": [],
            "layerIntersections": [],
            "normalizedGeoJson": None,
        }

    geom_types = sorted(set(gdf_wgs84.geometry.geom_type.tolist()))
    has_polygon = any(gt in ("Polygon", "MultiPolygon") for gt in geom_types)

    union_wgs84 = gdf_wgs84.geometry.union_all()
    centroid_wgs84 = union_wgs84.centroid
    proj_crs = _choose_utm_crs(float(centroid_wgs84.x), float(centroid_wgs84.y))
    projected_crs_str = proj_crs.to_string()
    gdf_proj = gdf_wgs84.to_crs(proj_crs)
    union_proj = gdf_proj.geometry.union_all()

    area_km2: Optional[float] = None
    area_ha: Optional[float] = None
    perimeter_km: Optional[float] = None
    if has_polygon:
        area_m2 = float(union_proj.area)
        area_km2 = round(area_m2 / 1_000_000.0, 4)
        area_ha = round(area_m2 / 10_000.0, 2)
        perimeter_km = round(float(union_proj.length) / 1_000.0, 3)

    # Check monitoring station containment & distance to site boundary
    station_checks: list[dict[str, Any]] = []
    for st in monitoring_locations:
        try:
            st_lat = float(st["latitude"])
            st_lon = float(st["longitude"])
            pt_wgs = Point(st_lon, st_lat)
            pt_proj = gpd.GeoSeries([pt_wgs], crs=4326).to_crs(proj_crs).iloc[0]
            inside = bool(union_wgs84.contains(pt_wgs) or union_wgs84.intersects(pt_wgs)) if has_polygon else None
            dist_m = round(float(union_proj.distance(pt_proj)), 1)
            station_checks.append(
                {
                    "id": str(st.get("id", "")),
                    "name": str(st.get("name", "")),
                    "latitude": st_lat,
                    "longitude": st_lon,
                    "stationStatus": str(st.get("stationStatus", "USER_PROPOSED")),
                    "insideBoundary": inside,
                    "distanceToBoundaryM": 0.0 if inside else dist_m,
                    "suitabilityNote": (
                        "Inside validated site boundary."
                        if inside is True
                        else (
                            f"Outside boundary ({dist_m} m away) — verify hydrological/access relevance."
                            if inside is False
                            else f"{dist_m} m from site reference coordinate."
                        )
                    ),
                }
            )
        except Exception as exc:
            station_checks.append(
                {
                    "id": str(st.get("id", "")),
                    "name": str(st.get("name", "")),
                    "suitabilityNote": f"Invalid station coordinates: {exc}",
                    "insideBoundary": None,
                }
            )

    # Optional spatial intersections against supplied auxiliary layers
    layer_intersections: list[dict[str, Any]] = []
    for layer in auxiliary_layers:
        layer_name = str(layer.get("name", "Auxiliary layer"))
        layer_geo = layer.get("geoJson")
        if not isinstance(layer_geo, dict):
            continue
        try:
            lgdf, _, _ = _load_gdf_from_file_bytes("layer.geojson", json.dumps(layer_geo).encode("utf-8"), layer.get("sourceCrs"))
            lgdf_proj = lgdf.to_crs(proj_crs)
            hits = lgdf_proj[lgdf_proj.geometry.intersects(union_proj)]
            overlap_area_km2 = None
            if has_polygon and not hits.empty and any(gt in ("Polygon", "MultiPolygon") for gt in hits.geometry.geom_type):
                inter = hits.geometry.intersection(union_proj).union_all()
                overlap_area_km2 = round(float(inter.area) / 1_000_000.0, 4)
            layer_intersections.append(
                {
                    "layerName": layer_name,
                    "totalFeatures": int(len(lgdf)),
                    "intersectingFeatures": int(len(hits)),
                    "overlapAreaKm2": overlap_area_km2,
                }
            )
        except Exception as exc:
            warnings.append(f"Optional layer '{layer_name}' skipped: {exc}")

    normalized_geojson = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"source": "f20_validated_boundary"},
                "geometry": mapping(geom),
            }
            for geom in gdf_wgs84.geometry
        ],
    }

    return {
        "valid": True,
        "status": "VALID",
        "hasBoundary": has_polygon,
        "crsDetectionNote": crs_note,
        "sourceCrs": source_crs_str,
        "projectedCrs": projected_crs_str,
        "geometryTypes": geom_types,
        "featureCount": int(len(gdf_wgs84)),
        "duplicateGeometryCount": dup_count,
        "areaKm2": area_km2,
        "areaHa": area_ha,
        "perimeterKm": perimeter_km,
        "centroid": {"latitude": round(float(centroid_wgs84.y), 6), "longitude": round(float(centroid_wgs84.x), 6)},
        "bounds": {"minLon": round(minx, 6), "minLat": round(miny, 6), "maxLon": round(maxx, 6), "maxLat": round(maxy, 6)},
        "issues": issues,
        "warnings": warnings,
        "stationChecks": station_checks,
        "layerIntersections": layer_intersections,
        "normalizedGeoJson": normalized_geojson,
    }


def compare_site_geometries(source_spatial: dict[str, Any], target_spatial: dict[str, Any]) -> dict[str, Any]:
    """Compare two validated site spatial profiles using GeoPandas centroid distance and area ratio."""
    s_cent = source_spatial.get("centroid")
    t_cent = target_spatial.get("centroid")
    distance_km: Optional[float] = None
    if s_cent and t_cent:
        p1 = Point(float(s_cent["longitude"]), float(s_cent["latitude"]))
        p2 = Point(float(t_cent["longitude"]), float(t_cent["latitude"]))
        mid_lat = (p1.y + p2.y) / 2.0
        mid_lon = (p1.x + p2.x) / 2.0
        try:
            proj = _choose_utm_crs(mid_lon, mid_lat)
            gs = gpd.GeoSeries([p1, p2], crs=4326).to_crs(proj)
            distance_km = round(float(gs.iloc[0].distance(gs.iloc[1])) / 1_000.0, 2)
        except Exception:
            # Great-circle fallback for very wide multi-hemisphere pairs
            lat1, lon1, lat2, lon2 = map(math.radians, [p1.y, p1.x, p2.y, p2.x])
            dlat, dlon = lat2 - lat1, lon2 - lon1
            a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
            distance_km = round(6371.0 * 2 * math.asin(math.sqrt(a)), 2)

    s_area = source_spatial.get("areaKm2")
    t_area = target_spatial.get("areaKm2")
    area_ratio: Optional[float] = None
    if isinstance(s_area, (int, float)) and isinstance(t_area, (int, float)) and s_area > 0:
        area_ratio = round(t_area / s_area, 2)

    return {
        "centroidDistanceKm": distance_km,
        "sourceAreaKm2": s_area,
        "targetAreaKm2": t_area,
        "areaRatioTargetToSource": area_ratio,
        "note": (
            "Computed via projected UTM / haversine geodesic calculation from validated coordinates."
            if distance_km is not None
            else "Insufficient validated spatial coordinates to calculate inter-site distance."
        ),
    }
