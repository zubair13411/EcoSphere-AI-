import crypto from 'node:crypto';
import * as turf from '@turf/turf';
import {
  D8_CODE_TO_OFFSET,
  D8_DIRS,
  type DemGrid,
  type TerrainProcessingOutput,
} from './terrainEngine';
import {
  HYDROLOGY_SCIENTIFIC_DISCLAIMER,
  type ConfidenceAssessment,
  type ConfidenceFactorItem,
  type ConnectivityAnalysisResult,
  type ConnectivityStatus,
  type DemDatasetMetadata,
  type HydrologyPoint,
  type HydrologyWarning,
  type ModelConfidenceCategory,
  type MultiSourceConnectivityResult,
  type SnappedOutletResult,
  type StreamNetworkSummary,
  type StreamSegmentProperties,
  type WatershedComparisonResult,
  type WatershedDelineationResult,
} from './hydrologyTypes';

/* ==========================================================================
   Coordinate <-> Raster Grid Conversions
   ========================================================================== */

export function cellToLonLat(
  col: number,
  row: number,
  bbox: [number, number, number, number],
  width: number,
  height: number,
): [number, number] {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const lon = minLon + ((col + 0.5) / width) * (maxLon - minLon);
  const lat = maxLat - ((row + 0.5) / height) * (maxLat - minLat);
  return [Number(lon.toFixed(6)), Number(lat.toFixed(6))];
}

export function lonLatToCell(
  lon: number,
  lat: number,
  bbox: [number, number, number, number],
  width: number,
  height: number,
): { col: number; row: number; inBounds: boolean } {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) {
    return { col: -1, row: -1, inBounds: false };
  }
  const col = Math.min(width - 1, Math.max(0, Math.floor(((lon - minLon) / (maxLon - minLon)) * width)));
  const row = Math.min(height - 1, Math.max(0, Math.floor(((maxLat - lat) / (maxLat - minLat)) * height)));
  return { col, row, inBounds: true };
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getDownstreamCellIndex(
  idx: number,
  flowDir: Int16Array,
  width: number,
  height: number,
): number {
  const code = flowDir[idx];
  if (code <= 0) return -1;
  const off = D8_CODE_TO_OFFSET.get(code);
  if (!off) return -1;
  const nr = Math.floor(idx / width) + off.dr;
  const nc = (idx % width) + off.dc;
  if (nr < 0 || nr >= height || nc < 0 || nc >= width) return -1;
  const nIdx = nr * width + nc;
  return flowDir[nIdx] >= 0 ? nIdx : -1;
}

/* ==========================================================================
   Reverse-Flow Adjacency Helper
   ========================================================================== */

export function buildUpstreamAdjacency(
  flowDir: Int16Array,
  width: number,
  height: number,
): { head: Int32Array; next: Int32Array; from: Int32Array } {
  const n = width * height;
  const head = new Int32Array(n);
  head.fill(-1);
  const from = new Int32Array(n);
  const next = new Int32Array(n);
  let edgeCount = 0;

  for (let idx = 0; idx < n; idx++) {
    const ds = getDownstreamCellIndex(idx, flowDir, width, height);
    if (ds >= 0) {
      from[edgeCount] = idx;
      next[edgeCount] = head[ds];
      head[ds] = edgeCount;
      edgeCount++;
    }
  }
  return { head, next, from };
}

/* ==========================================================================
   Stream Network Extraction & Strahler Stream Ordering
   ========================================================================== */

export interface ExtractedStreamData {
  summary: StreamNetworkSummary;
  streamMask: Uint8Array;
  cellToReachId: Map<number, string>;
  cellStrahler: Uint16Array;
  reachMap: Map<string, { startIdx: number; endIdx: number; cells: number[]; props: StreamSegmentProperties }>;
}

