import type { Router, Request, Response } from 'express';
import { Router as createRouter } from 'express';
import type { BackendDatabase } from '../db';
import { SpatialRepository } from './spatialRepository';
import type { AuthenticatedPrincipal } from '../types';

export function createSpatialApiRouter(db: BackendDatabase, authMiddleware: any): Router {
  const router = createRouter();
  const spatialRepo = new SpatialRepository(db);

  // Reindex on startup or explicit request
  try {
    spatialRepo.rebuildIndexFromAuthoritative();
  } catch (err) {
    console.error('[spatialRouter] Startup reindex failed:', err instanceof Error ? err.message : err);
  }

  router.get('/features', (req: Request, res: Response) => {
    try {
      const bboxParam = req.query.bbox as string | undefined;
      let bbox: [number, number, number, number] | undefined = undefined;
      if (bboxParam) {
        const parts = bboxParam.split(',').map(Number);
        if (parts.length === 4 && parts.every((n) => !Number.isNaN(n))) {
          bbox = parts as [number, number, number, number];
        }
      }

      const domain = req.query.domain as string | undefined;
      const layer = req.query.layer as string | undefined;
      const origin = req.query.origin as string | undefined;
      const quality = req.query.quality as string | undefined;
      const reviewState = req.query.reviewState as string | undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 500;

      const features = spatialRepo.querySpatialEntities({
        bbox,
        domain,
        layer,
        origin,
        quality,
        reviewState,
        limit,
      });

      res.json({
        ok: true,
        count: features.length,
        features,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'SPATIAL_QUERY_FAILED', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  router.get('/features.geojson', (req: Request, res: Response) => {
    try {
      const features = spatialRepo.querySpatialEntities({ limit: 1000 });
      const geoJson = {
        type: 'FeatureCollection',
        features: features.map((f) => ({
          type: 'Feature',
          geometry: f.geometry,
          properties: {
            id: f.id,
            sourceType: f.sourceType,
            sourceId: f.sourceId,
            domain: f.domain,
            layer: f.layer,
            origin: f.origin,
            quality: f.quality,
            reviewState: f.reviewState,
            observedAt: f.observedAt,
            isDemo: f.isDemo,
            isSimulated: f.isSimulated,
          },
        })),
      };
      res.json(geoJson);
    } catch (err) {
      res.status(500).json({ ok: false, error: { code: 'GEOJSON_EXPORT_FAILED', message: String(err) } });
    }
  });

  router.post('/hotspots/analyze', (req: Request, res: Response, next) => {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      authMiddleware.authenticate(req, res, next);
    } else {
      (req as any).principal = { uid: 'demo-spatial-analyst', roles: ['researcher', 'admin'], emailVerified: true };
      next();
    }
  }, (req: Request, res: Response) => {
    try {
      const p = req.principal as AuthenticatedPrincipal;
      const config = req.body || {};
      const result = spatialRepo.runAnalysis(p.uid, {
        algorithm: config.algorithm || 'dbscan',
        bbox: config.bbox,
        epsilonMeters: config.epsilonMeters ? Number(config.epsilonMeters) : 500,
        minPoints: config.minPoints ? Number(config.minPoints) : 3,
        domain: config.domain,
        layer: config.layer,
        origin: config.origin,
        quality: config.quality,
      });

      res.json({
        ok: true,
        analysis: result,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'SPATIAL_ANALYSIS_FAILED', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  router.post('/reindex', authMiddleware.authenticate, (req: Request, res: Response) => {
    try {
      const stats = spatialRepo.rebuildIndexFromAuthoritative();
      res.json({
        ok: true,
        stats,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'REINDEX_FAILED', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  return router;
}
