import * as turf from '@turf/turf';

export interface SpatialEntityRecord {
  id: string;
  sourceType: string;
  sourceId: string;
  ownerUid: string;
  latitude: number;
  longitude: number;
  geometryType: string;
  geometryJson: string;
  domain: string;
  layerId: string;
  visibility: string;
  origin: string;
  reviewState: string;
  quality: string;
  confidence: string;
  observedAt: string;
  isDemo: boolean;
  isSimulated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SpatialAnalysisConfig {
  algorithm: 'dbscan' | 'grid_density';
  bbox?: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  epsilonMeters?: number;
  minPoints?: number;
  cellSizeMeters?: number;
  domain?: string;
  layer?: string;
  origin?: string;
  quality?: string;
  from?: string;
  to?: string;
}

export function validateCoordinates(lat: number, lng: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lng) &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function calculateGeodesicDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const from = turf.point([lng1, lat1]);
  const to = turf.point([lng2, lat2]);
  return turf.distance(from, to, { units: 'meters' });
}

export function runDbscanClustering(
  points: Array<{ id: string; lat: number; lng: number; [key: string]: unknown }>,
  epsilonMeters = 500,
  minPoints = 3,
): {
  clusters: Array<{ clusterId: number; pointIds: string[]; centroid: [number, number]; count: number }>;
  noiseIds: string[];
} {
  const visited = new Set<string>();
  const clustered = new Set<string>();
  const clusters: Array<{ clusterId: number; pointIds: string[]; centroid: [number, number]; count: number }> = [];
  const noiseIds: string[] = [];

  let clusterCounter = 1;

  function getNeighbors(point: { id: string; lat: number; lng: number }): Array<{ id: string; lat: number; lng: number }> {
    const neighbors: Array<{ id: string; lat: number; lng: number }> = [];
    for (const p of points) {
      if (p.id === point.id) continue;
      const dist = calculateGeodesicDistanceMeters(point.lat, point.lng, p.lat, p.lng);
      if (dist <= epsilonMeters) {
        neighbors.push(p);
      }
    }
    return neighbors;
  }

  for (const pt of points) {
    if (visited.has(pt.id)) continue;
    visited.add(pt.id);

    const neighbors = getNeighbors(pt);
    if (neighbors.length + 1 < minPoints) {
      noiseIds.push(pt.id);
    } else {
      const clusterId = clusterCounter++;
      const pointIds = [pt.id];
      clustered.add(pt.id);

      const queue = [...neighbors];
      while (queue.length > 0) {
        const q = queue.shift()!;
        if (!visited.has(q.id)) {
          visited.add(q.id);
          const qNeighbors = getNeighbors(q);
          if (qNeighbors.length + 1 >= minPoints) {
            for (const qn of qNeighbors) {
              if (!visited.has(qn.id)) {
                queue.push(qn);
              }
            }
          }
        }
        if (!clustered.has(q.id)) {
          clustered.add(q.id);
          pointIds.push(q.id);
        }
      }

      // Compute centroid
      let sumLat = 0;
      let sumLng = 0;
      for (const pid of pointIds) {
        const pObj = points.find((x) => x.id === pid)!;
        sumLat += pObj.lat;
        sumLng += pObj.lng;
      }
      const centroid: [number, number] = [sumLat / pointIds.length, sumLng / pointIds.length];

      clusters.push({
        clusterId,
        pointIds,
        centroid,
        count: pointIds.length,
      });
    }
  }

  return { clusters, noiseIds };
}