export function extractStreamNetwork(options: {
  terrain: TerrainProcessingOutput;
  thresholdKm2: number;
  aoiAreaKm2?: number;
}): ExtractedStreamData {
  const { terrain, thresholdKm2 } = options;
  const { rawGrid, flowDir, flowAccCells, contributingAreaKm2, conditionedElevations } = terrain;
  const { width, height, bbox, cellAreaM2 } = rawGrid;
  const n = width * height;

  const safeThresholdKm2 = Math.max(cellAreaM2 / 1_000_000, Number(thresholdKm2) || 1.0);
  const thresholdCells = Math.max(2, Math.round((safeThresholdKm2 * 1_000_000) / Math.max(1, cellAreaM2)));

  const streamMask = new Uint8Array(n);
  const streamInDegree = new Int32Array(n);
  const downstreamIdx = new Int32Array(n);
  downstreamIdx.fill(-1);

  for (let i = 0; i < n; i++) {
    if (flowDir[i] >= 0 && flowAccCells[i] >= thresholdCells) {
      streamMask[i] = 1;
    }
  }

  for (let i = 0; i < n; i++) {
    if (!streamMask[i]) continue;
    const ds = getDownstreamCellIndex(i, flowDir, width, height);
    if (ds >= 0 && streamMask[ds]) {
      downstreamIdx[i] = ds;
      streamInDegree[ds]++;
    }
  }

  // Compute Strahler stream order per cell via topological sort
  const cellStrahler = new Uint16Array(n);
  const maxUpstreamOrder = new Uint16Array(n);
  const maxUpstreamCount = new Uint8Array(n);
  const remInDeg = new Int32Array(streamInDegree);
  const topoQueue: number[] = [];

  for (let i = 0; i < n; i++) {
    if (streamMask[i] && remInDeg[i] === 0) {
      cellStrahler[i] = 1;
      topoQueue.push(i);
    }
  }

  let qHead = 0;
  while (qHead < topoQueue.length) {
    const idx = topoQueue[qHead++];
    const order = cellStrahler[idx] || 1;
    const ds = downstreamIdx[idx];
    if (ds >= 0) {
      if (order > maxUpstreamOrder[ds]) {
        maxUpstreamOrder[ds] = order;
        maxUpstreamCount[ds] = 1;
      } else if (order === maxUpstreamOrder[ds]) {
        maxUpstreamCount[ds]++;
      }
      remInDeg[ds]--;
      if (remInDeg[ds] === 0) {
        cellStrahler[ds] = maxUpstreamCount[ds] >= 2 ? maxUpstreamOrder[ds] + 1 : maxUpstreamOrder[ds];
        topoQueue.push(ds);
      }
    }
  }

  // Identify reach start nodes: headwaters (inDeg=0) and cells immediately below confluences (inDeg>=2)
  const reachFeatures: Array<GeoJSON.Feature<GeoJSON.LineString, StreamSegmentProperties>> = [];
  const reachMap = new Map<string, { startIdx: number; endIdx: number; cells: number[]; props: StreamSegmentProperties }>();
  const cellToReachId = new Map<number, string>();
  const confluenceFeatures: Array<
    GeoJSON.Feature<GeoJSON.Point, { nodeId: string; upstreamReaches: number; strahlerOrder: number; elevationM: number | null }>
  > = [];

  const nodeIdFor = (idx: number) => `node_${Math.floor(idx / width)}_${idx % width}`;
  const isNodeJunction = (idx: number) => streamInDegree[idx] >= 2;
  const startCellToReachId = new Map<number, string>();

  let reachSeq = 1;
  let headwaterCount = 0;
  let outletCount = 0;
  let confluenceCount = 0;
  let maxStrahlerOrder = 0;
  let totalLengthM = 0;
  const orderCounts: Record<number, number> = {};
  const seenReachKeys = new Set<string>();
  let duplicateReachesRemoved = 0;

  for (let i = 0; i < n; i++) {
    if (!streamMask[i]) continue;
    if (isNodeJunction(i)) {
      confluenceCount++;
      const [lon, lat] = cellToLonLat(i % width, Math.floor(i / width), bbox, width, height);
      confluenceFeatures.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: {
          nodeId: nodeIdFor(i),
          upstreamReaches: streamInDegree[i],
          strahlerOrder: cellStrahler[i] || 1,
          elevationM: Number.isFinite(conditionedElevations[i])
            ? Number(conditionedElevations[i].toFixed(2))
            : null,
        },
      });
    }
  }

  for (let i = 0; i < n; i++) {
    if (!streamMask[i]) continue;
    const isStart = streamInDegree[i] === 0 || isNodeJunction(i);
    if (!isStart) continue;
    if (streamInDegree[i] === 0) headwaterCount++;

    const cells: number[] = [i];
    let cur = i;
    const guard = new Set<number>([i]);
    while (true) {
      const ds = downstreamIdx[cur];
      if (ds < 0 || guard.has(ds)) break;
      cells.push(ds);
      guard.add(ds);
      cur = ds;
      if (isNodeJunction(cur)) break;
    }

    const endIdx = cells[cells.length - 1];
    const key = `${i}->${endIdx}`;
    if (seenReachKeys.has(key)) {
      duplicateReachesRemoved++;
      continue;
    }
    seenReachKeys.add(key);

    const reachId = `R${String(reachSeq++).padStart(4, '0')}`;
    startCellToReachId.set(i, reachId);

    const coords: [number, number][] = cells.map((cIdx) =>
      cellToLonLat(cIdx % width, Math.floor(cIdx / width), bbox, width, height),
    );
    // Guarantee valid LineString with at least 2 points
    if (coords.length === 1) {
      const off = D8_CODE_TO_OFFSET.get(flowDir[i]) ?? { dr: 0, dc: 1 };
      const p2 = cellToLonLat(
        Math.max(0, Math.min(width - 1, (i % width) + off.dc)),
        Math.max(0, Math.min(height - 1, Math.floor(i / width) + off.dr)),
        bbox,
        width,
        height,
      );
      if (p2[0] !== coords[0][0] || p2[1] !== coords[0][1]) {
        coords.push(p2);
      } else {
        coords.push([coords[0][0] + 1e-5, coords[0][1]]);
      }
    }

    let lengthM = 0;
    for (let k = 1; k < coords.length; k++) {
      lengthM += haversineMeters(coords[k - 1][1], coords[k - 1][0], coords[k][1], coords[k][0]);
    }

    const strahlerOrder = cellStrahler[i] || 1;
    if (strahlerOrder > maxStrahlerOrder) maxStrahlerOrder = strahlerOrder;
    orderCounts[strahlerOrder] = (orderCounts[strahlerOrder] ?? 0) + 1;
    totalLengthM += lengthM;

    const startElev = Number.isFinite(conditionedElevations[i]) ? conditionedElevations[i] : null;
    const endElev = Number.isFinite(conditionedElevations[endIdx]) ? conditionedElevations[endIdx] : null;
    const dropM = startElev !== null && endElev !== null ? Math.max(0, startElev - endElev) : null;
    const meanSlopePct = dropM !== null && lengthM > 1 ? (dropM / lengthM) * 100 : null;
    const isOutlet = downstreamIdx[endIdx] < 0;
    if (isOutlet) outletCount++;

    for (const cIdx of cells) {
      if (!cellToReachId.has(cIdx) || cIdx === i) {
        cellToReachId.set(cIdx, reachId);
      }
    }

    const props: StreamSegmentProperties = {
      reachId,
      origin: 'DEM_DERIVED_DRAINAGE',
      strahlerOrder,
      lengthM: Number(lengthM.toFixed(1)),
      lengthKm: Number((lengthM / 1000).toFixed(4)),
      upstreamAreaKm2: Number(contributingAreaKm2[endIdx].toFixed(4)),
      upstreamCellCount: Math.round(flowAccCells[endIdx]),
      startNodeId: nodeIdFor(i),
      endNodeId: nodeIdFor(endIdx),
      startElevationM: startElev !== null ? Number(startElev.toFixed(2)) : null,
      endElevationM: endElev !== null ? Number(endElev.toFixed(2)) : null,
      elevationDropM: dropM !== null ? Number(dropM.toFixed(2)) : null,
      meanSlopePct: meanSlopePct !== null ? Number(meanSlopePct.toFixed(3)) : null,
      downstreamReachId: null,
      isHeadwater: streamInDegree[i] === 0,
      isOutlet,
    };

    reachMap.set(reachId, { startIdx: i, endIdx, cells, props });
    reachFeatures.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: props,
    });
  }

  // Link downstreamReachId pointers
  for (const rObj of reachMap.values()) {
    const nextReach = startCellToReachId.get(rObj.endIdx);
    if (nextReach && nextReach !== rObj.props.reachId) {
      rObj.props.downstreamReachId = nextReach;
    }
  }

  // Count weakly connected components
  const visited = new Uint8Array(n);
  let disconnectedComponents = 0;
  for (let i = 0; i < n; i++) {
    if (!streamMask[i] || visited[i]) continue;
    disconnectedComponents++;
    const stack = [i];
    visited[i] = 1;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const r = Math.floor(cur / width);
      const c = cur % width;
      for (const d of D8_DIRS) {
        const nr = r + d.dr;
        const nc = c + d.dc;
        if (nr < 0 || nr >= height || nc < 0 || nc >= width) continue;
        const nIdx = nr * width + nc;
        if (streamMask[nIdx] && !visited[nIdx]) {
          visited[nIdx] = 1;
          stack.push(nIdx);
        }
      }
    }
  }

  const totalLengthKm = totalLengthM / 1000;
  const basinAreaKm2 =
    options.aoiAreaKm2 && options.aoiAreaKm2 > 0
      ? options.aoiAreaKm2
      : (terrain.stats.validCellCount * cellAreaM2) / 1_000_000;

  return {
    summary: {
      networkId: `net-${crypto.randomUUID().slice(0, 10)}`,
      origin: 'DEM_DERIVED_DRAINAGE',
      thresholdKm2: Number(safeThresholdKm2.toFixed(4)),
      thresholdCells,
      reachCount: reachFeatures.length,
      confluenceCount,
      headwaterCount,
      outletCount,
      maxStrahlerOrder,
      totalLengthKm: Number(totalLengthKm.toFixed(3)),
      drainageDensityKmPerKm2:
        basinAreaKm2 > 0 ? Number((totalLengthKm / basinAreaKm2).toFixed(4)) : null,
      duplicateReachesRemoved,
      disconnectedComponents,
      topologyValid: duplicateReachesRemoved === 0 && terrain.qualityReport.flowLoopsDetected === 0,
      orderCounts,
      geojson: { type: 'FeatureCollection', features: reachFeatures },
      confluencesGeoJson: { type: 'FeatureCollection', features: confluenceFeatures },
    },
    streamMask,
    cellToReachId,
    cellStrahler,
    reachMap,
  };
}

