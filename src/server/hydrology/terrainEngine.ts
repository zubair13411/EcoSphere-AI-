import * as turf from '@turf/turf';
import {
  encodeFloat32GeoTiff,
  encodeRgbaToPng,
  selectUtmEpsg,
} from '../satellite/rasterGeoUtils';
import type {
  AoiPolygonGeometry,
  ConditioningMethod,
  DemQualityReport,
  HydrologyWarning,
  ModelConfidenceCategory,
  NormalizedHydrologyAoi,
} from './hydrologyTypes';

/* ==========================================================================
   Min-Heap Priority Queue for Priority-Flood Depression Filling (Barnes 2014)
   ========================================================================== */

class MinHeap {
  private readonly keys: Float64Array;
  private readonly indices: Int32Array;
  private size = 0;

  constructor(capacity: number) {
    this.keys = new Float64Array(Math.max(16, capacity));
    this.indices = new Int32Array(Math.max(16, capacity));
  }

  get length(): number {
    return this.size;
  }

  push(idx: number, key: number): void {
    let i = this.size++;
    this.indices[i] = idx;
    this.keys[i] = key;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= this.keys[i]) break;
      const tk = this.keys[parent];
      const ti = this.indices[parent];
      this.keys[parent] = this.keys[i];
      this.indices[parent] = this.indices[i];
      this.keys[i] = tk;
      this.indices[i] = ti;
      i = parent;
    }
  }

  pop(): { idx: number; key: number } {
    const idx = this.indices[0];
    const key = this.keys[0];
    const last = --this.size;
    if (last > 0) {
      this.indices[0] = this.indices[last];
      this.keys[0] = this.keys[last];
      let i = 0;
      while (true) {
        const left = (i << 1) + 1;
        const right = left + 1;
        let smallest = i;
        if (left < last && this.keys[left] < this.keys[smallest]) smallest = left;
        if (right < last && this.keys[right] < this.keys[smallest]) smallest = right;
        if (smallest === i) break;
        const tk = this.keys[i];
        const ti = this.indices[i];
        this.keys[i] = this.keys[smallest];
        this.indices[i] = this.indices[smallest];
        this.keys[smallest] = tk;
        this.indices[smallest] = ti;
        i = smallest;
      }
    }
    return { idx, key };
  }
}

/* ==========================================================================
   AOI Validation & Hydrological Buffer Extent
   ========================================================================== */

export function normalizeAndValidateHydrologyAoi(input: {
  bbox?: [number, number, number, number];
  aoiGeoJson?: unknown;
  label?: string;
  bufferKm?: number;
  maxAreaKm2?: number;
  maxBufferKm?: number;
}): NormalizedHydrologyAoi {
  const maxAreaKm2 = input.maxAreaKm2 ?? 1600;
  const maxBufferKm = input.maxBufferKm ?? 12;
  const requestedBufferKm = Math.max(0, Math.min(maxBufferKm, Number(input.bufferKm ?? 2)));

  let geometry: AoiPolygonGeometry | null = null;
  if (input.aoiGeoJson && typeof input.aoiGeoJson === 'object') {
    const raw = input.aoiGeoJson as Record<string, unknown>;
    let targetGeom = raw;
    if (raw.type === 'Feature' && raw.geometry && typeof raw.geometry === 'object') {
      targetGeom = raw.geometry as Record<string, unknown>;
    } else if (raw.type === 'FeatureCollection' && Array.isArray(raw.features) && raw.features.length > 0) {
      const f0 = raw.features[0] as { geometry?: Record<string, unknown> };
      if (f0?.geometry && typeof f0.geometry === 'object') targetGeom = f0.geometry;
    }
    if (targetGeom.type === 'Polygon' && Array.isArray(targetGeom.coordinates) && targetGeom.coordinates.length > 0) {
      const rings = (targetGeom.coordinates as unknown[][]).map((ring) => {
        if (!Array.isArray(ring) || ring.length < 3) {
          throw new Error('AOI polygon ring requires at least 3 vertices.');
        }
        const pairs = ring.map((c) => {
          if (!Array.isArray(c) || c.length < 2) {
            throw new Error('Invalid GeoJSON coordinate pair.');
          }
          const lon = Number(c[0]);
          const lat = Number(c[1]);
          if (!Number.isFinite(lon) || !Number.isFinite(lat) || lon < -180 || lon > 180 || lat < -90 || lat > 90) {
            throw new Error('AOI coordinate outside valid WGS84 bounds.');
          }
          return [lon, lat];
        });
        const first = pairs[0];
        const last = pairs[pairs.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) {
          pairs.push([first[0], first[1]]);
        }
        return pairs;
      });
      geometry = { type: 'Polygon', coordinates: rings };
    } else {
      throw new Error('AOI GeoJSON must contain a valid Polygon geometry.');
    }
  } else if (Array.isArray(input.bbox) && input.bbox.length === 4) {
    const [minLon, minLat, maxLon, maxLat] = input.bbox.map(Number);
    if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) {
      throw new Error('AOI bounding box values must be finite numbers.');
    }
    if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
      throw new Error('AOI bounding box exceeds valid WGS84 bounds.');
    }
    if (minLon >= maxLon || minLat >= maxLat) {
      throw new Error('AOI bounding box requires minLon < maxLon and minLat < maxLat.');
    }
    geometry = {
      type: 'Polygon',
      coordinates: [
        [
          [minLon, minLat],
          [maxLon, minLat],
          [maxLon, maxLat],
          [minLon, maxLat],
          [minLon, minLat],
        ],
      ],
    };
  } else {
    throw new Error('Provide either a valid bbox [minLon, minLat, maxLon, maxLat] or Polygon GeoJSON.');
  }

  const feature = turf.polygon(geometry.coordinates);
  const kinks = turf.kinks(feature);
  if (kinks.features.length > 0) {
    throw new Error('AOI polygon contains self-intersections. Draw a simple non-intersecting polygon.');
  }
  const rawBbox = turf.bbox(feature);
  const bbox: [number, number, number, number] = [
    Number(rawBbox[0].toFixed(6)),
    Number(rawBbox[1].toFixed(6)),
    Number(rawBbox[2].toFixed(6)),
    Number(rawBbox[3].toFixed(6)),
  ];

  const areaM2 = turf.area(feature);
  const areaKm2 = areaM2 / 1_000_000;
  if (!Number.isFinite(areaKm2) || areaKm2 < 0.25) {
    throw new Error(`AOI area (${areaKm2.toFixed(4)} km²) is too small for watershed routing (minimum 0.25 km²).`);
  }
  if (areaKm2 > maxAreaKm2) {
    throw new Error(
      `AOI area (${areaKm2.toFixed(2)} km²) exceeds your role limit (${maxAreaKm2} km²). Reduce AOI extent or request researcher access.`,
    );
  }

  const centroidPt = turf.centroid(feature);
  const [centLon, centLat] = centroidPt.geometry.coordinates;
  const utm = selectUtmEpsg(centLat, centLon);

  // Compute metric hydrological acquisition buffer around AOI so watersheds do not truncate at edges
  const degLatBuf = requestedBufferKm / 111.13292;
  const degLonBuf = requestedBufferKm / Math.max(10, 111.41284 * Math.cos((centLat * Math.PI) / 180));
  const bufferedBbox: [number, number, number, number] = [
    Number(Math.max(-180, bbox[0] - degLonBuf).toFixed(6)),
    Number(Math.max(-89.9, bbox[1] - degLatBuf).toFixed(6)),
    Number(Math.min(180, bbox[2] + degLonBuf).toFixed(6)),
    Number(Math.min(89.9, bbox[3] + degLatBuf).toFixed(6)),
  ];

  return {
    label: input.label?.trim().slice(0, 140) || `Watershed AOI (${centLat.toFixed(4)}, ${centLon.toFixed(4)})`,
    bbox,
    bufferedBbox,
    bufferKm: requestedBufferKm,
    geometry,
    centroid: { lat: Number(centLat.toFixed(6)), lng: Number(centLon.toFixed(6)) },
    geodesicAreaM2: Number(areaM2.toFixed(2)),
    geodesicAreaHa: Number((areaM2 / 10_000).toFixed(4)),
    geodesicAreaKm2: Number(areaKm2.toFixed(6)),
    utmEpsg: utm.epsg,
    utmZoneLabel: utm.label,
  };
}

