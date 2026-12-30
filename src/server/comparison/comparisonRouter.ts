import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Role } from '../../app/roles';
import type { createAuthMiddleware } from '../authMiddleware';
import type { BackendDatabase } from '../db';
import { ImpactRepository } from '../impact/impactRepository';
import { LedgerService } from '../ledger/ledgerService';
import { createRateLimitMiddleware, SlidingWindowRateLimiter } from '../rateLimit';
import {
  assembleComparisonDataset,
  evaluateSiteComparability,
  formatComparisonDatasetCsv,
  getCanonicalUnitHint,
  haversineDistanceKm,
  normalizeParameterCode,
  normalizeThresholds,
  normalizeWeights,
  type HydrologyCheckInput,
  type InterventionExposureInput,
} from './comparisonEngine';
import { ComparisonRepository } from './comparisonRepository';
import {
  COMPARISON_RULE_VERSION,
  DEFAULT_COMPARABILITY_THRESHOLDS,
  DEFAULT_COMPARABILITY_WEIGHTS,
  F11_SCIENTIFIC_NOTICE,
  type CanonicalSiteSummary,
  type ComparisonAssessmentRecord,
  type ComparisonDatasetRecord,
  type ComparisonGroupRecord,
  type ComparisonSiteRole,
} from './comparisonTypes';

function isValidId(raw: string): boolean {
  return raw.length >= 1 && raw.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(raw);
}

function getPrimaryRole(roles: Role[]): string {
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('reviewer')) return 'reviewer';
  if (roles.includes('researcher')) return 'researcher';
  return 'member';
}

function canReadGroup(group: ComparisonGroupRecord, actorUid: string, roles: Role[]): boolean {
  if (group.ownerUid === actorUid) return true;
  return roles.includes('admin') || roles.includes('reviewer');
}

function canModifyGroup(group: ComparisonGroupRecord, actorUid: string, roles: Role[]): boolean {
  if (group.ownerUid === actorUid) return true;
  return roles.includes('admin');
}

function canReviewGroup(roles: Role[]): boolean {
  return roles.includes('reviewer') || roles.includes('admin');
}