/* ==========================================================================
   Pour-Point Outlet Snapping (strict maxSnapDistanceM enforcement)
   ========================================================================== */

export function snapPointToDrainage(options: {
  point: HydrologyPoint;
  terrain: TerrainProcessingOutput;
  streamData: ExtractedStreamData;
  maxSnapDistanceM: number;
  requireStreamCell?: boolean;
}): SnappedOutletResult | null {
  const { point, terrain, streamData, maxSnapDistanceM } = options;
  const { width, height, bbox, cellWidthM, cellHeightM } = terrain.rawGrid;
  const loc = lonLatToCell(point.lng, point.lat, bbox, width, height);
  if (!loc.inBounds) return null;

  const avgCellM = Math.max(1, (cellWidthM + cellHeightM) / 2);
  const searchRadiusCells = Math.max(1, Math.min(80, Math.ceil(maxSnapDistanceM / avgCellM) + 1));

  let bestStreamIdx = -1;
  let bestStreamDist = Infinity;
  let bestAccIdx = -1;
  let bestAccDist = Infinity;
  let bestAccVal = -1;

  for (let dr = -searchRadiusCells; dr <= searchRadiusCells; dr++) {
    const r = loc.row + dr;
    if (r < 0 || r >= height) continue;
    for (let dc = -searchRadiusCells; dc <= searchRadiusCells; dc++) {
      const c = loc.col + dc;
      if (c < 0 || c >= width) continue;
      const idx = r * width + c;
      if (terrain.flowDir[idx] < 0) continue;
      const [lon, lat] = cellToLonLat(c, r, bbox, width, height);
      const distM = haversineMeters(point.lat, point.lng, lat, lon);
      if (distM > maxSnapDistanceM) continue;

      if (streamData.streamMask[idx]) {
        if (
          distM < bestStreamDist - avgCellM * 0.25 ||
          (Math.abs(distM - bestStreamDist) <= avgCellM * 0.25 &&
            terrain.flowAccCells[idx] > (bestStreamIdx >= 0 ? terrain.flowAccCells[bestStreamIdx] : 0))
        ) {
          bestStreamDist = distM;
          bestStreamIdx = idx;
        }
      }
      if (terrain.flowAccCells[idx] > bestAccVal) {
        bestAccVal = terrain.flowAccCells[idx];
        bestAccDist = distM;
        bestAccIdx = idx;
      }
    }
  }

  let chosenIdx = bestStreamIdx;
  let snappedToStream = true;
  let snapDistM = bestStreamDist;

  if (chosenIdx < 0) {
    if (options.requireStreamCell) return null;
    if (bestAccIdx < 0) return null;
    chosenIdx = bestAccIdx;
    snappedToStream = false;
    snapDistM = bestAccDist;
  }

  const sRow = Math.floor(chosenIdx / width);
  const sCol = chosenIdx % width;
  const [sLon, sLat] = cellToLonLat(sCol, sRow, bbox, width, height);
  const elev = terrain.conditionedElevations[chosenIdx];
  const reachId = streamData.cellToReachId.get(chosenIdx) ?? null;

  return {
    originalPoint: point,
    snappedPoint: {
      lat: sLat,
      lng: sLon,
      label: point.label || (snappedToStream ? 'Snapped Drainage Cell' : 'Highest Accumulation Cell'),
      sourceType: point.sourceType ?? 'MANUAL_TEST_POINT',
      sourceRefId: point.sourceRefId,
    },
    snapDistanceM: Number(snapDistM.toFixed(1)),
    maxSnapDistanceM,
    snappedToStream,
    cellCol: sCol,
    cellRow: sRow,
    accumulatedCells: Math.round(terrain.flowAccCells[chosenIdx]),
    contributingAreaKm2: Number(terrain.contributingAreaKm2[chosenIdx].toFixed(4)),
    elevationM: Number.isFinite(elev) ? Number(elev.toFixed(2)) : null,
    associatedReachId: reachId,
    strahlerOrder: streamData.cellStrahler[chosenIdx] || null,
  };
}

/* ==========================================================================
   Watershed Mask -> Clean Boundary Polygon Vectorization
   ========================================================================== */