export function computeMetricCellSize(
  bbox: [number, number, number, number],
  width: number,
  height: number,
): { cellWidthM: number; cellHeightM: number; cellAreaM2: number; spanWidthM: number; spanHeightM: number } {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const midLat = (minLat + maxLat) / 2;
  const midLatRad = (midLat * Math.PI) / 180;
  const metersPerDegLat = 111_132.92 - 559.82 * Math.cos(2 * midLatRad);
  const metersPerDegLon = Math.max(10_000, 111_412.84 * Math.cos(midLatRad));

  const spanWidthM = Math.max(1, (maxLon - minLon) * metersPerDegLon);
  const spanHeightM = Math.max(1, (maxLat - minLat) * metersPerDegLat);
  const cellWidthM = spanWidthM / Math.max(1, width);
  const cellHeightM = spanHeightM / Math.max(1, height);
  return {
    cellWidthM,
    cellHeightM,
    cellAreaM2: cellWidthM * cellHeightM,
    spanWidthM,
    spanHeightM,
  };
}

/* ==========================================================================
   Core Terrain Raster Structures & D8 Direction Table
   ESRI D8 Power-of-Two Encoding:
     E=1, SE=2, S=4, SW=8, W=16, NW=32, N=64, NE=128
     Pit/Outlet = 0, NoData = -1
   ========================================================================== */

export const D8_DIRS: ReadonlyArray<{ dr: number; dc: number; code: number; distFactor: number }> = [
  { dr: 0, dc: 1, code: 1, distFactor: 1 },
  { dr: 1, dc: 1, code: 2, distFactor: Math.SQRT2 },
  { dr: 1, dc: 0, code: 4, distFactor: 1 },
  { dr: 1, dc: -1, code: 8, distFactor: Math.SQRT2 },
  { dr: 0, dc: -1, code: 16, distFactor: 1 },
  { dr: -1, dc: -1, code: 32, distFactor: Math.SQRT2 },
  { dr: -1, dc: 0, code: 64, distFactor: 1 },
  { dr: -1, dc: 1, code: 128, distFactor: Math.SQRT2 },
];

export const D8_CODE_TO_OFFSET = new Map<number, { dr: number; dc: number }>(
  D8_DIRS.map((d) => [d.code, { dr: d.dr, dc: d.dc }]),
);

export interface DemGrid {
  width: number;
  height: number;
  bbox: [number, number, number, number];
  elevations: Float32Array; // NaN denotes NoData
  cellWidthM: number;
  cellHeightM: number;
  cellAreaM2: number;
  noDataValue: number;
}

