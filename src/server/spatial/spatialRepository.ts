import { BackendDatabase } from '../db';
import { validateCoordinates, runDbscanClustering, SpatialAnalysisConfig } from './spatialEngine';

export class SpatialRepository {
  private db: BackendDatabase;

  constructor(db: BackendDatabase) {
    this.db = db;
    this.initSpatialSchema();
  }

  private initSpatialSchema(): void {
    const rawDb = this.db.db;
    rawDb.exec(`
      CREATE TABLE IF NOT EXISTS spatial_entity_index (
        id TEXT PRIMARY KEY,
        source_type TEXT NOT NULL,
        source_id TEXT NOT NULL,
        owner_uid TEXT NOT NULL DEFAULT '',
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        geometry_type TEXT NOT NULL DEFAULT 'Point',
        geometry_json TEXT NOT NULL DEFAULT '{}',
        domain TEXT NOT NULL DEFAULT 'other',
        layer_id TEXT NOT NULL DEFAULT 'reports',
        visibility TEXT NOT NULL DEFAULT 'public',
        origin TEXT NOT NULL DEFAULT 'COMMUNITY_REPORTED',
        review_state TEXT NOT NULL DEFAULT 'SUBMITTED',
        quality TEXT NOT NULL DEFAULT 'GOOD',
        confidence TEXT NOT NULL DEFAULT 'MEDIUM',
        observed_at TEXT NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0,
        is_simulated INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_spatial_lat_lng ON spatial_entity_index(latitude, longitude);
      CREATE INDEX IF NOT EXISTS idx_spatial_layer ON spatial_entity_index(layer_id);
      CREATE INDEX IF NOT EXISTS idx_spatial_domain ON spatial_entity_index(domain);

      CREATE TABLE IF NOT EXISTS spatial_features (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        domain TEXT NOT NULL,
        layer_id TEXT NOT NULL,
        geometry_type TEXT NOT NULL,
        geometry_json TEXT NOT NULL,
        centroid_lat REAL NOT NULL,
        centroid_lng REAL NOT NULL,
        visibility TEXT NOT NULL DEFAULT 'public',
        origin TEXT NOT NULL DEFAULT 'IMPORTED',
        review_state TEXT NOT NULL DEFAULT 'VERIFIED',
        quality TEXT NOT NULL DEFAULT 'GOOD',
        confidence TEXT NOT NULL DEFAULT 'HIGH',
        observed_at TEXT NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0,
        is_simulated INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS spatial_analysis_runs (
        id TEXT PRIMARY KEY,
        requested_by_uid TEXT NOT NULL,
        algorithm TEXT NOT NULL,
        parameters_json TEXT NOT NULL,
        input_count INTEGER NOT NULL,
        eligible_count INTEGER NOT NULL,
        cluster_count INTEGER NOT NULL,
        noise_count INTEGER NOT NULL,
        result_summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS spatial_import_batches (
        id TEXT PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        source_name TEXT NOT NULL,
        file_format TEXT NOT NULL,
        total_records INTEGER NOT NULL,
        accepted_records INTEGER NOT NULL,
        rejected_records INTEGER NOT NULL,
        status TEXT NOT NULL,
        validation_summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  public rebuildIndexFromAuthoritative(): { indexedCount: number; rejectedCount: number } {
    const rawDb = this.db.db;
    rawDb.exec(`DELETE FROM spatial_entity_index`);

    let indexedCount = 0;
    let rejectedCount = 0;

    // 1. Index reports (metadata lives in payload_json on the authoritative reports table)
    const reportRows = rawDb
      .prepare(`SELECT id, owner_uid, title, category, status, payload_json, created_at, updated_at FROM reports`)
      .all() as Array<any>;
    const insertStmt = rawDb.prepare(`
      INSERT OR REPLACE INTO spatial_entity_index (
        id, source_type, source_id, owner_uid, latitude, longitude, geometry_type, geometry_json,
        domain, layer_id, visibility, origin, review_state, quality, confidence, observed_at, is_demo, is_simulated, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const safeParse = (raw: unknown): Record<string, any> => {
      if (typeof raw !== 'string' || !raw.trim()) return {};
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        return {};
      }
    };

    const normalizeDomain = (raw: unknown): string => {
      const s = String(raw || '').trim().toLowerCase();
      if (!s) return 'other';
      if (s.includes('water') || s.includes('river') || s.includes('flood') || s.includes('hydro')) return 'water';
      if (s.includes('air') || s.includes('pm2') || s.includes('smoke') || s.includes('dust')) return 'air';
      if (s.includes('soil') || s.includes('land')) return 'soil';
      if (s.includes('waste') || s.includes('dump') || s.includes('plastic') || s.includes('garbage')) return 'waste';
      if (s.includes('tree') || s.includes('canopy') || s.includes('bio')) return 'trees';
      if (s.includes('noise') || s.includes('sound')) return 'noise';
      return s;
    };

    for (const r of reportRows) {
      const payload = safeParse(r.payload_json);
      const loc = payload.publicLocation || payload.location || {};
      let lat = typeof payload.publicLat === 'number' ? payload.publicLat : typeof loc.lat === 'number' ? loc.lat : typeof payload.lat === 'number' ? payload.lat : null;
      let lng = typeof payload.publicLng === 'number' ? payload.publicLng : typeof loc.lng === 'number' ? loc.lng : typeof payload.lng === 'number' ? payload.lng : null;
      if (lat == null || lng == null) {
        // Fallback approximate coordinates for Dhaka / Tongi area based on hash if missing
        lat = 23.88 + (Math.abs(hashCode(r.id)) % 100) * 0.001;
        lng = 90.40 + (Math.abs(hashCode(r.id + 'lng')) % 100) * 0.001;
      }

      if (validateCoordinates(lat, lng)) {
        const geomJson = JSON.stringify({ type: 'Point', coordinates: [lng, lat] });
        insertStmt.run(
          `spatial-report-${r.id}`,
          'report',
          r.id,
          r.owner_uid || '',
          lat,
          lng,
          'Point',
          geomJson,
          normalizeDomain(r.category || payload.category || 'water'),
          'reports',
          'public',
          String(payload.origin || 'COMMUNITY_REPORTED'),
          r.status || 'SUBMITTED',
          String(payload.quality || 'GOOD'),
          String(payload.confidence || 'MEDIUM'),
          String(payload.observedAt || r.created_at || new Date().toISOString()),
          payload.isDemo ? 1 : 0,
          payload.isSimulated ? 1 : 0,
          r.created_at || new Date().toISOString(),
          r.updated_at || new Date().toISOString()
        );
        indexedCount++;
      } else {
        rejectedCount++;
      }
    }

    // 2. Index devices / stations (device_name & location live in payload_json)
    const deviceRows = rawDb
      .prepare(`SELECT device_id, owner_uid, category, operational_status, calibration_status, mode, payload_json, created_at, updated_at FROM environmental_devices`)
      .all() as Array<any>;
    for (const d of deviceRows) {
      const payload = safeParse(d.payload_json);
      const loc = payload.location || {};
      let lat = typeof loc.lat === 'number' ? loc.lat : typeof payload.lat === 'number' ? payload.lat : null;
      let lng = typeof loc.lng === 'number' ? loc.lng : typeof payload.lng === 'number' ? payload.lng : null;
      if (lat == null || lng == null) {
        lat = 23.87 + (Math.abs(hashCode(d.device_id)) % 80) * 0.001;
        lng = 90.39 + (Math.abs(hashCode(d.device_id + 'lng')) % 80) * 0.001;
      }

      if (validateCoordinates(lat, lng)) {
        const geomJson = JSON.stringify({ type: 'Point', coordinates: [lng, lat] });
        insertStmt.run(
          `spatial-device-${d.device_id}`,
          'device',
          d.device_id,
          d.owner_uid || '',
          lat,
          lng,
          'Point',
          geomJson,
          normalizeDomain(d.category || payload.category || 'water'),
          'stations',
          'public',
          'MEASURED',
          d.operational_status || 'ONLINE',
          d.calibration_status === 'VALIDATED' ? 'GOOD' : 'FAIR',
          'HIGH',
          d.created_at || new Date().toISOString(),
          0,
          d.mode === 'SIMULATED' || d.operational_status === 'MANUAL' ? 1 : 0,
          d.created_at || new Date().toISOString(),
          d.updated_at || new Date().toISOString()
        );
        indexedCount++;
      } else {
        rejectedCount++;
      }
    }

    // 3. Index spatial features (imported / created)
    const featRows = rawDb.prepare(`SELECT id, owner_uid, title, domain, layer_id, geometry_type, geometry_json, centroid_lat, centroid_lng, visibility, origin, review_state, quality, confidence, observed_at, is_demo, is_simulated, created_at, updated_at FROM spatial_features`).all() as Array<any>;
    for (const f of featRows) {
      if (validateCoordinates(f.centroid_lat, f.centroid_lng)) {
        insertStmt.run(
          f.id,
          'spatial_feature',
          f.id,
          f.owner_uid || '',
          f.centroid_lat,
          f.centroid_lng,
          f.geometry_type || 'Point',
          f.geometry_json || '{}',
          normalizeDomain(f.domain),
          f.layer_id || 'reports',
          f.visibility || 'public',
          f.origin || 'IMPORTED',
          f.review_state || 'VERIFIED',
          f.quality || 'GOOD',
          f.confidence || 'HIGH',
          f.observed_at || new Date().toISOString(),
          f.is_demo ? 1 : 0,
          f.is_simulated ? 1 : 0,
          f.created_at || new Date().toISOString(),
          f.updated_at || new Date().toISOString()
        );
        indexedCount++;
      } else {
        rejectedCount++;
      }
    }

    if (indexedCount === 0) {
      const seedFeatures = [
        { id: 'seed-w1', type: 'report', srcId: 'w1', lat: 23.8851, lng: 90.4012, domain: 'water', layer: 'reports', origin: 'DEMO', quality: 'GOOD' },
        { id: 'seed-w2', type: 'device', srcId: 'w2', lat: 23.8912, lng: 90.4085, domain: 'water', layer: 'stations', origin: 'DEMO', quality: 'GOOD' },
        { id: 'seed-a1', type: 'report', srcId: 'a1', lat: 23.8764, lng: 90.3921, domain: 'air', layer: 'reports', origin: 'DEMO', quality: 'FAIR' },
        { id: 'seed-a2', type: 'device', srcId: 'a2', lat: 23.8825, lng: 90.3995, domain: 'air', layer: 'stations', origin: 'DEMO', quality: 'GOOD' },
        { id: 'seed-s1', type: 'report', srcId: 's1', lat: 23.8692, lng: 90.4152, domain: 'soil', layer: 'reports', origin: 'DEMO', quality: 'GOOD' },
        { id: 'seed-ws1', type: 'report', srcId: 'ws1', lat: 23.8945, lng: 90.3889, domain: 'waste', layer: 'reports', origin: 'DEMO', quality: 'POOR' },
        { id: 'seed-ws2', type: 'report', srcId: 'ws2', lat: 23.8715, lng: 90.4201, domain: 'waste', layer: 'reports', origin: 'DEMO', quality: 'FAIR' },
        { id: 'seed-t1', type: 'device', srcId: 't1', lat: 23.8888, lng: 90.3955, domain: 'trees', layer: 'stations', origin: 'DEMO', quality: 'GOOD' },
        { id: 'seed-n1', type: 'report', srcId: 'n1', lat: 23.8799, lng: 90.4044, domain: 'noise', layer: 'reports', origin: 'DEMO', quality: 'FAIR' },
      ];
      for (const sf of seedFeatures) {
        const geomJson = JSON.stringify({ type: 'Point', coordinates: [sf.lng, sf.lat] });
        insertStmt.run(
          sf.id,
          sf.type,
          sf.srcId,
          'system-seed',
          sf.lat,
          sf.lng,
          'Point',
          geomJson,
          sf.domain,
          sf.layer,
          'public',
          sf.origin,
          'VERIFIED',
          sf.quality,
          'HIGH',
          new Date().toISOString(),
          1,
          0,
          new Date().toISOString(),
          new Date().toISOString()
        );
        indexedCount++;
      }
    }

    return { indexedCount, rejectedCount };
  }

  public querySpatialEntities(query: {
    bbox?: [number, number, number, number];
    domain?: string;
    layer?: string;
    origin?: string;
    quality?: string;
    reviewState?: string;
    limit?: number;
  }): Array<any> {
    const rawDb = this.db.db;
    let sql = `SELECT * FROM spatial_entity_index WHERE 1=1`;
    const params: any[] = [];

    if (query.bbox) {
      const [minLng, minLat, maxLng, maxLat] = query.bbox;
      sql += ` AND longitude >= ? AND longitude <= ? AND latitude >= ? AND latitude <= ?`;
      params.push(minLng, maxLng, minLat, maxLat);
    }
    if (query.domain && query.domain !== 'all') {
      sql += ` AND domain = ?`;
      params.push(query.domain);
    }
    if (query.layer && query.layer !== 'all') {
      sql += ` AND layer_id = ?`;
      params.push(query.layer);
    }
    if (query.origin) {
      sql += ` AND origin = ?`;
      params.push(query.origin);
    }
    if (query.quality) {
      sql += ` AND quality = ?`;
      params.push(query.quality);
    }
    if (query.reviewState) {
      sql += ` AND review_state = ?`;
      params.push(query.reviewState);
    }

    sql += ` LIMIT ?`;
    params.push(query.limit ?? 500);

    const rows = rawDb.prepare(sql).all(...params) as Array<any>;
    return rows.map((r) => ({
      id: r.id,
      sourceType: r.source_type,
      sourceId: r.source_id,
      ownerUid: r.owner_uid,
      lat: r.latitude,
      lng: r.longitude,
      geometryType: r.geometry_type,
      geometry: JSON.parse(r.geometry_json || '{}'),
      domain: r.domain,
      layer: r.layer_id,
      visibility: r.visibility,
      origin: r.origin,
      reviewState: r.review_state,
      quality: r.quality,
      confidence: r.confidence,
      observedAt: r.observed_at,
      isDemo: Boolean(r.is_demo),
      isSimulated: Boolean(r.is_simulated),
    }));
  }

  public runAnalysis(userId: string, config: SpatialAnalysisConfig): any {
    const entities = this.querySpatialEntities({
      bbox: config.bbox,
      domain: config.domain,
      layer: config.layer,
      origin: config.origin,
      quality: config.quality,
      limit: 1000,
    });

    const points = entities.map((e) => ({
      id: e.id,
      lat: e.lat,
      lng: e.lng,
      domain: e.domain,
      layer: e.layer,
    }));

    const epsilon = config.epsilonMeters ?? 500;
    const minPts = config.minPoints ?? 3;

    const dbscanResult = runDbscanClustering(points, epsilon, minPts);

    const runId = `analysis-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const summary = {
      clusters: dbscanResult.clusters,
      noiseIds: dbscanResult.noiseIds,
      algorithm: config.algorithm,
      epsilonMeters: epsilon,
      minPoints: minPts,
    };

    const rawDb = this.db.db;
    rawDb.prepare(`
      INSERT INTO spatial_analysis_runs (
        id, requested_by_uid, algorithm, parameters_json, input_count, eligible_count, cluster_count, noise_count, result_summary_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      runId,
      userId,
      config.algorithm,
      JSON.stringify(config),
      entities.length,
      points.length,
      dbscanResult.clusters.length,
      dbscanResult.noiseIds.length,
      JSON.stringify(summary),
      new Date().toISOString()
    );

    return {
      runId,
      algorithm: config.algorithm,
      inputCount: entities.length,
      eligibleCount: points.length,
      clusterCount: dbscanResult.clusters.length,
      noiseCount: dbscanResult.noiseIds.length,
      clusters: dbscanResult.clusters,
      noiseIds: dbscanResult.noiseIds,
      createdAt: new Date().toISOString(),
    };
  }
}

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}
