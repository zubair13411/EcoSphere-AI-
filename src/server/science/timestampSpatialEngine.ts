import { booleanPointInPolygon, point } from '@turf/turf';
import type { WatershedAssociation } from './scienceTypes';
import type { BackendDatabase } from '../db';

export interface ParsedTimestampResult {
  valid: boolean;
  normalizedUtcIso: string | null;
  originalTimestamp: string;
  originalTimezone: string;
  timezoneKnown: boolean;
  error?: string;
}

const ISO_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?(Z|[+-]\d{2}:?\d{2})?$/i;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function getIanaOffsetMs(dateUtcGuess: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = dtf.formatToParts(dateUtcGuess);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second),
  );
  return asUtc - dateUtcGuess.getTime();
}

function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function normalizeScientificTimestamp(
  rawTimestamp: string,
  explicitTimezone?: string,
): ParsedTimestampResult {
  const raw = typeof rawTimestamp === 'string' ? rawTimestamp.trim() : '';
  const tzHint = typeof explicitTimezone === 'string' ? explicitTimezone.trim() : '';

  if (!raw) {
    return {
      valid: false,
      normalizedUtcIso: null,
      originalTimestamp: '',
      originalTimezone: tzHint || 'UNKNOWN',
      timezoneKnown: false,
      error: 'Timestamp is empty.',
    };
  }

  const m = ISO_DATE_RE.exec(raw);
  if (!m) {
    return {
      valid: false,
      normalizedUtcIso: null,
      originalTimestamp: raw,
      originalTimezone: tzHint || 'UNKNOWN',
      timezoneKnown: false,
      error: 'Timestamp does not conform to ISO 8601 format (YYYY-MM-DDTHH:mm:ssZ or ±HH:MM).',
    };
  }

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = m[4] !== undefined ? Number(m[4]) : 0;
  const minute = m[5] !== undefined ? Number(m[5]) : 0;
  const second = m[6] !== undefined ? Number(m[6]) : 0;
  const fracStr = m[7] ? m[7].padEnd(3, '0').slice(0, 3) : '000';
  const ms = Number(fracStr);
  const offsetToken = m[8] ?? '';

  if (!isValidCalendarDate(year, month, day)) {
    return {
      valid: false,
      normalizedUtcIso: null,
      originalTimestamp: raw,
      originalTimezone: offsetToken || tzHint || 'UNKNOWN',
      timezoneKnown: false,
      error: `Invalid calendar date ${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}.`,
    };
  }

  if (hour > 23 || minute > 59 || second > 59) {
    return {
      valid: false,
      normalizedUtcIso: null,
      originalTimestamp: raw,
      originalTimezone: offsetToken || tzHint || 'UNKNOWN',
      timezoneKnown: false,
      error: 'Time component is out of range (HH 0-23, mm 0-59, ss 0-59).',
    };
  }

  if (offsetToken) {
    let normOffset = offsetToken.toUpperCase();
    if (normOffset !== 'Z' && !normOffset.includes(':')) {
      normOffset = `${normOffset.slice(0, 3)}:${normOffset.slice(3)}`;
    }
    if (normOffset !== 'Z') {
      const sign = normOffset[0] === '-' ? -1 : 1;
      const offH = Number(normOffset.slice(1, 3));
      const offM = Number(normOffset.slice(4, 6));
      if (offH > 14 || offM > 59) {
        return {
          valid: false,
          normalizedUtcIso: null,
          originalTimestamp: raw,
          originalTimezone: normOffset,
          timezoneKnown: false,
          error: `Timezone offset ${normOffset} is invalid.`,
        };
      }
      const totalOffsetMin = sign * (offH * 60 + offM);
      const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms) - totalOffsetMin * 60_000;
      const label = normOffset === '+06:00' ? '+06:00 (BST)' : normOffset;
      return {
        valid: true,
        normalizedUtcIso: new Date(utcMs).toISOString(),
        originalTimestamp: raw,
        originalTimezone: tzHint ? `${label} / ${tzHint}` : label,
        timezoneKnown: true,
      };
    }

    const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
    return {
      valid: true,
      normalizedUtcIso: new Date(utcMs).toISOString(),
      originalTimestamp: raw,
      originalTimezone: tzHint || 'UTC',
      timezoneKnown: true,
    };
  }

  // No embedded offset token — check explicit timezone hint (offset or IANA DST-aware zone)
  if (tzHint) {
    if (/^[+-]\d{2}:\d{2}$/.test(tzHint)) {
      const sign = tzHint[0] === '-' ? -1 : 1;
      const offH = Number(tzHint.slice(1, 3));
      const offM = Number(tzHint.slice(4, 6));
      if (offH > 14 || offM > 59) {
        return {
          valid: false,
          normalizedUtcIso: null,
          originalTimestamp: raw,
          originalTimezone: tzHint,
          timezoneKnown: false,
          error: `Explicit timezone offset '${tzHint}' is invalid.`,
        };
      }
      const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms) - sign * (offH * 60 + offM) * 60_000;
      return {
        valid: true,
        normalizedUtcIso: new Date(utcMs).toISOString(),
        originalTimestamp: raw,
        originalTimezone: tzHint === '+06:00' ? '+06:00 (BST)' : tzHint,
        timezoneKnown: true,
      };
    }

    if (tzHint.toUpperCase() === 'UTC' || tzHint.toUpperCase() === 'GMT') {
      return {
        valid: true,
        normalizedUtcIso: new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms)).toISOString(),
        originalTimestamp: raw,
        originalTimezone: 'UTC',
        timezoneKnown: true,
      };
    }

    if (tzHint.toUpperCase() === 'BST' || tzHint === 'Asia/Dhaka') {
      const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms) - 6 * 3600_000;
      return {
        valid: true,
        normalizedUtcIso: new Date(utcMs).toISOString(),
        originalTimestamp: raw,
        originalTimezone: tzHint === 'BST' ? '+06:00 (Asia/Dhaka BST)' : 'Asia/Dhaka',
        timezoneKnown: true,
      };
    }

    if (!isValidIanaTimezone(tzHint)) {
      return {
        valid: false,
        normalizedUtcIso: null,
        originalTimestamp: raw,
        originalTimezone: tzHint,
        timezoneKnown: false,
        error: `Unknown or invalid timezone '${tzHint}'.`,
      };
    }

    // Two-pass DST-aware conversion using IANA tz database
    const guessMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
    const off1 = getIanaOffsetMs(new Date(guessMs), tzHint);
    const pass2Ms = guessMs - off1;
    const off2 = getIanaOffsetMs(new Date(pass2Ms), tzHint);
    const finalUtc = new Date(guessMs - off2);
    return {
      valid: true,
      normalizedUtcIso: finalUtc.toISOString(),
      originalTimestamp: raw,
      originalTimezone: tzHint,
      timezoneKnown: true,
    };
  }

  // Missing timezone metadata — preserve original timestamp and treat tentative UTC while flagging timezoneKnown = false
  const tentativeUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  return {
    valid: true,
    normalizedUtcIso: tentativeUtc.toISOString(),
    originalTimestamp: raw,
    originalTimezone: 'UNSPECIFIED',
    timezoneKnown: false,
  };
}