export interface ElevationStats {
  validCellCount: number;
  totalCellCount: number;
  nodataPct: number;
  minElevationM: number;
  maxElevationM: number;
  meanElevationM: number;
  medianElevationM: number;
  rangeElevationM: number;
  stdDevElevationM: number;
}

export interface TerrainProcessingOutput {
  rawGrid: DemGrid;
  conditionedElevations: Float32Array;
  slopeDeg: Float32Array;
  hillshade: Uint8Array;
  flowDir: Int16Array;
  flowAccCells: Float32Array;
  contributingAreaKm2: Float32Array;
  mfdAccCells: Float32Array | null;
  mfdAgreementPct: number | null;
  stats: ElevationStats;
  qualityReport: DemQualityReport;
}

export function computeElevationStats(elevations: Float32Array): ElevationStats {
  const totalCellCount = elevations.length;
  const vals: number[] = [];
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;

  for (let i = 0; i < totalCellCount; i++) {
    const v = elevations[i];
    if (!Number.isFinite(v)) continue;
    vals.push(v);
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }

  const validCellCount = vals.length;
  const nodataPct = totalCellCount > 0 ? ((totalCellCount - validCellCount) / totalCellCount) * 100 : 100;
  if (validCellCount === 0) {
    return {
      validCellCount: 0,
      totalCellCount,
      nodataPct: 100,
      minElevationM: 0,
      maxElevationM: 0,
      meanElevationM: 0,
      medianElevationM: 0,
      rangeElevationM: 0,
      stdDevElevationM: 0,
    };
  }

  const mean = sum / validCellCount;
  let varSum = 0;
  for (let i = 0; i < validCellCount; i++) {
    const d = vals[i] - mean;
    varSum += d * d;
  }
  const stdDev = Math.sqrt(varSum / validCellCount);
  vals.sort((a, b) => a - b);
  const mid = validCellCount >> 1;
  const median = validCellCount % 2 === 1 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;

  return {
    validCellCount,
    totalCellCount,
    nodataPct: Number(nodataPct.toFixed(2)),
    minElevationM: Number(min.toFixed(2)),
    maxElevationM: Number(max.toFixed(2)),
    meanElevationM: Number(mean.toFixed(2)),
    medianElevationM: Number(median.toFixed(2)),
    rangeElevationM: Number((max - min).toFixed(2)),
    stdDevElevationM: Number(stdDev.toFixed(2)),
  };
}

/**
 * Counts interior local minima (sinks/depressions) where every valid 8-neighbor is >= cell elevation.
 */
export function countInteriorSinks(grid: Float32Array, width: number, height: number): number {
  let sinks = 0;
  for (let r = 1; r < height - 1; r++) {
    for (let c = 1; c < width - 1; c++) {
      const idx = r * width + c;
      const z = grid[idx];
      if (!Number.isFinite(z)) continue;
      let isSink = true;
      let validNeighbors = 0;
      for (const d of D8_DIRS) {
        const nz = grid[(r + d.dr) * width + (c + d.dc)];
        if (!Number.isFinite(nz)) continue;
        validNeighbors++;
        if (nz < z) {
          isSink = false;
          break;
        }
      }
      if (isSink && validNeighbors > 0) sinks++;
    }
  }
  return sinks;
}

/**
 * Priority-Flood depression filling (Barnes et al., 2014) with deterministic epsilon
 * flat-resolution option so water always drains monotonically to raster boundaries.
 */
export function conditionDemPriorityFlood(
  grid: DemGrid,
  method: ConditioningMethod,
): {
  conditioned: Float32Array;
  sinksDetectedBefore: number;
  sinksFilledCount: number;
  maxFillDepthM: number;
  meanFillDepthM: number;
  unresolvedSinksAfter: number;
} {
  const { width, height, elevations } = grid;
  const n = width * height;
  const sinksDetectedBefore = countInteriorSinks(elevations, width, height);
  const conditioned = new Float32Array(elevations);

  if (method === 'NONE') {
    return {
      conditioned,
      sinksDetectedBefore,
      sinksFilledCount: 0,
      maxFillDepthM: 0,
      meanFillDepthM: 0,
      unresolvedSinksAfter: sinksDetectedBefore,
    };
  }

  const useEpsilon = method === 'PRIORITY_FLOOD_EPSILON';
  const epsilon = useEpsilon ? 0.002 : 0; // 2 mm deterministic gradient step per cell
  const closed = new Uint8Array(n);
  const heap = new MinHeap(n);

  // Seed outer border and NoData-adjacent valid cells as drainage outlets
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const idx = r * width + c;
      const z = elevations[idx];
      if (!Number.isFinite(z)) {
        closed[idx] = 1;
        continue;
      }
      const isBorder = r === 0 || r === height - 1 || c === 0 || c === width - 1;
      let touchesNoData = false;
      if (!isBorder) {
        for (const d of D8_DIRS) {
          if (!Number.isFinite(elevations[(r + d.dr) * width + (c + d.dc)])) {
            touchesNoData = true;
            break;
          }
        }
      }
      if (isBorder || touchesNoData) {
        closed[idx] = 1;
        heap.push(idx, z);
      }
    }
  }

  let fillCount = 0;
  let fillSum = 0;
  let maxFill = 0;

  // Deterministic FIFO queue optimization (strictly monotonic elevations) + priority heap
  const fifo: number[] = [];
  let fifoHead = 0;

  while (fifoHead < fifo.length || heap.length > 0) {
    let idx: number;
    let curZ: number;
    if (fifoHead < fifo.length) {
      idx = fifo[fifoHead++];
      curZ = conditioned[idx];
    } else {
      const popped = heap.pop();
      idx = popped.idx;
      curZ = conditioned[idx];
    }

    const r = Math.floor(idx / width);
    const c = idx % width;

    for (const d of D8_DIRS) {
      const nr = r + d.dr;
      const nc = c + d.dc;
      if (nr < 0 || nr >= height || nc < 0 || nc >= width) continue;
      const nIdx = nr * width + nc;
      if (closed[nIdx]) continue;
      closed[nIdx] = 1;

      const rawNz = elevations[nIdx];
      if (!Number.isFinite(rawNz)) continue;

      const minAllowed = useEpsilon ? curZ + epsilon : curZ;
      if (rawNz <= minAllowed) {
        const raised = minAllowed;
        const delta = raised - rawNz;
        conditioned[nIdx] = raised;
        if (delta > 0.0001) {
          fillCount++;
          fillSum += delta;
          if (delta > maxFill) maxFill = delta;
        }
        fifo.push(nIdx);
      } else {
        conditioned[nIdx] = rawNz;
        heap.push(nIdx, rawNz);
      }
    }
  }

  const unresolvedSinksAfter = countInteriorSinks(conditioned, width, height);
  return {
    conditioned,
    sinksDetectedBefore,
    sinksFilledCount: fillCount,
    maxFillDepthM: Number(maxFill.toFixed(3)),
    meanFillDepthM: fillCount > 0 ? Number((fillSum / fillCount).toFixed(3)) : 0,
    unresolvedSinksAfter,
  };
}

