import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type Router } from 'express';
import { hasStrictAssignedRole as hasAnyRole, type Role } from '../app/roles';
import { applyGeographicPrivacyMask } from '../features/dashboard/dashboardLogic';
import {
  computeSha256Hex,
  generateSafeStorageFileName,
  sanitizeEvidenceForPublicDerivative,
  validateEvidenceCandidate,
} from '../features/reports/evidenceSecurity';
import { canTransitionReportStatus } from '../features/reports/reportLifecycle';
import { evaluateReviewerConsensus } from '../features/verification/consensusEngine';
import { assessReportEvidence } from '../features/verification/evidenceAssessmentEngine';
import { calculateEnvironmentalTrustScore } from '../features/verification/trustScoreEngine';
import {
  computeProbabilisticForecast,
  MIN_FORECAST_SAMPLES,
  type ProbabilisticForecastResult,
} from '../features/intelligence/forecastEngine';
import type {
  DisputeRecord,
  VerificationCaseRecord,
  VerificationReviewRecord,
} from '../features/verification/verificationTypes';
import {
  createAuthMiddleware,
  generateDeviceCredential,
  verifyDeviceCredential,
  verifyFirebaseIdToken,
  type TokenVerifierFn,
} from './authMiddleware';
import type { BackendDatabase, EvidenceBlobMetaRecord } from './db';
import { PostgresCoreRepository } from './postgres/coreRepository';
import { resolveObjectStorageAdapter, type ObjectStorageAdapter } from './storage/objectStorage';
import type { TelemetryIngestionWorker } from './mqttWorker';
import { buildOpenApiSpec } from './openapi';
import {
  fetchOpenAqProvider,
  fetchOpenMeteoAirQuality,
  fetchOpenMeteoAirQualityTimeSeries,
  fetchUsgsWaterServices,
  probeCopernicusProviderStatus,
} from './providers';
import { analyzeSatelliteSceneAsync } from './satelliteEngine';
import { createRateLimitMiddleware, SlidingWindowRateLimiter } from './rateLimit';
import { ingestTelemetry, registerCalibrationRecord } from './telemetryEngine';
import { createSpatialApiRouter } from './spatial/spatialRouter';
import { createAnomalyApiRouter } from './anomaly/anomalyRouter';
import { createSatelliteApiRouter } from './satellite/satelliteRouter';
import { createHydrologyApiRouter } from './hydrology/hydrologyRouter';
import { createScienceMeasurementsRouter } from './science/scienceRouter';
import { createDigitalTwinRouter } from './digitalTwin/digitalTwinRouter';
import { createImpactRouter } from './impact/impactRouter';
import { createEvidenceLedgerRouter } from './ledger/ledgerRouter';
import { LedgerService } from './ledger/ledgerService';
import { createSoilMonitoringRouter } from './soil/soilRouter';
import { createIotExtensionsRouter } from './iot/iotRouter';
import { createComparisonRouter } from './comparison/comparisonRouter';
import { createTreeRouter } from './trees/treeRouter';
import { createRecommendationRouter } from './recommendations/recommendationRouter';
import { createWasteRouter } from './waste/wasteRouter';
import { createResearchRouter } from './research/researchRouter';
import { createInterventionRouter } from './interventions/interventionRouter';
import { createCollaborationRouter } from './collaboration/collaborationRouter';
import { createBlueprintRouter } from './blueprints/blueprintRouter';
import { createDemoRouter } from './demo/demoRouter';
import type { CollaborationPgDatabase } from './collaboration/pgDatabase';
import { IotRepository } from './iot/iotRepository';
import { redactSecretsFromJson } from './iot/iotEngine';
import type {
  ApiReportSummary,
  CalibrationRecordInput,
  EnvironmentalAlertRecord,
  EnvironmentalDeviceRecord,
  StoredMeasurementRecord,
  TelemetryIngestPayload,
} from './types';

export interface ApiRouterDeps {
  db: BackendDatabase;
  mqttWorker: TelemetryIngestionWorker;
  verifyToken?: TokenVerifierFn;
  rateLimitMaxPerWindow?: number;
  rateLimitWindowMs?: number;
  onTelemetryBroadcast?: (measurement: StoredMeasurementRecord, alerts: EnvironmentalAlertRecord[]) => void;
  onAlertBroadcast?: (alert: EnvironmentalAlertRecord) => void;
  pgDb?: CollaborationPgDatabase;
  pgCore?: PostgresCoreRepository;
  objectStorage?: ObjectStorageAdapter;
  blueprintExportsDir?: string;
  isDemoSandbox?: boolean;
}

function isDemoIdentifier(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const s = raw.trim().toLowerCase();
  return (
    s.startsWith('demo-') ||
    s.startsWith('rep-demo') ||
    s.startsWith('station-demo') ||
    s.endsWith('@example.invalid') ||
    s.includes('demo_only')
  );
}

function isValidEntityId(raw: string): boolean {
  return raw.length >= 1 && raw.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(raw);
}