export interface SpatialValidationResult {
  validCoordinates: boolean;
  hasCoordinates: boolean;
  lat: number | null;
  lng: number | null;
  crs: string;
  horizontalUncertaintyM: number | null;
  precisionDecimals: number | null;
  warnings: string[];
  errors: string[];
}

function countDecimalPlaces(val: number): number {
  const s = String(val);
  const idx = s.indexOf('.');
  return idx === -1 ? 0 : s.length - idx - 1;
}

export function validateSpatialMetadata(input: {
  lat?: number | string | null;
  lng?: number | string | null;
  crs?: string | null;
  horizontalUncertaintyM?: number | string | null;
}): SpatialValidationResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const crs = typeof input.crs === 'string' && input.crs.trim() ? input.crs.trim().toUpperCase() : 'EPSG:4326';

  const hasLat = input.lat !== undefined && input.lat !== null && String(input.lat).trim() !== '';
  const hasLng = input.lng !== undefined && input.lng !== null && String(input.lng).trim() !== '';

  if (!hasLat && !hasLng) {
    return {
      validCoordinates: false,
      hasCoordinates: false,
      lat: null,
      lng: null,
      crs,
      horizontalUncertaintyM: null,
      precisionDecimals: null,
      warnings: ['No spatial coordinates supplied; spatial accuracy and watershed attribution are unavailable.'],
      errors: [],
    };
  }

  if (hasLat !== hasLng) {
    errors.push('Partial coordinate pair: both latitude and longitude are required.');
    return {
      validCoordinates: false,
      hasCoordinates: false,
      lat: null,
      lng: null,
      crs,
      horizontalUncertaintyM: null,
      precisionDecimals: null,
      warnings,
      errors,
    };
  }

  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    errors.push('Non-finite latitude or longitude.');
    return {
      validCoordinates: false,
      hasCoordinates: true,
      lat: null,
      lng: null,
      crs,
      horizontalUncertaintyM: null,
      precisionDecimals: null,
      warnings,
      errors,
    };
  }

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    errors.push(`Coordinates (${lat}, ${lng}) lie outside valid geographic bounds.`);
  }

  if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) {
    warnings.push('Coordinates (0, 0) fall on Null Island and likely indicate missing or uninitialized GPS metadata.');
  }

  if (!['EPSG:4326', 'WGS84', 'WGS 84', 'EPSG:4269', 'CRS84'].includes(crs)) {
    warnings.push(`Declared CRS '${crs}' is not EPSG:4326; verify projection alignment before spatial overlay.`);
  }

  const precisionDecimals = Math.min(countDecimalPlaces(lat), countDecimalPlaces(lng));
  if (precisionDecimals < 3) {
    warnings.push(
      `Low coordinate decimal precision (${precisionDecimals} decimal places, >100 m spatial ambiguity).`,
    );
  }

  let uncM: number | null = null;
  if (
    input.horizontalUncertaintyM !== undefined &&
    input.horizontalUncertaintyM !== null &&
    String(input.horizontalUncertaintyM).trim() !== ''
  ) {
    const parsedUnc = Number(input.horizontalUncertaintyM);
    if (!Number.isFinite(parsedUnc) || parsedUnc < 0) {
      errors.push('Horizontal location uncertainty must be a non-negative finite number in meters.');
    } else {
      uncM = parsedUnc;
      if (parsedUnc > 500) {
        warnings.push(`High horizontal location uncertainty (${parsedUnc} m > 500 m).`);
      }
    }
  } else {
    warnings.push('Horizontal location uncertainty (meters) is unknown; GPS-grade accuracy cannot be assumed.');
  }

  return {
    validCoordinates: errors.length === 0,
    hasCoordinates: true,
    lat: errors.length === 0 ? lat : null,
    lng: errors.length === 0 ? lng : null,
    crs,
    horizontalUncertaintyM: uncM,
    precisionDecimals,
    warnings,
    errors,
  };
}