/**
 * Computes slope in degrees (Horn's 3x3 finite-difference method) and analytical hillshade (azimuth 315°, altitude 45°).
 */
export function computeSlopeAndHillshade(
  elevations: Float32Array,
  width: number,
  height: number,
  cellWidthM: number,
  cellHeightM: number,
): {
  slopeDeg: Float32Array;
  hillshade: Uint8Array;
  meanSlopeDeg: number;
  maxSlopeDeg: number;
  lowReliefFraction: number;
} {
  const n = width * height;
  const slopeDeg = new Float32Array(n);
  slopeDeg.fill(Number.NaN);
  const hillshade = new Uint8Array(n);

  const azimuthRad = ((360 - 315 + 90) * Math.PI) / 180;
  const zenithRad = ((90 - 45) * Math.PI) / 180;
  const cosZenith = Math.cos(zenithRad);
  const sinZenith = Math.sin(zenithRad);

  let slopeSum = 0;
  let slopeCount = 0;
  let maxSlope = 0;
  let lowReliefCount = 0;

  const sample = (r: number, c: number, fallback: number): number => {
    const cr = Math.max(0, Math.min(height - 1, r));
    const cc = Math.max(0, Math.min(width - 1, c));
    const v = elevations[cr * width + cc];
    return Number.isFinite(v) ? v : fallback;
  };

  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const idx = r * width + c;
      const z = elevations[idx];
      if (!Number.isFinite(z)) continue;

      const a = sample(r - 1, c - 1, z);
      const b = sample(r - 1, c, z);
      const cc = sample(r - 1, c + 1, z);
      const d = sample(r, c - 1, z);
      const f = sample(r, c + 1, z);
      const g = sample(r + 1, c - 1, z);
      const h = sample(r + 1, c, z);
      const i = sample(r + 1, c + 1, z);

      const dzdx = (cc + 2 * f + i - (a + 2 * d + g)) / (8 * cellWidthM);
      const dzdy = (g + 2 * h + i - (a + 2 * b + cc)) / (8 * cellHeightM);
      const slopeRad = Math.atan(Math.sqrt(dzdx * dzdx + dzdy * dzdy));
      const deg = (slopeRad * 180) / Math.PI;
      slopeDeg[idx] = deg;

      slopeSum += deg;
      slopeCount++;
      if (deg > maxSlope) maxSlope = deg;
      if (deg < 1.0) lowReliefCount++;

      const aspectRad = Math.atan2(dzdy, -dzdx);
      const hs =
        255 *
        (cosZenith * Math.cos(slopeRad) + sinZenith * Math.sin(slopeRad) * Math.cos(azimuthRad - aspectRad));
      hillshade[idx] = Math.max(0, Math.min(255, Math.round(hs)));
    }
  }

  return {
    slopeDeg,
    hillshade,
    meanSlopeDeg: slopeCount > 0 ? Number((slopeSum / slopeCount).toFixed(2)) : 0,
    maxSlopeDeg: Number(maxSlope.toFixed(2)),
    lowReliefFraction: slopeCount > 0 ? Number((lowReliefCount / slopeCount).toFixed(4)) : 0,
  };
}

/**
 * Computes D8 single flow direction using steepest metric descent (rise/run).
 * Uses deterministic BFS flat-drainage distance resolution when equal elevations remain.
 */