export function vectorizeMaskToPolygon(
  mask: Uint8Array,
  grid: DemGrid,
  properties: Record<string, unknown>,
): { feature: GeoJSON.Feature<GeoJSON.Polygon, Record<string, unknown>>; valid: boolean } {
  const { width, height, bbox } = grid;
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const dx = (maxLon - minLon) / width;
  const dy = (maxLat - minLat) / height;

  // Build directed outer boundary segments around every masked cell corner
  const edgeMap = new Map<string, Array<{ x1: number; y1: number; x2: number; y2: number }>>();
  const keyOf = (x: number, y: number) => `${x},${y}`;
  const pushEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const k = keyOf(x1, y1);
    const list = edgeMap.get(k);
    if (list) list.push({ x1, y1, x2, y2 });
    else edgeMap.set(k, [{ x1, y1, x2, y2 }]);
  };

  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      if (!mask[r * width + c]) continue;
      // Top edge
      if (r === 0 || !mask[(r - 1) * width + c]) pushEdge(c, r, c + 1, r);
      // Right edge
      if (c === width - 1 || !mask[r * width + c + 1]) pushEdge(c + 1, r, c + 1, r + 1);
      // Bottom edge
      if (r === height - 1 || !mask[(r + 1) * width + c]) pushEdge(c + 1, r + 1, c, r + 1);
      // Left edge
      if (c === 0 || !mask[r * width + c - 1]) pushEdge(c, r + 1, c, r);
    }
  }

  // Extract largest closed boundary loop
  let bestLoop: Array<[number, number]> = [];
  const usedEdgeKeys = new Set<string>();

  for (const [startKey, list] of edgeMap.entries()) {
    for (const firstEdge of list) {
      const eKey = `${firstEdge.x1},${firstEdge.y1}->${firstEdge.x2},${firstEdge.y2}`;
      if (usedEdgeKeys.has(eKey)) continue;
      const loop: Array<[number, number]> = [[firstEdge.x1, firstEdge.y1]];
      let curEdge = firstEdge;
      let steps = 0;
      const maxSteps = width * height * 4 + 16;

      while (steps++ < maxSteps) {
        usedEdgeKeys.add(`${curEdge.x1},${curEdge.y1}->${curEdge.x2},${curEdge.y2}`);
        loop.push([curEdge.x2, curEdge.y2]);
        const nextKey = keyOf(curEdge.x2, curEdge.y2);
        if (nextKey === startKey) break;
        const candidates = edgeMap.get(nextKey) ?? [];
        const nxt = candidates.find(
          (cand) => !usedEdgeKeys.has(`${cand.x1},${cand.y1}->${cand.x2},${cand.y2}`),
        );
        if (!nxt) break;
        curEdge = nxt;
      }

      if (loop.length >= 4 && loop.length > bestLoop.length) {
        bestLoop = loop;
      }
    }
  }

  if (bestLoop.length >= 4) {
    // Collapse collinear consecutive points to keep polygon compact and exact
    const simplifiedGridPts: Array<[number, number]> = [bestLoop[0]];
    for (let i = 1; i < bestLoop.length - 1; i++) {
      const prev = simplifiedGridPts[simplifiedGridPts.length - 1];
      const cur = bestLoop[i];
      const next = bestLoop[i + 1];
      const cross = (cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]);
      if (cross !== 0) simplifiedGridPts.push(cur);
    }
    simplifiedGridPts.push(bestLoop[0]);

    const ring: [number, number][] = simplifiedGridPts.map(([x, y]) => [
      Number((minLon + x * dx).toFixed(6)),
      Number((maxLat - y * dy).toFixed(6)),
    ]);

    if (ring.length >= 4) {
      let poly = turf.polygon([ring], properties);
      const hasKinks = turf.kinks(poly).features.length > 0;
      if (hasKinks) {
        // Fallback to convex hull of boundary points if pinch vertex produced self-touching ring
        const pts = turf.featureCollection(ring.map((coord) => turf.point(coord)));
        const hull = turf.convex(pts);
        if (hull) {
          poly = turf.polygon(hull.geometry.coordinates, properties);
        }
      }
      const finalValid = turf.kinks(poly).features.length === 0 && turf.area(poly) > 0;
      return {
        feature: poly as GeoJSON.Feature<GeoJSON.Polygon, Record<string, unknown>>,
        valid: finalValid,
      };
    }
  }

  // Fallback for single-cell or degenerate mask: bounding box of masked cells
  let rMin = height;
  let rMax = -1;
  let cMin = width;
  let cMax = -1;
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      if (mask[r * width + c]) {
        if (r < rMin) rMin = r;
        if (r > rMax) rMax = r;
        if (c < cMin) cMin = c;
        if (c > cMax) cMax = c;
      }
    }
  }
  const pMinLon = minLon + cMin * dx;
  const pMaxLon = minLon + (cMax + 1) * dx;
  const pMaxLat = maxLat - rMin * dy;
  const pMinLat = maxLat - (rMax + 1) * dy;
  const fallbackPoly = turf.polygon(
    [
      [
        [pMinLon, pMinLat],
        [pMaxLon, pMinLat],
        [pMaxLon, pMaxLat],
        [pMinLon, pMaxLat],
        [pMinLon, pMinLat],
      ],
    ],
    properties,
  );
  return {
    feature: fallbackPoly as GeoJSON.Feature<GeoJSON.Polygon, Record<string, unknown>>,
    valid: turf.area(fallbackPoly) > 0,
  };
}

/* ==========================================================================
   Watershed Delineation (Reverse-Flow BFS from Snapped Outlet)
   ========================================================================== */

export interface DelineatedWatershedBundle {
  result: WatershedDelineationResult;
  mask: Uint8Array;
}

export function delineateWatershed(options: {
  outlet: HydrologyPoint;
  label?: string;
  terrain: TerrainProcessingOutput;
  streamData: ExtractedStreamData;
  maxSnapDistanceM: number;
  crsEpsg: number;
  requireStreamCell?: boolean;
}): DelineatedWatershedBundle {
  const { terrain, streamData, maxSnapDistanceM, crsEpsg } = options;
  const { width, height, bbox, cellAreaM2 } = terrain.rawGrid;

  const snapped = snapPointToDrainage({
    point: options.outlet,
    terrain,
    streamData,
    maxSnapDistanceM,
    requireStreamCell: options.requireStreamCell ?? false,
  });

  if (!snapped) {
    throw new Error(
      `Selected outlet is outside DEM bounds or no valid drainage cell exists within ${maxSnapDistanceM} m.`,
    );
  }

  const outletIdx = snapped.cellRow * width + snapped.cellCol;
  const adj = buildUpstreamAdjacency(terrain.flowDir, width, height);
  const mask = new Uint8Array(width * height);
  const queue: number[] = [outletIdx];
  mask[outletIdx] = 1;

  let qHead = 0;
  let cellCount = 0;
  let edgeCellCount = 0;
  let elevMin = Infinity;
  let elevMax = -Infinity;
  let elevSum = 0;
  let slopeSum = 0;
  let slopeMax = 0;
  let slopeCnt = 0;
  let streamCellsInside = 0;
  let maxStrahlerInside = 0;
  let farthestSourceIdx = outletIdx;
  let maxDistSteps = 0;
  const distFromOutlet = new Int32Array(width * height);
  distFromOutlet.fill(-1);
  distFromOutlet[outletIdx] = 0;

  while (qHead < queue.length) {
    const idx = queue[qHead++];
    cellCount++;
    const r = Math.floor(idx / width);
    const c = idx % width;
    if (r === 0 || r === height - 1 || c === 0 || c === width - 1) edgeCellCount++;

    const z = terrain.conditionedElevations[idx];
    if (Number.isFinite(z)) {
      if (z < elevMin) elevMin = z;
      if (z > elevMax) elevMax = z;
      elevSum += z;
    }

    const s = terrain.slopeDeg[idx];
    if (Number.isFinite(s)) {
      slopeSum += s;
      slopeCnt++;
      if (s > slopeMax) slopeMax = s;
    }

    if (streamData.streamMask[idx]) {
      streamCellsInside++;
      if (streamData.cellStrahler[idx] > maxStrahlerInside) {
        maxStrahlerInside = streamData.cellStrahler[idx];
      }
    }

    if (distFromOutlet[idx] > maxDistSteps) {
      maxDistSteps = distFromOutlet[idx];
      farthestSourceIdx = idx;
    }

    for (let e = adj.head[idx]; e !== -1; e = adj.next[e]) {
      const upIdx = adj.from[e];
      if (!mask[upIdx]) {
        mask[upIdx] = 1;
        distFromOutlet[upIdx] = distFromOutlet[idx] + 1;
        queue.push(upIdx);
      }
    }
  }

  const areaM2 = cellCount * cellAreaM2;
  const areaKm2 = areaM2 / 1_000_000;
  const areaHa = areaM2 / 10_000;

  const watershedId = `ws-${crypto.randomUUID().slice(0, 10)}`;
  const wsLabel = options.label?.trim() || options.outlet.label || `Watershed (${snapped.snappedPoint.lat.toFixed(4)}, ${snapped.snappedPoint.lng.toFixed(4)})`;

  const polyRes = vectorizeMaskToPolygon(mask, terrain.rawGrid, {
    watershedId,
    label: wsLabel,
    areaKm2: Number(areaKm2.toFixed(4)),
    crsEpsg,
    origin: 'DEM_DERIVED_WATERSHED',
  });

  const polygonAreaKm2 = turf.area(polyRes.feature) / 1_000_000;
  const perimeterKm = turf.length(turf.polygonToLine(polyRes.feature), { units: 'kilometers' });
  const rasterToPolygonDiffPct =
    areaKm2 > 0 ? Number((Math.abs(polygonAreaKm2 - areaKm2) / areaKm2 * 100).toFixed(2)) : 0;

  // Trace main drainage path from farthest upstream headwater down to outlet
  let mainDrainagePathGeoJson: GeoJSON.Feature<GeoJSON.LineString, Record<string, unknown>> | null = null;
  if (farthestSourceIdx !== outletIdx) {
    const pathCoords: [number, number][] = [];
    let cur = farthestSourceIdx;
    const guard = new Set<number>();
    while (cur >= 0 && !guard.has(cur)) {
      guard.add(cur);
      pathCoords.push(cellToLonLat(cur % width, Math.floor(cur / width), bbox, width, height));
      if (cur === outletIdx) break;
      cur = getDownstreamCellIndex(cur, terrain.flowDir, width, height);
    }
    if (pathCoords.length >= 2) {
      mainDrainagePathGeoJson = {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: pathCoords },
        properties: { watershedId, role: 'MAIN_DRAINAGE_PATH', origin: 'DEM_DERIVED_DRAINAGE' },
      };
    }
  }

  // Approximate stream length inside catchment using average cell step
  const avgCellKm = (terrain.rawGrid.cellWidthM + terrain.rawGrid.cellHeightM) / 2000;
  const streamLengthKm = streamCellsInside > 0 ? Number((streamCellsInside * avgCellKm).toFixed(3)) : null;
  const touchesDemEdge = edgeCellCount > 0;

  const warnings: HydrologyWarning[] = [...terrain.qualityReport.warnings];
  if (touchesDemEdge) {
    warnings.push({
      code: 'DEM_EDGE_CONTAMINATION',
      severity: 'warning',
      title: 'Watershed Touches DEM Edge',
      detail: `${edgeCellCount} upstream cell(s) touch the boundary of the acquired DEM extent. Increase acquisition buffer to confirm full headwater capture.`,
    });
  }
  if (snapped.snapDistanceM > Math.max(150, terrain.rawGrid.cellWidthM * 3)) {
    warnings.push({
      code: 'LARGE_SNAP_DISTANCE',
      severity: 'warning',
      title: 'Outlet Snap Offset',
      detail: `Selected outlet snapped ${snapped.snapDistanceM.toFixed(0)} m to the nearest valid drainage cell. Verify the snapped point lies on your target channel.`,
    });
  }

  return {
    mask,
    result: {
      watershedId,
      label: wsLabel,
      outlet: snapped,
      cellCount,
      areaM2: Number(areaM2.toFixed(1)),
      areaHa: Number(areaHa.toFixed(3)),
      areaKm2: Number(areaKm2.toFixed(4)),
      polygonAreaKm2: Number(polygonAreaKm2.toFixed(4)),
      rasterToPolygonDiffPct,
      perimeterKm: Number(perimeterKm.toFixed(3)),
      elevationMinM: Number.isFinite(elevMin) ? Number(elevMin.toFixed(2)) : 0,
      elevationMaxM: Number.isFinite(elevMax) ? Number(elevMax.toFixed(2)) : 0,
      elevationMeanM: cellCount > 0 ? Number((elevSum / cellCount).toFixed(2)) : 0,
      reliefM: Number.isFinite(elevMax) && Number.isFinite(elevMin) ? Number((elevMax - elevMin).toFixed(2)) : 0,
      slopeMeanDeg: slopeCnt > 0 ? Number((slopeSum / slopeCnt).toFixed(2)) : 0,
      slopeMaxDeg: Number(slopeMax.toFixed(2)),
      streamLengthKm,
      drainageDensityKmPerKm2:
        streamLengthKm !== null && areaKm2 > 0 ? Number((streamLengthKm / areaKm2).toFixed(4)) : null,
      maxStrahlerOrder: maxStrahlerInside,
      touchesDemEdge,
      edgeCellCount,
      polygonValid: polyRes.valid,
      crsEpsg,
      geometryGeoJson: polyRes.feature,
      mainDrainagePathGeoJson,
      warnings,
    },
  };
}

