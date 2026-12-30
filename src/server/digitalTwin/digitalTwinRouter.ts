import crypto from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import type { Role } from '../../app/roles';
import type { BackendDatabase } from '../db';
import { createRateLimitMiddleware, SlidingWindowRateLimiter } from '../rateLimit';
import { DigitalTwinRepository } from './digitalTwinRepository';
import { DIGITAL_TWIN_STUDY_PRESETS, DigitalTwinService } from './digitalTwinService';
import {
  DIGITAL_TWIN_SCIENTIFIC_DISCLAIMER,
  type DrainageValidationResult,
  type SpatialValidationResult,
  type WatershedModelRecord,
} from './digitalTwinTypes';
import { runPythonTwinOp } from './pythonBridge';

type AuthMiddlewareBundle = {
  authenticate: (req: Request, res: Response, next: () => void) => Promise<void> | void;
  requireVerifiedEmail: (req: Request, res: Response, next: () => void) => void;
  requireRoles: (roles: Role[]) => (req: Request, res: Response, next: () => void) => void;
};

function isValidId(raw: string): boolean {
  return raw.length >= 1 && raw.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(raw);
}

export function createDigitalTwinRouter(db: BackendDatabase, auth: AuthMiddlewareBundle): Router {
  const router = createRouter();
  const repo = new DigitalTwinRepository(db);
  const service = new DigitalTwinService(repo);

  const runLimiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    keyPrefix: 'digital-twin-compute',
  });

  // --------------------------------------------------------------------------
  // Public / Status & Dependency Discovery
  // --------------------------------------------------------------------------
  router.get('/status', async (_req: Request, res: Response) => {
    const deps = await service.getStatusAndDependencies();
    res.json({
      ok: true,
      service: 'ecosphere-digital-twin-f06',
      version: '1.0.0',
      disclaimer: DIGITAL_TWIN_SCIENTIFIC_DISCLAIMER,
      presets: DIGITAL_TWIN_STUDY_PRESETS.map((p) => ({
        id: p.id,
        label: p.label,
        region: p.region,
        studyArea: p.studyArea,
        drainageOrigin: p.drainageOrigin,
        description: p.description,
      })),
      dependencies: deps,
      timestamp: new Date().toISOString(),
    });
  });

  router.get(
    '/dependencies',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const paramFilter = typeof req.query.parameter === 'string' ? req.query.parameter : undefined;
      res.json({
        ok: true,
        f04Watersheds: repo.listF04WatershedOptions(50),
        f03Runs: repo.listF03RunOptions(50),
        f05Measurements: repo.listF05NonRejectedWaterMeasurements({ parameter: paramFilter, limit: 200 }),
      });
    },
  );

  // --------------------------------------------------------------------------
  // Run & Comparison & Export Endpoints (declared before /:id wildcard)
  // --------------------------------------------------------------------------
  router.post(
    '/digital-twin/run',
    auth.authenticate,
    auth.requireVerifiedEmail,
    createRateLimitMiddleware(runLimiter),
    async (req: Request, res: Response) => {
      try {
        const p = req.principal!;
        const modelId = String(req.body?.modelId || '').trim();
        const scenarioId = String(req.body?.scenarioId || '').trim();
        if (!isValidId(modelId) || !isValidId(scenarioId)) {
          res.status(400).json({ ok: false, error: { code: 'INVALID_IDS', message: 'Valid modelId and scenarioId are required.' } });
          return;
        }
        const model = repo.getModel(modelId);
        if (!model) {
          res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Watershed model not found.' } });
          return;
        }
        if (!service.canModifyModel(model, p.uid, p.roles)) {
          res.status(403).json({
            ok: false,
            error: { code: 'FORBIDDEN_MODEL_ACCESS', message: 'You do not have permission to execute runs on this model.' },
          });
          return;
        }

        const run = await service.executeDigitalTwinRun({
          modelId,
          scenarioId,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          clonedFromRunId: typeof req.body?.clonedFromRunId === 'string' ? req.body.clonedFromRunId : null,
          randomSeed: typeof req.body?.randomSeed === 'number' ? req.body.randomSeed : null,
        });

        const statusCode = run.status === 'FAILED' ? 422 : 201;
        res.status(statusCode).json({ ok: run.status !== 'FAILED', run });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'SIMULATION_REJECTED',
            message: err instanceof Error ? err.message : 'Simulation could not be started.',
          },
        });
      }
    },
  );

  router.get('/runs/recent', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeAll = p.roles.includes('admin') || p.roles.includes('reviewer');
    const runs = repo.listRecentRuns(p.uid, includeAll, 30);
    res.json({ ok: true, runs });
  });

  router.get('/runs/:runId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    if (!isValidId(req.params.runId)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid run ID.' } });
      return;
    }
    const run = repo.getRun(req.params.runId);
    if (!run) {
      res.status(404).json({ ok: false, error: { code: 'RUN_NOT_FOUND', message: 'Simulation run not found.' } });
      return;
    }
    const model = repo.getModel(run.modelId);
    if (!model || !service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN_RUN_ACCESS', message: 'Access denied to this simulation run.' } });
      return;
    }
    const events = repo.listRunEvents(run.id);
    const artifacts = repo.listOutputArtifacts(model.id).filter((a) => a.runId === run.id);
    res.json({ ok: true, run, events, artifacts });
  });

  router.post('/runs/:runId/cancel', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const run = repo.getRun(req.params.runId);
    if (!run) {
      res.status(404).json({ ok: false, error: { code: 'RUN_NOT_FOUND', message: 'Simulation run not found.' } });
      return;
    }
    const model = repo.getModel(run.modelId);
    if (!model || !service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the model owner or administrator can cancel this run.' } });
      return;
    }
    const updated = service.cancelRun(run.id, req.principal!.uid, req.principal!.displayName);
    res.json({ ok: true, run: updated });
  });

  router.get('/runs/:runId/logs', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const run = repo.getRun(req.params.runId);
    if (!run) {
      res.status(404).json({ ok: false, error: { code: 'RUN_NOT_FOUND', message: 'Run not found.' } });
      return;
    }
    const model = repo.getModel(run.modelId);
    if (!model || !service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, runId: run.id, events: repo.listRunEvents(run.id) });
  });

  router.get('/runs/:runId/results', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const run = repo.getRun(req.params.runId);
    if (!run) {
      res.status(404).json({ ok: false, error: { code: 'RUN_NOT_FOUND', message: 'Run not found.' } });
      return;
    }
    const model = repo.getModel(run.modelId);
    if (!model || !service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({
      ok: true,
      runId: run.id,
      status: run.status,
      results: run.results,
      massBalance: run.massBalance,
      warnings: run.warnings,
      limitations: run.limitations,
      provenance: run.provenance,
    });
  });

  router.post('/runs/:runId/export', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const run = repo.getRun(req.params.runId);
      if (!run) {
        res.status(404).json({ ok: false, error: { code: 'RUN_NOT_FOUND', message: 'Run not found.' } });
        return;
      }
      const model = repo.getModel(run.modelId);
      if (!model || !service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const fmtRaw = String(req.body?.format || 'JSON').toUpperCase();
      if (!['CSV', 'JSON', 'GEOJSON', 'PDF'].includes(fmtRaw)) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_FORMAT', message: 'Format must be CSV, JSON, GEOJSON, or PDF.' } });
        return;
      }
      const artifact = service.exportRunArtifact({
        runId: run.id,
        format: fmtRaw as 'CSV' | 'JSON' | 'GEOJSON' | 'PDF',
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
      });
      res.status(201).json({
        ok: true,
        artifact,
        downloadUrl: `/api/v1/models/exports/${artifact.id}`,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'EXPORT_ERROR', message: err instanceof Error ? err.message : 'Unable to generate export.' },
      });
    }
  });

  router.post('/compare', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const modelId = String(req.body?.modelId || '').trim();
      const baselineRunId = String(req.body?.baselineRunId || '').trim();
      const compareRunIds = Array.isArray(req.body?.compareRunIds) ? req.body.compareRunIds.map(String) : [];
      if (!isValidId(modelId) || !isValidId(baselineRunId)) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_REQUEST', message: 'Valid modelId and baselineRunId are required.' } });
        return;
      }
      const model = repo.getModel(modelId);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const comparison = service.compareRuns({
        modelId,
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        baselineRunId,
        compareRunIds,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
      });
      res.status(201).json({ ok: true, comparison });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'COMPARE_ERROR', message: err instanceof Error ? err.message : 'Comparison failed.' },
      });
    }
  });

  router.get('/exports/:artifactId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    if (!isValidId(req.params.artifactId)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid artifact ID.' } });
      return;
    }
    const artifact = repo.getOutputArtifact(req.params.artifactId);
    if (!artifact) {
      res.status(404).json({ ok: false, error: { code: 'ARTIFACT_NOT_FOUND', message: 'Export artifact not found.' } });
      return;
    }
    const model = repo.getModel(artifact.modelId);
    if (!model || !service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN_EXPORT', message: 'Access denied to this artifact.' } });
      return;
    }
    try {
      const bytes = repo.readArtifactBytesVerified(artifact);
      const safeName = artifact.fileName.replace(/["\\\r\n]/g, '');
      res.setHeader('Content-Type', artifact.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Artifact-Sha256', artifact.sha256);
      res.send(bytes);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'ARTIFACT_INTEGRITY_ERROR', message: err instanceof Error ? err.message : 'Unable to read artifact.' },
      });
    }
  });

  // --------------------------------------------------------------------------
  // Model Collection & CRUD
  // --------------------------------------------------------------------------
  router.get('/', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeAll = p.roles.includes('admin') || p.roles.includes('reviewer');
    const includeArchived = req.query.includeArchived === 'true';
    const models = repo.listModels({ ownerUid: p.uid, includeArchived, includeAll });
    res.json({ ok: true, models });
  });

  router.post('/', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const body = req.body ?? {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const studyArea = typeof body.studyArea === 'string' ? body.studyArea.trim() : '';
      if (name.length < 3 || studyArea.length < 2) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_MODEL', message: 'Model requires name (>= 3 chars) and studyArea (>= 2 chars).' },
        });
        return;
      }

      const created = await service.createWatershedModel({
        ownerUid: p.uid,
        ownerDisplay: p.displayName,
        workspaceId: typeof body.workspaceId === 'string' ? body.workspaceId : 'default',
        name,
        description: typeof body.description === 'string' ? body.description : '',
        studyArea,
        crsEpsg: typeof body.crsEpsg === 'number' ? body.crsEpsg : undefined,
        presetId: typeof body.presetId === 'string' ? body.presetId : undefined,
        f04AnalysisRunId: typeof body.f04AnalysisRunId === 'string' ? body.f04AnalysisRunId : null,
        f04WatershedId: typeof body.f04WatershedId === 'string' ? body.f04WatershedId : null,
        demDatasetId: typeof body.demDatasetId === 'string' ? body.demDatasetId : null,
        f03AnalysisRunId: typeof body.f03AnalysisRunId === 'string' ? body.f03AnalysisRunId : null,
        boundaryGeoJson: body.boundaryGeoJson ?? null,
        config: body.config ?? undefined,
        watershedSource: body.watershedSource,
        demSource: body.demSource,
        drainageOrigin: body.drainageOrigin,
      });

      res.status(201).json({
        ok: true,
        model: created.model,
        drainage: created.drainage,
        scenarios: repo.listScenarios(created.model.id),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'MODEL_CREATE_ERROR', message: err instanceof Error ? err.message : 'Unable to create model.' },
      });
    }
  });

  router.get('/:id', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    if (!isValidId(req.params.id)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid model ID.' } });
      return;
    }
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Watershed model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN_MODEL_ACCESS', message: 'Access denied to this watershed model.' } });
      return;
    }

    res.json({
      ok: true,
      model,
      drainage: repo.getDrainageBundle(model.id),
      datasets: repo.listInputDatasets(model.id),
      scenarios: repo.listScenarios(model.id),
      runs: repo.listRunsForModel(model.id),
      calibrations: repo.listCalibrationRuns(model.id),
      validations: repo.listValidationResults(model.id),
      comparisons: repo.listComparisons(model.id),
      artifacts: repo.listOutputArtifacts(model.id),
      auditEvents: repo.listAuditEvents(model.id, 40),
    });
  });

  router.patch('/:id', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Watershed model not found.' } });
      return;
    }
    if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the model owner or admin can update this model.' } });
      return;
    }
    const body = req.body ?? {};
    const nowIso = new Date().toISOString();
    const updated = {
      ...model,
      name: typeof body.name === 'string' && body.name.trim().length >= 3 ? body.name.trim() : model.name,
      description: typeof body.description === 'string' ? body.description.trim() : model.description,
      studyArea: typeof body.studyArea === 'string' && body.studyArea.trim() ? body.studyArea.trim() : model.studyArea,
      isArchived: typeof body.isArchived === 'boolean' ? body.isArchived : model.isArchived,
      config: body.config && typeof body.config === 'object' ? { ...model.config, ...body.config } : model.config,
      modelVersion: model.modelVersion + 1,
      updatedAt: nowIso,
    };
    repo.updateModel(updated);
    repo.appendAuditEvent({
      modelId: model.id,
      actorUid: req.principal!.uid,
      actorDisplay: req.principal!.displayName,
      action: 'WATERSHED_MODEL_UPDATED',
      detail: { modelVersion: updated.modelVersion, isArchived: updated.isArchived },
    });
    res.json({ ok: true, model: updated });
  });

  router.delete('/:id', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the model owner or admin can delete/archive this model.' } });
      return;
    }
    const runCount = repo.countRunsForModel(model.id);
    if (runCount > 0 && req.query.force !== 'true') {
      const archived = { ...model, isArchived: true, updatedAt: new Date().toISOString() };
      repo.updateModel(archived);
      repo.appendAuditEvent({
        modelId: model.id,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
        action: 'WATERSHED_MODEL_ARCHIVED',
        detail: { reason: 'Preserved historical simulation runs', runCount },
      });
      res.json({ ok: true, archived: true, model: archived });
      return;
    }
    repo.deleteModel(model.id);
    repo.appendAuditEvent({
      modelId: model.id,
      actorUid: req.principal!.uid,
      actorDisplay: req.principal!.displayName,
      action: 'WATERSHED_MODEL_DELETED',
      detail: { forced: req.query.force === 'true' },
    });
    res.json({ ok: true, deleted: true, modelId: model.id });
  });

  // --------------------------------------------------------------------------
  // Watershed, Drainage, Datasets & Scenarios
  // --------------------------------------------------------------------------
  router.get('/:id/watershed', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({
      ok: true,
      watershed: {
        f04AnalysisRunId: model.f04AnalysisRunId,
        f04WatershedId: model.f04WatershedId,
        demDatasetId: model.demDatasetId,
        crsEpsg: model.crsEpsg,
        boundaryGeoJson: model.boundaryGeoJson,
        provenance: model.provenance,
        spatialValidation: model.validationSummary.spatial ?? null,
      },
    });
  });

  router.post('/:id/watershed', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const f04WatershedId = typeof req.body?.f04WatershedId === 'string' ? req.body.f04WatershedId.trim() : '';
      if (f04WatershedId) {
        const result = await service.deriveDrainageFromF04(
          model,
          f04WatershedId,
          req.principal!.uid,
          req.principal!.displayName,
        );
        res.json({ ok: true, ...result });
        return;
      }

      if (req.body?.boundaryGeoJson) {
        const crsEpsg = Number(req.body.crsEpsg || model.crsEpsg || 4326);
        const spatial = await runPythonTwinOp<SpatialValidationResult>('validate_spatial', {
          crsEpsg,
          boundaryGeoJson: req.body.boundaryGeoJson,
          f04WatershedId: model.f04WatershedId,
          f04AnalysisRunId: model.f04AnalysisRunId,
          f03AnalysisRunId: model.f03AnalysisRunId,
        });
        const updated = {
          ...model,
          crsEpsg,
          boundaryGeoJson: req.body.boundaryGeoJson,
          validationSummary: { ...model.validationSummary, spatial },
          updatedAt: new Date().toISOString(),
        };
        repo.updateModel(updated);
        res.json({ ok: true, model: updated, spatial });
        return;
      }

      res.status(400).json({ ok: false, error: { code: 'INVALID_WATERSHED_UPDATE', message: 'Supply f04WatershedId or boundaryGeoJson.' } });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'WATERSHED_ERROR', message: err instanceof Error ? err.message : 'Unable to update watershed.' },
      });
    }
  });

  router.get('/:id/drainage', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, drainage: repo.getDrainageBundle(model.id) });
  });

  router.post('/:id/drainage', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const b = req.body ?? {};
      const out = await service.saveAndValidateDrainage({
        model,
        originType: b.originType || 'CONCEPTUAL_USER_NETWORK',
        name: String(b.name || `${model.name} Drainage`),
        nodes: Array.isArray(b.nodes) ? b.nodes : [],
        conduits: Array.isArray(b.conduits) ? b.conduits : [],
        subcatchments: Array.isArray(b.subcatchments) ? b.subcatchments : [],
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
      });
      res.status(out.validation.valid ? 200 : 422).json({ ok: out.validation.valid, ...out });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'DRAINAGE_ERROR', message: err instanceof Error ? err.message : 'Unable to save drainage.' },
      });
    }
  });

  router.post('/:id/drainage/validate', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const current = repo.getDrainageBundle(model.id);
      const validation = await runPythonTwinOp<DrainageValidationResult>('validate_drainage', {
        nodes: req.body?.nodes ?? current.nodes,
        conduits: req.body?.conduits ?? current.conduits,
        subcatchments: req.body?.subcatchments ?? current.subcatchments,
        originType: req.body?.originType ?? current.network?.originType ?? model.provenance.drainageOrigin,
      });
      res.json({ ok: validation.valid, validation });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'DRAINAGE_VALIDATE_ERROR', message: err instanceof Error ? err.message : 'Validation failed.' },
      });
    }
  });

  router.get('/:id/inputs', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, datasets: repo.listInputDatasets(model.id) });
  });

  router.post('/:id/rainfall/import', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const b = req.body ?? {};
      const dataset = await service.importRainfallDataset({
        model,
        ownerUid: req.principal!.uid,
        name: String(b.name || 'Imported Rainfall Series'),
        dataOriginLabel: b.dataOriginLabel || 'USER_PROVIDED_DATA',
        sourceDescription: String(b.sourceDescription || ''),
        unit: String(b.unit || 'mm/hr'),
        temporalResolutionMin: b.temporalResolutionMin ? Number(b.temporalResolutionMin) : null,
        timezone: typeof b.timezone === 'string' ? b.timezone : 'UTC',
        allowInterpolation: Boolean(b.allowInterpolation),
        csvText: typeof b.csvText === 'string' ? b.csvText : undefined,
        records: Array.isArray(b.records) ? b.records : undefined,
      });
      res.status(201).json({ ok: true, dataset });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'RAINFALL_IMPORT_ERROR', message: err instanceof Error ? err.message : 'Unable to import rainfall.' },
      });
    }
  });

  router.post('/:id/observations/import', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const b = req.body ?? {};
      const dataset = service.importObservationOrPollutantDataset({
        model,
        ownerUid: req.principal!.uid,
        kind: b.kind || 'OBSERVED_FLOW',
        name: String(b.name || 'Imported Observation Series'),
        dataOriginLabel: b.dataOriginLabel || 'USER_PROVIDED_DATA',
        sourceDescription: String(b.sourceDescription || ''),
        parameterCode: String(b.parameterCode || 'FLOW'),
        unit: String(b.unit || 'm3/s'),
        timezone: typeof b.timezone === 'string' ? b.timezone : 'UTC',
        csvText: typeof b.csvText === 'string' ? b.csvText : undefined,
        records: Array.isArray(b.records) ? b.records : undefined,
        f05MeasurementIds: Array.isArray(b.f05MeasurementIds) ? b.f05MeasurementIds : undefined,
      });
      res.status(201).json({ ok: true, dataset });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'OBSERVATION_IMPORT_ERROR', message: err instanceof Error ? err.message : 'Unable to import observations.' },
      });
    }
  });

  router.post('/:id/inputs/validate', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const drainage = repo.getDrainageBundle(model.id);
      const spatial = await runPythonTwinOp('validate_spatial', {
        crsEpsg: model.crsEpsg,
        boundaryGeoJson: model.boundaryGeoJson,
        f04WatershedId: model.f04WatershedId,
        f04AnalysisRunId: model.f04AnalysisRunId,
        f03AnalysisRunId: model.f03AnalysisRunId,
      });
      const drainageVal = await runPythonTwinOp<DrainageValidationResult>('validate_drainage', {
        nodes: drainage.nodes,
        conduits: drainage.conduits,
        subcatchments: drainage.subcatchments,
        originType: drainage.network?.originType ?? model.provenance.drainageOrigin,
      });
      const datasets = repo.listInputDatasets(model.id);
      const missing: string[] = [];
      if (!drainageVal.valid) missing.push(...drainageVal.errors);
      if (datasets.filter((d) => d.kind === 'RAINFALL').length === 0) {
        missing.push('No rainfall dataset imported (unless a scenario uses an explicit hypothetical test storm).');
      }
      res.json({
        ok: Boolean((spatial as { valid: boolean }).valid && drainageVal.valid),
        spatial,
        drainage: drainageVal,
        datasetCount: datasets.length,
        missingRequirements: missing,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATE_INPUTS_ERROR', message: err instanceof Error ? err.message : 'Validation failed.' },
      });
    }
  });

  router.get('/:id/scenarios', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, scenarios: repo.listScenarios(model.id) });
  });

  router.post('/:id/scenarios', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const b = req.body ?? {};
      const scen = service.saveOrUpdateScenario({
        model,
        ownerUid: req.principal!.uid,
        scenarioId: typeof b.scenarioId === 'string' ? b.scenarioId : undefined,
        name: String(b.name || 'Untitled Scenario'),
        scenarioType: b.scenarioType || 'ALTERNATIVE',
        parentScenarioId: b.parentScenarioId ?? null,
        description: b.description,
        rainfallDatasetId: b.rainfallDatasetId ?? null,
        pollutantDatasetId: b.pollutantDatasetId ?? null,
        parameterOverrides: b.parameterOverrides ?? {},
        interventions: Array.isArray(b.interventions) ? b.interventions : [],
        hypotheticalRainfall: b.hypotheticalRainfall ?? null,
        pollutantConfig: b.pollutantConfig ?? null,
        assumptions: Array.isArray(b.assumptions) ? b.assumptions : [],
      });
      res.status(201).json({ ok: true, scenario: scen });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'SCENARIO_SAVE_ERROR', message: err instanceof Error ? err.message : 'Unable to save scenario.' },
      });
    }
  });

  router.get('/:id/scenarios/:scenarioId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    const scenario = repo.getScenario(req.params.scenarioId);
    if (!scenario || scenario.modelId !== model.id) {
      res.status(404).json({ ok: false, error: { code: 'SCENARIO_NOT_FOUND', message: 'Scenario not found.' } });
      return;
    }
    res.json({ ok: true, scenario });
  });

  router.patch('/:id/scenarios/:scenarioId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const existing = repo.getScenario(req.params.scenarioId);
      if (!existing || existing.modelId !== model.id) {
        res.status(404).json({ ok: false, error: { code: 'SCENARIO_NOT_FOUND', message: 'Scenario not found.' } });
        return;
      }
      const b = req.body ?? {};
      const updated = service.saveOrUpdateScenario({
        model,
        ownerUid: existing.ownerUid,
        scenarioId: existing.id,
        name: typeof b.name === 'string' ? b.name : existing.name,
        scenarioType: b.scenarioType ?? existing.scenarioType,
        parentScenarioId: b.parentScenarioId !== undefined ? b.parentScenarioId : existing.parentScenarioId,
        description: b.description !== undefined ? b.description : existing.description,
        rainfallDatasetId: b.rainfallDatasetId !== undefined ? b.rainfallDatasetId : existing.rainfallDatasetId,
        pollutantDatasetId: b.pollutantDatasetId !== undefined ? b.pollutantDatasetId : existing.pollutantDatasetId,
        parameterOverrides: b.parameterOverrides !== undefined ? b.parameterOverrides : existing.parameterOverrides,
        interventions: b.interventions !== undefined ? b.interventions : existing.interventions,
        hypotheticalRainfall: b.hypotheticalRainfall !== undefined ? b.hypotheticalRainfall : existing.hypotheticalRainfall,
        pollutantConfig: b.pollutantConfig !== undefined ? b.pollutantConfig : existing.pollutantConfig,
        assumptions: b.assumptions !== undefined ? b.assumptions : existing.assumptions,
      });
      res.json({ ok: true, scenario: updated });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'SCENARIO_UPDATE_ERROR', message: err instanceof Error ? err.message : 'Unable to update scenario.' },
      });
    }
  });

  router.post('/:id/scenarios/:scenarioId/clone', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const existing = repo.getScenario(req.params.scenarioId);
      if (!existing || existing.modelId !== model.id) {
        res.status(404).json({ ok: false, error: { code: 'SCENARIO_NOT_FOUND', message: 'Scenario not found.' } });
        return;
      }
      const newName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim()
          : `${existing.name} (Clone)`;
      const cloned = service.cloneScenario(existing.id, newName, req.principal!.uid);
      res.status(201).json({ ok: true, scenario: cloned });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'CLONE_ERROR', message: err instanceof Error ? err.message : 'Unable to clone scenario.' },
      });
    }
  });

  // --------------------------------------------------------------------------
  // Calibration, Independent Validation, Comparisons & Model Reports
  // --------------------------------------------------------------------------
  router.post('/:id/calibration', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const b = req.body ?? {};
      const calibration = await service.runCalibration({
        modelId: model.id,
        scenarioId: String(b.scenarioId || ''),
        observationDatasetId: String(b.observationDatasetId || ''),
        targetVariable: b.targetVariable === 'MAX_NODE_DEPTH_M' ? 'MAX_NODE_DEPTH_M' : 'OUTFALL_FLOW_CMS',
        calibrateParameters: Array.isArray(b.calibrateParameters) ? b.calibrateParameters : ['curveNumberDelta', 'conduitRoughnessMultiplier'],
        calibrationPeriod: b.calibrationPeriod || { startIso: model.config.startIso, endIso: model.config.endIso },
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
      });
      res.status(201).json({ ok: true, calibration });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'CALIBRATION_ERROR', message: err instanceof Error ? err.message : 'Calibration failed.' },
      });
    }
  });

  router.get('/:id/calibration', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, calibrations: repo.listCalibrationRuns(model.id) });
  });

  router.get('/:id/calibration/:calId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    const cal = repo.getCalibrationRun(req.params.calId);
    if (!cal || cal.modelId !== model.id) {
      res.status(404).json({ ok: false, error: { code: 'CALIBRATION_NOT_FOUND', message: 'Calibration record not found.' } });
      return;
    }
    res.json({ ok: true, calibration: cal });
  });

  router.post('/:id/validation', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    try {
      const model = repo.getModel(req.params.id);
      if (!model) {
        res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
        return;
      }
      if (!service.canModifyModel(model, req.principal!.uid, req.principal!.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const b = req.body ?? {};
      const validation = await service.runIndependentValidation({
        modelId: model.id,
        scenarioId: String(b.scenarioId || ''),
        calibrationRunId: typeof b.calibrationRunId === 'string' ? b.calibrationRunId : null,
        observationDatasetId: String(b.observationDatasetId || ''),
        targetVariable: b.targetVariable === 'MAX_NODE_DEPTH_M' ? 'MAX_NODE_DEPTH_M' : 'OUTFALL_FLOW_CMS',
        validationPeriod: b.validationPeriod,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
      });
      res.status(201).json({ ok: true, validation });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: err instanceof Error ? err.message : 'Validation failed.' },
      });
    }
  });

  router.get('/:id/validation', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, validations: repo.listValidationResults(model.id) });
  });

  router.get('/:id/comparisons', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, comparisons: repo.listComparisons(model.id) });
  });

  router.get('/:id/reports', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({
      ok: true,
      artifacts: repo.listOutputArtifacts(model.id),
      comparisons: repo.listComparisons(model.id),
      runsCount: repo.countRunsForModel(model.id),
    });
  });

  router.post('/:id/reports', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const model = repo.getModel(req.params.id);
    if (!model) {
      res.status(404).json({ ok: false, error: { code: 'MODEL_NOT_FOUND', message: 'Model not found.' } });
      return;
    }
    if (!service.canAccessModel(model, req.principal!.uid, req.principal!.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    const runId = typeof req.body?.runId === 'string' ? req.body.runId : repo.listRunsForModel(model.id).find((r) => Boolean(r.results))?.id;
    if (!runId) {
      res.status(400).json({ ok: false, error: { code: 'NO_COMPLETED_RUN', message: 'No completed simulation run found for report generation.' } });
      return;
    }
    const fmt = String(req.body?.format || 'PDF').toUpperCase();
    const artifact = service.exportRunArtifact({
      runId,
      format: fmt === 'JSON' || fmt === 'CSV' || fmt === 'GEOJSON' ? fmt : 'PDF',
      actorUid: req.principal!.uid,
      actorDisplay: req.principal!.displayName,
    });
    res.status(201).json({
      ok: true,
      artifact,
      downloadUrl: `/api/v1/models/exports/${artifact.id}`,
    });
  });

  return router;
}