export function computeD8FlowDirection(
  elevations: Float32Array,
  width: number,
  height: number,
  cellWidthM: number,
  cellHeightM: number,
): {
  flowDir: Int16Array;
  flatCellPct: number;
  boundarySinkCells: number;
  flowLoopsDetected: number;
} {
  const n = width * height;
  const flowDir = new Int16Array(n);
  flowDir.fill(-1);

  const avgStepM = (cellWidthM + cellHeightM) / 2;
  const flatCells: number[] = [];
  let validCount = 0;
  let boundarySinks = 0;

  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const idx = r * width + c;
      const z = elevations[idx];
      if (!Number.isFinite(z)) continue;
      validCount++;

      let bestSlope = 0;
      let bestCode = 0;
      let hasEqualNeighbor = false;

      for (const d of D8_DIRS) {
        const nr = r + d.dr;
        const nc = c + d.dc;
        if (nr < 0 || nr >= height || nc < 0 || nc >= width) continue;
        const nz = elevations[nr * width + nc];
        if (!Number.isFinite(nz)) continue;
        const stepDist =
          d.dr === 0 ? cellWidthM : d.dc === 0 ? cellHeightM : Math.hypot(cellWidthM, cellHeightM);
        const drop = z - nz;
        if (drop > 0) {
          const slope = drop / stepDist;
          if (slope > bestSlope) {
            bestSlope = slope;
            bestCode = d.code;
          }
        } else if (drop === 0) {
          hasEqualNeighbor = true;
        }
      }

      if (bestCode > 0) {
        flowDir[idx] = bestCode;
      } else {
        flowDir[idx] = 0;
        if (r === 0 || r === height - 1 || c === 0 || c === width - 1) {
          boundarySinks++;
        } else if (hasEqualNeighbor && avgStepM > 0) {
          flatCells.push(idx);
        }
      }
    }
  }

  // Deterministic BFS outward from cells that already have a valid outlet toward flat plateaus
  if (flatCells.length > 0) {
    const dist = new Int32Array(n);
    dist.fill(-1);
    const queue: number[] = [];
    for (let i = 0; i < n; i++) {
      if (flowDir[i] > 0 || (flowDir[i] === 0 && (Math.floor(i / width) === 0 || Math.floor(i / width) === height - 1 || i % width === 0 || i % width === width - 1))) {
        dist[i] = 0;
        queue.push(i);
      }
    }
    let head = 0;
    while (head < queue.length) {
      const idx = queue[head++];
      const r = Math.floor(idx / width);
      const c = idx % width;
      const z = elevations[idx];
      for (const d of D8_DIRS) {
        const nr = r + d.dr;
        const nc = c + d.dc;
        if (nr < 0 || nr >= height || nc < 0 || nc >= width) continue;
        const nIdx = nr * width + nc;
        if (dist[nIdx] !== -1 || flowDir[nIdx] !== 0) continue;
        const nz = elevations[nIdx];
        if (!Number.isFinite(nz) || nz < z - 1e-6) continue;
        dist[nIdx] = dist[idx] + 1;
        // Point from nIdx toward idx (opposite direction of d)
        const reverseDir = D8_DIRS.find((x) => x.dr === -d.dr && x.dc === -d.dc);
        if (reverseDir) {
          flowDir[nIdx] = reverseDir.code;
        }
        queue.push(nIdx);
      }
    }
  }

  // Verify zero flow cycles (3-state DFS: 0=unvisited, 1=visiting, 2=done)
  const color = new Uint8Array(n);
  let flowLoopsDetected = 0;
  for (let i = 0; i < n; i++) {
    if (flowDir[i] <= 0 || color[i] !== 0) continue;
    const trail: number[] = [];
    let cur = i;
    while (cur >= 0 && cur < n && flowDir[cur] > 0) {
      if (color[cur] === 1) {
        flowLoopsDetected++;
        // Break cycle defensively
        flowDir[cur] = 0;
        break;
      }
      if (color[cur] === 2) break;
      color[cur] = 1;
      trail.push(cur);
      const off = D8_CODE_TO_OFFSET.get(flowDir[cur]);
      if (!off) break;
      const r = Math.floor(cur / width) + off.dr;
      const c = (cur % width) + off.dc;
      if (r < 0 || r >= height || c < 0 || c >= width) break;
      cur = r * width + c;
    }
    for (const visited of trail) color[visited] = 2;
  }

  return {
    flowDir,
    flatCellPct: validCount > 0 ? Number(((flatCells.length / validCount) * 100).toFixed(2)) : 0,
    boundarySinkCells: boundarySinks,
    flowLoopsDetected,
  };
}

/**
 * Computes D8 upstream flow accumulation in O(N) using Kahn's topological sort
 * (zero recursion stack overflow on large regional rasters).
 */
export function computeD8FlowAccumulation(
  flowDir: Int16Array,
  width: number,
  height: number,
  cellAreaM2: number,
): { flowAccCells: Float32Array; contributingAreaKm2: Float32Array } {
  const n = width * height;
  const inDegree = new Int32Array(n);
  const downstreamIdx = new Int32Array(n);
  downstreamIdx.fill(-1);

  for (let idx = 0; idx < n; idx++) {
    const code = flowDir[idx];
    if (code <= 0) continue;
    const off = D8_CODE_TO_OFFSET.get(code);
    if (!off) continue;
    const nr = Math.floor(idx / width) + off.dr;
    const nc = (idx % width) + off.dc;
    if (nr < 0 || nr >= height || nc < 0 || nc >= width) continue;
    const target = nr * width + nc;
    if (flowDir[target] < 0) continue;
    downstreamIdx[idx] = target;
    inDegree[target]++;
  }

  const flowAccCells = new Float32Array(n);
  const queue: number[] = [];
  for (let idx = 0; idx < n; idx++) {
    if (flowDir[idx] < 0) continue;
    flowAccCells[idx] = 1; // Self-cell included (standard catchment area convention)
    if (inDegree[idx] === 0) queue.push(idx);
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const target = downstreamIdx[idx];
    if (target >= 0) {
      flowAccCells[target] += flowAccCells[idx];
      inDegree[target]--;
      if (inDegree[target] === 0) queue.push(target);
    }
  }

  const contributingAreaKm2 = new Float32Array(n);
  const cellAreaKm2 = cellAreaM2 / 1_000_000;
  for (let idx = 0; idx < n; idx++) {
    contributingAreaKm2[idx] = flowDir[idx] >= 0 ? flowAccCells[idx] * cellAreaKm2 : 0;
  }

  return { flowAccCells, contributingAreaKm2 };
}