export function haversineDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Resolves watershed membership against persisted F04 hydrology_watersheds using actual polygon geometry.
 * Never infers upstream/downstream topology from Euclidean proximity.
 */
export function resolveWatershedAssociationForPoint(
  db: BackendDatabase,
  lat: number | null,
  lng: number | null,
): WatershedAssociation {
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      status: 'NONE',
      spatialMethod: 'NONE',
      crs: 'EPSG:4326',
      note: 'No valid coordinates supplied for F04 watershed intersection.',
    };
  }

  const pt = point([lng, lat]);
  const wsRows = db.db
    .prepare(
      `SELECT watershed_id, analysis_run_id, label, payload_json
       FROM hydrology_watersheds
       ORDER BY created_at DESC
       LIMIT 100`,
    )
    .all() as Array<{
    watershed_id: string;
    analysis_run_id: string;
    label: string;
    payload_json: string;
  }>;

  for (const row of wsRows) {
    try {
      const payload = JSON.parse(row.payload_json) as {
        polygonGeoJson?: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | GeoJSON.Polygon | GeoJSON.MultiPolygon;
      };
      const geom = payload.polygonGeoJson;
      if (!geom) continue;
      const feature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> =
        geom.type === 'Feature'
          ? geom
          : {
              type: 'Feature',
              properties: {},
              geometry: geom,
            };
      if (booleanPointInPolygon(pt, feature)) {
        return {
          status: 'CONFIRMED_INTERSECTION',
          watershedId: row.watershed_id,
          watershedLabel: row.label,
          analysisRunId: row.analysis_run_id,
          spatialMethod: 'TURF_BOOLEAN_POINT_IN_POLYGON',
          crs: 'EPSG:4326',
          note: `Confirmed point-in-polygon intersection inside F04 delineated catchment '${row.label}'.`,
        };
      }
    } catch {
      // Ignore malformed geometry entry
    }
  }

  // Fallback check against F04 analysis run bounding boxes (strictly labeled approximate)
  const runRows = db.db
    .prepare(
      `SELECT id, aoi_label, bbox_json
       FROM hydrology_analysis_runs
       ORDER BY created_at DESC
       LIMIT 50`,
    )
    .all() as Array<{ id: string; aoi_label: string; bbox_json: string }>;

  for (const run of runRows) {
    try {
      const bbox = JSON.parse(run.bbox_json) as [number, number, number, number];
      if (Array.isArray(bbox) && bbox.length === 4) {
        const [minLng, minLat, maxLng, maxLat] = bbox;
        if (lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat) {
          return {
            status: 'APPROXIMATE_BBOX',
            analysisRunId: run.id,
            watershedLabel: run.aoi_label,
            spatialMethod: 'BBOX_CONTAINS',
            crs: 'EPSG:4326',
            note: `Point falls inside study area bounding box '${run.aoi_label}' (not confirmed inside a delineated sub-catchment polygon).`,
          };
        }
      }
    } catch {
      // Ignore malformed bbox
    }
  }

  return {
    status: 'NONE',
    spatialMethod: 'NONE',
    crs: 'EPSG:4326',
    note: 'Coordinates do not intersect any persisted F04 delineated watershed.',
  };
}