export function compareWatersheds(
  bundles: DelineatedWatershedBundle[],
  cellAreaM2: number,
): WatershedComparisonResult {
  const relationships: WatershedComparisonResult['relationships'] = [];
  for (let i = 0; i < bundles.length; i++) {
    for (let j = i + 1; j < bundles.length; j++) {
      const a = bundles[i];
      const b = bundles[j];
      let overlapCells = 0;
      for (let k = 0; k < a.mask.length; k++) {
        if (a.mask[k] && b.mask[k]) overlapCells++;
      }
      const sharedAreaKm2 = Number(((overlapCells * cellAreaM2) / 1_000_000).toFixed(4));
      let relation: WatershedComparisonResult['relationships'][number]['relation'] = 'DISJOINT';
      if (overlapCells > 0) {
        if (overlapCells >= a.result.cellCount * 0.99) relation = 'NESTED_A_IN_B';
        else if (overlapCells >= b.result.cellCount * 0.99) relation = 'NESTED_B_IN_A';
        else relation = 'PARTIAL_OVERLAP';
      }
      relationships.push({
        watershedA: a.result.watershedId,
        watershedB: b.result.watershedId,
        relation,
        sharedAreaKm2,
        sharedDownstreamReach: relation !== 'DISJOINT',
      });
    }
  }
  return {
    watersheds: bundles.map((b) => ({
      watershedId: b.result.watershedId,
      label: b.result.label,
      areaKm2: b.result.areaKm2,
    })),
    relationships,
    disclaimer:
      'Nested catchments share upstream terrain and must not be summed as independent non-overlapping basins.',
  };
}

/* ==========================================================================
   Upstream–Downstream Directed Connectivity Intelligence
   ========================================================================== */

function traceDownstreamFromCell(
  startIdx: number,
  targetIdx: number | null,
  terrain: TerrainProcessingOutput,
  streamData: ExtractedStreamData,
): {
  cells: number[];
  reachedTarget: boolean;
  lengthM: number;
  confluences: number;
  reachIds: string[];
} {
  const { width, height, bbox } = terrain.rawGrid;
  const cells: number[] = [];
  const visited = new Set<number>();
  const reachSet = new Set<string>();
  let cur = startIdx;
  let reachedTarget = false;
  let lengthM = 0;
  let confluences = 0;
  let prevCoord: [number, number] | null = null;

  while (cur >= 0 && !visited.has(cur)) {
    visited.add(cur);
    cells.push(cur);
    const coord = cellToLonLat(cur % width, Math.floor(cur / width), bbox, width, height);
    if (prevCoord) {
      lengthM += haversineMeters(prevCoord[1], prevCoord[0], coord[1], coord[0]);
    }
    prevCoord = coord;

    const rId = streamData.cellToReachId.get(cur);
    if (rId) reachSet.add(rId);

    if (targetIdx !== null && cur === targetIdx) {
      reachedTarget = true;
      break;
    }

    const next = getDownstreamCellIndex(cur, terrain.flowDir, width, height);
    if (next >= 0 && streamData.streamMask[next] && cur !== startIdx) {
      // Count junction cells along the path
      let ups = 0;
      const nr = Math.floor(next / width);
      const nc = next % width;
      for (const d of D8_DIRS) {
        const ur = nr + d.dr;
        const uc = nc + d.dc;
        if (ur < 0 || ur >= height || uc < 0 || uc >= width) continue;
        const uIdx = ur * width + uc;
        if (streamData.streamMask[uIdx] && getDownstreamCellIndex(uIdx, terrain.flowDir, width, height) === next) {
          ups++;
        }
      }
      if (ups >= 2) confluences++;
    }
    cur = next;
  }

  return {
    cells,
    reachedTarget,
    lengthM,
    confluences,
    reachIds: Array.from(reachSet),
  };
}

