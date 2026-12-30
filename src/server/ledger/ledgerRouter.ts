import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import { hasStrictAssignedRole as hasAnyRole, type Role } from '../../app/roles';
import type { BackendDatabase } from '../db';
import { createRateLimitMiddleware, SlidingWindowRateLimiter } from '../rateLimit';
import { readCheckpointSigningConfig, verifyLedgerChain } from './hashChain';
import { LedgerService } from './ledgerService';
import {
  ALLOWED_EVENT_TYPES,
  ALLOWED_SOURCE_TYPES,
  CANONICALIZATION_VERSION,
  CHECKPOINT_SCHEMA_VERSION,
  GENESIS_PREVIOUS_HASH,
  HASH_CHAIN_VERSION,
  LEDGER_IDENTIFIER,
  LEDGER_SCHEMA_VERSION,
  LEDGER_TAMPER_EVIDENT_NOTICE,
  type LedgerEventType,
  type LedgerSourceType,
  type VerificationMode,
} from './ledgerTypes';

type AuthMiddlewareBundle = {
  authenticate: (req: Request, res: Response, next: () => void) => Promise<void> | void;
  requireVerifiedEmail: (req: Request, res: Response, next: () => void) => void;
  requireRoles: (roles: Role[]) => (req: Request, res: Response, next: () => void) => void;
};

const VALID_ID_RE = /^[a-zA-Z0-9._:-]{1,160}$/;
const SERVER_CONTROLLED_FIELDS = [
  'currentHash',
  'current_hash',
  'previousHash',
  'previous_hash',
  'payloadHash',
  'payload_hash',
  'sequenceNumber',
  'sequence_number',
  'recordedAt',
  'recorded_at',
  'actorId',
  'actor_id',
  'actorRole',
  'actor_role',
];

function isValidId(raw: string): boolean {
  return VALID_ID_RE.test(raw);
}

function getPrimaryRoleLabel(roles: Role[]): string {
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('reviewer')) return 'reviewer';
  if (roles.includes('researcher')) return 'researcher';
  return roles[0] || 'member';
}