export function createApiV1Router(deps: ApiRouterDeps): Router {
  const router = express.Router();
  const { db, mqttWorker } = deps;
  const objectStorage = deps.objectStorage ?? resolveObjectStorageAdapter({ backend: 'local', localRootDir: db.evidenceDir });
  const ledgerService = new LedgerService(db);

  const auth = createAuthMiddleware({
    verifyToken: deps.verifyToken,
    resolveRoles: (uid, email, emailVerified) => db.resolveUserRoles(uid, email, emailVerified),
  });

  const resolveOptionalViewer = async (
    req: Request,
  ): Promise<{ uid: string; roles: Role[] } | null> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return null;
    try {
      const verifier = deps.verifyToken ?? ((t: string) => verifyFirebaseIdToken(t));
      const claims = await verifier(token);
      return {
        uid: claims.uid,
        roles: db.resolveUserRoles(claims.uid, claims.email, claims.emailVerified),
      };
    } catch {
      return null;
    }
  };

  const canViewRestrictedDevice = (
    device: EnvironmentalDeviceRecord,
    viewer: { uid: string; roles: Role[] } | null,
  ): boolean => {
    if (!viewer) return false;
    return device.ownerUid === viewer.uid || hasAnyRole(viewer.roles, ['admin', 'researcher']);
  };

  const sanitizeDeviceForViewer = (
    device: EnvironmentalDeviceRecord,
    viewer: { uid: string; roles: Role[] } | null,
  ): EnvironmentalDeviceRecord => {
    const isOperatorOrOwner = Boolean(
      viewer && (device.ownerUid === viewer.uid || hasAnyRole(viewer.roles, ['admin', 'researcher'])),
    );
    if (isOperatorOrOwner) {
      return device;
    }
    if (device.privacyMode === 'restricted_organization') {
      return {
        ...device,
        ownerUid: 'redacted',
        credentialReference: 'restricted',
        location: {
          lat: 0,
          lng: 0,
          precisionM: 5000,
          label: 'Restricted organization site',
          isApproximate: true,
        },
      };
    }
    return {
      ...device,
      ownerUid: viewer ? device.ownerUid : 'redacted',
    };
  };

  const apiLimiter = new SlidingWindowRateLimiter({
    windowMs: deps.rateLimitWindowMs ?? 60_000,
    maxRequests: deps.rateLimitMaxPerWindow ?? 240,
    keyPrefix: 'api-v1',
  });
  router.use(createRateLimitMiddleware(apiLimiter));

  // Public health & API discovery (live SQLite readiness check)
  router.get('/health', (_req: Request, res: Response) => {
    const health = db.checkHealth();
    const isWalOrMemoryTest = health.journalMode === 'wal' || (db.dbPath === ':memory:' && health.journalMode === 'memory');
    res.status(health.ok ? 200 : 503).json({
      ok: health.ok,
      service: 'ecosphere-ai-backend',
      timestamp: new Date().toISOString(),
      sqlite: health.ok && isWalOrMemoryTest ? 'wal-ready' : health.journalMode,
      sqliteJournalMode: health.journalMode,
      sqliteIntegrity: health.integrityOk,
      mqtt: mqttWorker.getStatus(),
    });
  });

  router.get('/openapi.json', (_req: Request, res: Response) => {
    res.json(buildOpenApiSpec());
  });

  // --------------------------------------------------------------------------
  // Auth, User Profile & RBAC Administration
  // --------------------------------------------------------------------------
  router.get('/auth/me', auth.authenticate, (req: Request, res: Response) => {
    const principal = req.principal!;
    try {
      const user = db.upsertUserFromPrincipal({
        uid: principal.uid,
        email: principal.email,
        displayName: principal.displayName,
      });
      res.json({
        ok: true,
        principal,
        profile: {
          ...user,
          preferences: JSON.parse(user.preferencesJson || '{}'),
        },
      });
    } catch (error) {
      // Keep the failure retryable and observable without logging personal data or tokens.
      console.error(JSON.stringify({
        event: 'auth_profile_verification_failed',
        code: 'AUTH_PROFILE_UNAVAILABLE',
        errorName: error instanceof Error ? error.name : 'UnknownError',
      }));
      res.status(503).json({
        ok: false,
        error: {
          code: 'AUTH_PROFILE_UNAVAILABLE',
          message: 'Your Firebase identity was verified, but the account profile service is temporarily unavailable. Retry shortly.',
        },
      });
    }
  });

  router.patch('/users/me', auth.authenticate, (req: Request, res: Response) => {
    const p = req.principal!;
    if (req.body && ('roles' in req.body || 'isAdmin' in req.body || 'role' in req.body)) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'FORBIDDEN_ROLE_ESCALATION',
          message: 'Client requests cannot modify authorization roles directly.',
        },
      });
      return;
    }

    db.upsertUserFromPrincipal({ uid: p.uid, email: p.email, displayName: p.displayName });
    const updated = db.updateUserProfile(p.uid, {
      displayName: typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 80) : undefined,
      bio: typeof req.body?.bio === 'string' ? req.body.bio.trim().slice(0, 500) : undefined,
      areaOfInterest:
        typeof req.body?.areaOfInterest === 'string' ? req.body.areaOfInterest.trim().slice(0, 120) : undefined,
      affiliation:
        typeof req.body?.affiliation === 'string' ? req.body.affiliation.trim().slice(0, 120) : undefined,
      onboardingStatus:
        typeof req.body?.onboardingStatus === 'string' ? req.body.onboardingStatus : undefined,
    });

    res.json({ ok: true, profile: updated, roles: p.roles });
  });

  router.put('/users/me/preferences', auth.authenticate, (req: Request, res: Response) => {
    const p = req.principal!;
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        ok: false,
        error: { code: 'INVALID_PREFERENCES', message: 'Preferences payload must be a JSON object.' },
      });
      return;
    }
    const serialized = JSON.stringify(req.body);
    if (serialized.length > 16384) {
      res.status(400).json({
        ok: false,
        error: { code: 'PREFERENCES_TOO_LARGE', message: 'Preferences payload exceeds 16 KB limit.' },
      });
      return;
    }
    db.upsertUserFromPrincipal({ uid: p.uid, email: p.email, displayName: p.displayName });
    const updated = db.updateUserProfile(p.uid, {
      preferencesJson: serialized,
    });
    res.json({ ok: true, profile: updated });
  });

  router.post(
    '/users/me/role-request',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const p = req.principal!;
      const requestedRole = req.body?.requestedRole;
      const rationale = typeof req.body?.rationale === 'string' ? req.body.rationale.trim() : '';

      if (requestedRole !== 'researcher' && requestedRole !== 'reviewer') {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_ROLE_REQUEST', message: 'Requested role must be researcher or reviewer.' },
        });
        return;
      }
      if (rationale.length < 10) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_RATIONALE', message: 'Provide at least 10 characters explaining your request.' },
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const rec = {
        id: `rolereq-${crypto.randomUUID().slice(0, 10)}`,
        requesterUid: p.uid,
        requesterDisplay: p.displayName,
        requestedRole: requestedRole as 'researcher' | 'reviewer',
        rationale: rationale.slice(0, 500),
        status: 'PENDING' as const,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.createRoleAccessRequest(rec);
      db.appendAuditEvent({
        id: `aud-${crypto.randomUUID().slice(0, 10)}`,
        actorUid: p.uid,
        actorDisplay: p.displayName,
        action: 'ROLE_ACCESS_REQUESTED',
        targetType: 'user',
        targetId: p.uid,
        reason: `Requested ${requestedRole} access`,
        metadata: { requestId: rec.id },
        createdAt: nowIso,
      });

      res.status(201).json({ ok: true, request: rec });
    },
  );

  router.get(
    '/admin/users',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin']),
    (_req: Request, res: Response) => {
      const users = db.listUsers().map((u) => ({
        ...u,
        roles: db.resolveUserRoles(u.uid, u.email, true),
      }));
      const roleRequests = db.listRoleAccessRequests();
      res.json({ ok: true, users, roleRequests });
    },
  );

  router.post(
    '/admin/users/:uid/roles',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      const targetUid = req.params.uid;
      const role = req.body?.role as Role;
      const action = req.body?.action === 'revoke' ? 'revoke' : 'grant';
      if (!['member', 'researcher', 'reviewer', 'admin'].includes(role)) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_ROLE', message: 'Invalid role value.' } });
        return;
      }

      const targetUser = db.getUserByUid(targetUid);
      if (!targetUser) {
        res.status(404).json({ ok: false, error: { code: 'USER_NOT_FOUND', message: 'Target user not found.' } });
        return;
      }

      const nowIso = new Date().toISOString();
      if (action === 'grant') {
        db.grantUserRole(targetUid, role, req.principal!.uid, nowIso);
      } else {
        db.revokeUserRole(targetUid, role);
      }

      db.appendAuditEvent({
        id: `aud-${crypto.randomUUID().slice(0, 10)}`,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
        action: action === 'grant' ? 'ROLE_GRANTED' : 'ROLE_REVOKED',
        targetType: 'user',
        targetId: targetUid,
        reason: String(req.body?.reason || `Admin ${action}ed role ${role}`),
        metadata: { role, action },
        createdAt: nowIso,
      });

      res.json({
        ok: true,
        uid: targetUid,
        roles: db.resolveUserRoles(targetUid, targetUser.email, true),
      });
    },
  );

  router.post(
    '/admin/role-requests/:id/decision',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      const decision = req.body?.decision === 'APPROVED' ? 'APPROVED' : req.body?.decision === 'REJECTED' ? 'REJECTED' : null;
      if (!decision) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_DECISION', message: 'Decision must be APPROVED or REJECTED.' } });
        return;
      }
      const updated = db.decideRoleAccessRequest(req.params.id, decision, req.principal!.uid);
      if (!updated) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Role access request not found.' } });
        return;
      }
      db.appendAuditEvent({
        id: `aud-${crypto.randomUUID().slice(0, 10)}`,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
        action: `ROLE_REQUEST_${decision}`,
        targetType: 'role_request',
        targetId: req.params.id,
        reason: `Admin marked role request ${decision}`,
        metadata: { requesterUid: updated.requesterUid, requestedRole: updated.requestedRole },
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true, request: updated });
    },
  );

  router.get(
    '/admin/audit',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 100));
      res.json({ ok: true, events: db.listAuditEvents(limit) });
    },
  );

  // --------------------------------------------------------------------------
  // Environmental Reports & Evidence Isolation
  // --------------------------------------------------------------------------
  router.get('/reports', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const listAll = async () => {
      let viewerUid: string | null = null;
      let viewerRoles: Role[] = [];
      if (authHeader?.startsWith('Bearer ') && deps.verifyToken) {
        try {
          const c = await deps.verifyToken(authHeader.slice(7).trim());
          viewerUid = c.uid;
          viewerRoles = db.resolveUserRoles(c.uid, c.email, c.emailVerified);
        } catch {
          // treat as anonymous public reader
        }
      }
      const isPrivileged = hasAnyRole(viewerRoles, ['reviewer', 'admin']);
      const rows = db.listReportRows();
      const visible = rows
        .filter(({ report }) => {
          if (report.status === 'DRAFT' || report.status === 'WITHDRAWN') {
            return Boolean(viewerUid && report.ownerUid === viewerUid);
          }
          return true;
        })
        .map(({ report, privateData }) => {
          const isOwner = Boolean(viewerUid && report.ownerUid === viewerUid);
          if (isOwner || isPrivileged) {
            return {
              ...report,
              privateCoordinates:
                privateData.exactLat !== undefined && privateData.exactLng !== undefined
                  ? {
                      lat: privateData.exactLat,
                      lng: privateData.exactLng,
                      precisionM: 10,
                      label: report.location?.label || 'Private coordinates',
                      isApproximate: false,
                    }
                  : report.privateCoordinates,
              internalReviewerNotes: isPrivileged ? privateData.internalReviewerNotes : undefined,
            };
          }
          return {
            ...report,
            privateCoordinates: undefined,
            internalReviewerNotes: undefined,
          };
        });
      res.json({ ok: true, reports: visible });
    };

    if (authHeader?.startsWith('Bearer ') && !deps.verifyToken) {
      auth.authenticate(req, res, () => {
        const viewerUid = req.principal?.uid ?? null;
        const isPrivileged = hasAnyRole(req.principal?.roles ?? [], ['reviewer', 'admin']);
        const rows = db.listReportRows();
        const visible = rows
          .filter(({ report }) => {
            if (report.status === 'DRAFT' || report.status === 'WITHDRAWN') {
              return Boolean(viewerUid && report.ownerUid === viewerUid);
            }
            return true;
          })
          .map(({ report, privateData }) => {
            const isOwner = Boolean(viewerUid && report.ownerUid === viewerUid);
            return {
              ...report,
              privateCoordinates: isOwner || isPrivileged ? report.privateCoordinates : undefined,
              internalReviewerNotes: isPrivileged ? privateData.internalReviewerNotes : undefined,
            };
          });
        res.json({ ok: true, reports: visible });
      });
      return;
    }

    void listAll();
  });

  router.post(
    '/reports',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const p = req.principal!;
      const body = req.body ?? {};
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const category = typeof body.category === 'string' ? body.category.trim() : '';

      if (title.length < 4 || description.length < 10 || !category) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INVALID_REPORT',
            message: 'Report requires category, title (>= 4 chars), and description (>= 10 chars).',
          },
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const requestedId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : '';
      if (requestedId && !isValidEntityId(requestedId)) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_REPORT_ID', message: 'Report ID contains disallowed characters.' },
        });
        return;
      }
      const reportId = requestedId || `rep-${crypto.randomUUID().slice(0, 10)}`;

      const existingRow = db.getReportRow(reportId);
      if (existingRow) {
        if (existingRow.report.ownerUid !== p.uid) {
          res.status(403).json({
            ok: false,
            error: {
              code: 'REPORT_ID_OWNED_BY_ANOTHER_USER',
              message: 'Cannot overwrite a report owned by another contributor.',
            },
          });
          return;
        }
        if (existingRow.report.status !== 'DRAFT') {
          res.status(409).json({
            ok: false,
            error: {
              code: 'REPORT_ALREADY_EXISTS',
              message: 'Submitted reports cannot be overwritten directly via POST /reports.',
            },
          });
          return;
        }
      }

      const rawLat = Number(body.publicLat ?? body.lat ?? 0);
      const rawLng = Number(body.publicLng ?? body.lng ?? 0);
      if (!Number.isFinite(rawLat) || rawLat < -90 || rawLat > 90 || !Number.isFinite(rawLng) || rawLng < -180 || rawLng > 180) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_COORDINATES', message: 'Latitude must be [-90, 90] and longitude [-180, 180].' },
        });
        return;
      }
      const masked = applyGeographicPrivacyMask(
        {
          lat: rawLat,
          lng: rawLng,
          precisionM: 500,
          label: String(body.publicLocationLabel || body.areaCode || 'Reported Zone').slice(0, 160),
          areaCode: typeof body.areaCode === 'string' ? body.areaCode.slice(0, 64) : undefined,
        },
        body.publicLocationPrecision || 'approximate_500m',
        { isPublicStation: false },
      );

      const initialStatus = body.submitImmediately === false ? 'DRAFT' : 'SUBMITTED';
      const summary: ApiReportSummary = {
        id: reportId,
        ownerUid: p.uid,
        serverVersion: 1,
        origin: 'COMMUNITY_REPORTED',
        sourceName: p.displayName,
        observedAt: typeof body.observedAt === 'string' && body.observedAt ? body.observedAt : nowIso,
        receivedAt: nowIso,
        submittedAt: initialStatus === 'SUBMITTED' ? nowIso : undefined,
        updatedAt: nowIso,
        location: masked,
        isDemo: false,
        isSimulated: false,
        reviewState: initialStatus === 'SUBMITTED' ? 'NOT_REVIEWED' : undefined,
        quality: 'NOT_ASSESSED',
        category: category as ApiReportSummary['category'],
        subcategory: typeof body.subcategory === 'string' ? body.subcategory : undefined,
        title,
        description,
        observationDate: typeof body.observationDate === 'string' ? body.observationDate : nowIso.slice(0, 10),
        approximateTime: typeof body.approximateTime === 'string' ? body.approximateTime : undefined,
        contextNotes: typeof body.contextNotes === 'string' ? body.contextNotes : undefined,
        measurements: Array.isArray(body.measurements) ? body.measurements : [],
        evidence: Array.isArray(body.evidence) ? body.evidence : [],
        status: initialStatus,
        ownerDisplay: p.displayName,
        publicPrecisionM: masked.precisionM,
        publicLocationPrecision: body.publicLocationPrecision || 'approximate_500m',
        history: [
          {
            id: `hist-${crypto.randomUUID().slice(0, 8)}`,
            at: nowIso,
            actorRole: p.roles[0] || 'member',
            actorDisplay: p.displayName,
            action: initialStatus === 'SUBMITTED' ? 'Report submitted to backend' : 'Draft created',
            toStatus: initialStatus,
          },
        ],
      };

      const privateData = {
        exactLat: typeof body.exactLat === 'number' ? body.exactLat : rawLat,
        exactLng: typeof body.exactLng === 'number' ? body.exactLng : rawLng,
      };

      let bundleCase: VerificationCaseRecord | null = null;
      db.runTransaction(() => {
        db.saveReport(summary, privateData);
        if (initialStatus === 'SUBMITTED') {
          const assessment = assessReportEvidence(summary, 'system-auto', 'System Automated Assessor', []);
          const trustScore = calculateEnvironmentalTrustScore(summary, assessment, []);
          bundleCase = {
            id: `case-${summary.id}`,
            reportId: summary.id,
            reportVersion: 1,
            status: 'QUEUED',
            assignedReviewerIds: [],
            priority: summary.category === 'water' || summary.category === 'air' ? 'HIGH' : 'NORMAL',
            category: summary.category,
            title: summary.title,
            openedAt: nowIso,
            updatedAt: nowIso,
          };
          db.saveEvidenceAssessment(assessment);
          db.saveTrustScoreAndHistory(trustScore);
          db.saveVerificationCase(bundleCase);
        }
        db.appendAuditEvent({
          id: `aud-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: initialStatus === 'SUBMITTED' ? 'REPORT_SUBMITTED' : 'REPORT_DRAFT_SAVED',
          targetType: 'report',
          targetId: summary.id,
          reason: `Created report in status ${initialStatus}`,
          metadata: { category },
          createdAt: nowIso,
        });
        ledgerService.recordIntegrationEvent(
          {
            idempotencyKey: `report:${summary.id}:v1:${initialStatus}`,
            eventType: initialStatus === 'SUBMITTED' ? 'CITIZEN_REPORT_SUBMITTED' : 'CITIZEN_REPORT_CREATED',
            sourceType: 'citizen_report',
            sourceRecordId: summary.id,
            actorId: p.uid,
            actorRole: p.roles[0] || 'member',
            occurredAt: summary.observedAt,
            payload: {
              reportId: summary.id,
              category: summary.category,
              status: initialStatus,
              serverVersion: summary.serverVersion,
              publicPrecisionM: summary.publicPrecisionM,
              areaLabel: summary.location?.label || '',
              isDemo: Boolean(summary.isDemo),
              isSimulated: Boolean(summary.isSimulated),
            },
            metadata: { evidenceCount: summary.evidence.length, measurementCount: summary.measurements?.length ?? 0 },
          },
          { insideTransaction: true },
        );
      });

      res.status(201).json({
        ok: true,
        report: summary,
        verificationCase: bundleCase,
      });
    },
  );

  router.post(
    '/reports/:id/submit',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const row = db.getReportRow(req.params.id);
      if (!row) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Report not found.' } });
        return;
      }
      if (row.report.ownerUid !== req.principal!.uid) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only owner can submit draft.' } });
        return;
      }
      if (!canTransitionReportStatus(row.report.status, 'SUBMITTED')) {
        res.status(409).json({
          ok: false,
          error: { code: 'INVALID_TRANSITION', message: `Cannot submit from status ${row.report.status}.` },
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const updated: ApiReportSummary = {
        ...row.report,
        status: 'SUBMITTED',
        submittedAt: nowIso,
        updatedAt: nowIso,
        serverVersion: row.report.serverVersion + 1,
        history: [
          ...row.report.history,
          {
            at: nowIso,
            actorRole: req.principal!.roles[0] || 'member',
            actorDisplay: req.principal!.displayName,
            action: 'Draft submitted for review',
            fromStatus: row.report.status,
            toStatus: 'SUBMITTED',
          },
        ],
      };

      const assessment = assessReportEvidence(updated, 'system-auto', 'System Automated Assessor', []);
      const trustScore = calculateEnvironmentalTrustScore(updated, assessment, []);
      const caseRecord: VerificationCaseRecord = {
        id: `case-${updated.id}`,
        reportId: updated.id,
        reportVersion: 1,
        status: 'QUEUED',
        assignedReviewerIds: [],
        priority: updated.category === 'water' || updated.category === 'air' ? 'HIGH' : 'NORMAL',
        category: updated.category,
        title: updated.title,
        openedAt: nowIso,
        updatedAt: nowIso,
      };

      db.runTransaction(() => {
        db.saveReport(updated, row.privateData);
        db.saveEvidenceAssessment(assessment);
        db.saveTrustScoreAndHistory(trustScore);
        db.saveVerificationCase(caseRecord);
        ledgerService.recordIntegrationEvent(
          {
            idempotencyKey: `report:${updated.id}:v${updated.serverVersion}:SUBMITTED`,
            eventType: 'CITIZEN_REPORT_SUBMITTED',
            sourceType: 'citizen_report',
            sourceRecordId: updated.id,
            actorId: req.principal!.uid,
            actorRole: req.principal!.roles[0] || 'member',
            occurredAt: updated.observedAt,
            payload: {
              reportId: updated.id,
              previousStatus: row.report.status,
              newStatus: 'SUBMITTED',
              serverVersion: updated.serverVersion,
              category: updated.category,
            },
          },
          { insideTransaction: true },
        );
      });

      res.json({ ok: true, report: updated, verificationCase: caseRecord });
    },
  );

  router.post(
    '/reports/:id/withdraw',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const row = db.getReportRow(req.params.id);
      if (!row) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Report not found.' } });
        return;
      }
      if (row.report.ownerUid !== req.principal!.uid) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only owner can withdraw report.' } });
        return;
      }
      if (!canTransitionReportStatus(row.report.status, 'WITHDRAWN')) {
        res.status(409).json({
          ok: false,
          error: { code: 'INVALID_TRANSITION', message: `Cannot withdraw report in status ${row.report.status}.` },
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const updated: ApiReportSummary = {
        ...row.report,
        status: 'WITHDRAWN',
        withdrawnAt: nowIso,
        withdrawalReason: typeof req.body?.reason === 'string' ? req.body.reason : 'Withdrawn by contributor',
        updatedAt: nowIso,
        serverVersion: row.report.serverVersion + 1,
      };
      db.runTransaction(() => {
        db.saveReport(updated, row.privateData);
        ledgerService.recordIntegrationEvent(
          {
            idempotencyKey: `report:${updated.id}:v${updated.serverVersion}:WITHDRAWN`,
            eventType: 'CITIZEN_REPORT_WITHDRAWN',
            sourceType: 'citizen_report',
            sourceRecordId: updated.id,
            actorId: req.principal!.uid,
            actorRole: req.principal!.roles[0] || 'member',
            occurredAt: nowIso,
            payload: {
              reportId: updated.id,
              previousStatus: row.report.status,
              newStatus: 'WITHDRAWN',
              serverVersion: updated.serverVersion,
              reasonCode: 'CONTRIBUTOR_WITHDRAWN',
            },
          },
          { insideTransaction: true },
        );
      });
      res.json({ ok: true, report: updated });
    },
  );

  // Evidence Upload with strict magic-byte validation, SHA-256, and EXIF stripping isolation
  router.post(
    '/evidence/upload',
    auth.authenticate,
    auth.requireVerifiedEmail,
    async (req: Request, res: Response) => {
      try {
        const p = req.principal!;
        const reportId = typeof req.body?.reportId === 'string' ? req.body.reportId.trim() : '';
        const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
        const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : '';
        const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : '';

        if (!reportId || !fileName || !base64Data || !isValidEntityId(reportId)) {
          res.status(400).json({
            ok: false,
            error: { code: 'INVALID_UPLOAD', message: 'Valid reportId, fileName, and base64Data are required.' },
          });
          return;
        }

        const existingReport = db.getReportRow(reportId);
        if (existingReport && existingReport.report.ownerUid !== p.uid) {
          res.status(403).json({
            ok: false,
            error: {
              code: 'FORBIDDEN_REPORT_EVIDENCE',
              message: 'Cannot upload evidence to a report owned by another user.',
            },
          });
          return;
        }

        const rawBytes = new Uint8Array(Buffer.from(base64Data, 'base64'));
        const validation = validateEvidenceCandidate({
          fileName,
          mimeType,
          sizeBytes: rawBytes.byteLength,
          bytes: rawBytes,
        });

        if (!validation.valid || !validation.kind || !validation.canonicalMimeType) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'EVIDENCE_VALIDATION_FAILED',
              message: validation.error || 'File failed magic-byte or size validation.',
            },
          });
          return;
        }

        const evidenceId = `ev-${crypto.randomUUID().slice(0, 12)}`;
        const safeStorageName = generateSafeStorageFileName(evidenceId, validation.kind);
        const sha256 = await computeSha256Hex(rawBytes);
        const sanitized = await sanitizeEvidenceForPublicDerivative({
          bytes: rawBytes,
          kind: validation.kind,
          mimeType: validation.canonicalMimeType,
        });

        const origRel = `evidence/${p.uid}/${reportId}/orig_${safeStorageName}`;
        const pubRel = `evidence/${p.uid}/${reportId}/pub_${safeStorageName}`;
        let originalStored = false;
        let publicStored = false;
        let evidenceMetadataStored = false;
        let originalManifestStored = false;
        let publicManifestStored = false;

        const nowIso = new Date().toISOString();
        const meta: EvidenceBlobMetaRecord = {
          id: evidenceId,
          reportId,
          ownerUid: p.uid,
          originalFileName: fileName,
          safeStorageName,
          mimeType: validation.canonicalMimeType,
          sizeBytes: rawBytes.byteLength,
          sha256,
          exifStripped: sanitized.exifStripped,
          originalPath: origRel,
          publicPath: pubRel,
          createdAt: nowIso,
        };

        let originalInfo;
        let publicInfo;
        try {
          originalInfo = await objectStorage.putObject({
            key: origRel,
            body: Buffer.from(rawBytes),
            contentType: validation.canonicalMimeType,
            privacyClass: 'private',
            metadata: { reportId, evidenceId, ownerUid: p.uid, variant: 'original', sha256 },
          });
          originalStored = true;

          publicInfo = await objectStorage.putObject({
            key: pubRel,
            body: Buffer.from(sanitized.publicBytes),
            contentType: sanitized.publicMimeType,
            privacyClass: 'public_derivative',
            metadata: {
              reportId,
              evidenceId,
              ownerUid: p.uid,
              variant: 'public_derivative',
              sha256: await computeSha256Hex(sanitized.publicBytes),
              exifStripped: String(sanitized.exifStripped),
            },
          });
          publicStored = true;

          if (deps.pgCore) {
            await deps.pgCore.recordStorageObject({
              id: `${evidenceId}-original`,
              backend: originalInfo.backend,
              bucketName: originalInfo.bucketName,
              objectKey: originalInfo.objectKey,
              privacyClass: originalInfo.privacyClass,
              contentType: originalInfo.contentType,
              sizeBytes: originalInfo.sizeBytes,
              sha256: originalInfo.sha256,
              entityType: 'evidence',
              entityId: evidenceId,
              ownerUid: p.uid,
              metadata: { reportId, variant: 'original' },
            });
            originalManifestStored = true;
            await deps.pgCore.recordStorageObject({
              id: `${evidenceId}-public`,
              backend: publicInfo.backend,
              bucketName: publicInfo.bucketName,
              objectKey: publicInfo.objectKey,
              privacyClass: publicInfo.privacyClass,
              contentType: publicInfo.contentType,
              sizeBytes: publicInfo.sizeBytes,
              sha256: publicInfo.sha256,
              entityType: 'evidence',
              entityId: evidenceId,
              ownerUid: p.uid,
              metadata: { reportId, variant: 'public_derivative', exifStripped: sanitized.exifStripped },
            });
            publicManifestStored = true;
            await deps.pgCore.saveEvidenceMetadata(meta);
            evidenceMetadataStored = true;
          }

          db.saveEvidenceMetadata(meta);
          db.appendAuditEvent({
            id: `aud-${crypto.randomUUID().slice(0, 10)}`,
            actorUid: p.uid,
            actorDisplay: p.displayName,
            action: 'EVIDENCE_UPLOADED',
            targetType: 'evidence',
            targetId: evidenceId,
            reason: `Stored ${validation.canonicalMimeType} (${rawBytes.byteLength} bytes, exifStripped=${sanitized.exifStripped})`,
            metadata: { reportId, sha256, backend: originalInfo.backend },
            createdAt: nowIso,
          });
          if (deps.pgCore) {
            await deps.pgCore.appendAuditEvent({
              id: `aud-${crypto.randomUUID().slice(0, 10)}`,
              actorUid: p.uid,
              actorDisplay: p.displayName,
              action: 'EVIDENCE_UPLOADED',
              targetType: 'evidence',
              targetId: evidenceId,
              reason: `Stored ${validation.canonicalMimeType} (${rawBytes.byteLength} bytes, exifStripped=${sanitized.exifStripped})`,
              metadata: { reportId, sha256, backend: originalInfo.backend },
              createdAt: nowIso,
            });
          }
        } catch (storageError) {
          if (evidenceMetadataStored && deps.pgCore) {
            await deps.pgCore.deleteEvidenceMetadata(evidenceId).catch(() => {});
          }
          if (originalManifestStored && deps.pgCore) {
            await deps.pgCore.deleteStorageObject(originalInfo!.backend, origRel).catch(() => {});
          }
          if (publicManifestStored && deps.pgCore) {
            await deps.pgCore.deleteStorageObject(publicInfo!.backend, pubRel).catch(() => {});
          }
          if (publicStored) await objectStorage.deleteObject(pubRel).catch(() => false);
          if (originalStored) await objectStorage.deleteObject(origRel).catch(() => false);
          db.deleteEvidenceMetadata(evidenceId);
          throw storageError;
        }
        db.appendAuditEvent({
          id: `aud-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'EVIDENCE_UPLOADED',
          targetType: 'evidence',
          targetId: evidenceId,
          reason: `Stored ${validation.canonicalMimeType} (${rawBytes.byteLength} bytes, exifStripped=${sanitized.exifStripped})`,
          metadata: { reportId, sha256 },
          createdAt: nowIso,
        });
        if (existingReport) {
          ledgerService.recordIntegrationEvent({
            idempotencyKey: `report:${reportId}:evidence:${evidenceId}`,
            eventType: 'REPORT_EVIDENCE_UPLOADED',
            sourceType: 'citizen_report',
            sourceRecordId: reportId,
            actorId: p.uid,
            actorRole: p.roles[0] || 'member',
            occurredAt: nowIso,
            payload: {
              reportId,
              evidenceId,
              mimeType: validation.canonicalMimeType,
              sizeBytes: rawBytes.byteLength,
              evidenceSha256: sha256,
              exifStripped: sanitized.exifStripped,
            },
          });
        }

        res.status(201).json({
          ok: true,
          evidence: {
            id: evidenceId,
            fileName,
            safeStorageName,
            mimeType: validation.canonicalMimeType,
            sizeBytes: rawBytes.byteLength,
            sha256,
            validatedKind: validation.kind,
            exifStripped: sanitized.exifStripped,
            exifNotice: sanitized.notice,
            uploadState: 'COMPLETE',
            publicUrl: `/api/v1/evidence/${evidenceId}?variant=public`,
            originalUrl: `/api/v1/evidence/${evidenceId}?variant=original`,
          },
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: {
            code: 'UPLOAD_ERROR',
            message: err instanceof Error ? err.message : 'Unable to store evidence object.',
          },
        });
      }
    },
  );

  router.get('/evidence/:id', auth.authenticate, async (req: Request, res: Response) => {
    let meta = db.getEvidenceMetadata(req.params.id);
    if (!meta && deps.pgCore) {
      try {
        meta = await deps.pgCore.getEvidenceMetadata(req.params.id);
      } catch {
        res.status(503).json({ ok: false, error: { code: 'POSTGRES_READ_FAILED', message: 'Evidence metadata is temporarily unavailable.' } });
        return;
      }
    }
    if (!meta) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Evidence metadata not found.' } });
      return;
    }

    const variant = req.query.variant === 'original' ? 'original' : 'public';
    const isOwner = meta.ownerUid === req.principal!.uid;
    const isPriv = hasAnyRole(req.principal!.roles, ['reviewer', 'admin']);

    if (variant === 'original' && !isOwner && !isPriv) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'FORBIDDEN_ORIGINAL_EVIDENCE',
          message: 'Unstripped original evidence blobs are restricted to the owner, reviewers, and administrators.',
        },
      });
      return;
    }

    const objectKey = variant === 'original' ? meta.originalPath : meta.publicPath || meta.originalPath;
    const safeDispName = meta.safeStorageName.replace(/["\\\r\n]/g, '');
    try {
      const [bytes, objectInfo] = await Promise.all([
        objectStorage.getObject(objectKey),
        objectStorage.headObject(objectKey),
      ]);
      if (!objectInfo) {
        res.status(404).json({ ok: false, error: { code: 'BLOB_MISSING', message: 'Evidence object is missing from durable storage.' } });
        return;
      }
      const verifiedSha256 = await computeSha256Hex(bytes);
      if (objectInfo.sha256 && verifiedSha256 !== objectInfo.sha256) {
        res.status(500).json({ ok: false, error: { code: 'EVIDENCE_INTEGRITY_FAILED', message: 'Stored evidence failed its SHA-256 integrity check.' } });
        return;
      }

      res.setHeader('Content-Type', objectInfo.contentType || meta.mimeType);
      res.setHeader('Content-Length', String(bytes.byteLength));
      res.setHeader('Content-Disposition', `inline; filename="${safeDispName}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(bytes);
    } catch (storageError) {
      const message = storageError instanceof Error ? storageError.message : '';
      if (message.includes('OBJECT_NOT_FOUND')) {
        res.status(404).json({ ok: false, error: { code: 'BLOB_MISSING', message: 'Evidence object is missing from durable storage.' } });
        return;
      }
      res.status(503).json({ ok: false, error: { code: 'OBJECT_STORAGE_UNAVAILABLE', message: 'Evidence storage is temporarily unavailable.' } });
    }
  });

  // --------------------------------------------------------------------------
  // Phase 8 Server-Backed Verification, Consensus, TrustScore & Disputes
  // --------------------------------------------------------------------------
  router.get('/verification/cases', (_req: Request, res: Response) => {
    const cases = db.listVerificationCases();
    res.json({ ok: true, cases });
  });

  router.get('/verification/cases/:reportId', (req: Request, res: Response) => {
    const reportId = req.params.reportId;
    const caseRecord = db.getVerificationCase(reportId);
    const reviews = db.listVerificationReviews(reportId);
    const assessment = db.getEvidenceAssessment(reportId);
    const trustScore = db.getTrustScore(reportId);
    const trustScoreHistory = db.listTrustScoreHistory(reportId);
    const disputes = db.listDisputes(reportId);
    res.json({
      ok: true,
      bundle: {
        caseRecord,
        reviews,
        assessment,
        trustScore,
        trustScoreHistory,
        disputes,
      },
    });
  });

  router.post(
    '/verification/cases/:reportId/reviews',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['reviewer', 'admin']),
    (req: Request, res: Response) => {
      const p = req.principal!;
      const reportId = req.params.reportId;
      const row = db.getReportRow(reportId);
      if (!row) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Report not found.' } });
        return;
      }

      if (row.report.ownerUid === p.uid) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'CONFLICT_OF_INTEREST',
            message: 'Reviewers cannot verify or submit consensus evaluations on their own reports.',
          },
        });
        return;
      }

      const existingReviews = db.listVerificationReviews(reportId);
      if (existingReviews.some((r) => r.reviewerId === p.uid)) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'DUPLICATE_REVIEW',
            message: 'This reviewer has already submitted an evaluation for this report.',
          },
        });
        return;
      }

      const decision = req.body?.decision;
      const explanation = typeof req.body?.explanation === 'string' ? req.body.explanation.trim() : '';
      if (explanation.length < 10 || !decision) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_REVIEW', message: 'Decision and explanation (>= 10 chars) are required.' },
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const existingCase = db.getVerificationCase(reportId);
      const review: VerificationReviewRecord = {
        id: `vrev-${crypto.randomUUID().slice(0, 10)}`,
        verificationCaseId: existingCase?.id ?? `case-${reportId}`,
        reportId,
        reviewerId: p.uid,
        reviewerPersonaKey: p.roles.includes('admin') ? 'admin' : 'reviewer',
        reviewerDisplay: p.displayName,
        reviewerRole: p.roles.includes('admin') ? 'admin' : 'reviewer',
        decision,
        explanation,
        criteriaResults: Array.isArray(req.body?.criteriaResults) ? req.body.criteriaResults : [],
        createdAt: nowIso,
        isImmutable: true,
      };

      const allReviews = [...existingReviews, review];
      const assessment = assessReportEvidence(row.report, p.uid, p.displayName, allReviews);
      const trustScore = calculateEnvironmentalTrustScore(row.report, assessment, allReviews);
      const consensus = evaluateReviewerConsensus(row.report, allReviews);

      const updatedReport: ApiReportSummary = {
        ...row.report,
        status: consensus.recommendedReportStatus,
        reviewState:
          consensus.status === 'VERIFIED'
            ? 'COMMUNITY_VERIFIED'
            : consensus.status === 'REJECTED'
              ? 'NOT_VERIFIED'
              : 'UNDER_REVIEW',
        publicFeedback: typeof req.body?.publicFeedback === 'string' ? req.body.publicFeedback : explanation,
        internalReviewerNotes: typeof req.body?.internalNotes === 'string' ? req.body.internalNotes : row.report.internalReviewerNotes,
        updatedAt: nowIso,
        serverVersion: row.report.serverVersion + 1,
      };

      const nextCase: VerificationCaseRecord = {
        id: existingCase?.id ?? `case-${reportId}`,
        reportId,
        reportVersion: (existingCase?.reportVersion ?? 0) + 1,
        status: consensus.isDisputed
          ? 'DISPUTED'
          : consensus.status === 'VERIFIED' || consensus.status === 'REJECTED'
            ? 'RESOLVED'
            : 'UNDER_REVIEW',
        assignedReviewerIds: Array.from(new Set([...(existingCase?.assignedReviewerIds ?? []), p.uid])),
        priority: existingCase?.priority ?? 'NORMAL',
        category: existingCase?.category ?? row.report.category,
        title: row.report.title,
        openedAt: existingCase?.openedAt ?? nowIso,
        updatedAt: nowIso,
      };

      let savedTrustScore = trustScore;
      db.runTransaction(() => {
        db.insertVerificationReview(review);
        db.saveEvidenceAssessment(assessment);
        savedTrustScore = db.saveTrustScoreAndHistory(trustScore);
        db.saveVerificationCase(nextCase);
        db.saveReport(updatedReport, {
          ...row.privateData,
          internalReviewerNotes: updatedReport.internalReviewerNotes,
        });
        db.addNotification({
          id: `notif-${crypto.randomUUID().slice(0, 10)}`,
          recipientUid: row.report.ownerUid,
          type: 'verification',
          title: `Verification update on "${row.report.title}"`,
          summary: consensus.explanation,
          link: `/app/reports/${reportId}`,
          createdAt: nowIso,
          readAt: null,
        });
        db.appendAuditEvent({
          id: `aud-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'VERIFICATION_REVIEW_SUBMITTED',
          targetType: 'report',
          targetId: reportId,
          reason: `Decision ${decision}; consensus ${consensus.status}`,
          metadata: { trustScore: savedTrustScore.score, versionNumber: savedTrustScore.versionNumber },
          createdAt: nowIso,
        });
        ledgerService.recordIntegrationEvent(
          {
            idempotencyKey: `verification:${review.id}`,
            eventType: 'VERIFICATION_DECISION_RECORDED',
            sourceType: 'verification_decision',
            sourceRecordId: review.id,
            actorId: p.uid,
            actorRole: review.reviewerRole,
            occurredAt: nowIso,
            payload: {
              reviewId: review.id,
              reportId,
              decision,
              consensusStatus: consensus.status,
              previousReportStatus: row.report.status,
              newReportStatus: updatedReport.status,
              trustScore: savedTrustScore.score,
              trustScoreVersion: savedTrustScore.versionNumber,
              priorReviewCount: existingReviews.length,
            },
          },
          { insideTransaction: true },
        );
      });

      res.status(201).json({
        ok: true,
        review,
        consensus,
        trustScore: savedTrustScore,
        caseRecord: nextCase,
        report: updatedReport,
      });
    },
  );

  router.post(
    '/verification/cases/:reportId/disputes',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const p = req.principal!;
      const reportId = req.params.reportId;
      const row = db.getReportRow(reportId);
      if (!row) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Report not found.' } });
        return;
      }

      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (reason.length < 10) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_DISPUTE', message: 'Dispute reason >= 10 chars required.' } });
        return;
      }

      const nowIso = new Date().toISOString();
      const dispute: DisputeRecord = {
        id: `disp-${crypto.randomUUID().slice(0, 10)}`,
        reportId,
        submittedBy: p.uid,
        submittedByDisplay: p.displayName,
        reason,
        additionalEvidenceIds: Array.isArray(req.body?.additionalEvidenceIds)
          ? req.body.additionalEvidenceIds
          : req.body?.evidenceRef
            ? [String(req.body.evidenceRef)]
            : [],
        status: 'OPEN',
        createdAt: nowIso,
      };
      db.runTransaction(() => {
        db.saveDispute(dispute);
        ledgerService.recordIntegrationEvent(
          {
            idempotencyKey: `dispute:${dispute.id}`,
            eventType: 'VERIFICATION_DISPUTE_OPENED',
            sourceType: 'verification_decision',
            sourceRecordId: dispute.id,
            actorId: p.uid,
            actorRole: p.roles[0] || 'member',
            occurredAt: nowIso,
            payload: {
              disputeId: dispute.id,
              reportId,
              status: dispute.status,
              additionalEvidenceCount: dispute.additionalEvidenceIds.length,
            },
          },
          { insideTransaction: true },
        );
      });
      res.status(201).json({ ok: true, dispute });
    },
  );

  router.post(
    '/verification/cases/:reportId/appeals',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const p = req.principal!;
      const reportId = req.params.reportId;
      const row = db.getReportRow(reportId);
      if (!row) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Report not found.' } });
        return;
      }
      const grounds = typeof req.body?.grounds === 'string' ? req.body.grounds.trim() : '';
      if (grounds.length < 10 || grounds.length > 2000) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_APPEAL', message: 'Appeal grounds (10-2000 chars) required.' } });
        return;
      }
      const nowIso = new Date().toISOString();
      const appeal = {
        id: `app-${crypto.randomUUID().slice(0, 10)}`,
        reportId,
        disputeId: typeof req.body?.disputeId === 'string' ? req.body.disputeId : undefined,
        appellantUid: p.uid,
        grounds,
        status: 'SUBMITTED' as const,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.runTransaction(() => {
        db.createAppeal(appeal);
        ledgerService.recordIntegrationEvent(
          {
            idempotencyKey: `appeal:${appeal.id}`,
            eventType: 'VERIFICATION_APPEAL_SUBMITTED',
            sourceType: 'verification_decision',
            sourceRecordId: appeal.id,
            actorId: p.uid,
            actorRole: p.roles[0] || 'member',
            occurredAt: nowIso,
            payload: {
              appealId: appeal.id,
              reportId,
              disputeId: appeal.disputeId ?? null,
              status: appeal.status,
            },
          },
          { insideTransaction: true },
        );
      });
      res.status(201).json({ ok: true, appeal });
    },
  );

  // --------------------------------------------------------------------------
  // Phase 9 Environmental Device Registry, Calibration, Telemetry & Alerts
  // --------------------------------------------------------------------------
  router.get('/monitoring/devices', async (req: Request, res: Response) => {
    const viewer = await resolveOptionalViewer(req);
    const deviceMap = new Map(db.listDevices().map((device) => [device.deviceId, device]));
    if (deps.pgCore) {
      try {
        for (const device of await deps.pgCore.listDevices()) {
          deviceMap.set(device.deviceId, device);
        }
      } catch {
        res.status(503).json({
          ok: false,
          error: { code: 'POSTGRES_READ_FAILED', message: 'Device registry is temporarily unavailable.' },
        });
        return;
      }
    }
    const devices = [...deviceMap.values()].map((d) => sanitizeDeviceForViewer(d, viewer));
    res.json({ ok: true, devices });
  });

  router.get('/monitoring/devices/:deviceId', async (req: Request, res: Response) => {
    const viewer = await resolveOptionalViewer(req);
    let device = db.getDevice(req.params.deviceId);
    if (!device && deps.pgCore) {
      try {
        device = (await deps.pgCore.getDeviceWithAuth(req.params.deviceId))?.device ?? null;
      } catch {
        res.status(503).json({
          ok: false,
          error: { code: 'POSTGRES_READ_FAILED', message: 'Device registry is temporarily unavailable.' },
        });
        return;
      }
    }
    if (!device) {
      res.status(404).json({ ok: false, error: { code: 'DEVICE_NOT_FOUND', message: 'Device not found.' } });
      return;
    }
    if (device.privacyMode === 'restricted_organization' && !canViewRestrictedDevice(device, viewer)) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'RESTRICTED_DEVICE',
          message: 'Restricted organization device telemetry is only accessible to authorized researchers, admins, or the device owner.',
        },
      });
      return;
    }
    const calibrations = db.listCalibrationRecords(device.deviceId);
    const measurementMap = new Map(
      db.listMeasurements({ deviceId: device.deviceId, limit: 100 }).map((measurement) => [measurement.id, measurement]),
    );
    const alertMap = new Map(
      db.listAlerts({ deviceId: device.deviceId }).map((alert) => [alert.id, alert]),
    );
    if (deps.pgCore) {
      try {
        for (const measurement of await deps.pgCore.listMeasurementsForDevice(device.deviceId, 100)) {
          measurementMap.set(measurement.id, measurement);
        }
        for (const alert of await deps.pgCore.listAlertsForDevice(device.deviceId, 100)) {
          alertMap.set(alert.id, alert);
        }
      } catch {
        res.status(503).json({
          ok: false,
          error: { code: 'POSTGRES_READ_FAILED', message: 'Device telemetry is temporarily unavailable.' },
        });
        return;
      }
    }
    const measurements = [...measurementMap.values()].sort((a, b) => b.measuredAt.localeCompare(a.measuredAt)).slice(0, 100);
    const alerts = [...alertMap.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({
      ok: true,
      device: sanitizeDeviceForViewer(device, viewer),
      calibrations,
      measurements,
      alerts,
    });
  });

  router.post(
    '/monitoring/devices',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin']),
    async (req: Request, res: Response) => {
      const p = req.principal!;
      const b = req.body ?? {};
      const deviceName = typeof b.deviceName === 'string' ? b.deviceName.trim() : '';
      const deviceType = typeof b.deviceType === 'string' ? b.deviceType.trim() : '';
      if (deviceName.length < 3 || !deviceType) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_DEVICE', message: 'deviceName (>= 3 chars) and deviceType are required.' },
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const deviceId =
        typeof b.deviceId === 'string' && b.deviceId.trim()
          ? b.deviceId.trim().replace(/[^a-zA-Z0-9_-]/g, '-')
          : `dev-${crypto.randomUUID().slice(0, 8)}`;

      const existingDevice = db.getDevice(deviceId) ?? (await deps.pgCore?.getDeviceWithAuth(deviceId))?.device;
      if (existingDevice) {
        res.status(409).json({
          ok: false,
          error: { code: 'DEVICE_EXISTS', message: `Device "${deviceId}" is already registered.` },
        });
        return;
      }

      const cred = generateDeviceCredential();
      const protocol = b.protocol === 'MQTT' || b.protocol === 'MANUAL' || b.protocol === 'PROVIDER_ADAPTER' ? b.protocol : 'HTTPS_REST';
      const mode: 'PHYSICAL' | 'SIMULATED' = b.mode === 'SIMULATED' ? 'SIMULATED' : 'PHYSICAL';
      const iotRepo = new IotRepository(db);
      const rawStationId = typeof b.stationId === 'string' && b.stationId.trim() ? b.stationId.trim() : null;
      const station = rawStationId ? iotRepo.getStationById(rawStationId) : null;
      if (rawStationId && !station) {
        res.status(400).json({
          ok: false,
          error: { code: 'STATION_NOT_FOUND', message: `Station "${rawStationId}" does not exist.` },
        });
        return;
      }

      const device: EnvironmentalDeviceRecord = {
        deviceId,
        deviceName,
        deviceType,
        manufacturer: typeof b.manufacturer === 'string' ? b.manufacturer.trim() : 'Unspecified',
        model: typeof b.model === 'string' ? b.model.trim() : 'Standard Node',
        ownerUid: p.uid,
        ownerDisplay: p.displayName,
        deploymentOrganization:
          typeof b.deploymentOrganization === 'string' ? b.deploymentOrganization.trim() : 'Community Monitoring Network',
        category: b.category || 'water',
        mode,
        stationId: station?.id ?? null,
        stationName: station?.name ?? null,
        location: {
          lat: Number(b.location?.lat ?? station?.lat ?? 0),
          lng: Number(b.location?.lng ?? station?.lng ?? 0),
          precisionM: Number(b.location?.precisionM ?? station?.precisionM ?? 250),
          label: String(b.location?.label || station?.name || 'Monitoring Site'),
          isApproximate: Boolean(b.location?.isApproximate ?? false),
        },
        privacyMode: b.privacyMode === 'restricted_organization' ? 'restricted_organization' : 'public_approximate',
        installedAt: typeof b.installedAt === 'string' ? b.installedAt : nowIso,
        operationalStatus:
          mode === 'SIMULATED'
            ? 'SIMULATING'
            : protocol === 'MANUAL'
              ? 'MANUAL'
              : 'NEVER_CONNECTED',
        lastCommunicationAt: null,
        firmwareVersion: typeof b.firmwareVersion === 'string' ? b.firmwareVersion : null,
        supportedMeasurements: Array.isArray(b.supportedMeasurements) && b.supportedMeasurements.length > 0
          ? b.supportedMeasurements
          : [{ measurementType: 'pm25', unit: 'ug/m3', minValid: 0, maxValid: 2000 }],
        parameterMappings:
          b.parameterMappings && typeof b.parameterMappings === 'object' && !Array.isArray(b.parameterMappings)
            ? (b.parameterMappings as Record<string, string>)
            : undefined,
        unitMappings:
          b.unitMappings && typeof b.unitMappings === 'object' && !Array.isArray(b.unitMappings)
            ? (b.unitMappings as Record<string, string>)
            : undefined,
        calibrationStatus: 'UNCALIBRATED',
        activeCalibrationId: null,
        dataQualityStatus: 'UNAVAILABLE',
        protocol,
        topicPattern: protocol === 'MQTT' ? `ecosphere/devices/${deviceId}/telemetry` : null,
        qos: b.qos === 0 || b.qos === 1 || b.qos === 2 ? b.qos : 1,
        credentialReference: cred.credentialReference,
        expectedIntervalS: Math.max(10, Number(b.expectedIntervalS) || 300),
        delayedMultiplier:
          Number.isFinite(Number(b.delayedMultiplier)) && Number(b.delayedMultiplier) >= 1.2
            ? Number(b.delayedMultiplier)
            : 2,
        offlineMultiplier:
          Number.isFinite(Number(b.offlineMultiplier)) && Number(b.offlineMultiplier) >= 2
            ? Number(b.offlineMultiplier)
            : 5,
        retiredAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      db.runTransaction(() => {
        db.saveDevice(device, cred.tokenHash);
        iotRepo.recordLifecycleEvent(
          {
            deviceId: device.deviceId,
            eventType: 'REGISTERED',
            actorUid: p.uid,
            actorDisplay: p.displayName,
            summary: `Registered ${mode} ${device.protocol} device "${device.deviceName}"`,
            details: {
              mode,
              protocol: device.protocol,
              stationId: device.stationId,
              credentialReference: cred.credentialReference,
            },
            occurredAt: nowIso,
          },
          { insideTransaction: true, actorRole: 'admin' },
        );
        db.appendAuditEvent({
          id: `aud-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'DEVICE_REGISTERED',
          targetType: 'device',
          targetId: device.deviceId,
          reason: `Registered ${mode} ${device.protocol} device "${device.deviceName}"`,
          metadata: { credentialReference: cred.credentialReference, mode, stationId: device.stationId },
          createdAt: nowIso,
        });
      });

      if (deps.pgCore) {
        try {
          await deps.pgCore.upsertUser({ uid: p.uid, email: p.email, displayName: p.displayName });
          await deps.pgCore.saveDevice(device, cred.tokenHash);
        } catch {
          res.status(503).json({
            ok: false,
            error: {
              code: 'POSTGRES_PERSISTENCE_FAILED',
              message: 'Device was saved locally but PostgreSQL persistence could not be confirmed.',
            },
          });
          return;
        }
      }

      res.status(201).json({
        ok: true,
        device,
        oneTimeDeviceToken: cred.rawToken,
        tokenWarning: 'Store this device token securely now. It cannot be retrieved again.',
      });
    },
  );

  router.post(
    '/monitoring/devices/:deviceId/rotate-token',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin']),
    async (req: Request, res: Response) => {
      const p = req.principal!;
      const device = db.getDevice(req.params.deviceId) ?? (await deps.pgCore?.getDeviceWithAuth(req.params.deviceId))?.device ?? null;
      if (!device) {
        res.status(404).json({ ok: false, error: { code: 'DEVICE_NOT_FOUND', message: 'Device not found.' } });
        return;
      }
      if (device.operationalStatus === 'DISABLED') {
        res.status(409).json({
          ok: false,
          error: { code: 'DEVICE_DISABLED', message: 'Cannot rotate credentials for a disabled device.' },
        });
        return;
      }
      const cred = generateDeviceCredential();
      const nowIso = new Date().toISOString();
      const updated: EnvironmentalDeviceRecord = {
        ...device,
        credentialReference: cred.credentialReference,
        updatedAt: nowIso,
      };
      const iotRepo = new IotRepository(db);
      db.runTransaction(() => {
        db.saveDevice(updated, cred.tokenHash);
        iotRepo.recordLifecycleEvent(
          {
            deviceId: device.deviceId,
            eventType: 'TOKEN_ROTATED',
            actorUid: p.uid,
            actorDisplay: p.displayName,
            summary: `Rotated credential (${cred.credentialReference})`,
            details: { credentialReference: cred.credentialReference },
            occurredAt: nowIso,
          },
          { insideTransaction: true, actorRole: 'admin' },
        );
        db.appendAuditEvent({
          id: `aud-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'DEVICE_TOKEN_ROTATED',
          targetType: 'device',
          targetId: device.deviceId,
          reason: String(req.body?.reason || 'Administrator rotated device telemetry credential'),
          metadata: { credentialReference: cred.credentialReference },
          createdAt: nowIso,
        });
      });
      if (deps.pgCore) {
        try {
          await deps.pgCore.upsertUser({ uid: p.uid, email: p.email, displayName: p.displayName });
          await deps.pgCore.saveDevice(updated, cred.tokenHash);
        } catch {
          res.status(503).json({
            ok: false,
            error: { code: 'POSTGRES_PERSISTENCE_FAILED', message: 'Credential rotation was recorded locally but PostgreSQL persistence could not be confirmed.' },
          });
          return;
        }
      }
      res.json({
        ok: true,
        device: updated,
        oneTimeDeviceToken: cred.rawToken,
        tokenWarning: 'Previous device token is invalidated. Store the new token securely now.',
      });
    },
  );

  router.post(
    '/monitoring/devices/:deviceId/disable',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin']),
    async (req: Request, res: Response) => {
      const p = req.principal!;
      const device = db.getDevice(req.params.deviceId) ?? (await deps.pgCore?.getDeviceWithAuth(req.params.deviceId))?.device ?? null;
      if (!device) {
        res.status(404).json({ ok: false, error: { code: 'DEVICE_NOT_FOUND', message: 'Device not found.' } });
        return;
      }
      const nowIso = new Date().toISOString();
      let updated: EnvironmentalDeviceRecord | null = null;
      const iotRepo = new IotRepository(db);
      db.runTransaction(() => {
        updated = db.revokeDeviceCredential(device.deviceId);
        iotRepo.recordLifecycleEvent(
          {
            deviceId: device.deviceId,
            eventType: 'DISABLED',
            actorUid: p.uid,
            actorDisplay: p.displayName,
            summary: String(req.body?.reason || 'Administrator disabled device and revoked credentials'),
            details: { previousStatus: device.operationalStatus },
            occurredAt: nowIso,
          },
          { insideTransaction: true, actorRole: 'admin' },
        );
        db.appendAuditEvent({
          id: `aud-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'DEVICE_DISABLED',
          targetType: 'device',
          targetId: device.deviceId,
          reason: String(req.body?.reason || 'Administrator disabled device and revoked credentials'),
          metadata: { previousStatus: device.operationalStatus },
          createdAt: nowIso,
        });
      });
      if (deps.pgCore && updated) {
        try {
          await deps.pgCore.saveDevice(updated, '');
        } catch {
          res.status(503).json({
            ok: false,
            error: { code: 'POSTGRES_PERSISTENCE_FAILED', message: 'Device was disabled locally but the revoked state could not be confirmed in PostgreSQL.' },
          });
          return;
        }
      }
      res.json({ ok: true, device: updated });
    },
  );

  router.post(
    '/monitoring/calibration',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin', 'researcher']),
    (req: Request, res: Response) => {
      const p = req.principal!;
      const body = req.body as CalibrationRecordInput;
      if (!body?.deviceId || !body?.calibrationDate || !body?.method || !body?.referenceStandard || !body?.result) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INVALID_CALIBRATION',
            message: 'deviceId, calibrationDate, method, referenceStandard, and result are required.',
          },
        });
        return;
      }

      const result = registerCalibrationRecord(db, body, p.uid, p.displayName);
      if (!result.ok) {
        res.status(400).json({
          ok: false,
          error: { code: 'CALIBRATION_REJECTED', message: result.error || 'Calibration rejected.' },
        });
        return;
      }
      res.status(201).json({ ok: true, calibration: result.record, calibrationStatus: result.calibrationStatus });
    },
  );

  // Telemetry Ingestion: accepts X-Device-Token OR authenticated admin/researcher
  router.post('/monitoring/telemetry', async (req: Request, res: Response) => {
    const deviceToken = req.header('X-Device-Token')?.trim() || '';
    const payload = req.body as TelemetryIngestPayload;
    const deviceId = typeof payload?.deviceId === 'string' ? payload.deviceId.trim() : '';

    let authorized = false;

    if (deviceToken) {
      let devCred = deviceId ? db.getDeviceWithCredentialHash(deviceId) : null;
      if (!devCred && deviceId && deps.pgCore) {
        try {
          devCred = await deps.pgCore.getDeviceWithAuth(deviceId);
        } catch {
          res.status(503).json({
            ok: false,
            error: { code: 'POSTGRES_READ_FAILED', message: 'Device credential verification is temporarily unavailable.' },
          });
          return;
        }
      }
      if (devCred && devCred.device.operationalStatus === 'DISABLED') {
        res.status(403).json({
          ok: false,
          error: { code: 'DEVICE_DISABLED', message: `Device "${deviceId}" has been disabled and its credentials revoked.` },
        });
        return;
      }
      if (!devCred || !verifyDeviceCredential(deviceToken, devCred.credentialHash)) {
        res.status(401).json({
          ok: false,
          error: { code: 'INVALID_DEVICE_TOKEN', message: 'Device credential authentication failed.' },
        });
        return;
      }
      authorized = true;
    } else if (req.headers.authorization?.startsWith('Bearer ')) {
      await new Promise<void>((resolve) => {
        auth.authenticate(req, res, () => {
          if (req.principal && hasAnyRole(req.principal.roles, ['admin', 'researcher'])) {
            authorized = true;
          } else {
            res.status(403).json({
              ok: false,
              error: { code: 'FORBIDDEN', message: 'Operator telemetry submission requires admin or researcher role.' },
            });
          }
          resolve();
        });
      });
      if (res.headersSent) return;
    } else {
      res.status(401).json({
        ok: false,
        error: {
          code: 'UNAUTHORIZED_TELEMETRY',
          message: 'Supply X-Device-Token or an authorized researcher/admin Bearer token.',
        },
      });
      return;
    }

    if (!authorized) return;

    const result = ingestTelemetry(db, payload);
    if (!result.ok) {
      const status = result.errorCode === 'DEVICE_DISABLED' ? 403 : 400;
      res.status(status).json({
        ok: false,
        error: {
          code: result.errorCode || 'TELEMETRY_INVALID',
          message: result.errorMessage || 'Telemetry payload failed validation and was logged to the dead-letter queue.',
        },
      });
      return;
    }

    if (result.measurement && deps.pgCore) {
      try {
        await deps.pgCore.ingestMeasurementTransactional(result.measurement, result.createdAlerts ?? []);
      } catch {
        res.status(503).json({
          ok: false,
          error: {
            code: 'POSTGRES_PERSISTENCE_FAILED',
            message: 'Telemetry passed validation but PostgreSQL persistence failed. Retry with the same measurement ID; ingestion is idempotent.',
          },
        });
        return;
      }
    } else if (!result.deduplicated && result.measurement) {
      deps.onTelemetryBroadcast?.(result.measurement, result.createdAlerts ?? []);
    }

    res.status(result.deduplicated ? 200 : 201).json({
      ok: true,
      deduplicated: Boolean(result.deduplicated),
      measurement: result.measurement,
      createdAlerts: result.createdAlerts ?? [],
    });
  });

  router.get('/monitoring/measurements', async (req: Request, res: Response) => {
    const viewer = await resolveOptionalViewer(req);
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined;
    const measurementType = typeof req.query.measurementType === 'string' ? req.query.measurementType : undefined;
    const fromIso = typeof req.query.from === 'string' ? req.query.from : undefined;
    const toIso = typeof req.query.to === 'string' ? req.query.to : undefined;
    const requestedLimit = req.query.limit ? Number(req.query.limit) : 120;
    const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(500, Math.floor(requestedLimit))) : 120;

    const deviceMap = new Map(db.listDevices().map((device) => [device.deviceId, device]));
    const measurementMap = new Map(
      db.listMeasurements({ deviceId, measurementType, fromIso, toIso, limit }).map((measurement) => [measurement.id, measurement]),
    );
    if (deps.pgCore) {
      try {
        for (const device of await deps.pgCore.listDevices()) {
          deviceMap.set(device.deviceId, device);
        }
        const persistedMeasurements = deviceId
          ? await deps.pgCore.listMeasurementsForDevice(deviceId, limit)
          : await deps.pgCore.listRecentMeasurements(limit);
        for (const measurement of persistedMeasurements) {
          measurementMap.set(measurement.id, measurement);
        }
      } catch {
        res.status(503).json({
          ok: false,
          error: { code: 'POSTGRES_READ_FAILED', message: 'Measurement history is temporarily unavailable.' },
        });
        return;
      }
    }

    const measurements = [...measurementMap.values()]
      .filter((measurement) => {
        if (deviceId && measurement.deviceId !== deviceId) return false;
        if (measurementType && measurement.measurementType !== measurementType) return false;
        if (fromIso && measurement.measuredAt < fromIso) return false;
        if (toIso && measurement.measuredAt > toIso) return false;
        const device = deviceMap.get(measurement.deviceId);
        return !device || device.privacyMode !== 'restricted_organization' || canViewRestrictedDevice(device, viewer);
      })
      .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))
      .slice(0, limit)
      .map((measurement) => (viewer ? measurement : { ...measurement, ownerUid: 'redacted' }));

    res.json({ ok: true, measurements });
  });

  router.get('/monitoring/forecasts', async (req: Request, res: Response) => {
    const viewer = await resolveOptionalViewer(req);
    const lat = Number.isFinite(Number(req.query.lat)) ? Number(req.query.lat) : 23.8103;
    const lng = Number.isFinite(Number(req.query.lng)) ? Number(req.query.lng) : 90.4125;
    const siteName =
      typeof req.query.siteName === 'string' && req.query.siteName.trim()
        ? req.query.siteName.trim().slice(0, 120)
        : 'Dhaka Atmospheric Basin';
    const rawHorizon = typeof req.query.horizon === 'string' ? req.query.horizon.trim().toLowerCase() : '72h';
    const horizonHours = rawHorizon === '24h' ? 24 : rawHorizon === '7d' ? 168 : 72;

    const meteo = await fetchOpenMeteoAirQualityTimeSeries({
      lat,
      lng,
      siteName,
      pastDays: 5,
      forecastDays: 7,
      timeoutMs: 8_000,
    });

    const forecasts: ProbabilisticForecastResult[] = [];
    if (meteo.ok) {
      for (const s of meteo.series) {
        if (s.historical.length >= MIN_FORECAST_SAMPLES) {
          forecasts.push(
            computeProbabilisticForecast(s.historical, {
              seriesId: `openmeteo-${meteo.lat.toFixed(2)}-${meteo.lng.toFixed(2)}-${s.parameter}`,
              label: `${siteName} · ${s.label}`,
              parameter: s.parameter,
              unit: s.unit,
              origin: 'OFFICIAL_EXTERNAL_DATA',
              attribution: meteo.attribution,
              horizonSteps: horizonHours,
              nonNegative: true,
              referenceSeries: s.camsForecast,
            }),
          );
        }
      }
    }

    // Aggregate persisted SQLite telemetry measurements by device + parameter
    const devicesById = new Map(db.listDevices().map((d) => [d.deviceId, d]));
    const measurements = db.listMeasurements({ limit: 500 }).filter((m) => {
      const dev = devicesById.get(m.deviceId);
      return !dev || dev.privacyMode !== 'restricted_organization' || canViewRestrictedDevice(dev, viewer);
    });

    const grouped = new Map<
      string,
      {
        deviceId: string;
        parameter: string;
        unit: string;
        latest: string;
        samples: Array<{ timestamp: string; value: number }>;
      }
    >();

    for (const m of measurements) {
      const key = `${m.deviceId}::${m.measurementType}`;
      let entry = grouped.get(key);
      if (!entry) {
        entry = {
          deviceId: m.deviceId,
          parameter: m.measurementType,
          unit: m.unit,
          latest: m.measuredAt,
          samples: [],
        };
        grouped.set(key, entry);
      }
      if (m.measuredAt > entry.latest) entry.latest = m.measuredAt;
      if (m.rawValue !== null && Number.isFinite(m.rawValue) && m.validationStatus !== 'INVALID' && m.validationStatus !== 'UNAVAILABLE') {
        entry.samples.push({ timestamp: m.measuredAt, value: m.rawValue });
      }
    }

    const telemetryReadiness: Array<{
      seriesId: string;
      deviceId: string;
      parameter: string;
      unit: string;
      samplesStored: number;
      forecastReady: boolean;
      latestUtc: string;
    }> = [];

    for (const [key, entry] of grouped.entries()) {
      const ready = entry.samples.length >= MIN_FORECAST_SAMPLES;
      telemetryReadiness.push({
        seriesId: key,
        deviceId: entry.deviceId,
        parameter: entry.parameter,
        unit: entry.unit,
        samplesStored: entry.samples.length,
        forecastReady: ready,
        latestUtc: entry.latest,
      });
      if (ready) {
        try {
          forecasts.push(
            computeProbabilisticForecast(entry.samples, {
              seriesId: `telemetry-${entry.deviceId}-${entry.parameter}`,
              label: `${devicesById.get(entry.deviceId)?.deviceName || entry.deviceId} · ${entry.parameter.toUpperCase()}`,
              parameter: entry.parameter,
              unit: entry.unit,
              origin: 'MEASURED',
              attribution: 'Local Monitoring Device Telemetry',
              horizonSteps: Math.min(24, horizonHours),
              nonNegative: entry.parameter !== 'temperature',
            }),
          );
        } catch {
          // Skip malformed cadence series
        }
      }
    }

    res.json({
      ok: true,
      status: forecasts.length > 0 ? 'ACTIVE' : 'COLLECTING_BASELINE',
      engine: 'HOLT_DAMPED_CONFORMAL_V1',
      minBaselineSamplesRequired: MIN_FORECAST_SAMPLES,
      location: { lat: meteo.lat, lng: meteo.lng, siteName },
      horizon: rawHorizon,
      generatedAt: new Date().toISOString(),
      forecasts,
      telemetryReadiness,
      providerReachable: meteo.ok,
    });
  });

  router.get('/monitoring/dead-letters', auth.authenticate, auth.requireRoles(['admin', 'researcher']), (req, res) => {
    const deviceId = typeof req.query.deviceId === 'string' && req.query.deviceId.trim() ? req.query.deviceId.trim() : null;
    const rows = deviceId ? db.listDeadLettersForDevice(deviceId, 100) : db.listDeadLetters(100);
    res.json({
      ok: true,
      deadLetters: rows.map((r) => ({ ...r, rawPayloadJson: redactSecretsFromJson(r.rawPayloadJson) })),
    });
  });

  router.get('/monitoring/alerts', async (req: Request, res: Response) => {
    const viewer = await resolveOptionalViewer(req);
    const devicesById = new Map(db.listDevices().map((d) => [d.deviceId, d]));
    const alerts = db
      .listAlerts({
        deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      })
      .filter((a) => {
        const dev = devicesById.get(a.deviceId);
        return !dev || dev.privacyMode !== 'restricted_organization' || canViewRestrictedDevice(dev, viewer);
      })
      .map((a) => (viewer ? a : { ...a, ownerUid: 'redacted' }));
    res.json({ ok: true, alerts });
  });

  router.post(
    '/monitoring/alerts/:id/acknowledge',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin', 'researcher', 'reviewer']),
    (req: Request, res: Response) => {
      const alert = db.getAlert(req.params.id);
      if (!alert) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Alert not found.' } });
        return;
      }
      const nowIso = new Date().toISOString();
      const updated: EnvironmentalAlertRecord = {
        ...alert,
        status: alert.status === 'RESOLVED' ? 'RESOLVED' : 'ACKNOWLEDGED',
        acknowledgedByUid: req.principal!.uid,
        acknowledgedAt: nowIso,
        updatedAt: nowIso,
      };
      db.saveAlert(updated);
      deps.onAlertBroadcast?.(updated);
      res.json({ ok: true, alert: updated });
    },
  );

  router.post(
    '/monitoring/alerts/:id/resolve',
    auth.authenticate,
    auth.requireVerifiedEmail,
    auth.requireRoles(['admin', 'researcher', 'reviewer']),
    (req: Request, res: Response) => {
      const alert = db.getAlert(req.params.id);
      if (!alert) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Alert not found.' } });
        return;
      }
      const nowIso = new Date().toISOString();
      const updated: EnvironmentalAlertRecord = {
        ...alert,
        status: 'RESOLVED',
        resolvedByUid: req.principal!.uid,
        resolvedAt: nowIso,
        resolutionNote: typeof req.body?.resolutionNote === 'string' ? req.body.resolutionNote : 'Resolved by operator.',
        updatedAt: nowIso,
      };
      db.saveAlert(updated);
      deps.onAlertBroadcast?.(updated);
      res.json({ ok: true, alert: updated });
    },
  );

  router.get('/monitoring/mqtt/status', (_req: Request, res: Response) => {
    res.json({ ok: true, mqtt: mqttWorker.getStatus() });
  });

  router.get('/monitoring/providers', async (req: Request, res: Response) => {
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
    const siteName = typeof req.query.siteName === 'string' ? req.query.siteName : undefined;
    const sitesParam = typeof req.query.sites === 'string' ? req.query.sites.split(',').filter(Boolean) : undefined;

    const [openMeteo, usgs, openAq, copernicus] = await Promise.all([
      fetchOpenMeteoAirQuality({ lat, lng, siteName }),
      fetchUsgsWaterServices({ siteIds: sitesParam }),
      fetchOpenAqProvider(),
      probeCopernicusProviderStatus(),
    ]);

    res.json({
      ok: true,
      providers: [openMeteo, usgs, openAq, copernicus],
      fetchedAt: new Date().toISOString(),
    });
  });

  router.post(
    '/monitoring/satellite/analyze',
    auth.authenticate,
    auth.requireVerifiedEmail,
    async (req: Request, res: Response) => {
      const analysis = await analyzeSatelliteSceneAsync(req.body ?? {});
      res.json(analysis);
    },
  );

  // --------------------------------------------------------------------------
  // Notifications
  // --------------------------------------------------------------------------
  router.get('/notifications', auth.authenticate, (req: Request, res: Response) => {
    res.json({ ok: true, notifications: db.listNotifications(req.principal!.uid) });
  });

  router.post('/notifications/:id/read', auth.authenticate, (req: Request, res: Response) => {
    const updated = db.markNotificationRead(req.principal!.uid, req.params.id);
    if (!updated) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Notification not found.' } });
      return;
    }
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // Controlled Local-to-Cloud Migration
  // --------------------------------------------------------------------------
  router.post(
    '/migration/preview',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const payload = req.body ?? {};
      const reports = Array.isArray(payload.reports) ? payload.reports : [];
      const notifications = Array.isArray(payload.notifications) ? payload.notifications : [];

      const existingIds = new Set(db.listReportRows().map((r) => r.report.id));
      let eligibleReports = 0;
      let duplicateReports = 0;
      let excludedDemoReports = 0;
      const invalidReports: Array<{ id: string; reason: string }> = [];

      for (const rep of reports) {
        if (!rep || typeof rep !== 'object') continue;
        const id = String(rep.id || '');
        if (rep.isDemo || isDemoIdentifier(id) || isDemoIdentifier(rep.ownerPersonaKey)) {
          excludedDemoReports += 1;
          continue;
        }
        if (!rep.title || !rep.description || !rep.category) {
          invalidReports.push({ id: id || 'unknown', reason: 'Missing title, description, or category' });
          continue;
        }
        if (existingIds.has(id)) {
          duplicateReports += 1;
        } else {
          eligibleReports += 1;
        }
      }

      const eligibleNotifications = notifications.filter(
        (n: Record<string, unknown>) => n && !n.isDemo && !isDemoIdentifier(n.id),
      ).length;

      res.json({
        ok: true,
        preview: {
          eligibleReports,
          duplicateReports,
          excludedDemoReports,
          invalidReports,
          eligibleNotifications,
        },
      });
    },
  );

  router.post(
    '/migration/execute',
    auth.authenticate,
    auth.requireVerifiedEmail,
    (req: Request, res: Response) => {
      const p = req.principal!;
      const payload = req.body ?? {};
      const reports = Array.isArray(payload.reports) ? payload.reports : [];
      const notifications = Array.isArray(payload.notifications) ? payload.notifications : [];

      const existingIds = new Set(db.listReportRows().map((r) => r.report.id));
      const migratedReportIds: string[] = [];
      const skippedDuplicateIds: string[] = [];
      const excludedDemoIds: string[] = [];
      const errors: Array<{ id: string; error: string }> = [];
      let migratedNotificationsCount = 0;

      const nowIso = new Date().toISOString();
      const batchId = `mig-${crypto.randomUUID().slice(0, 10)}`;

      db.runTransaction(() => {
        for (const rep of reports) {
          if (!rep || typeof rep !== 'object') continue;
          const id = String(rep.id || `rep-${crypto.randomUUID().slice(0, 8)}`);
          if (rep.isDemo || isDemoIdentifier(id) || isDemoIdentifier(rep.ownerPersonaKey)) {
            excludedDemoIds.push(id);
            continue;
          }
          if (existingIds.has(id)) {
            skippedDuplicateIds.push(id);
            continue;
          }
          if (!rep.title || !rep.description || !rep.category) {
            errors.push({ id, error: 'Missing required fields (category, title, or description).' });
            continue;
          }

          const migratedReport: ApiReportSummary = {
            ...(rep as ApiReportSummary),
            id,
            ownerUid: p.uid,
            serverVersion: 1,
            isDemo: false,
            ownerDisplay: p.displayName,
            updatedAt: String(rep.updatedAt || nowIso),
          };
          const priv = {
            exactLat: rep.privateCoordinates?.lat,
            exactLng: rep.privateCoordinates?.lng,
          };
          db.saveReport(migratedReport, priv);

          if (migratedReport.status !== 'DRAFT' && migratedReport.status !== 'WITHDRAWN') {
            const assessment = assessReportEvidence(migratedReport, 'system-auto', 'System Automated Assessor', []);
            const trustScore = calculateEnvironmentalTrustScore(migratedReport, assessment, []);
            db.saveEvidenceAssessment(assessment);
            db.saveTrustScoreAndHistory(trustScore);
            db.saveVerificationCase({
              id: `case-${id}`,
              reportId: id,
              reportVersion: 1,
              status: 'QUEUED',
              assignedReviewerIds: [],
              priority: migratedReport.category === 'water' || migratedReport.category === 'air' ? 'HIGH' : 'NORMAL',
              category: migratedReport.category,
              title: migratedReport.title,
              openedAt: migratedReport.submittedAt || nowIso,
              updatedAt: nowIso,
            });
          }

          migratedReportIds.push(id);
          existingIds.add(id);
        }

        if (payload.preferences && typeof payload.preferences === 'object') {
          db.upsertUserFromPrincipal({ uid: p.uid, email: p.email, displayName: p.displayName });
          db.updateUserProfile(p.uid, { preferencesJson: JSON.stringify(payload.preferences) }, nowIso);
        }

        for (const n of notifications) {
          if (!n || typeof n !== 'object' || n.isDemo || isDemoIdentifier(n.id)) continue;
          try {
            db.addNotification({
              id: String(n.id || `notif-${crypto.randomUUID().slice(0, 8)}`),
              recipientUid: p.uid,
              type: (n.type as 'report') || 'system',
              title: String(n.title || 'Migrated notification'),
              summary: String(n.summary || ''),
              link: String(n.link || '/app/notifications'),
              createdAt: String(n.createdAt || nowIso),
              readAt: typeof n.readAt === 'string' ? n.readAt : null,
            });
            migratedNotificationsCount += 1;
          } catch {
            // Skip duplicate notification IDs silently
          }
        }

        const summary = {
          batchId,
          migratedReportIds,
          skippedDuplicateIds,
          excludedDemoIds,
          migratedNotificationsCount,
          errors,
        };
        db.recordMigrationBatch(batchId, p.uid, summary, nowIso);
        db.appendAuditEvent({
          id: `aud-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'LOCAL_TO_CLOUD_MIGRATION_EXECUTED',
          targetType: 'migration_batch',
          targetId: batchId,
          reason: `Migrated ${migratedReportIds.length} report(s), excluded ${excludedDemoIds.length} DEMO item(s)`,
          metadata: summary,
          createdAt: nowIso,
        });
      });

      res.json({
        ok: true,
        summary: {
          batchId,
          migratedReportsCount: migratedReportIds.length,
          migratedReportIds,
          skippedDuplicateIds,
          excludedDemoIds,
          migratedNotificationsCount,
          errors,
        },
      });
    },
  );

  router.use('/spatial', createSpatialApiRouter(db, auth));
  router.use('/monitoring/anomalies', createAnomalyApiRouter(db, auth));
  router.use('/monitoring/satellite', createSatelliteApiRouter(db, auth, { verifyToken: deps.verifyToken }));
  router.use('/hydrology', createHydrologyApiRouter(db, auth));
  router.use('/science/measurements', createScienceMeasurementsRouter(db, auth));
  router.use('/models', createDigitalTwinRouter(db, auth));
  router.use('/impact', createImpactRouter(db, auth));
  router.use('/evidence/ledger', createEvidenceLedgerRouter(db, auth));
  router.use('/monitoring/soil', createSoilMonitoringRouter(db, auth));
  router.use('/monitoring', createIotExtensionsRouter(db, auth));
  router.use('/comparison', createComparisonRouter(db, auth));
  router.use('/trees', createTreeRouter(db, auth));
  router.use('/recommendations', createRecommendationRouter(db, auth));
  router.use('/waste', createWasteRouter(db, auth));
  router.use('/research', createResearchRouter(db, auth));
  router.use('/interventions', createInterventionRouter(db, auth));
  router.use(
    '/collaboration',
    createCollaborationRouter({
      sqliteDb: db,
      pgDb: deps.pgDb,
      objectStorage: deps.objectStorage,
      verifyFirebaseToken: deps.verifyToken,
      isDemoSandbox: deps.isDemoSandbox,
    }),
  );
  router.use(
    '/blueprints',
    createBlueprintRouter(db, auth, deps.blueprintExportsDir ? { exportsDir: deps.blueprintExportsDir } : undefined),
  );

  if (!deps.isDemoSandbox) {
    router.use('/demo', createDemoRouter());
  }

  return router;
}