/**
 * Computes Multiple Flow Direction (Freeman-style exponent p=1.1) flow accumulation
 * for distributed sensitivity comparison against D8.
 */
export function computeMfdFlowAccumulation(
  elevations: Float32Array,
  width: number,
  height: number,
  cellWidthM: number,
  cellHeightM: number,
): Float32Array {
  const n = width * height;
  const order: number[] = [];
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(elevations[i])) order.push(i);
  }
  // Route strictly from highest elevation to lowest
  order.sort((a, b) => elevations[b] - elevations[a]);

  const acc = new Float32Array(n);
  for (const idx of order) acc[idx] = 1;

  const p = 1.1;
  for (const idx of order) {
    const z = elevations[idx];
    const r = Math.floor(idx / width);
    const c = idx % width;
    let weightSum = 0;
    const weights: Array<{ nIdx: number; w: number }> = [];

    for (const d of D8_DIRS) {
      const nr = r + d.dr;
      const nc = c + d.dc;
      if (nr < 0 || nr >= height || nc < 0 || nc >= width) continue;
      const nIdx = nr * width + nc;
      const nz = elevations[nIdx];
      if (!Number.isFinite(nz) || nz >= z) continue;
      const dist =
        d.dr === 0 ? cellWidthM : d.dc === 0 ? cellHeightM : Math.hypot(cellWidthM, cellHeightM);
      const slope = (z - nz) / dist;
      const w = Math.pow(slope, p);
      weights.push({ nIdx, w });
      weightSum += w;
    }

    if (weightSum > 0) {
      const selfAcc = acc[idx];
      for (const item of weights) {
        acc[item.nIdx] += (selfAcc * item.w) / weightSum;
      }
    }
  }

  return acc;
}

export function compareD8VsMfdAgreement(
  d8Acc: Float32Array,
  mfdAcc: Float32Array,
  thresholdCells: number,
): number | null {
  let unionCount = 0;
  let intersectCount = 0;
  for (let i = 0; i < d8Acc.length; i++) {
    const a = d8Acc[i] >= thresholdCells;
    const b = mfdAcc[i] >= thresholdCells;
    if (a || b) {
      unionCount++;
      if (a && b) intersectCount++;
    }
  }
  if (unionCount === 0) return null;
  return Number(((intersectCount / unionCount) * 100).toFixed(1));
}