export function createComparisonRouter(
  db: BackendDatabase,
  auth: ReturnType<typeof createAuthMiddleware>,
): Router {
  const router = Router();
  const repo = new ComparisonRepository(db);
  const impactRepo = new ImpactRepository(db);
  const ledgerService = new LedgerService(db);

  const computeLimiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: 'f11-comparison-compute',
  });

  const optionalAuth = (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next();
      return;
    }
    auth.authenticate(req, res, next);
  };

  function resolveHydrologyContext(
    group: ComparisonGroupRecord,
    treatmentSite: CanonicalSiteSummary | null,
    candidateSite: CanonicalSiteSummary,
  ): HydrologyCheckInput {
    const connId = group.f04ConnectivityId || candidateSite.f04ConnectivityId || treatmentSite?.f04ConnectivityId || null;
    const sharesWatershed = Boolean(
      treatmentSite?.watershedId &&
        candidateSite.watershedId &&
        treatmentSite.watershedId === candidateSite.watershedId,
    );
    const pos = (candidateSite.hydrologicalPosition || 'UNKNOWN').toUpperCase();
    let isDownstream = pos === 'DOWNSTREAM';
    let hasF04Record = false;
    let detail = '';

    if (connId) {
      const f04 = impactRepo.getF04ConnectivityById(connId);
      if (f04) {
        hasF04Record = true;
        const payload = f04.payload ?? {};
        const downstreamIds = Array.isArray(payload.downstreamSiteIds)
          ? payload.downstreamSiteIds.map(String)
          : Array.isArray(payload.downstream_site_ids)
            ? payload.downstream_site_ids.map(String)
            : [];
        const pairs = Array.isArray(payload.relationships) ? payload.relationships : [];
        if (downstreamIds.includes(candidateSite.siteId) || downstreamIds.includes(candidateSite.siteCode)) {
          isDownstream = true;
        }
        for (const rel of pairs) {
          if (rel && typeof rel === 'object') {
            const r = rel as Record<string, unknown>;
            const fromId = String(r.fromSiteId || r.from || '');
            const toId = String(r.toSiteId || r.to || '');
            const relation = String(r.relationship || r.type || '').toUpperCase();
            if (
              treatmentSite &&
              (fromId === treatmentSite.siteId || fromId === treatmentSite.siteCode) &&
              (toId === candidateSite.siteId || toId === candidateSite.siteCode) &&
              relation.includes('DOWNSTREAM')
            ) {
              isDownstream = true;
            }
          }
        }
        detail = isDownstream
          ? `F04 connectivity run '${connId}' indicates downstream pathway from treatment site to '${candidateSite.siteId}'.`
          : `F04 connectivity run '${connId}' (${f04.confidenceCategory}) shows no downstream spillover path to '${candidateSite.siteId}'.`;
      }
    }

    if (!detail && isDownstream) {
      detail = `Candidate site declares hydrologicalPosition='DOWNSTREAM' relative to treatment zone.`;
    } else if (!detail && sharesWatershed) {
      detail = `Sites share watershed '${candidateSite.watershedId}'; link an F04 connectivity run to verify flow direction.`;
    }

    return {
      connectivityId: connId,
      hasF04ConnectivityRecord: hasF04Record,
      isCandidateDownstreamOfTreatment: isDownstream,
      sharesWatershed,
      candidateHydrologicalPosition: pos,
      relationshipDetail: detail,
    };
  }

  function resolveExposureContext(
    group: ComparisonGroupRecord,
    candidateSite: CanonicalSiteSummary,
    hydrology: HydrologyCheckInput,
  ): InterventionExposureInput {
    const pos = (candidateSite.hydrologicalPosition || '').toUpperCase();
    let inZone = pos === 'WITHIN_INTERVENTION_ZONE';
    let potentialSpillover = hydrology.sharesWatershed && pos !== 'UPSTREAM' && pos !== 'INDEPENDENT_WATERSHED';
    const linkedTitles: string[] = [];

    if (group.interventionId) {
      const iv = impactRepo.getIntervention(group.interventionId);
      if (iv) {
        if (inZone) linkedTitles.push(iv.title);
        if (
          iv.lat !== null &&
          iv.lng !== null &&
          candidateSite.lat !== null &&
          candidateSite.lng !== null
        ) {
          const distKm = haversineDistanceKm(iv.lat, iv.lng, candidateSite.lat, candidateSite.lng);
          if (distKm < 0.25) {
            inZone = true;
            if (!linkedTitles.includes(iv.title)) linkedTitles.push(iv.title);
          } else if (distKm < 1.0 && !inZone) {
            potentialSpillover = true;
            if (!linkedTitles.includes(iv.title)) linkedTitles.push(iv.title);
          }
        }
        if (iv.f04WatershedId && candidateSite.watershedId && iv.f04WatershedId === candidateSite.watershedId && pos !== 'UPSTREAM') {
          potentialSpillover = true;
        }
      }
    }

    const exposureDetail = inZone
      ? `Candidate falls inside intervention exposure zone (${linkedTitles.join(', ') || 'within intervention zone'}).`
      : potentialSpillover
        ? `Candidate may experience indirect exposure (${linkedTitles.join(', ') || 'shared watershed'}). Human review required.`
        : 'No direct intervention exposure overlap detected.';

    return {
      candidateInInterventionZone: inZone,
      linkedInterventionTitles: linkedTitles,
      potentialSpillover,
      exposureDetail,
    };
  }

  // --------------------------------------------------------------------------
  // Public Status & Notice
  // --------------------------------------------------------------------------
  router.get('/status', optionalAuth, (_req: Request, res: Response) => {
    const f05 = impactRepo.getF05SummaryCounts();
    const f04Watersheds = impactRepo.listF04Watersheds(50);
    const f04Connectivity = impactRepo.listF04ConnectivityRuns(50);
    const allSites = repo.listCanonicalSites({ includeRestricted: false });
    res.json({
      ok: true,
      service: 'ecosphere-comparison-engine-f11',
      version: COMPARISON_RULE_VERSION,
      officialRoadmapRef: 'F11 Comparison Engine (referenced by F07 BACI /api/v1/impact/status)',
      notice: F11_SCIENTIFIC_NOTICE,
      defaults: {
        thresholds: DEFAULT_COMPARABILITY_THRESHOLDS,
        weights: DEFAULT_COMPARABILITY_WEIGHTS,
      },
      dependencies: {
        canonicalSites: { available: true, publicCount: allSites.length },
        f05Measurements: { available: true, ...f05 },
        f04Watersheds: { available: f04Watersheds.length > 0, count: f04Watersheds.length },
        f04Connectivity: { available: f04Connectivity.length > 0, count: f04Connectivity.length },
        f07BaciIntegration: { available: true, route: '/app/impact/baci' },
        f08EvidenceLedger: { available: true, sourceType: 'comparison_dataset' },
      },
      timestamp: new Date().toISOString(),
    });
  });

  // --------------------------------------------------------------------------
  // Dashboard & Dependencies
  // --------------------------------------------------------------------------
  router.get('/dashboard', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeAll = canReviewGroup(p.roles);
    res.json({
      ok: true,
      summary: repo.getDashboardSummary(p.uid, includeAll),
      dependencies: {
        f05: impactRepo.getF05SummaryCounts(),
        f04Watersheds: impactRepo.listF04Watersheds(50),
        f04ConnectivityRuns: impactRepo.listF04ConnectivityRuns(50).map((c) => ({
          connectivityId: c.connectivityId,
          analysisRunId: c.analysisRunId,
          status: c.status,
          confidenceCategory: c.confidenceCategory,
        })),
        interventions: impactRepo.listInterventions(p.uid, includeAll).map((i) => ({
          id: i.id,
          title: i.title,
          status: i.status,
          f04WatershedId: i.f04WatershedId,
        })),
      },
    });
  });

  // --------------------------------------------------------------------------
  // Monitoring-Site Explorer (Canonical Sites)
  // --------------------------------------------------------------------------
  router.get('/sites', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeRestricted = p.roles.includes('admin') || p.roles.includes('researcher') || p.roles.includes('reviewer');
    const sites = repo.listCanonicalSites({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      region: typeof req.query.region === 'string' ? req.query.region : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      watershedId: typeof req.query.watershedId === 'string' ? req.query.watershedId : undefined,
      parameter: typeof req.query.parameter === 'string' ? req.query.parameter : undefined,
      includeRestricted,
    });
    res.json({
      ok: true,
      sites,
      total: sites.length,
      missingCoordinatesCount: sites.filter((s) => s.lat === null || s.lng === null).length,
    });
  });

  router.get('/sites/:siteId/measurements', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const siteId = req.params.siteId;
    if (!isValidId(siteId)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_SITE_ID', message: 'Invalid site identifier.' } });
      return;
    }
    const parameter = typeof req.query.parameter === 'string' && req.query.parameter.trim() ? req.query.parameter.trim() : undefined;
    const measurements = repo.queryCanonicalMeasurements({
      siteIds: [siteId],
      parameter,
      fromIso: typeof req.query.from === 'string' ? req.query.from : undefined,
      toIso: typeof req.query.to === 'string' ? req.query.to : undefined,
      limit: Math.min(500, Math.max(1, Number(req.query.limit ?? 100))),
    });
    res.json({ ok: true, siteId, count: measurements.length, measurements });
  });

  // --------------------------------------------------------------------------
  // Comparison Groups CRUD
  // --------------------------------------------------------------------------
  router.get('/groups', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const includeAll = canReviewGroup(p.roles);
    const groups = repo.listGroups(p.uid, includeAll).map((g) => ({
      ...g,
      siteCount: repo.listGroupSites(g.id).length,
      datasetCount: repo.listDatasets(g.id).length,
      latestDatasetStatus: repo.listDatasets(g.id)[0]?.status ?? null,
    }));
    res.json({ ok: true, groups });
  });

  router.post('/groups', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const name = String(b.name || '').trim();
    const parameterCode = normalizeParameterCode(String(b.parameterCode || ''));
    const beforeStart = String(b.beforeStart || '').trim();
    const beforeEnd = String(b.beforeEnd || '').trim();
    const afterStart = String(b.afterStart || '').trim();
    const afterEnd = String(b.afterEnd || '').trim();

    if (name.length < 3) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_NAME', message: 'Group name must be at least 3 characters.' } });
      return;
    }
    if (!parameterCode) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_PARAMETER', message: 'Target parameterCode is required.' } });
      return;
    }
    const bsMs = Date.parse(beforeStart);
    const beMs = Date.parse(beforeEnd);
    const asMs = Date.parse(afterStart);
    const aeMs = Date.parse(afterEnd);
    if ([bsMs, beMs, asMs, aeMs].some((x) => Number.isNaN(x))) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_DATES', message: 'Valid ISO timestamps required for beforeStart, beforeEnd, afterStart, and afterEnd.' } });
      return;
    }
    if (bsMs >= beMs || asMs >= aeMs) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_WINDOW_ORDER', message: 'Window start must precede window end.' } });
      return;
    }
    if (beMs > asMs) {
      res.status(400).json({ ok: false, error: { code: 'OVERLAPPING_WINDOWS', message: 'BEFORE window must end at or before AFTER window begins.' } });
      return;
    }

    const nowIso = new Date().toISOString();
    const group: ComparisonGroupRecord = {
      id: `cmpg-${crypto.randomUUID().slice(0, 10)}`,
      ownerUid: p.uid,
      ownerDisplay: p.displayName,
      name,
      description: String(b.description || '').trim(),
      studyRef: String(b.studyRef || '').trim(),
      interventionId: b.interventionId ? String(b.interventionId) : null,
      objective: String(b.objective || '').trim(),
      parameterCode,
      canonicalUnit: String(b.canonicalUnit || getCanonicalUnitHint(parameterCode, '')).trim(),
      beforeStart: new Date(bsMs).toISOString(),
      beforeEnd: new Date(beMs).toISOString(),
      afterStart: new Date(asMs).toISOString(),
      afterEnd: new Date(aeMs).toISOString(),
      timezone: String(b.timezone || 'UTC'),
      f04ConnectivityId: b.f04ConnectivityId ? String(b.f04ConnectivityId) : null,
      inclusionCriteria: b.inclusionCriteria && typeof b.inclusionCriteria === 'object' ? (b.inclusionCriteria as Record<string, unknown>) : {},
      thresholds: normalizeThresholds(b.thresholds as Partial<ComparisonGroupRecord['thresholds']>),
      weights: normalizeWeights(b.weights as Partial<ComparisonGroupRecord['weights']>),
      status: 'DRAFT', // Server always enforces initial DRAFT status
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.runTransaction(() => {
      repo.saveGroup(group);
      repo.appendAuditEvent({
        groupId: group.id,
        datasetId: null,
        actorUid: p.uid,
        actorDisplay: p.displayName,
        action: 'GROUP_CREATED',
        detail: { name: group.name, parameterCode: group.parameterCode, canonicalUnit: group.canonicalUnit },
        createdAt: nowIso,
      });
    });

    res.status(201).json({ ok: true, group });
  });

  router.get('/groups/:groupId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const group = repo.getGroup(req.params.groupId);
    if (!group) {
      res.status(404).json({ ok: false, error: { code: 'GROUP_NOT_FOUND', message: 'Comparison group not found.' } });
      return;
    }
    if (!canReadGroup(group, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied to this comparison group.' } });
      return;
    }
    const sites = repo.listGroupSites(group.id);
    const currentAssessments = repo.listAssessments(group.id, true);
    const allAssessments = repo.listAssessments(group.id, false);
    const datasets = repo.listDatasets(group.id);
    const reviews = repo.listReviews(group.id);

    res.json({
      ok: true,
      group,
      sites,
      currentAssessments,
      assessmentHistoryCount: allAssessments.length,
      datasets: datasets.map((d) => ({
        ...d,
        includedCount: d.includedRefs.length,
        excludedCount: d.excludedRefs.length,
      })),
      reviews,
    });
  });

  router.post('/groups/:groupId/sites', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const group = repo.getGroup(req.params.groupId);
    if (!group) {
      res.status(404).json({ ok: false, error: { code: 'GROUP_NOT_FOUND', message: 'Comparison group not found.' } });
      return;
    }
    if (!canModifyGroup(group, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the group owner or admin can modify sites.' } });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    const siteId = String(b.siteId || '').trim();
    const rawRole = String(b.siteRole || 'CANDIDATE_COMPARISON').toUpperCase();
    const allowedRoles: ComparisonSiteRole[] = ['TREATMENT', 'CANDIDATE_COMPARISON'];
    if (!siteId) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_SITE_ID', message: 'siteId is required.' } });
      return;
    }
    // Never let callers directly inject APPROVED_COMPARISON without review
    const siteRole: ComparisonSiteRole = allowedRoles.includes(rawRole as ComparisonSiteRole)
      ? (rawRole as ComparisonSiteRole)
      : 'CANDIDATE_COMPARISON';

    const canonical = repo.getCanonicalSiteById(siteId, true);
    if (!canonical) {
      res.status(404).json({ ok: false, error: { code: 'SITE_NOT_FOUND', message: `Canonical site '${siteId}' was not found.` } });
      return;
    }

    const nowIso = new Date().toISOString();
    const assoc = {
      id: `cmps-${crypto.randomUUID().slice(0, 10)}`,
      groupId: group.id,
      siteId: canonical.siteId,
      sourceEntity: canonical.sourceEntity,
      siteName: canonical.name,
      siteRole,
      addedByUid: p.uid,
      notes: String(b.notes || '').trim(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.runTransaction(() => {
      repo.upsertGroupSite(assoc);
      repo.appendAuditEvent({
        groupId: group.id,
        datasetId: null,
        actorUid: p.uid,
        actorDisplay: p.displayName,
        action: 'SITE_ADDED',
        detail: { siteId: assoc.siteId, siteRole: assoc.siteRole, sourceEntity: assoc.sourceEntity },
        createdAt: nowIso,
      });
    });

    res.status(201).json({ ok: true, groupSite: assoc });
  });

  router.delete('/groups/:groupId/sites/:siteId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const group = repo.getGroup(req.params.groupId);
    if (!group) {
      res.status(404).json({ ok: false, error: { code: 'GROUP_NOT_FOUND', message: 'Comparison group not found.' } });
      return;
    }
    if (!canModifyGroup(group, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      return;
    }
    if (group.status === 'APPROVED') {
      res.status(409).json({ ok: false, error: { code: 'GROUP_APPROVED', message: 'Approved groups cannot remove sites; create a new version instead.' } });
      return;
    }
    const removed = repo.removeGroupSite(group.id, req.params.siteId);
    if (!removed) {
      res.status(404).json({ ok: false, error: { code: 'SITE_NOT_IN_GROUP', message: 'Site not found in this group.' } });
      return;
    }
    res.json({ ok: true, removedSiteId: req.params.siteId });
  });

  // --------------------------------------------------------------------------
  // Explainable 8-Dimension Comparability Assessment (strictly server-computed!)
  // --------------------------------------------------------------------------
  router.post(
    '/groups/:groupId/assess',
    auth.authenticate,
    auth.requireVerifiedEmail,
    createRateLimitMiddleware(computeLimiter),
    (req: Request, res: Response) => {
      const p = req.principal!;
      const group = repo.getGroup(req.params.groupId);
      if (!group) {
        res.status(404).json({ ok: false, error: { code: 'GROUP_NOT_FOUND', message: 'Comparison group not found.' } });
        return;
      }
      if (!canModifyGroup(group, p.uid, p.roles) && !canReviewGroup(p.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
        return;
      }

      const groupSites = repo.listGroupSites(group.id);
      const treatmentAssoc = groupSites.find((s) => s.siteRole === 'TREATMENT') ?? null;
      const candidateAssocs = groupSites.filter((s) => s.siteRole !== 'TREATMENT');
      if (candidateAssocs.length === 0) {
        res.status(400).json({ ok: false, error: { code: 'NO_CANDIDATES', message: 'Add at least one candidate comparison site before running assessment.' } });
        return;
      }

      const treatmentCanonical = treatmentAssoc ? repo.getCanonicalSiteById(treatmentAssoc.siteId, true) : null;
      const treatmentMeasurements = treatmentCanonical
        ? repo.queryCanonicalMeasurements({
            siteIds: [treatmentCanonical.siteId, treatmentCanonical.siteCode],
            parameter: group.parameterCode,
            limit: 3000,
          })
        : [];

      const nowIso = new Date().toISOString();
      const createdAssessments: ComparisonAssessmentRecord[] = [];

      // Explicitly ignore any client-supplied aggregateScore / eligibilityStatus / disqualifiers!
      db.runTransaction(() => {
        for (const ca of candidateAssocs) {
          const candidateCanonical = repo.getCanonicalSiteById(ca.siteId, true);
          if (!candidateCanonical) continue;

          // Fetch ALL measurements for this candidate (without pre-filtering parameter!) so
          // incompatible parameters or unsupported units are surfaced honestly as disqualifiers!
          const allCandMeasurements = repo.queryCanonicalMeasurements({
            siteIds: [candidateCanonical.siteId, candidateCanonical.siteCode],
            limit: 3000,
          });
          // Prefer parameter-matched records if present alongside others; otherwise inspect all to detect incompatibility
          const paramMatched = allCandMeasurements.filter((m) => normalizeParameterCode(m.parameter) === normalizeParameterCode(group.parameterCode));
          const evalPool = paramMatched.length > 0 ? paramMatched : allCandMeasurements;

          const hydrology = resolveHydrologyContext(group, treatmentCanonical, candidateCanonical);
          const exposure = resolveExposureContext(group, candidateCanonical, hydrology);
          const out = evaluateSiteComparability({
            group,
            treatmentSite: treatmentCanonical,
            candidateSite: candidateCanonical,
            candidateMeasurements: evalPool,
            treatmentMeasurements,
            hydrology,
            exposure,
          });

          const nextVersion = repo.getNextAssessmentVersion(group.id, candidateCanonical.siteId);
          const rec = {
            id: `cmpa-${crypto.randomUUID().slice(0, 10)}`,
            groupId: group.id,
            siteId: candidateCanonical.siteId,
            treatmentSiteId: treatmentCanonical?.siteId ?? null,
            assessmentVersion: nextVersion,
            scoringModelVersion: COMPARISON_RULE_VERSION,
            aggregateScore: out.aggregateScore,
            effectiveWeightSum: out.effectiveWeightSum,
            eligibilityStatus: out.eligibilityStatus,
            baselineEvidenceStatus: out.baselineEvidenceStatus,
            disqualifiers: out.disqualifiers,
            dimensions: out.dimensions,
            thresholds: group.thresholds,
            weights: group.weights,
            warnings: out.warnings,
            missingInformation: out.missingInformation,
            assessedByUid: p.uid,
            assessedAt: nowIso,
            isCurrent: true,
          };
          repo.saveAssessment(rec);
          createdAssessments.push(rec);
        }

        repo.appendAuditEvent({
          groupId: group.id,
          datasetId: null,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'ASSESSMENT_EXECUTED',
          detail: {
            assessedSites: createdAssessments.length,
            outcomes: createdAssessments.map((a) => ({ siteId: a.siteId, status: a.eligibilityStatus, score: a.aggregateScore })),
          },
          createdAt: nowIso,
        });
      });

      res.status(201).json({ ok: true, assessments: createdAssessments });
    },
  );

  // --------------------------------------------------------------------------
  // Dataset Assembly (Zero measurement duplication, reproducible SHA-256)
  // --------------------------------------------------------------------------
  router.post(
    '/groups/:groupId/datasets/assemble',
    auth.authenticate,
    auth.requireVerifiedEmail,
    createRateLimitMiddleware(computeLimiter),
    (req: Request, res: Response) => {
      const p = req.principal!;
      const group = repo.getGroup(req.params.groupId);
      if (!group) {
        res.status(404).json({ ok: false, error: { code: 'GROUP_NOT_FOUND', message: 'Comparison group not found.' } });
        return;
      }
      if (!canModifyGroup(group, p.uid, p.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the group owner or admin can assemble datasets.' } });
        return;
      }

      const b = (req.body ?? {}) as Record<string, unknown>;
      const groupSites = repo.listGroupSites(group.id);
      const treatmentSiteIds = groupSites.filter((s) => s.siteRole === 'TREATMENT').map((s) => s.siteId);
      const candidateSiteIds = Array.isArray(b.comparisonSiteIds)
        ? (b.comparisonSiteIds as unknown[]).map(String).filter((id) => groupSites.some((gs) => gs.siteId === id && gs.siteRole !== 'TREATMENT'))
        : groupSites.filter((s) => s.siteRole !== 'TREATMENT' && s.siteRole !== 'REJECTED_COMPARISON').map((s) => s.siteId);

      if (treatmentSiteIds.length === 0 || candidateSiteIds.length === 0) {
        res.status(400).json({
          ok: false,
          error: { code: 'INCOMPLETE_SITES', message: 'Both a treatment site and at least one comparison site are required to assemble a dataset.' },
        });
        return;
      }

      const currentAssessments = repo.listAssessments(group.id, true);
      const allSites = Array.from(new Set([...treatmentSiteIds, ...candidateSiteIds]));
      const queryIds = new Set<string>();
      for (const sid of allSites) {
        queryIds.add(sid);
        const c = repo.getCanonicalSiteById(sid, true);
        if (c?.siteCode) queryIds.add(c.siteCode);
      }

      const measurements = repo.queryCanonicalMeasurements({
        siteIds: Array.from(queryIds),
        limit: 5000,
      });

      // Map any device/siteCode back to canonical group siteId for clean matching
      const aliasToGroupSite = new Map<string, string>();
      for (const sid of allSites) {
        aliasToGroupSite.set(sid, sid);
        const c = repo.getCanonicalSiteById(sid, true);
        if (c) aliasToGroupSite.set(c.siteCode, sid);
      }
      const normalizedMeasurements = measurements.map((m) => ({
        ...m,
        siteId: aliasToGroupSite.get(m.siteId) || aliasToGroupSite.get(m.deviceId) || m.siteId,
      }));

      const assembled = assembleComparisonDataset({
        group,
        treatmentSiteIds,
        comparisonSiteIds: candidateSiteIds,
        measurements: normalizedMeasurements,
        includeSimulated: Boolean(b.includeSimulated),
        excludeWarnings: Boolean(b.excludeWarnings),
      });

      const nowIso = new Date().toISOString();
      const nextVersion = repo.getNextDatasetVersion(group.id);
      const ds: ComparisonDatasetRecord = {
        id: `cmpds-${crypto.randomUUID().slice(0, 10)}`,
        groupId: group.id,
        version: nextVersion,
        name: String(b.name || `${group.name} — Dataset v${nextVersion}`).trim(),
        parameterCode: group.parameterCode,
        canonicalUnit: group.canonicalUnit || getCanonicalUnitHint(group.parameterCode),
        beforeStart: group.beforeStart,
        beforeEnd: group.beforeEnd,
        afterStart: group.afterStart,
        afterEnd: group.afterEnd,
        treatmentSiteIds,
        comparisonSiteIds: candidateSiteIds,
        sourceAssessmentIds: currentAssessments.filter((a) => candidateSiteIds.includes(a.siteId)).map((a) => a.id),
        appliedFilters: {
          includeSimulated: Boolean(b.includeSimulated),
          excludeWarnings: Boolean(b.excludeWarnings),
          thresholds: group.thresholds,
          ruleVersion: COMPARISON_RULE_VERSION,
        },
        coverageSummary: assembled.coverageSummary,
        qualityStatus: assembled.qualityStatus,
        status: 'DRAFT',
        sha256: assembled.sha256,
        includedRefs: assembled.includedRefs,
        excludedRefs: assembled.excludedRefs,
        provenance: {
          sourceRegistry: 'environmental_measurements (F05 canonical)',
          ruleVersion: COMPARISON_RULE_VERSION,
          assembledAt: nowIso,
          assembledByUid: p.uid,
          duplicatesZeroed: true,
        },
        f07HandoffStatus: assembled.qualityStatus === 'INELIGIBLE' ? 'BLOCKED' : 'NOT_SENT',
        f07DatasetId: null,
        f07EvaluationId: null,
        f07HandedOffAt: null,
        reviewedByUid: null,
        reviewedAt: null,
        reviewReason: null,
        createdByUid: p.uid,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      db.runTransaction(() => {
        repo.saveDataset(ds);
        repo.appendAuditEvent({
          groupId: group.id,
          datasetId: ds.id,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'DATASET_ASSEMBLED',
          detail: {
            version: ds.version,
            included: ds.includedRefs.length,
            excluded: ds.excludedRefs.length,
            qualityStatus: ds.qualityStatus,
            sha256: ds.sha256,
          },
          createdAt: nowIso,
        });
      });

      res.status(201).json({ ok: true, dataset: ds });
    },
  );

  router.get('/datasets/:datasetId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const ds = repo.getDataset(req.params.datasetId);
    if (!ds) {
      res.status(404).json({ ok: false, error: { code: 'DATASET_NOT_FOUND', message: 'Comparison dataset not found.' } });
      return;
    }
    const group = repo.getGroup(ds.groupId);
    if (!group || !canReadGroup(group, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, dataset: ds, group });
  });

  // --------------------------------------------------------------------------
  // Review & Approval Workflow (backend-enforced RBAC + F08 Ledger anchoring)
  // --------------------------------------------------------------------------
  router.post('/datasets/:datasetId/submit', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const ds = repo.getDataset(req.params.datasetId);
    if (!ds) {
      res.status(404).json({ ok: false, error: { code: 'DATASET_NOT_FOUND', message: 'Dataset not found.' } });
      return;
    }
    const group = repo.getGroup(ds.groupId);
    if (!group || !canModifyGroup(group, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only owner or admin can submit for review.' } });
      return;
    }
    const nowIso = new Date().toISOString();
    const updated: ComparisonDatasetRecord = { ...ds, status: 'IN_REVIEW', updatedAt: nowIso };
    db.runTransaction(() => {
      repo.saveDataset(updated);
      repo.saveGroup({ ...group, status: 'IN_REVIEW', updatedAt: nowIso });
      repo.appendReview({
        id: `cmpr-${crypto.randomUUID().slice(0, 10)}`,
        groupId: group.id,
        datasetId: ds.id,
        action: 'SUBMIT_REVIEW',
        decision: 'IN_REVIEW',
        reason: String((req.body as Record<string, unknown> | undefined)?.reason || 'Submitted for scientific comparability review.'),
        actorUid: p.uid,
        actorDisplay: p.displayName,
        actorRole: getPrimaryRole(p.roles),
        metadata: { version: ds.version, sha256: ds.sha256 },
        createdAt: nowIso,
      });
    });
    res.json({ ok: true, dataset: updated });
  });

  router.post(
    '/datasets/:datasetId/review',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['reviewer', 'admin']),
    (req: Request, res: Response) => {
      const p = req.principal!;
      const ds = repo.getDataset(req.params.datasetId);
      if (!ds) {
        res.status(404).json({ ok: false, error: { code: 'DATASET_NOT_FOUND', message: 'Dataset not found.' } });
        return;
      }
      const group = repo.getGroup(ds.groupId);
      if (!group) {
        res.status(404).json({ ok: false, error: { code: 'GROUP_NOT_FOUND', message: 'Group not found.' } });
        return;
      }
      const b = (req.body ?? {}) as Record<string, unknown>;
      const decision = String(b.decision || '').toUpperCase();
      const reason = String(b.reason || '').trim();

      if (!['APPROVE', 'REJECT', 'REQUEST_CHANGES'].includes(decision)) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_DECISION', message: 'Decision must be APPROVE, REJECT, or REQUEST_CHANGES.' } });
        return;
      }
      if (reason.length < 4) {
        res.status(400).json({ ok: false, error: { code: 'REASON_REQUIRED', message: 'A review reason (at least 4 characters) is required.' } });
        return;
      }

      // Block approval when dataset has hard disqualifiers in current assessments
      if (decision === 'APPROVE') {
        const currentAssess = repo.listAssessments(group.id, true).filter((a) => ds.comparisonSiteIds.includes(a.siteId));
        const disqualified = currentAssess.filter((a) => a.eligibilityStatus === 'INELIGIBLE' || a.disqualifiers.length > 0);
        if (disqualified.length > 0) {
          res.status(409).json({
            ok: false,
            error: {
              code: 'DISQUALIFIED_SITE_PRESENT',
              message: `Cannot approve dataset containing disqualified site(s): ${disqualified.map((d) => `${d.siteId} (${d.disqualifiers.map((x) => x.code).join(', ')})`).join('; ')}`,
            },
          });
          return;
        }
        if (ds.includedRefs.length === 0) {
          res.status(409).json({
            ok: false,
            error: { code: 'EMPTY_DATASET', message: 'Cannot approve a dataset with zero eligible observations.' },
          });
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const newDsStatus: ComparisonDatasetRecord['status'] =
        decision === 'APPROVE' ? 'APPROVED' : decision === 'REJECT' ? 'REJECTED' : 'CHANGES_REQUESTED';
      const newGrpStatus: ComparisonGroupRecord['status'] =
        decision === 'APPROVE' ? 'APPROVED' : decision === 'REJECT' ? 'REJECTED' : 'CHANGES_REQUESTED';

      const updated: ComparisonDatasetRecord = {
        ...ds,
        status: newDsStatus,
        f07HandoffStatus: decision === 'APPROVE' ? 'READY' : 'BLOCKED',
        reviewedByUid: p.uid,
        reviewedAt: nowIso,
        reviewReason: reason,
        updatedAt: nowIso,
      };

      db.runTransaction(() => {
        repo.saveDataset(updated);
        repo.saveGroup({ ...group, status: newGrpStatus, updatedAt: nowIso });
        if (decision === 'APPROVE') {
          for (const gs of repo.listGroupSites(group.id)) {
            if (ds.comparisonSiteIds.includes(gs.siteId) && gs.siteRole !== 'TREATMENT') {
              repo.upsertGroupSite({ ...gs, siteRole: 'APPROVED_COMPARISON', updatedAt: nowIso });
            }
          }
        }
        repo.appendReview({
          id: `cmpr-${crypto.randomUUID().slice(0, 10)}`,
          groupId: group.id,
          datasetId: ds.id,
          action: decision as 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES',
          decision: newDsStatus,
          reason,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          actorRole: getPrimaryRole(p.roles),
          metadata: { version: ds.version, sha256: ds.sha256, includedCount: ds.includedRefs.length },
          createdAt: nowIso,
        });
        repo.appendAuditEvent({
          groupId: group.id,
          datasetId: ds.id,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: `DATASET_${decision}`,
          detail: { reason, version: ds.version, sha256: ds.sha256 },
          createdAt: nowIso,
        });

        // Anchor approval/rejection decision into F08 Tamper-Evident Evidence Ledger
        ledgerService.recordIntegrationEvent(
          {
            idempotencyKey: `comparison_dataset:${ds.id}:v${ds.version}:${decision}`,
            eventType: decision === 'APPROVE' ? 'COMPARISON_DATASET_APPROVED' : 'COMPARISON_DATASET_REJECTED',
            sourceType: 'comparison_dataset',
            sourceRecordId: ds.id,
            actorId: p.uid,
            actorRole: getPrimaryRole(p.roles),
            occurredAt: nowIso,
            payload: {
              datasetId: ds.id,
              groupId: group.id,
              version: ds.version,
              decision: newDsStatus,
              sha256: ds.sha256,
              parameterCode: ds.parameterCode,
              canonicalUnit: ds.canonicalUnit,
              includedRecords: ds.includedRefs.length,
              reason,
            },
          },
          { insideTransaction: true },
        );
      });

      res.json({ ok: true, dataset: updated });
    },
  );

  // --------------------------------------------------------------------------
  // F07 BACI Integration Handoff (Zero duplicate canonical measurements!)
  // Exposes approved F11 dataset as a versioned impact_observation_datasets record
  // --------------------------------------------------------------------------
  router.post(
    '/datasets/:datasetId/handoff-f07',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const p = req.principal!;
      const ds = repo.getDataset(req.params.datasetId);
      if (!ds) {
        res.status(404).json({ ok: false, error: { code: 'DATASET_NOT_FOUND', message: 'Dataset not found.' } });
        return;
      }
      const group = repo.getGroup(ds.groupId);
      if (!group || !canModifyGroup(group, p.uid, p.roles)) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the group owner or admin can hand off datasets to F07.' } });
        return;
      }
      if (ds.status !== 'APPROVED') {
        res.status(409).json({
          ok: false,
          error: { code: 'DATASET_NOT_APPROVED', message: 'Only APPROVED comparison datasets can be handed off to F07 BACI.' },
        });
        return;
      }
      if (ds.f07HandoffStatus === 'HANDED_OFF' && ds.f07DatasetId) {
        res.json({
          ok: true,
          alreadyHandedOff: true,
          f07DatasetId: ds.f07DatasetId,
          dataset: ds,
          openBaciUrl: '/app/impact/baci',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const f07DatasetId = `f07ds-f11-${crypto.randomUUID().slice(0, 8)}`;

      // Build F07 ObservationInputRecord[] referencing canonical F05 IDs (NO new rows in environmental_measurements)
      const f07Records = ds.includedRefs.map((r) => ({
        id: r.measurementId,
        sourceTable: 'environmental_measurements',
        siteId: r.siteId,
        sampleId: '',
        parameter: r.parameter,
        measuredAtUtc: r.measuredAtUtc,
        value: r.canonicalValue,
        unit: r.canonicalUnit,
        uncertaintySd: r.uncertaintySd,
        qaStatus: r.qaStatus,
        calibrationStatus: r.calibrationStatus,
        flags: r.conversionApplied ? ['UNIT_HARMONISED'] : [],
        isSyntheticTestData: r.dataOrigin === 'SIMULATED_DATA' || r.dataOrigin === 'SYNTHETIC_TEST_DATA',
      }));

      const updated: ComparisonDatasetRecord = {
        ...ds,
        f07HandoffStatus: 'HANDED_OFF',
        f07DatasetId,
        f07HandedOffAt: nowIso,
        updatedAt: nowIso,
      };

      db.runTransaction(() => {
        impactRepo.saveDataset({
          id: f07DatasetId,
          ownerUid: p.uid,
          workspaceId: 'default',
          name: `${ds.name} (F11 v${ds.version})`,
          sourceType: 'F05_SNAPSHOT',
          dataOriginLabel: `F11_COMPARISON_ENGINE_V${ds.version}`,
          isSyntheticTestData: f07Records.some((r) => r.isSyntheticTestData),
          parameterCode: ds.parameterCode,
          originalUnit: ds.canonicalUnit,
          canonicalUnit: ds.canonicalUnit,
          recordCount: f07Records.length,
          sha256: ds.sha256,
          records: f07Records,
          metadata: {
            f11ComparisonGroupId: group.id,
            f11ComparisonDatasetId: ds.id,
            f11Version: ds.version,
            beforeStart: ds.beforeStart,
            beforeEnd: ds.beforeEnd,
            afterStart: ds.afterStart,
            afterEnd: ds.afterEnd,
            treatmentSiteIds: ds.treatmentSiteIds,
            comparisonSiteIds: ds.comparisonSiteIds,
          },
          createdAt: nowIso,
        });

        repo.saveDataset(updated);
        repo.appendReview({
          id: `cmpr-${crypto.randomUUID().slice(0, 10)}`,
          groupId: group.id,
          datasetId: ds.id,
          action: 'F07_HANDOFF',
          decision: 'HANDED_OFF',
          reason: `Handed off approved dataset v${ds.version} to F07 BACI as '${f07DatasetId}'.`,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          actorRole: getPrimaryRole(p.roles),
          metadata: { f07DatasetId, sha256: ds.sha256, recordCount: f07Records.length },
          createdAt: nowIso,
        });
        repo.appendAuditEvent({
          groupId: group.id,
          datasetId: ds.id,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'F07_HANDOFF_COMPLETED',
          detail: { f07DatasetId, recordCount: f07Records.length, sha256: ds.sha256 },
          createdAt: nowIso,
        });
      });

      res.status(201).json({
        ok: true,
        f07DatasetId,
        dataset: updated,
        recordCount: f07Records.length,
        openBaciUrl: '/app/impact/baci',
      });
    },
  );

  // --------------------------------------------------------------------------
  // Export (CSV / JSON with X-Artifact-SHA256)
  // --------------------------------------------------------------------------
  router.get('/datasets/:datasetId/export', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const p = req.principal!;
    const ds = repo.getDataset(req.params.datasetId);
    if (!ds) {
      res.status(404).json({ ok: false, error: { code: 'DATASET_NOT_FOUND', message: 'Dataset not found.' } });
      return;
    }
    const group = repo.getGroup(ds.groupId);
    if (!group || !canReadGroup(group, p.uid, p.roles)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    const format = String(req.query.format || 'json').toLowerCase();
    const includeExcluded = String(req.query.includeExcluded || 'true').toLowerCase() !== 'false';
    const entries = includeExcluded ? [...ds.includedRefs, ...ds.excludedRefs] : ds.includedRefs;

    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (format === 'csv') {
      const csv = formatComparisonDatasetCsv(entries);
      const sha = crypto.createHash('sha256').update(csv).digest('hex');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="ecosphere-f11-${ds.id}-v${ds.version}.csv"`);
      res.setHeader('X-Artifact-SHA256', sha);
      res.send(csv);
      return;
    }

    const payload = JSON.stringify(
      {
        schema: 'ecosphere.f11.comparison_dataset.v1',
        exportedAt: new Date().toISOString(),
        notice: F11_SCIENTIFIC_NOTICE,
        group: {
          id: group.id,
          name: group.name,
          parameterCode: group.parameterCode,
          canonicalUnit: group.canonicalUnit,
          status: group.status,
        },
        dataset: ds,
      },
      null,
      2,
    );
    const sha = crypto.createHash('sha256').update(payload).digest('hex');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ecosphere-f11-${ds.id}-v${ds.version}.json"`);
    res.setHeader('X-Artifact-SHA256', sha);
    res.send(payload);
  });

  router.get('/audit-events', auth.authenticate, auth.requireVerifiedEmail, auth.requireRoles(['reviewer', 'admin']), (_req: Request, res: Response) => {
    res.json({ ok: true, events: repo.listAuditEvents(150) });
  });

  return router;
}
