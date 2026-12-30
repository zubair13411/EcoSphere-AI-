import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import type { Role } from '../../app/roles';
import type { BackendDatabase } from '../db';
import { createRateLimitMiddleware, SlidingWindowRateLimiter } from '../rateLimit';
import { LedgerService } from '../ledger/ledgerService';
import { ImpactRepository } from './impactRepository';
import { ImpactService } from './impactService';
import {
  BACI_SCIENTIFIC_DISCLAIMER,
  type ImpactEvaluationRecord,
  type ImpactSiteRecord,
  type InterventionRecord,
  type SiteAssignmentRecord,
  type StudyPeriodInput,
} from './impactTypes';

type AuthMiddlewareBundle = {
  authenticate: (req: Request, res: Response, next: () => void) => Promise<void> | void;
  requireVerifiedEmail: (req: Request, res: Response, next: () => void) => void;
  requireRoles: (roles: Role[]) => (req: Request, res: Response, next: () => void) => void;
};

function isValidId(raw: string): boolean {
  return raw.length >= 1 && raw.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(raw);
}

export function createImpactRouter(db: BackendDatabase, auth: AuthMiddlewareBundle): Router {
  const router = createRouter();
  const repo = new ImpactRepository(db);
  const service = new ImpactService(repo);
  const ledgerService = new LedgerService(db);

  const evalLimiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    keyPrefix: 'impact-baci-eval',
  });

  // --------------------------------------------------------------------------
  // Status & Readiness (public non-sensitive metadata)
  // --------------------------------------------------------------------------
  router.get('/status', async (_req: Request, res: Response) => {
    const status = await service.getStatusAndDependencies();
    res.json({
      ok: true,
      service: 'ecosphere-impact-baci-f07',
      version: '1.0.0',
      ...status,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/dashboard', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeAll = p.roles.includes('admin') || p.roles.includes('reviewer');
    res.json({
      ok: true,
      summary: repo.getDashboardSummary(p.uid, includeAll),
      dependencies: {
        f05: repo.getF05SummaryCounts(),
        f04WatershedsCount: repo.listF04Watersheds(50).length,
        f04ConnectivityCount: repo.listF04ConnectivityRuns(50).length,
        f03RunsCount: repo.listF03SatelliteRuns(50).length,
      },
    });
  });

  router.get('/dependencies', auth.authenticate, auth.requireVerifiedEmail, (_req: Request, res: Response) => {
    res.json({
      ok: true,
      f04Watersheds: repo.listF04Watersheds(50),
      f04ConnectivityRuns: repo.listF04ConnectivityRuns(50).map((c) => ({
        connectivityId: c.connectivityId,
        analysisRunId: c.analysisRunId,
        status: c.status,
        confidenceCategory: c.confidenceCategory,
      })),
      f03SatelliteRuns: repo.listF03SatelliteRuns(50),
      f05Summary: repo.getF05SummaryCounts(),
    });
  });

  // --------------------------------------------------------------------------
  // Interventions & Evidence
  // --------------------------------------------------------------------------
  router.get('/interventions', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeAll = p.roles.includes('admin') || p.roles.includes('reviewer');
    res.json({ ok: true, interventions: repo.listInterventions(p.uid, includeAll) });
  });

  router.post('/interventions', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const b = req.body ?? {};
    const title = String(b.title || '').trim();
    const interventionType = String(b.interventionType || 'OTHER').toUpperCase();
    if (!title || title.length < 3) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_TITLE', message: 'Intervention title must be at least 3 characters.' } });
      return;
    }
    const nowIso = new Date().toISOString();
    const rec: InterventionRecord = {
      id: `iv-${crypto.randomUUID().slice(0, 10)}`,
      ownerUid: p.uid,
      ownerDisplay: p.displayName,
      workspaceId: 'default',
      title,
      description: String(b.description || '').trim(),
      interventionType: interventionType as InterventionRecord['interventionType'],
      status: (['DRAFT', 'PLANNED', 'IMPLEMENTED', 'MONITORING', 'EVALUATED'].includes(String(b.status || '').toUpperCase())
        ? String(b.status).toUpperCase()
        : 'DRAFT') as InterventionRecord['status'],
      implementationStartAt: b.implementationStartAt ? String(b.implementationStartAt) : null,
      implementationEndAt: b.implementationEndAt ? String(b.implementationEndAt) : null,
      locationLabel: String(b.locationLabel || '').trim(),
      lat: typeof b.lat === 'number' && Number.isFinite(b.lat) ? b.lat : null,
      lng: typeof b.lng === 'number' && Number.isFinite(b.lng) ? b.lng : null,
      crsEpsg: Number(b.crsEpsg || 4326),
      boundaryGeoJson: b.boundaryGeoJson && typeof b.boundaryGeoJson === 'object' ? b.boundaryGeoJson : null,
      f04WatershedId: b.f04WatershedId ? String(b.f04WatershedId) : null,
      f04AnalysisRunId: b.f04AnalysisRunId ? String(b.f04AnalysisRunId) : null,
      f03AnalysisRunId: b.f03AnalysisRunId ? String(b.f03AnalysisRunId) : null,
      targetParameters: Array.isArray(b.targetParameters) ? b.targetParameters.map((x: unknown) => String(x).toLowerCase()) : [],
      expectedOutcomes: Array.isArray(b.expectedOutcomes) ? b.expectedOutcomes.map(String) : [],
      evidenceMetadata: b.evidenceMetadata && typeof b.evidenceMetadata === 'object' ? b.evidenceMetadata : {},
      version: 1,
      isArchived: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.runTransaction(() => {
      repo.saveIntervention(rec);
      repo.appendAuditEvent({
        id: `f07aud-${crypto.randomUUID().slice(0, 10)}`,
        evaluationId: null,
        interventionId: rec.id,
        actorUid: p.uid,
        actorDisplay: p.displayName,
        action: 'INTERVENTION_CREATED',
        detail: { title: rec.title, status: rec.status, interventionType: rec.interventionType },
        createdAt: nowIso,
      });
      ledgerService.recordIntegrationEvent(
        {
          idempotencyKey: `intervention:${rec.id}:v${rec.version}:CREATED`,
          eventType: 'INTERVENTION_CREATED',
          sourceType: 'intervention',
          sourceRecordId: rec.id,
          actorId: p.uid,
          actorRole: p.roles[0] || 'member',
          occurredAt: rec.implementationStartAt || nowIso,
          payload: {
            interventionId: rec.id,
            title: rec.title,
            interventionType: rec.interventionType,
            status: rec.status,
            version: rec.version,
          },
        },
        { insideTransaction: true },
      );
    });
    res.status(201).json({ ok: true, intervention: rec });
  });

  router.get('/interventions/:id', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const id = req.params.id;
    if (!isValidId(id)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid intervention ID.' } });
      return;
    }
    const rec = repo.getIntervention(id);
    if (!rec) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!service.canRead(rec.ownerUid, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied to this intervention.' } });
      return;
    }
    res.json({ ok: true, intervention: rec, evidence: repo.listInterventionEvidence(rec.id) });
  });

  router.post('/interventions/:id/evidence', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const rec = repo.getIntervention(req.params.id);
    if (!rec) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!service.canModify(rec.ownerUid, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Cannot add evidence to this intervention.' } });
      return;
    }
    const b = req.body ?? {};
    const title = String(b.title || '').trim();
    if (!title) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_TITLE', message: 'Evidence title is required.' } });
      return;
    }
    const ev = {
      id: `ivev-${crypto.randomUUID().slice(0, 10)}`,
      interventionId: rec.id,
      ownerUid: p.uid,
      evidenceType: String(b.evidenceType || 'DOCUMENT'),
      title,
      description: String(b.description || ''),
      sourceRef: b.sourceRef ? String(b.sourceRef) : null,
      capturedAt: b.capturedAt ? String(b.capturedAt) : null,
      sha256: b.sha256 ? String(b.sha256) : null,
      metadata: b.metadata && typeof b.metadata === 'object' ? b.metadata : {},
      createdAt: new Date().toISOString(),
    };
    db.runTransaction(() => {
      repo.saveInterventionEvidence(ev);
      ledgerService.recordIntegrationEvent(
        {
          idempotencyKey: `intervention:${rec.id}:evidence:${ev.id}`,
          eventType: 'INTERVENTION_UPDATED',
          sourceType: 'intervention',
          sourceRecordId: rec.id,
          actorId: p.uid,
          actorRole: p.roles[0] || 'member',
          occurredAt: ev.capturedAt || ev.createdAt,
          payload: {
            interventionId: rec.id,
            evidenceId: ev.id,
            evidenceType: ev.evidenceType,
            evidenceSha256: ev.sha256,
          },
        },
        { insideTransaction: true },
      );
    });
    res.status(201).json({ ok: true, evidence: ev });
  });

  router.patch('/interventions/:id/status', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const rec = repo.getIntervention(req.params.id);
    if (!rec) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Intervention not found.' } });
      return;
    }
    if (!service.canModify(rec.ownerUid, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the owner or an admin can update intervention status.' } });
      return;
    }
    const nextStatus = String(req.body?.status || '').toUpperCase();
    const allowed: Record<string, { eventType: 'INTERVENTION_APPROVED' | 'INTERVENTION_STARTED' | 'INTERVENTION_COMPLETED' | 'INTERVENTION_EVALUATED' | 'INTERVENTION_CANCELLED' | 'INTERVENTION_SUPERSEDED' | 'INTERVENTION_UPDATED'; stored: InterventionRecord['status'] }> = {
      PLANNED: { eventType: 'INTERVENTION_APPROVED', stored: 'PLANNED' },
      IMPLEMENTED: { eventType: 'INTERVENTION_STARTED', stored: 'IMPLEMENTED' },
      MONITORING: { eventType: 'INTERVENTION_UPDATED', stored: 'MONITORING' },
      COMPLETED: { eventType: 'INTERVENTION_COMPLETED', stored: 'EVALUATED' },
      EVALUATED: { eventType: 'INTERVENTION_EVALUATED', stored: 'EVALUATED' },
      CANCELLED: { eventType: 'INTERVENTION_CANCELLED', stored: 'ARCHIVED' },
      SUPERSEDED: { eventType: 'INTERVENTION_SUPERSEDED', stored: 'ARCHIVED' },
    };
    const mapping = allowed[nextStatus];
    if (!mapping) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_STATUS', message: 'Unsupported intervention lifecycle status.' } });
      return;
    }
    const nowIso = new Date().toISOString();
    const updated: InterventionRecord = {
      ...rec,
      status: mapping.stored,
      version: rec.version + 1,
      updatedAt: nowIso,
    };
    db.runTransaction(() => {
      repo.saveIntervention(updated);
      ledgerService.recordIntegrationEvent(
        {
          idempotencyKey: `intervention:${rec.id}:v${updated.version}:${mapping.eventType}`,
          eventType: mapping.eventType,
          sourceType: 'intervention',
          sourceRecordId: rec.id,
          actorId: p.uid,
          actorRole: p.roles[0] || 'member',
          occurredAt: nowIso,
          payload: {
            interventionId: rec.id,
            previousStatus: rec.status,
            requestedStatus: nextStatus,
            newStatus: updated.status,
            version: updated.version,
          },
        },
        { insideTransaction: true },
      );
    });
    res.json({ ok: true, intervention: updated });
  });

  // --------------------------------------------------------------------------
  // Monitoring Sites
  // --------------------------------------------------------------------------
  router.get('/sites', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeAll = p.roles.includes('admin') || p.roles.includes('reviewer');
    res.json({ ok: true, sites: repo.listSites(p.uid, includeAll) });
  });

  router.post('/sites', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const b = req.body ?? {};
    const siteCode = String(b.siteCode || '').trim().toUpperCase();
    const name = String(b.name || '').trim();
    if (!siteCode || !name) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_SITE', message: 'siteCode and name are required.' } });
      return;
    }
    const nowIso = new Date().toISOString();
    const site: ImpactSiteRecord = {
      id: `fsite-${crypto.randomUUID().slice(0, 10)}`,
      ownerUid: p.uid,
      workspaceId: 'default',
      siteCode,
      name,
      roleHint: (['TREATMENT', 'CONTROL', 'REFERENCE', 'UNASSIGNED'].includes(String(b.roleHint || '').toUpperCase())
        ? String(b.roleHint).toUpperCase()
        : 'UNASSIGNED') as ImpactSiteRecord['roleHint'],
      lat: typeof b.lat === 'number' && Number.isFinite(b.lat) ? b.lat : null,
      lng: typeof b.lng === 'number' && Number.isFinite(b.lng) ? b.lng : null,
      crsEpsg: Number(b.crsEpsg || 4326),
      watershedId: b.watershedId ? String(b.watershedId) : null,
      f04ConnectivityId: b.f04ConnectivityId ? String(b.f04ConnectivityId) : null,
      hydrologicalPosition: (['UPSTREAM', 'DOWNSTREAM', 'PAIRED_TRIBUTARY', 'INDEPENDENT_WATERSHED', 'WITHIN_INTERVENTION_ZONE', 'UNKNOWN'].includes(
        String(b.hydrologicalPosition || '').toUpperCase(),
      )
        ? String(b.hydrologicalPosition).toUpperCase()
        : 'UNKNOWN') as ImpactSiteRecord['hydrologicalPosition'],
      baselineCharacteristics: b.baselineCharacteristics && typeof b.baselineCharacteristics === 'object' ? b.baselineCharacteristics : {},
      landCoverSummary: String(b.landCoverSummary || ''),
      notes: String(b.notes || ''),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    try {
      repo.saveSite(site);
      res.status(201).json({ ok: true, site });
    } catch (err) {
      res.status(409).json({ ok: false, error: { code: 'DUPLICATE_SITE_CODE', message: err instanceof Error ? err.message : 'Site code already exists.' } });
    }
  });

  // --------------------------------------------------------------------------
  // Observation Datasets (CSV / manual / labeled synthetic test fixture)
  // --------------------------------------------------------------------------
  router.get('/datasets', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeAll = p.roles.includes('admin') || p.roles.includes('reviewer');
    res.json({ ok: true, datasets: repo.listDatasets(p.uid, includeAll) });
  });

  router.post('/datasets/import-csv', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const b = req.body ?? {};
      if (!b.name || !b.parameterCode || !b.originalUnit || !b.csvText) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_DATASET', message: 'name, parameterCode, originalUnit, and csvText are required.' },
        });
        return;
      }
      const ds = service.importCsvDataset({
        ownerUid: p.uid,
        name: String(b.name),
        parameterCode: String(b.parameterCode),
        originalUnit: String(b.originalUnit),
        canonicalUnit: b.canonicalUnit ? String(b.canonicalUnit) : undefined,
        csvText: String(b.csvText),
        isSyntheticTestData: Boolean(b.isSyntheticTestData),
        dataOriginLabel: b.dataOriginLabel ? String(b.dataOriginLabel) : undefined,
      });
      res.status(201).json({
        ok: true,
        dataset: { ...ds, records: undefined, preview: ds.records.slice(0, 10) },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'CSV_IMPORT_FAILED', message: err instanceof Error ? err.message : 'Failed to parse CSV dataset.' },
      });
    }
  });

  // --------------------------------------------------------------------------
  // BACI Evaluations
  // --------------------------------------------------------------------------
  router.get('/evaluations', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeAll = p.roles.includes('admin') || p.roles.includes('reviewer');
    const evals = repo.listEvaluations(p.uid, includeAll).map((e) => ({
      ...e,
      latestResult: e.latestResultId ? repo.getLatestResult(e.id) : null,
    }));
    res.json({ ok: true, evaluations: evals });
  });

  router.post(
    '/baci/evaluate',
    auth.authenticate,
    auth.requireVerifiedEmail,
    createRateLimitMiddleware(evalLimiter),
    async (req: Request, res: Response) => {
      try {
        const p = req.principal!;
        const b = req.body ?? {};
        const interventionId = String(b.interventionId || '').trim();
        const title = String(b.title || '').trim();
        const parameterCode = String(b.parameterCode || '').trim().toLowerCase();
        const canonicalUnit = String(b.canonicalUnit || '').trim();
        const studyPeriods = b.studyPeriods as StudyPeriodInput | undefined;
        const siteAssignmentsInput = Array.isArray(b.siteAssignments) ? b.siteAssignments : [];

        if (!interventionId || !title || !parameterCode || !studyPeriods) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'INVALID_EVALUATION',
              message: 'interventionId, title, parameterCode, and studyPeriods are required.',
            },
          });
          return;
        }

        const intervention = repo.getIntervention(interventionId);
        if (!intervention) {
          res.status(404).json({ ok: false, error: { code: 'INTERVENTION_NOT_FOUND', message: 'Intervention not found.' } });
          return;
        }
        if (!service.canModify(intervention.ownerUid, p.uid, p.roles)) {
          res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Cannot evaluate an intervention owned by another user.' } });
          return;
        }

        // Verify ownership on datasets referenced
        const datasetIds: string[] = Array.isArray(b.datasetIds) ? b.datasetIds.map(String) : [];
        for (const dsId of datasetIds) {
          const ds = repo.getDataset(dsId);
          if (!ds) {
            res.status(404).json({ ok: false, error: { code: 'DATASET_NOT_FOUND', message: `Dataset '${dsId}' not found.` } });
            return;
          }
          if (!service.canRead(ds.ownerUid, p.uid, p.roles)) {
            res.status(403).json({ ok: false, error: { code: 'FORBIDDEN_DATASET', message: `Access denied to dataset '${dsId}'.` } });
            return;
          }
        }

        const nowIso = new Date().toISOString();
        const evalId = `baci-${crypto.randomUUID().slice(0, 10)}`;
        const evalRec: ImpactEvaluationRecord = {
          id: evalId,
          interventionId,
          ownerUid: p.uid,
          ownerDisplay: p.displayName,
          workspaceId: 'default',
          title,
          description: String(b.description || ''),
          parameterCode,
          canonicalUnit,
          status: 'DRAFT',
          version: 1,
          parentEvaluationId: null,
          studyDesign: {
            studyPeriods,
            datasetIds,
            includeF05Canonical: Boolean(b.includeF05Canonical),
            f05SiteFilter: Array.isArray(b.f05SiteFilter) ? b.f05SiteFilter.map(String) : undefined,
            confounders: Array.isArray(b.confounders) ? b.confounders : [],
          },
          modelConfig: {
            preferredModel: String(b.preferredModel || 'AUTO').toUpperCase(),
            alpha: Number(b.alpha ?? 0.05),
            excludeWarnings: Boolean(b.excludeWarnings),
            excludeExpiredCalibration: Boolean(b.excludeExpiredCalibration),
            outlierMethod: (['NONE', 'IQR', 'ZSCORE'].includes(String(b.outlierMethod || 'NONE').toUpperCase())
              ? String(b.outlierMethod).toUpperCase()
              : 'NONE') as 'NONE' | 'IQR' | 'ZSCORE',
            outlierThreshold: Number(b.outlierThreshold ?? 1.5),
            timeSeriesFrequency: (['D', 'W', 'M', 'Q'].includes(String(b.timeSeriesFrequency || 'W').toUpperCase())
              ? String(b.timeSeriesFrequency).toUpperCase()
              : 'W') as 'D' | 'W' | 'M' | 'Q',
            nPermutations: Math.min(5000, Math.max(200, Number(b.nPermutations ?? 1000))),
            nBootstrap: Math.min(5000, Math.max(200, Number(b.nBootstrap ?? 1000))),
            runSensitivity: b.runSensitivity !== false,
            manualExcludeIds: Array.isArray(b.manualExcludeIds) ? b.manualExcludeIds.map(String) : [],
          },
          dataOriginSummary: 'PENDING',
          isSyntheticTestData: false,
          inputSnapshotSha256: '',
          randomSeed: Number(b.randomSeed ?? 42),
          engineName: 'ecosphere-baci-python',
          engineVersion: '1.0.0',
          f04ConnectivityId: b.f04ConnectivityId ? String(b.f04ConnectivityId) : null,
          f03AnalysisRunId: b.f03AnalysisRunId ? String(b.f03AnalysisRunId) : null,
          latestResultId: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const assignments: SiteAssignmentRecord[] = siteAssignmentsInput.map((sa: Record<string, unknown>) => ({
          id: `fsa-${crypto.randomUUID().slice(0, 10)}`,
          evaluationId: evalId,
          siteId: String(sa.siteId || ''),
          siteGroup: String(sa.siteGroup || '').toUpperCase() === 'TREATMENT' ? 'TREATMENT' : 'CONTROL',
          isPaired: Boolean(sa.isPaired),
          pairGroupKey: sa.pairGroupKey ? String(sa.pairGroupKey) : null,
          comparabilityScore: typeof sa.comparabilityScore === 'number' ? sa.comparabilityScore : null,
          comparabilityNotes: sa.comparabilityNotes && typeof sa.comparabilityNotes === 'object' ? (sa.comparabilityNotes as Record<string, unknown>) : {},
          spilloverRisk: 'UNKNOWN',
          f04Relationship: 'UNASSESSED',
          createdAt: nowIso,
        }));

        // Verify ownership & existence on assigned sites
        for (const a of assignments) {
          const site = repo.getSite(a.siteId);
          if (!site) {
            res.status(404).json({ ok: false, error: { code: 'SITE_NOT_FOUND', message: `Site '${a.siteId}' not found.` } });
            return;
          }
          if (!service.canRead(site.ownerUid, p.uid, p.roles)) {
            res.status(403).json({ ok: false, error: { code: 'FORBIDDEN_SITE', message: `Access denied to site '${a.siteId}'.` } });
            return;
          }
        }

        repo.saveEvaluation(evalRec);
        repo.replaceSiteAssignments(evalId, assignments);

        const periodsToSave = [
          {
            id: `fsp-${crypto.randomUUID().slice(0, 10)}`,
            periodRole: 'BEFORE',
            label: 'Pre-intervention baseline',
            startAt: studyPeriods.beforeStart,
            endAt: studyPeriods.beforeEnd,
            timezone: studyPeriods.timezone || 'UTC',
            seasonTag: studyPeriods.seasonTag || '',
            isExcluded: false,
            exclusionReason: null,
            createdAt: nowIso,
          },
          {
            id: `fsp-${crypto.randomUUID().slice(0, 10)}`,
            periodRole: 'AFTER',
            label: 'Post-intervention monitoring',
            startAt: studyPeriods.afterStart,
            endAt: studyPeriods.afterEnd,
            timezone: studyPeriods.timezone || 'UTC',
            seasonTag: studyPeriods.seasonTag || '',
            isExcluded: false,
            exclusionReason: null,
            createdAt: nowIso,
          },
          ...(studyPeriods.transitionPeriods ?? []).map((t) => ({
            id: `fsp-${crypto.randomUUID().slice(0, 10)}`,
            periodRole: 'TRANSITION',
            label: t.label || 'Transition period',
            startAt: t.startAt,
            endAt: t.endAt,
            timezone: studyPeriods.timezone || 'UTC',
            seasonTag: '',
            isExcluded: true,
            exclusionReason: t.reason || 'Excluded transition / implementation lag window',
            createdAt: nowIso,
          })),
        ];
        repo.replaceStudyPeriods(evalId, periodsToSave);

        const runOut = await service.runEvaluation({
          evaluationId: evalId,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          connectivityContextOverride: b.connectivityContextOverride,
        });

        res.status(201).json({ ok: true, ...runOut });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: { code: 'BACI_EVALUATION_FAILED', message: err instanceof Error ? err.message : 'BACI evaluation failed.' },
        });
      }
    },
  );

  router.get('/evaluations/:id', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const evalRec = repo.getEvaluation(req.params.id);
    if (!evalRec) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Evaluation not found.' } });
      return;
    }
    if (!service.canRead(evalRec.ownerUid, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied to this evaluation.' } });
      return;
    }
    const latestResult = repo.getLatestResult(evalRec.id);
    res.json({
      ok: true,
      evaluation: evalRec,
      intervention: repo.getIntervention(evalRec.interventionId),
      siteAssignments: repo.listSiteAssignments(evalRec.id).map((a) => ({ ...a, site: repo.getSite(a.siteId) })),
      result: latestResult,
      allResults: repo.listResults(evalRec.id),
      assumptions: repo.listAssumptions(evalRec.id, latestResult?.id ?? null),
      sensitivityRuns: repo.listSensitivityRuns(evalRec.id),
      history: repo.listHistoryEvents(evalRec.id),
      artifacts: repo.listArtifacts(evalRec.id),
      observations: latestResult ? repo.listObservationSelections(evalRec.id, latestResult.id) : [],
    });
  });

  router.get('/evaluations/:id/results', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const evalRec = repo.getEvaluation(req.params.id);
    if (!evalRec) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Evaluation not found.' } });
      return;
    }
    if (!service.canRead(evalRec.ownerUid, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, results: repo.listResults(evalRec.id) });
  });

  router.get('/evaluations/:id/assumptions', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const evalRec = repo.getEvaluation(req.params.id);
    if (!evalRec) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Evaluation not found.' } });
      return;
    }
    if (!service.canRead(evalRec.ownerUid, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    const latestResult = repo.getLatestResult(evalRec.id);
    res.json({ ok: true, assumptions: repo.listAssumptions(evalRec.id, latestResult?.id ?? null) });
  });

  router.get('/evaluations/:id/sensitivity', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const evalRec = repo.getEvaluation(req.params.id);
    if (!evalRec) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Evaluation not found.' } });
      return;
    }
    if (!service.canRead(evalRec.ownerUid, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, sensitivityRuns: repo.listSensitivityRuns(evalRec.id) });
  });

  router.post(
    '/evaluations/:id/recalculate',
    auth.authenticate,
    auth.requireVerifiedEmail,
    createRateLimitMiddleware(evalLimiter),
    async (req: Request, res: Response) => {
      try {
        const p = req.principal!;
        const evalRec = repo.getEvaluation(req.params.id);
        if (!evalRec) {
          res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Evaluation not found.' } });
          return;
        }
        if (!service.canModify(evalRec.ownerUid, p.uid, p.roles)) {
          res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the owner or an admin can recalculate this evaluation.' } });
          return;
        }
        const runOut = await service.runEvaluation({
          evaluationId: evalRec.id,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          recalculateFromSnapshot: true,
          overrideModelConfig: req.body?.modelConfig,
        });
        res.json({ ok: true, ...runOut });
      } catch (err) {
        res.status(400).json({ ok: false, error: { code: 'RECALCULATE_FAILED', message: err instanceof Error ? err.message : 'Recalculation failed.' } });
      }
    },
  );

  router.post('/evaluations/:id/report', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const evalRec = repo.getEvaluation(req.params.id);
      if (!evalRec) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Evaluation not found.' } });
        return;
      }
      if (!service.canRead(evalRec.ownerUid, p.uid, p.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
        return;
      }
      const rawFmt = String(req.body?.format || 'PDF').toUpperCase();
      if (!['CSV', 'JSON', 'PDF'].includes(rawFmt)) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_FORMAT', message: 'format must be CSV, JSON, or PDF.' } });
        return;
      }
      const artifact = service.generateArtifact({
        evaluation: evalRec,
        intervention: repo.getIntervention(evalRec.interventionId),
        format: rawFmt as 'CSV' | 'JSON' | 'PDF',
        actorUid: p.uid,
        actorDisplay: p.displayName,
      });
      res.status(201).json({ ok: true, artifact });
    } catch (err) {
      res.status(400).json({ ok: false, error: { code: 'REPORT_FAILED', message: err instanceof Error ? err.message : 'Report generation failed.' } });
    }
  });

  router.get('/artifacts/:artifactId/download', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const art = repo.getArtifact(req.params.artifactId);
    if (!art) {
      res.status(404).json({ ok: false, error: { code: 'ARTIFACT_NOT_FOUND', message: 'Report artifact not found.' } });
      return;
    }
    if (!service.canRead(art.ownerUid, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied to this artifact.' } });
      return;
    }
    const baseResolved = path.resolve(db.impactArtifactsDir);
    const fullPath = path.resolve(baseResolved, path.basename(art.safeStorageName));
    if (!fullPath.startsWith(baseResolved + path.sep) || !fs.existsSync(fullPath)) {
      res.status(404).json({ ok: false, error: { code: 'FILE_MISSING', message: 'Artifact file not found on server.' } });
      return;
    }
    res.setHeader('Content-Type', art.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${art.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Artifact-Sha256', art.sha256);
    res.sendFile(fullPath);
  });

  router.get('/audit-events', auth.authenticate, auth.requireVerifiedEmail, auth.requireRoles(['admin', 'reviewer']), (_req: Request, res: Response) => {
    res.json({ ok: true, auditEvents: repo.listAuditEvents(150) });
  });

  return router;
}