export function runTerrainPipeline(options: {
  grid: DemGrid;
  conditioningMethod: ConditioningMethod;
  includeMfdCheck?: boolean;
  streamThresholdCellsForComparison?: number;
  aoiBbox?: [number, number, number, number];
}): TerrainProcessingOutput {
  const { grid, conditioningMethod } = options;
  const stats = computeElevationStats(grid.elevations);
  const cond = conditionDemPriorityFlood(grid, conditioningMethod);
  const slopeRes = computeSlopeAndHillshade(
    cond.conditioned,
    grid.width,
    grid.height,
    grid.cellWidthM,
    grid.cellHeightM,
  );
  const d8Res = computeD8FlowDirection(
    cond.conditioned,
    grid.width,
    grid.height,
    grid.cellWidthM,
    grid.cellHeightM,
  );
  const accRes = computeD8FlowAccumulation(
    d8Res.flowDir,
    grid.width,
    grid.height,
    grid.cellAreaM2,
  );

  let mfdAccCells: Float32Array | null = null;
  let mfdAgreementPct: number | null = null;
  if (options.includeMfdCheck) {
    mfdAccCells = computeMfdFlowAccumulation(
      cond.conditioned,
      grid.width,
      grid.height,
      grid.cellWidthM,
      grid.cellHeightM,
    );
    mfdAgreementPct = compareD8VsMfdAgreement(
      accRes.flowAccCells,
      mfdAccCells,
      options.streamThresholdCellsForComparison ?? 15,
    );
  }

  const warnings: HydrologyWarning[] = [
    {
      code: 'SURFACE_DEM_NOT_BARE_EARTH',
      severity: 'info',
      title: 'Surface DEM Representation',
      detail:
        'Global DEMs (e.g., SRTM/Copernicus DSM) measure surface height including canopy and dense buildings, not bare-earth channel beds.',
    },
    {
      code: 'NO_FIELD_VALIDATION',
      severity: 'warning',
      title: 'Not Field-Validated',
      detail:
        'Results are model-derived topographic interpretations and have not been independently calibrated against surveyed river gauges.',
    },
  ];

  // Check Bangladesh bounding envelope (approx. 88.0..92.7 E, 20.6..26.7 N) or low-relief slope
  const [minLon, minLat, maxLon, maxLat] = grid.bbox;
  const inBangladeshEnvelope = maxLon >= 88.0 && minLon <= 92.7 && maxLat >= 20.6 && minLat <= 26.7;
  const isLowRelief = slopeRes.meanSlopeDeg < 1.5 || slopeRes.lowReliefFraction > 0.65 || stats.rangeElevationM < 25;

  if (isLowRelief) {
    warnings.push({
      code: 'LOW_RELIEF',
      severity: 'warning',
      title: 'Low-Relief Terrain Detected',
      detail: `Mean slope is ${slopeRes.meanSlopeDeg}° with ${(slopeRes.lowReliefFraction * 100).toFixed(1)}% low-gradient cells (<1°). Micro-topography and anthropogenic channels dominate real flow.`,
    });
  }

  if (inBangladeshEnvelope && isLowRelief) {
    warnings.push({
      code: 'TIDAL_OR_MANAGED_WATERWAY_LIMITATION',
      severity: 'warning',
      title: 'Tidal, Embankment & Managed Waterway Limitation',
      detail:
        'Low-relief deltaic Bangladesh waterways are strongly affected by tides, embankments, polders, sluice gates, and seasonal reversals. Terrain-only routing cannot confirm actual instantaneous flow direction.',
    });
    warnings.push({
      code: 'URBAN_DRAINAGE_NOT_REPRESENTED',
      severity: 'info',
      title: 'Urban Drainage Infrastructure Excluded',
      detail:
        'Culverts, underground stormwater drains, pump stations, and narrow canals below DEM resolution are not represented in surface terrain models.',
    });
  }

  if (Math.max(grid.cellWidthM, grid.cellHeightM) >= 25) {
    warnings.push({
      code: 'DEM_RESOLUTION_LIMITATION',
      severity: 'info',
      title: 'Effective Raster Resolution Limit',
      detail: `Analysis cell size is ${grid.cellWidthM.toFixed(0)} × ${grid.cellHeightM.toFixed(0)} m. Channels narrower than one cell may be smoothed or disconnected.`,
    });
  }

  if (d8Res.flatCellPct > 25) {
    warnings.push({
      code: 'HIGH_FLAT_TERRAIN_FRACTION',
      severity: 'warning',
      title: 'Extensive Flat Terrain',
      detail: `${d8Res.flatCellPct.toFixed(1)}% of valid cells required deterministic flat-area routing. Expect increased directional uncertainty across floodplains.`,
    });
  }

  if (stats.nodataPct > 10) {
    warnings.push({
      code: 'HIGH_NODATA_FRACTION',
      severity: stats.nodataPct > 35 ? 'critical' : 'warning',
      title: 'Elevation NoData / Void Coverage',
      detail: `${stats.nodataPct.toFixed(1)}% of raster cells are NoData. Hydrological continuity may break across void zones.`,
    });
  }

  if (mfdAgreementPct !== null && mfdAgreementPct < 45) {
    warnings.push({
      code: 'ALGORITHM_DISAGREEMENT',
      severity: 'warning',
      title: 'D8 vs MFD Algorithm Disagreement',
      detail: `D8 and MFD drainage masks share only ${mfdAgreementPct}% overlap at the selected threshold, indicating diffuse overland flow across low-slope terrain.`,
    });
  }

  let edgeTouchesAoi = false;
  if (options.aoiBbox) {
    const [aMinX, aMinY, aMaxX, aMaxY] = options.aoiBbox;
    edgeTouchesAoi =
      aMinX <= minLon + 1e-4 || aMinY <= minLat + 1e-4 || aMaxX >= maxLon - 1e-4 || aMaxY >= maxLat - 1e-4;
    if (edgeTouchesAoi) {
      warnings.push({
        code: 'DEM_EDGE_CONTAMINATION',
        severity: 'warning',
        title: 'Insufficient Upstream Buffer Around AOI',
        detail:
          'DEM acquisition extent touches the requested AOI boundary without full buffering. Upstream catchments may truncate artificially.',
      });
    }
  }

  let overallRating: ModelConfidenceCategory = 'HIGH_MODEL_SUPPORT';
  if (stats.validCellCount < 64 || stats.nodataPct > 45) {
    overallRating = 'INSUFFICIENT_DATA';
  } else if (isLowRelief || d8Res.flatCellPct > 30 || stats.nodataPct > 15 || edgeTouchesAoi) {
    overallRating = 'LOW_MODEL_SUPPORT';
  } else if (d8Res.flatCellPct > 10 || stats.nodataPct > 5 || (mfdAgreementPct !== null && mfdAgreementPct < 60)) {
    overallRating = 'MODERATE_MODEL_SUPPORT';
  }

  return {
    rawGrid: grid,
    conditionedElevations: cond.conditioned,
    slopeDeg: slopeRes.slopeDeg,
    hillshade: slopeRes.hillshade,
    flowDir: d8Res.flowDir,
    flowAccCells: accRes.flowAccCells,
    contributingAreaKm2: accRes.contributingAreaKm2,
    mfdAccCells,
    mfdAgreementPct,
    stats,
    qualityReport: {
      overallRating,
      nodataPct: stats.nodataPct,
      flatCellPct: d8Res.flatCellPct,
      lowReliefFraction: slopeRes.lowReliefFraction,
      meanSlopeDeg: slopeRes.meanSlopeDeg,
      maxSlopeDeg: slopeRes.maxSlopeDeg,
      sinksDetectedBefore: cond.sinksDetectedBefore,
      sinksFilledCount: cond.sinksFilledCount,
      maxFillDepthM: cond.maxFillDepthM,
      meanFillDepthM: cond.meanFillDepthM,
      unresolvedSinksAfter: cond.unresolvedSinksAfter,
      flowLoopsDetected: d8Res.flowLoopsDetected,
      boundarySinkCells: d8Res.boundarySinkCells,
      edgeTouchesAoi,
      crossCheckSummary: null,
      warnings,
    },
  };
}

/* ==========================================================================
   Hydrological Raster Renderers (PNG & Float32 GeoTIFF)
   ========================================================================== */