export function analyzeConnectivity(options: {
  source: HydrologyPoint;
  target: HydrologyPoint;
  terrain: TerrainProcessingOutput;
  streamData: ExtractedStreamData;
  maxSnapDistanceM: number;
}): ConnectivityAnalysisResult {
  const { source, target, terrain, streamData, maxSnapDistanceM } = options;
  const { width, height, bbox } = terrain.rawGrid;
  const directDistanceM = haversineMeters(source.lat, source.lng, target.lat, target.lng);

  const srcSnap = snapPointToDrainage({
    point: source,
    terrain,
    streamData,
    maxSnapDistanceM,
    requireStreamCell: false,
  });
  const dstSnap = snapPointToDrainage({
    point: target,
    terrain,
    streamData,
    maxSnapDistanceM,
    requireStreamCell: false,
  });

  if (!srcSnap || !dstSnap) {
    const emptyPoint: SnappedOutletResult = {
      originalPoint: source,
      snappedPoint: source,
      snapDistanceM: 0,
      maxSnapDistanceM,
      snappedToStream: false,
      cellCol: -1,
      cellRow: -1,
      accumulatedCells: 0,
      contributingAreaKm2: 0,
      elevationM: null,
      associatedReachId: null,
      strahlerOrder: null,
    };
    return {
      connectivityId: `conn-${crypto.randomUUID().slice(0, 10)}`,
      status: 'INSUFFICIENT_DEM_COVERAGE',
      confidenceCategory: 'INSUFFICIENT_DATA',
      directionDescription: 'One or both points lie outside the acquired DEM extent.',
      sourcePoint: srcSnap ?? emptyPoint,
      targetPoint: dstSnap ?? { ...emptyPoint, originalPoint: target, snappedPoint: target },
      sourceInTargetCatchment: false,
      metrics: {
        directDistanceM: Number(directDistanceM.toFixed(1)),
        directDistanceKm: Number((directDistanceM / 1000).toFixed(4)),
        hydrologicalPathLengthM: null,
        hydrologicalPathLengthKm: null,
        sinuosityRatio: null,
        elevationStartM: null,
        elevationEndM: null,
        elevationDropM: null,
        meanPathSlopePct: null,
        interveningConfluences: 0,
        sourceUpstreamAreaKm2: null,
        targetUpstreamAreaKm2: null,
        travelTimeNote: 'Not computed: requires calibrated hydraulic velocity model.',
      },
      pathGeoJson: null,
      confluencePointsGeoJson: { type: 'FeatureCollection', features: [] },
      upstreamReachIds: [],
      downstreamReachIds: [],
      warnings: terrain.qualityReport.warnings,
      scientificDisclaimer: HYDROLOGY_SCIENTIFIC_DISCLAIMER,
      provenanceNote: 'Direct coordinate bounds check against active DEM grid.',
    };
  }

  const srcIdx = srcSnap.cellRow * width + srcSnap.cellCol;
  const dstIdx = dstSnap.cellRow * width + dstSnap.cellCol;
  const forward = traceDownstreamFromCell(srcIdx, dstIdx, terrain, streamData);
  const reverse = !forward.reachedTarget
    ? traceDownstreamFromCell(dstIdx, srcIdx, terrain, streamData)
    : null;

  let status: ConnectivityAnalysisResult['status'] = 'NOT_CONNECTED_IN_DERIVED_NETWORK';
  let chosenTrace = forward;
  let directionDescription =
    'No directed topographic flow path connects the selected source point to the target point on the derived drainage grid.';

  if (forward.reachedTarget) {
    status = 'CONNECTED_UPSTREAM_TO_DOWNSTREAM';
    chosenTrace = forward;
    directionDescription =
      'Source cell drains downslope toward Target cell in the DEM-derived D8 flow network (topographic connectivity only, not confirmed pollutant transport).';
  } else if (reverse?.reachedTarget) {
    status = 'CONNECTED_DOWNSTREAM_TO_UPSTREAM';
    chosenTrace = reverse;
    directionDescription =
      'Reverse relationship detected: Target cell drains downslope toward Source cell in the DEM-derived D8 flow network.';
  } else if (!srcSnap.snappedToStream && !dstSnap.snappedToStream && streamData.summary.reachCount === 0) {
    status = 'OUTLET_NOT_ON_VALID_NETWORK';
    directionDescription =
      'No extracted stream reaches exist at the selected threshold. Lower the contributing-area threshold or verify terrain relief.';
  } else if (terrain.qualityReport.flatCellPct > 45) {
    status = 'UNRESOLVED_FLAT_TERRAIN';
    directionDescription =
      'Points are not connected in the derived network, and extensive flat terrain limits reliability of surface-only routing.';
  }

  const isConnected =
    status === 'CONNECTED_UPSTREAM_TO_DOWNSTREAM' || status === 'CONNECTED_DOWNSTREAM_TO_UPSTREAM';

  let pathGeoJson: GeoJSON.Feature<GeoJSON.LineString, Record<string, unknown>> | null = null;
  let elevStart: number | null = null;
  let elevEnd: number | null = null;
  let dropM: number | null = null;
  let pathSlopePct: number | null = null;
  const confluenceFeatures: Array<GeoJSON.Feature<GeoJSON.Point, Record<string, unknown>>> = [];

  if (isConnected && chosenTrace.cells.length >= 2) {
    const coords = chosenTrace.cells.map((idx) =>
      cellToLonLat(idx % width, Math.floor(idx / width), bbox, width, height),
    );
    pathGeoJson = {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: {
        status,
        origin: 'UNVERIFIED_INFERRED_PATHWAY',
        lengthM: Number(chosenTrace.lengthM.toFixed(1)),
      },
    };
    const sZ = terrain.conditionedElevations[chosenTrace.cells[0]];
    const eZ = terrain.conditionedElevations[chosenTrace.cells[chosenTrace.cells.length - 1]];
    elevStart = Number.isFinite(sZ) ? Number(sZ.toFixed(2)) : null;
    elevEnd = Number.isFinite(eZ) ? Number(eZ.toFixed(2)) : null;
    dropM = elevStart !== null && elevEnd !== null ? Number((elevStart - elevEnd).toFixed(2)) : null;
    pathSlopePct =
      dropM !== null && chosenTrace.lengthM > 1 ? Number(((dropM / chosenTrace.lengthM) * 100).toFixed(3)) : null;

    for (const cIdx of chosenTrace.cells) {
      if (streamData.streamMask[cIdx]) {
        const reach = streamData.reachMap.get(streamData.cellToReachId.get(cIdx) ?? '');
        if (reach && reach.startIdx === cIdx && cIdx !== srcIdx && cIdx !== dstIdx) {
          const [lon, lat] = cellToLonLat(cIdx % width, Math.floor(cIdx / width), bbox, width, height);
          confluenceFeatures.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [lon, lat] },
            properties: {
              nodeId: `node_${Math.floor(cIdx / width)}_${cIdx % width}`,
              role: 'INTERVENING_CONFLUENCE',
            },
          });
        }
      }
    }
  }

  let confidenceCategory: ModelConfidenceCategory = terrain.qualityReport.overallRating;
  if (isConnected && (!srcSnap.snappedToStream || !dstSnap.snappedToStream)) {
    if (confidenceCategory === 'HIGH_MODEL_SUPPORT') confidenceCategory = 'MODERATE_MODEL_SUPPORT';
  }

  return {
    connectivityId: `conn-${crypto.randomUUID().slice(0, 10)}`,
    status,
    confidenceCategory,
    directionDescription,
    sourcePoint: srcSnap,
    targetPoint: dstSnap,
    sourceInTargetCatchment: status === 'CONNECTED_UPSTREAM_TO_DOWNSTREAM',
    metrics: {
      directDistanceM: Number(directDistanceM.toFixed(1)),
      directDistanceKm: Number((directDistanceM / 1000).toFixed(4)),
      hydrologicalPathLengthM: isConnected ? Number(chosenTrace.lengthM.toFixed(1)) : null,
      hydrologicalPathLengthKm: isConnected ? Number((chosenTrace.lengthM / 1000).toFixed(4)) : null,
      sinuosityRatio:
        isConnected && directDistanceM > 1 ? Number((chosenTrace.lengthM / directDistanceM).toFixed(3)) : null,
      elevationStartM: elevStart,
      elevationEndM: elevEnd,
      elevationDropM: dropM,
      meanPathSlopePct: pathSlopePct,
      interveningConfluences: isConnected ? chosenTrace.confluences : 0,
      sourceUpstreamAreaKm2: srcSnap.contributingAreaKm2,
      targetUpstreamAreaKm2: dstSnap.contributingAreaKm2,
      travelTimeNote:
        'Travel time intentionally NOT calculated — requires a separately calibrated hydraulic velocity model.',
    },
    pathGeoJson,
    confluencePointsGeoJson: { type: 'FeatureCollection', features: confluenceFeatures },
    upstreamReachIds: status === 'CONNECTED_DOWNSTREAM_TO_UPSTREAM' ? chosenTrace.reachIds : [],
    downstreamReachIds: status === 'CONNECTED_UPSTREAM_TO_DOWNSTREAM' ? chosenTrace.reachIds : [],
    warnings: terrain.qualityReport.warnings,
    scientificDisclaimer: HYDROLOGY_SCIENTIFIC_DISCLAIMER,
    provenanceNote:
      'Derived from D8 steepest-descent flow direction on hydrologically conditioned DEM. Distance alone never establishes connectivity.',
  };
}