export function createEvidenceLedgerRouter(
  db: BackendDatabase,
  auth: AuthMiddlewareBundle,
): Router {
  const router = createRouter();
  const service = new LedgerService(db);
  const repo = service.repo;

  const verifyLimiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: 'ledger-verify',
  });
  const appendLimiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: 'ledger-append',
  });

  const requireVerified = [auth.authenticate, auth.requireVerifiedEmail];

  // --------------------------------------------------------------------------
  // Public readiness & cryptographic specification metadata (zero PII/secrets)
  // --------------------------------------------------------------------------
  router.get('/status', (_req: Request, res: Response) => {
    const signing = readCheckpointSigningConfig();
    const counts = repo.getDashboardCounts();
    const latest = repo.getLatestEvent();
    const latestCp = repo.getLatestCheckpoint();
    const latestVer = repo.getLatestVerification();
    res.json({
      ok: true,
      service: 'ecosphere-evidence-ledger-f08',
      ledgerId: LEDGER_IDENTIFIER,
      schemaVersion: LEDGER_SCHEMA_VERSION,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      hashChainVersion: HASH_CHAIN_VERSION,
      checkpointSchemaVersion: CHECKPOINT_SCHEMA_VERSION,
      hashAlgorithm: 'SHA-256',
      genesisPreviousHash: GENESIS_PREVIOUS_HASH,
      supportedEventTypes: ALLOWED_EVENT_TYPES,
      supportedSourceTypes: ALLOWED_SOURCE_TYPES,
      checkpointSigning: {
        configured: signing.configured,
        algorithm: signing.algorithm,
        publicKeyFingerprint: signing.publicKeyFingerprint,
        status: signing.configured ? 'SIGNED_CAPABLE' : 'UNSIGNED_ONLY',
      },
      summary: {
        totalEvents: counts.totalEvents,
        latestSequenceNumber: latest?.sequenceNumber ?? 0,
        latestCheckpointId: latestCp?.id ?? null,
        latestCheckpointSignatureStatus: latestCp?.signatureStatus ?? null,
        lastVerificationStatus: latestVer?.status ?? 'UNVERIFIED',
        lastVerifiedAt: latestVer?.verifiedAt ?? null,
      },
      securityNotice: LEDGER_TAMPER_EVIDENT_NOTICE,
      timestamp: new Date().toISOString(),
    });
  });

  // --------------------------------------------------------------------------
  // Authenticated dashboard summary (live SQLite counts only)
  // --------------------------------------------------------------------------
  router.get('/dashboard', ...requireVerified, (_req: Request, res: Response) => {
    const counts = repo.getDashboardCounts();
    const latest = repo.getLatestEvent();
    const latestCp = repo.getLatestCheckpoint();
    const latestVer = repo.getLatestVerification();
    const signing = readCheckpointSigningConfig();
    const reconciliation = repo.getReconciliationReport();

    res.json({
      ok: true,
      counts,
      latestEvent: latest
        ? {
            id: latest.id,
            sequenceNumber: latest.sequenceNumber,
            eventType: latest.eventType,
            sourceType: latest.sourceType,
            sourceRecordId: latest.sourceRecordId,
            recordedAt: latest.recordedAt,
            currentHash: latest.currentHash,
          }
        : null,
      latestCheckpoint: latestCp,
      latestVerification: latestVer
        ? {
            id: latestVer.id,
            mode: latestVer.mode,
            status: latestVer.status,
            verifiedAt: latestVer.verifiedAt,
            totalExamined: latestVer.totalExamined,
            validCount: latestVer.validCount,
            invalidCount: latestVer.invalidCount,
            unsupportedCount: latestVer.unsupportedCount,
            firstInvalidSequence: latestVer.firstInvalidSequence,
            affectedEventId: latestVer.affectedEventId,
            failureCategory: latestVer.failureCategory,
            summaryMessage: latestVer.summaryMessage,
          }
        : null,
      signingConfigured: signing.configured,
      signingAlgorithm: signing.algorithm,
      reconciliationSummary: {
        reportsMissing: reconciliation.reports.missingIds.length,
        reviewsMissing: reconciliation.verificationReviews.missingIds.length,
        measurementsMissing: reconciliation.scientificMeasurements.missingIds.length,
        interventionsMissing: reconciliation.interventions.missingIds.length,
      },
      securityNotice: LEDGER_TAMPER_EVIDENT_NOTICE,
    });
  });

  // --------------------------------------------------------------------------
  // Append-only enforcement: explicitly reject UPDATE / DELETE HTTP verbs
  // --------------------------------------------------------------------------
  const rejectMutation = (req: Request, res: Response) => {
    const p = req.principal;
    repo.logSecurityEvent({
      actorUid: p?.uid ?? 'anonymous',
      actorRole: p ? getPrimaryRoleLabel(p.roles) : 'unauthenticated',
      eventCategory: 'APPEND_ONLY',
      action: `HTTP_${req.method}_REJECTED`,
      outcome: 'REJECTED',
      targetType: 'evidence_ledger',
      targetId: req.params.id ?? null,
      detail: { path: req.originalUrl },
    });
    res.status(405).json({
      ok: false,
      error: {
        code: 'LEDGER_APPEND_ONLY',
        message: 'Evidence ledger records are append-only and cannot be modified or deleted. Append a LEDGER_EVENT_CORRECTED event instead.',
      },
    });
  };
  router.put('/events', rejectMutation);
  router.patch('/events', rejectMutation);
  router.delete('/events', rejectMutation);
  router.put('/events/:id', rejectMutation);
  router.patch('/events/:id', rejectMutation);
  router.delete('/events/:id', rejectMutation);

  // --------------------------------------------------------------------------
  // POST /evidence/ledger/events — Append an authorized evidence event
  // --------------------------------------------------------------------------
  router.post(
    '/events',
    ...requireVerified,
    createRateLimitMiddleware(appendLimiter),
    (req: Request, res: Response) => {
      const p = req.principal!;
      const actorRole = getPrimaryRoleLabel(p.roles);
      const body = (req.body ?? {}) as Record<string, unknown>;

      // Reject any attempt to supply or override server-controlled hash/sequence/actor fields
      const forgedFields = SERVER_CONTROLLED_FIELDS.filter((f) => f in body);
      if (forgedFields.length > 0) {
        repo.logSecurityEvent({
          actorUid: p.uid,
          actorRole,
          eventCategory: 'VALIDATION',
          action: 'FORGED_SERVER_FIELDS_REJECTED',
          outcome: 'REJECTED',
          targetType: 'evidence_ledger',
          targetId: null,
          detail: { forgedFields },
        });
        res.status(400).json({
          ok: false,
          error: {
            code: 'SERVER_CONTROLLED_FIELD_FORBIDDEN',
            message: `Clients cannot supply server-controlled fields: ${forgedFields.join(', ')}.`,
          },
        });
        return;
      }

      if (body.schemaVersion && body.schemaVersion !== LEDGER_SCHEMA_VERSION) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'UNSUPPORTED_SCHEMA_VERSION',
            message: `Unsupported schemaVersion "${String(body.schemaVersion)}". Supported: ${LEDGER_SCHEMA_VERSION}.`,
          },
        });
        return;
      }

      const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : '';
      const sourceType = typeof body.sourceType === 'string' ? body.sourceType.trim() : '';
      const sourceRecordId = typeof body.sourceRecordId === 'string' ? body.sourceRecordId.trim() : '';
      const payload = body.payload;

      if (!ALLOWED_EVENT_TYPES.includes(eventType as LedgerEventType)) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_EVENT_TYPE', message: `Invalid or unsupported eventType "${eventType}".` },
        });
        return;
      }
      if (!ALLOWED_SOURCE_TYPES.includes(sourceType as LedgerSourceType)) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_SOURCE_TYPE', message: `Invalid or unsupported sourceType "${sourceType}".` },
        });
        return;
      }
      if (!sourceRecordId || !isValidId(sourceRecordId)) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_SOURCE_RECORD_ID', message: 'A valid sourceRecordId is required.' },
        });
        return;
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'Event payload must be a JSON object.' },
        });
        return;
      }

      // Least-privilege RBAC for manual event append
      const isElevated = hasAnyRole(p.roles, ['researcher', 'reviewer', 'admin']);
      const isReviewerOrAdmin = hasAnyRole(p.roles, ['reviewer', 'admin']);
      if (eventType.startsWith('VERIFICATION_') && !isReviewerOrAdmin) {
        repo.logSecurityEvent({
          actorUid: p.uid,
          actorRole,
          eventCategory: 'RBAC',
          action: 'UNAUTHORIZED_VERIFICATION_EVENT_APPEND',
          outcome: 'REJECTED',
          targetType: sourceType,
          targetId: sourceRecordId,
          detail: { eventType },
        });
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Only reviewers or administrators may append verification decision events.' },
        });
        return;
      }
      if (eventType === 'LEDGER_EVENT_CORRECTED' && !isReviewerOrAdmin) {
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Only reviewers or administrators may append superseding ledger correction events.' },
        });
        return;
      }
      if (!isElevated && sourceType !== 'citizen_report') {
        repo.logSecurityEvent({
          actorUid: p.uid,
          actorRole,
          eventCategory: 'RBAC',
          action: 'UNAUTHORIZED_EVENT_APPEND',
          outcome: 'REJECTED',
          targetType: sourceType,
          targetId: sourceRecordId,
          detail: { eventType },
        });
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Community members may only record events referencing their own citizen reports.',
          },
        });
        return;
      }

      // Validate canonical source reference exists in EcoSphere DB
      if (sourceType !== 'evidence_ledger_correction') {
        if (!repo.sourceRecordExists(sourceType, sourceRecordId)) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'SOURCE_RECORD_NOT_FOUND',
              message: `Referenced canonical ${sourceType} record "${sourceRecordId}" does not exist.`,
            },
          });
          return;
        }
        // Check ownership for member role on citizen reports
        if (!isElevated && sourceType === 'citizen_report') {
          const rep = db.getReportRow(sourceRecordId);
          if (!rep || rep.report.ownerUid !== p.uid) {
            res.status(403).json({
              ok: false,
              error: { code: 'FORBIDDEN', message: 'Cannot record ledger events for another user’s report.' },
            });
            return;
          }
        }
      }

      const idempotencyKey =
        typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
          ? body.idempotencyKey.trim().slice(0, 128)
          : typeof req.headers['idempotency-key'] === 'string'
            ? req.headers['idempotency-key'].trim().slice(0, 128)
            : null;

      try {
        const result = repo.appendEvent(
          {
            idempotencyKey,
            eventType: eventType as LedgerEventType,
            sourceType: sourceType as LedgerSourceType,
            sourceRecordId,
            actorId: p.uid,
            actorRole,
            occurredAt: typeof body.occurredAt === 'string' ? body.occurredAt : null,
            payload: payload as Record<string, unknown>,
            metadata:
              body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
                ? (body.metadata as Record<string, unknown>)
                : {},
            supersedesEventId: typeof body.supersedesEventId === 'string' ? body.supersedesEventId.trim() : null,
          },
          { rejectDuplicateIdempotency: true },
        );

        db.appendAuditEvent({
          id: `aud-${result.record.id.slice(-10)}`,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: `LEDGER_${eventType}`,
          targetType: sourceType,
          targetId: sourceRecordId,
          reason: `Appended seq #${result.record.sequenceNumber} to evidence ledger`,
          metadata: { ledgerEventId: result.record.id, currentHash: result.record.currentHash },
          createdAt: result.record.recordedAt,
        });

        res.status(201).json({ ok: true, event: result.record });
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === 'DUPLICATE_IDEMPOTENCY_KEY') {
          res.status(409).json({
            ok: false,
            error: {
              code: 'DUPLICATE_IDEMPOTENCY_KEY',
              message: err instanceof Error ? err.message : 'Duplicate idempotency key.',
            },
          });
          return;
        }
        res.status(400).json({
          ok: false,
          error: {
            code: 'LEDGER_APPEND_FAILED',
            message: err instanceof Error ? err.message : 'Failed to append evidence event.',
          },
        });
      }
    },
  );

  // --------------------------------------------------------------------------
  // GET /evidence/ledger/events — Paginated, filtered ledger event timeline
  // --------------------------------------------------------------------------
  router.get('/events', ...requireVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const isPrivileged = hasAnyRole(p.roles, ['reviewer', 'admin']);

    const actorIdFilter = typeof req.query.actorId === 'string' && req.query.actorId.trim() ? req.query.actorId.trim() : undefined;
    if (actorIdFilter && !isPrivileged && actorIdFilter !== p.uid) {
      res.status(403).json({
        ok: false,
        error: { code: 'FORBIDDEN_ACTOR_FILTER', message: 'Filtering by another actor ID requires reviewer or administrator access.' },
      });
      return;
    }

    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 25));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const order = req.query.order === 'asc' ? 'asc' : 'desc';

    const { events, total } = repo.listEvents({
      eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
      sourceType: typeof req.query.sourceType === 'string' ? req.query.sourceType : undefined,
      sourceRecordId: typeof req.query.sourceRecordId === 'string' ? req.query.sourceRecordId : undefined,
      actorId: actorIdFilter,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      fromIso: typeof req.query.fromIso === 'string' ? req.query.fromIso : undefined,
      toIso: typeof req.query.toIso === 'string' ? req.query.toIso : undefined,
      order,
      limit,
      offset,
    });

    const sanitized = events.map((ev) => service.sanitizeEventForViewer(ev, p.uid, isPrivileged));
    res.json({
      ok: true,
      events: sanitized,
      pagination: { total, limit, offset, order, hasMore: offset + sanitized.length < total },
    });
  });

  // --------------------------------------------------------------------------
  // GET /evidence/ledger/events/:id — Single event detail + live verification
  // --------------------------------------------------------------------------
  router.get('/events/:id', ...requireVerified, (req: Request, res: Response) => {
    const id = req.params.id;
    if (!isValidId(id)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid event ID.' } });
      return;
    }
    const ev = repo.getEventById(id);
    if (!ev) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Ledger event not found.' } });
      return;
    }
    const p = req.principal!;
    const isPrivileged = hasAnyRole(p.roles, ['reviewer', 'admin']);
    const verification = service.verify({
      mode: 'single',
      eventId: ev.id,
      triggeredByUid: p.uid,
      persist: false,
    });
    const related = repo
      .listSourceHistory(ev.sourceType, ev.sourceRecordId)
      .filter((r) => r.id !== ev.id)
      .map((r) => ({
        id: r.id,
        sequenceNumber: r.sequenceNumber,
        eventType: r.eventType,
        recordedAt: r.recordedAt,
        currentHash: r.currentHash,
      }));
    const sourceExists = repo.sourceRecordExists(ev.sourceType, ev.sourceRecordId);

    res.json({
      ok: true,
      event: service.sanitizeEventForViewer(ev, p.uid, isPrivileged),
      verification,
      relatedEvents: related,
      sourceExists,
    });
  });

  // --------------------------------------------------------------------------
  // GET /evidence/ledger/sources/:sourceType/:sourceRecordId — Source history
  // --------------------------------------------------------------------------
  router.get('/sources/:sourceType/:sourceRecordId', ...requireVerified, (req: Request, res: Response) => {
    const { sourceType, sourceRecordId } = req.params;
    if (!ALLOWED_SOURCE_TYPES.includes(sourceType as LedgerSourceType) || !isValidId(sourceRecordId)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_SOURCE', message: 'Invalid sourceType or sourceRecordId.' } });
      return;
    }
    const p = req.principal!;
    const isPrivileged = hasAnyRole(p.roles, ['reviewer', 'admin']);
    const events = repo.listSourceHistory(sourceType, sourceRecordId);
    const sourceExists = repo.sourceRecordExists(sourceType, sourceRecordId);
    const verification = verifyLedgerChain({
      mode: 'source',
      events,
      sourceType,
      sourceRecordId,
      sourceExists: (st, sid) => repo.sourceRecordExists(st, sid),
    });

    res.json({
      ok: true,
      sourceType,
      sourceRecordId,
      sourceExists,
      ledgerStatus: events.length === 0 ? 'MISSING_LEDGER_EVENT' : verification.status,
      verification,
      events: events.map((ev) => service.sanitizeEventForViewer(ev, p.uid, isPrivileged)),
    });
  });

  // --------------------------------------------------------------------------
  // GET /evidence/ledger/verify — Multi-mode cryptographic verification
  // --------------------------------------------------------------------------
  router.get(
    '/verify',
    ...requireVerified,
    createRateLimitMiddleware(verifyLimiter),
    (req: Request, res: Response) => {
      const p = req.principal!;
      const rawMode = String(req.query.mode || 'full').toLowerCase();
      const allowedModes: VerificationMode[] = ['full', 'single', 'range', 'source', 'checkpoint', 'post_restore'];
      if (!allowedModes.includes(rawMode as VerificationMode)) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_MODE', message: `Unsupported mode "${rawMode}". Supported: ${allowedModes.join(', ')}.` },
        });
        return;
      }
      const mode = rawMode as VerificationMode;
      const startSeq = req.query.startSeq !== undefined ? Number(req.query.startSeq) : undefined;
      const endSeq = req.query.endSeq !== undefined ? Number(req.query.endSeq) : undefined;
      if (mode === 'range' && (startSeq === undefined || !Number.isFinite(startSeq) || startSeq < 1)) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_RANGE', message: 'Valid positive startSeq is required for range mode.' } });
        return;
      }
      if (endSeq !== undefined && (!Number.isFinite(endSeq) || endSeq < (startSeq ?? 1))) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_RANGE', message: 'endSeq must be >= startSeq.' } });
        return;
      }

      const result = service.verify({
        mode,
        triggeredByUid: p.uid,
        eventId: typeof req.query.eventId === 'string' ? req.query.eventId : undefined,
        startSeq,
        endSeq,
        sourceType: typeof req.query.sourceType === 'string' ? req.query.sourceType : undefined,
        sourceRecordId: typeof req.query.sourceRecordId === 'string' ? req.query.sourceRecordId : undefined,
        checkpointId: typeof req.query.checkpointId === 'string' ? req.query.checkpointId : undefined,
        persist: req.query.persist !== 'false',
      });

      res.json({ ok: true, verification: result });
    },
  );

  router.get('/verifications', ...requireVerified, (req: Request, res: Response) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    res.json({ ok: true, verifications: repo.listVerifications(limit) });
  });

  // --------------------------------------------------------------------------
  // Checkpoints (create: reviewer/admin; list/verify: verified signed-in)
  // --------------------------------------------------------------------------
  router.get('/checkpoints', ...requireVerified, (_req: Request, res: Response) => {
    const signing = readCheckpointSigningConfig();
    res.json({
      ok: true,
      signingConfigured: signing.configured,
      signingAlgorithm: signing.algorithm,
      publicKeyFingerprint: signing.publicKeyFingerprint,
      checkpoints: repo.listCheckpoints(50),
    });
  });

  router.get('/checkpoints/:id', ...requireVerified, (req: Request, res: Response) => {
    const cp = repo.getCheckpoint(req.params.id);
    if (!cp) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Checkpoint not found.' } });
      return;
    }
    res.json({ ok: true, checkpoint: cp });
  });

  router.post(
    '/checkpoints',
    ...requireVerified,
    auth.requireRoles(['reviewer', 'admin']),
    (req: Request, res: Response) => {
      try {
        const p = req.principal!;
        const out = service.createCheckpoint(p.uid, getPrimaryRoleLabel(p.roles));
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'CHECKPOINT_REFUSED',
            message: err instanceof Error ? err.message : 'Unable to create checkpoint.',
          },
        });
      }
    },
  );

  router.post('/checkpoints/:id/verify', ...requireVerified, (req: Request, res: Response) => {
    try {
      const out = service.verifyCheckpoint(req.params.id, req.principal!.uid);
      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(404).json({
        ok: false,
        error: { code: 'CHECKPOINT_NOT_FOUND', message: err instanceof Error ? err.message : 'Checkpoint not found.' },
      });
    }
  });

  // --------------------------------------------------------------------------
  // Reconciliation, Outbox & Security Monitoring
  // --------------------------------------------------------------------------
  router.get(
    '/reconciliation',
    ...requireVerified,
    auth.requireRoles(['researcher', 'reviewer', 'admin']),
    (_req: Request, res: Response) => {
      res.json({ ok: true, reconciliation: repo.getReconciliationReport() });
    },
  );

  router.get('/outbox', ...requireVerified, auth.requireRoles(['admin']), (req: Request, res: Response) => {
    const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    res.json({ ok: true, items: repo.listOutbox(status, 100) });
  });

  router.post('/outbox/retry', ...requireVerified, auth.requireRoles(['admin']), (req: Request, res: Response) => {
    const p = req.principal!;
    const out = service.retryOutboxEvents(p.uid, getPrimaryRoleLabel(p.roles));
    res.json({ ok: true, ...out });
  });

  router.get('/security-events', ...requireVerified, auth.requireRoles(['admin']), (req: Request, res: Response) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    res.json({ ok: true, events: repo.listSecurityEvents(limit) });
  });

  // --------------------------------------------------------------------------
  // Backups (Admin only)
  // --------------------------------------------------------------------------
  router.get('/backups', ...requireVerified, auth.requireRoles(['admin']), (_req: Request, res: Response) => {
    res.json({ ok: true, backups: repo.listBackups(30) });
  });

  router.post('/backups', ...requireVerified, auth.requireRoles(['admin']), (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const backup = service.createVerifiedBackup(p.uid, getPrimaryRoleLabel(p.roles));
      res.status(201).json({ ok: true, backup });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: { code: 'BACKUP_FAILED', message: err instanceof Error ? err.message : 'Backup creation failed.' },
      });
    }
  });

  router.post('/backups/:id/verify', ...requireVerified, auth.requireRoles(['admin']), (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const out = service.verifyBackup(req.params.id, p.uid, getPrimaryRoleLabel(p.roles));
      res.json({ ...out });
    } catch (err) {
      res.status(404).json({
        ok: false,
        error: { code: 'BACKUP_NOT_FOUND', message: err instanceof Error ? err.message : 'Backup not found.' },
      });
    }
  });

  // --------------------------------------------------------------------------
  // Exports (JSON portable verification package, CSV, TXT verification report)
  // --------------------------------------------------------------------------
  router.get('/exports', ...requireVerified, (_req: Request, res: Response) => {
    res.json({ ok: true, exports: repo.listExportArtifacts(30) });
  });

  router.post('/export', ...requireVerified, (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const b = (req.body ?? {}) as Record<string, unknown>;
      const rawFmt = String(b.format || 'JSON').toUpperCase();
      if (!['JSON', 'CSV', 'REPORT_TXT'].includes(rawFmt)) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_FORMAT', message: 'format must be JSON, CSV, or REPORT_TXT.' },
        });
        return;
      }
      const artifact = service.generateExportPackage({
        format: rawFmt as 'JSON' | 'CSV' | 'REPORT_TXT',
        actorUid: p.uid,
        actorRole: getPrimaryRoleLabel(p.roles),
        startSeq: b.startSeq !== undefined && b.startSeq !== '' ? Number(b.startSeq) : undefined,
        endSeq: b.endSeq !== undefined && b.endSeq !== '' ? Number(b.endSeq) : undefined,
        sourceType: typeof b.sourceType === 'string' && b.sourceType.trim() ? b.sourceType.trim() : undefined,
        sourceRecordId: typeof b.sourceRecordId === 'string' && b.sourceRecordId.trim() ? b.sourceRecordId.trim() : undefined,
      });
      res.status(201).json({ ok: true, artifact });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: { code: 'EXPORT_FAILED', message: err instanceof Error ? err.message : 'Export generation failed.' },
      });
    }
  });

  router.get('/exports/:id/download', ...requireVerified, (req: Request, res: Response) => {
    const art = repo.getExportArtifact(req.params.id);
    if (!art) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Export artifact not found.' } });
      return;
    }
    const baseDir = path.resolve(db.ledgerArtifactsDir);
    const fullPath = path.resolve(baseDir, path.basename(art.safeStorageName));
    if (!fullPath.startsWith(baseDir + path.sep) || !fs.existsSync(fullPath)) {
      res.status(404).json({ ok: false, error: { code: 'FILE_MISSING', message: 'Export file missing on server.' } });
      return;
    }
    const safeName = art.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', art.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Artifact-Sha256', art.sha256);
    res.sendFile(fullPath);
  });

  return router;
}