function lerpColor(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number,
): [number, number, number] {
  const ct = Math.max(0, Math.min(1, t));
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * ct),
    Math.round(c1[1] + (c2[1] - c1[1]) * ct),
    Math.round(c1[2] + (c2[2] - c1[2]) * ct),
  ];
}

export function renderElevationPng(elevations: Float32Array, width: number, height: number, minM: number, maxM: number): Buffer {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const span = Math.max(1, maxM - minM);
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [44, 107, 94]],   // Lowland teal-green
    [0.25, [111, 168, 104]], // Valley green
    [0.5, [217, 209, 143]],  // Mid-slope ochre
    [0.75, [186, 130, 88]],  // Ridge sienna
    [1.0, [242, 240, 236]],  // Peak pale stone
  ];

  for (let i = 0; i < width * height; i++) {
    const z = elevations[i];
    if (!Number.isFinite(z)) continue;
    const t = Math.max(0, Math.min(1, (z - minM) / span));
    let rgb = stops[stops.length - 1][1];
    for (let s = 0; s < stops.length - 1; s++) {
      if (t >= stops[s][0] && t <= stops[s + 1][0]) {
        const localT = (t - stops[s][0]) / (stops[s + 1][0] - stops[s][0]);
        rgb = lerpColor(stops[s][1], stops[s + 1][1], localT);
        break;
      }
    }
    rgba[i * 4] = rgb[0];
    rgba[i * 4 + 1] = rgb[1];
    rgba[i * 4 + 2] = rgb[2];
    rgba[i * 4 + 3] = 215;
  }
  return encodeRgbaToPng(width, height, rgba);
}

export function renderHillshadePng(hillshade: Uint8Array, elevations: Float32Array, width: number, height: number): Buffer {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (!Number.isFinite(elevations[i])) continue;
    const v = hillshade[i];
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = Math.min(255, Math.round(v * 0.98 + 4));
    rgba[i * 4 + 3] = 195;
  }
  return encodeRgbaToPng(width, height, rgba);
}

export function renderSlopePng(slopeDeg: Float32Array, width: number, height: number): Buffer {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = slopeDeg[i];
    if (!Number.isFinite(s)) continue;
    const t = Math.max(0, Math.min(1, s / 35));
    const rgb =
      t < 0.33
        ? lerpColor([232, 241, 234], [141, 191, 128], t / 0.33)
        : t < 0.66
          ? lerpColor([141, 191, 128], [217, 152, 62], (t - 0.33) / 0.33)
          : lerpColor([217, 152, 62], [163, 47, 47], (t - 0.66) / 0.34);
    rgba[i * 4] = rgb[0];
    rgba[i * 4 + 1] = rgb[1];
    rgba[i * 4 + 2] = rgb[2];
    rgba[i * 4 + 3] = 205;
  }
  return encodeRgbaToPng(width, height, rgba);
}

export function renderFlowAccPng(flowAccCells: Float32Array, width: number, height: number): Buffer {
  const rgba = new Uint8ClampedArray(width * height * 4);
  let maxLog = 1;
  for (let i = 0; i < flowAccCells.length; i++) {
    const v = flowAccCells[i];
    if (v > 1) {
      const lv = Math.log10(v);
      if (lv > maxLog) maxLog = lv;
    }
  }
  for (let i = 0; i < width * height; i++) {
    const v = flowAccCells[i];
    if (v <= 0) continue;
    const t = Math.max(0, Math.min(1, Math.log10(Math.max(1, v)) / maxLog));
    if (t < 0.12) continue;
    const rgb = lerpColor([180, 222, 235], [14, 78, 128], t);
    rgba[i * 4] = rgb[0];
    rgba[i * 4 + 1] = rgb[1];
    rgba[i * 4 + 2] = rgb[2];
    rgba[i * 4 + 3] = Math.round(90 + t * 155);
  }
  return encodeRgbaToPng(width, height, rgba);
}

export function renderWatershedMaskPng(
  mask: Uint8Array,
  streamMask: Uint8Array | null,
  width: number,
  height: number,
): Buffer {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const idx = r * width + c;
      if (mask[idx]) {
        const isBorder =
          r === 0 ||
          r === height - 1 ||
          c === 0 ||
          c === width - 1 ||
          !mask[idx - 1] ||
          !mask[idx + 1] ||
          !mask[idx - width] ||
          !mask[idx + width];
        if (isBorder) {
          rgba[idx * 4] = 20;
          rgba[idx * 4 + 1] = 107;
          rgba[idx * 4 + 2] = 89;
          rgba[idx * 4 + 3] = 240;
        } else if (streamMask && streamMask[idx]) {
          rgba[idx * 4] = 14;
          rgba[idx * 4 + 1] = 116;
          rgba[idx * 4 + 2] = 180;
          rgba[idx * 4 + 3] = 225;
        } else {
          rgba[idx * 4] = 45;
          rgba[idx * 4 + 1] = 138;
          rgba[idx * 4 + 2] = 112;
          rgba[idx * 4 + 3] = 95;
        }
      }
    }
  }
  return encodeRgbaToPng(width, height, rgba);
}

export function exportSingleBandGeoTiff(
  band: Float32Array | Int16Array | Uint8Array,
  width: number,
  height: number,
  bbox: [number, number, number, number],
  noDataVal = -9999,
): Buffer {
  const f32 = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const v = Number(band[i]);
    f32[i] = Number.isFinite(v) ? v : noDataVal;
  }
  return encodeFloat32GeoTiff({ width, height, bands: [f32], bbox });
}