export function analyzeMultiSourceConnectivity(options: {
  sources: HydrologyPoint[];
  targets: HydrologyPoint[];
  terrain: TerrainProcessingOutput;
  streamData: ExtractedStreamData;
  maxSnapDistanceM: number;
}): MultiSourceConnectivityResult {
  const pairs: ConnectivityAnalysisResult[] = [];
  const reachHitCounts = new Map<string, number>();

  for (const s of options.sources) {
    for (const t of options.targets) {
      const res = analyzeConnectivity({
        source: s,
        target: t,
        terrain: options.terrain,
        streamData: options.streamData,
        maxSnapDistanceM: options.maxSnapDistanceM,
      });
      pairs.push(res);
      for (const rId of res.downstreamReachIds) {
        reachHitCounts.set(rId, (reachHitCounts.get(rId) ?? 0) + 1);
      }
    }
  }

  const sharedDownstreamReachIds = Array.from(reachHitCounts.entries())
    .filter(([, count]) => count >= 2)
    .map(([rId]) => rId);

  const connectedCount = pairs.filter(
    (p) =>
      p.status === 'CONNECTED_UPSTREAM_TO_DOWNSTREAM' ||
      p.status === 'CONNECTED_DOWNSTREAM_TO_UPSTREAM',
  ).length;

  return {
    comparisonId: `mconn-${crypto.randomUUID().slice(0, 10)}`,
    sources: options.sources,
    targets: options.targets,
    pairs,
    sharedDownstreamReachIds,
    connectedCount,
    disconnectedCount: pairs.length - connectedCount,
    scientificDisclaimer: HYDROLOGY_SCIENTIFIC_DISCLAIMER,
  };
}

/* ==========================================================================
   Explainable Qualitative Model Confidence Rubric (NO arbitrary %)
   ========================================================================== */

export function buildConfidenceAssessment(options: {
  demMetadata: DemDatasetMetadata;
  terrain: TerrainProcessingOutput;
  streamNetwork: StreamNetworkSummary;
  watershed?: WatershedDelineationResult | null;
  hasOsmReference?: boolean;
}): ConfidenceAssessment {
  const { demMetadata, terrain, streamNetwork, watershed } = options;
  const q = terrain.qualityReport;
  const factors: ConfidenceFactorItem[] = [
    {
      factor: 'DEM Source & Resolution',
      status: demMetadata.nativeResolutionM <= 35 ? 'SUPPORTIVE' : 'CAUTION',
      value: `${demMetadata.productName} (~${demMetadata.analysisResolutionM.toFixed(0)} m)`,
      explanation:
        demMetadata.nativeResolutionM <= 35
          ? 'Global ~30 m DEM captures major ridges and valleys, though narrow urban drains remain unresolved.'
          : 'Coarser resolution smooths micro-topography and increases channel displacement.',
    },
    {
      factor: 'NoData & Void Coverage',
      status: q.nodataPct <= 2 ? 'SUPPORTIVE' : q.nodataPct <= 15 ? 'CAUTION' : 'LIMITING',
      value: `${q.nodataPct.toFixed(2)}%`,
      explanation: 'Lower NoData percentage reduces artificial breaks in drainage routing.',
    },
    {
      factor: 'Terrain Relief & Slope',
      status: q.meanSlopeDeg >= 3 ? 'SUPPORTIVE' : q.meanSlopeDeg >= 1 ? 'CAUTION' : 'LIMITING',
      value: `Mean ${q.meanSlopeDeg}° · Low-relief ${(q.lowReliefFraction * 100).toFixed(1)}%`,
      explanation:
        q.meanSlopeDeg < 1.5
          ? 'Flat deltaic/floodplain terrain exhibits high directional uncertainty from surface DEMs alone.'
          : 'Adequate terrain relief supports clearer gravity-driven flow routing.',
    },
    {
      factor: 'Flat-Terrain Resolution',
      status: q.flatCellPct <= 10 ? 'SUPPORTIVE' : q.flatCellPct <= 30 ? 'CAUTION' : 'LIMITING',
      value: `${q.flatCellPct.toFixed(2)}% flat cells`,
      explanation: 'Deterministic Priority-Flood epsilon / BFS routing avoids loops without claiming physical channel beds.',
    },
    {
      factor: 'DEM Conditioning Impact',
      status: q.unresolvedSinksAfter === 0 ? 'SUPPORTIVE' : 'LIMITING',
      value: `${q.sinksFilledCount} filled · ${q.unresolvedSinksAfter} unresolved`,
      explanation: `Max fill depth ${q.maxFillDepthM} m (mean ${q.meanFillDepthM} m).`,
    },
    {
      factor: 'Stream Network Topology',
      status: streamNetwork.topologyValid && streamNetwork.reachCount > 0 ? 'SUPPORTIVE' : 'CAUTION',
      value: `${streamNetwork.reachCount} reaches · ${q.flowLoopsDetected} loops`,
      explanation: 'Zero D8 flow cycles and validated reach links ensure consistent directed traversal.',
    },
  ];

  if (watershed) {
    factors.push({
      factor: 'DEM Boundary Completeness',
      status: watershed.touchesDemEdge ? 'LIMITING' : 'SUPPORTIVE',
      value: watershed.touchesDemEdge ? `Touches edge (${watershed.edgeCellCount} cells)` : 'Fully interior',
      explanation: watershed.touchesDemEdge
        ? 'Catchment intersects the acquired DEM boundary; headwaters may extend beyond current extent.'
        : 'Watershed boundary lies strictly inside the buffered DEM domain.',
    });
    factors.push({
      factor: 'Outlet Snap Distance',
      status: watershed.outlet.snapDistanceM <= 150 ? 'SUPPORTIVE' : 'CAUTION',
      value: `${watershed.outlet.snapDistanceM.toFixed(1)} m`,
      explanation: 'Smaller snap offset keeps delineated catchment anchored closely to user-specified location.',
    });
  }

  if (terrain.mfdAgreementPct !== null) {
    factors.push({
      factor: 'D8 vs MFD Sensitivity Agreement',
      status:
        terrain.mfdAgreementPct >= 65
          ? 'SUPPORTIVE'
          : terrain.mfdAgreementPct >= 45
            ? 'CAUTION'
            : 'LIMITING',
      value: `${terrain.mfdAgreementPct}% overlap`,
      explanation: 'Compares single-flow D8 channels against distributed Freeman MFD accumulation.',
    });
  }

  factors.push({
    factor: 'Reference Hydrography Layer',
    status: options.hasOsmReference ? 'SUPPORTIVE' : 'UNAVAILABLE',
    value: options.hasOsmReference ? 'OSM Waterways loaded (ODbL)' : 'Not fetched',
    explanation: 'Visual cross-check only; OSM channels are never merged into DEM pixels.',
  });

  factors.push({
    factor: 'Ground / Field Validation',
    status: 'UNAVAILABLE',
    value: 'Not field-validated',
    explanation: 'No surveyed cross-sections, tide gauges, or tracer experiments were integrated.',
  });

  const limitingCount = factors.filter((f) => f.status === 'LIMITING').length;
  const cautionCount = factors.filter((f) => f.status === 'CAUTION').length;

  let category: ModelConfidenceCategory = q.overallRating;
  if (watershed?.touchesDemEdge || limitingCount >= 2) {
    category = 'LOW_MODEL_SUPPORT';
  } else if (limitingCount === 1 || cautionCount >= 3) {
    if (category === 'HIGH_MODEL_SUPPORT') category = 'MODERATE_MODEL_SUPPORT';
  }

  const summaries: Record<ModelConfidenceCategory, string> = {
    HIGH_MODEL_SUPPORT:
      'Strong terrain relief, complete buffered DEM coverage, and valid D8 topology support model-derived routing (still not field-validated).',
    MODERATE_MODEL_SUPPORT:
      'Usable preliminary topographic routing with moderate resolution, slope, or flat-terrain caveats noted below.',
    LOW_MODEL_SUPPORT:
      'Significant low-relief, flat-terrain, edge-truncation, or void limitations detected. Treat drainage paths strictly as exploratory hypotheses.',
    INSUFFICIENT_DATA:
      'DEM coverage or valid cell density is insufficient for defensible hydrological interpretation.',
  };

  return {
    category,
    summary: summaries[category],
    isFieldValidated: false,
    factors,
  };
}

/* ==========================================================================
   CSV Export Builder
   ========================================================================== */

export function buildHydrologyStatsCsv(options: {
  analysisId: string;
  demMetadata: DemDatasetMetadata;
  streamNetwork: StreamNetworkSummary;
  watersheds: WatershedDelineationResult[];
  connectivityResults: ConnectivityAnalysisResult[];
}): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines: string[] = [
    ['record_type', 'id', 'label', 'status_or_order', 'area_km2', 'length_km', 'elev_min_m', 'elev_max_m', 'slope_deg_or_pct', 'notes']
      .map(esc)
      .join(','),
    [
      'DEM_SUMMARY',
      options.demMetadata.datasetId,
      options.demMetadata.productName,
      `EPSG:${options.demMetadata.projectedCrsEpsg}`,
      '',
      '',
      options.demMetadata.minElevationM,
      options.demMetadata.maxElevationM,
      options.demMetadata.flatCellPct,
      `res=${options.demMetadata.analysisResolutionM}m;nodata=${options.demMetadata.nodataPct}%`,
    ]
      .map(esc)
      .join(','),
    [
      'STREAM_NETWORK',
      options.streamNetwork.networkId,
      'DEM-derived drainage',
      `maxOrder=${options.streamNetwork.maxStrahlerOrder}`,
      '',
      options.streamNetwork.totalLengthKm,
      '',
      '',
      '',
      `reaches=${options.streamNetwork.reachCount};confluences=${options.streamNetwork.confluenceCount};thresholdKm2=${options.streamNetwork.thresholdKm2}`,
    ]
      .map(esc)
      .join(','),
  ];

  for (const w of options.watersheds) {
    lines.push(
      [
        'WATERSHED',
        w.watershedId,
        w.label,
        w.touchesDemEdge ? 'EDGE_WARNING' : 'INTERIOR',
        w.areaKm2,
        w.streamLengthKm ?? '',
        w.elevationMinM,
        w.elevationMaxM,
        w.slopeMeanDeg,
        `snapM=${w.outlet.snapDistanceM};perimeterKm=${w.perimeterKm}`,
      ]
        .map(esc)
        .join(','),
    );
  }

  for (const c of options.connectivityResults) {
    lines.push(
      [
        'CONNECTIVITY',
        c.connectivityId,
        `${c.sourcePoint.originalPoint.label ?? 'Source'} -> ${c.targetPoint.originalPoint.label ?? 'Target'}`,
        c.status,
        c.metrics.targetUpstreamAreaKm2 ?? '',
        c.metrics.hydrologicalPathLengthKm ?? '',
        c.metrics.elevationEndM ?? '',
        c.metrics.elevationStartM ?? '',
        c.metrics.meanPathSlopePct ?? '',
        `directKm=${c.metrics.directDistanceKm};confluences=${c.metrics.interveningConfluences}`,
      ]
        .map(esc)
        .join(','),
    );
  }

  return `${lines.join('\n')}\n`;
}
