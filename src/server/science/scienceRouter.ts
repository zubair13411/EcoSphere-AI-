import crypto from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { Router as createRouter } from 'express';
import { hasStrictAssignedRole as hasAnyRole, type Role } from '../../app/roles';
import type { BackendDatabase } from '../db';
import { createRateLimitMiddleware, SlidingWindowRateLimiter } from '../rateLimit';
import { LedgerService } from '../ledger/ledgerService';
import {
  buildMeasurementsCsv,
  buildMeasurementsGeoJson,
  buildScientificReportPayload,
  buildSimpleLabPdfBuffer,
  parseCsvText,
} from './csvImportExportEngine';
import { computeCalibrationErrorMetrics, deriveCalibrationStatus } from './calibrationEngine';
import { evaluateMeasurementQaQc, QAQC_RULE_VERSION } from './qaqcEngine';
import { ScienceRepository } from './scienceRepository';
import type {
  ImportBatchRecord,
  ImportRowPreview,
  MeasurementDataSource,
  MeasurementDesignation,
  MeasurementDuplicateReviewRecord,
  MeasurementScientificMetadata,
  ParameterDefinition,
  ReplicateGroupStatistics,
  ScienceCalibrationRecord,
  ScienceExportRecord,
  ScienceInstrumentRecord,
  ScienceMeasurementRecord,
  UncertaintyInputComponents,
  WaterParameterCode,
} from './scienceTypes';
import {
  normalizeScientificTimestamp,
  resolveWatershedAssociationForPoint,
  validateSpatialMetadata,
} from './timestampSpatialEngine';
import {
  calculateMeasurementUncertainty,
  computeReplicateGroupStatistics,
} from './uncertaintyStatisticsEngine';
import { convertToCanonicalUnit } from './unitEngine';

type AuthMiddlewareBundle = {
  authenticate: (req: Request, res: Response, next: () => void) => Promise<void> | void;
  requireVerifiedEmail: (req: Request, res: Response, next: () => void) => void;
  requireRoles: (roles: Role[]) => (req: Request, res: Response, next: () => void) => void;
};

const VALID_PARAMS: Set<string> = new Set([
  'PH',
  'DO',
  'EC',
  'TURBIDITY',
  'WATER_TEMPERATURE',
]);

function isValidEntityId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(id);
}

function parseWaterParameter(raw: unknown): WaterParameterCode {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!VALID_PARAMS.has(s)) {
    throw new Error(
      `Invalid parameter code '${String(raw)}'. Supported: PH, DO, EC, TURBIDITY, WATER_TEMPERATURE.`,
    );
  }
  return s as WaterParameterCode;
}

function normalizeDataSource(raw: unknown): MeasurementDataSource {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (
    s === 'FIELD_MANUAL' ||
    s === 'LAB_IMPORT' ||
    s === 'CSV_IMPORT' ||
    s === 'INSTRUMENT_EXPORT' ||
    s === 'API_INGEST' ||
    s === 'ECOSPHERE_TELEMETRY'
  ) {
    return s;
  }
  return 'FIELD_MANUAL';
}

function normalizeDesignation(raw: unknown): MeasurementDesignation {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (s === 'LABORATORY' || s === 'CONTROL' || s === 'BLANK' || s === 'FIELD') {
    return s;
  }
  return 'FIELD';
}

export function createScienceMeasurementsRouter(
  db: BackendDatabase,
  auth: AuthMiddlewareBundle,
): Router {
  const router = createRouter();
  const repo = new ScienceRepository(db);
  const ledgerService = new LedgerService(db);

  const limiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: 180,
    keyPrefix: 'science-measurements-api',
  });
  router.use(createRateLimitMiddleware(limiter));

  const requireVerified = [auth.authenticate, auth.requireVerifiedEmail];

  const getParamDefMap = (): Map<WaterParameterCode, ParameterDefinition> => {
    const map = new Map<WaterParameterCode, ParameterDefinition>();
    for (const def of repo.listParameterDefinitions()) {
      map.set(def.code, def);
    }
    return map;
  };

  const recomputeReplicateGroup = (sampleId: string, parameter: WaterParameterCode) => {
    if (!sampleId.trim()) return null;
    const { records } = repo.listMeasurements({ sampleId, parameter, limit: 200 });
    const exact = records.filter(
      (r) =>
        r.sampleId.trim().toLowerCase() === sampleId.trim().toLowerCase() &&
        r.parameter === parameter,
    );
    if (exact.length === 0) return null;
    const stats = computeReplicateGroupStatistics(
      sampleId.trim(),
      parameter,
      exact[0].canonicalUnit,
      exact,
    );
    repo.saveReplicateStatistics(stats);
    return stats;
  };

  const buildAndEvaluateMeasurement = (params: {
    raw: Record<string, unknown>;
    ownerUid: string;
    ownerDisplay: string;
    defaultSource?: MeasurementDataSource;
    importMeta?: {
      batchId: string;
      filename: string;
      rowNumber: number;
    };
    additionalExisting?: ScienceMeasurementRecord[];
    persist: boolean;
  }): {
    record: ScienceMeasurementRecord;
    qaResult: ReturnType<typeof evaluateMeasurementQaQc>['qaResult'];
    uncertainty: ReturnType<typeof calculateMeasurementUncertainty>;
    duplicateReviewCreated: MeasurementDuplicateReviewRecord | null;
    unitConversionFormula: string;
  } => {
    const nowIso = new Date().toISOString();
    const parameter = parseWaterParameter(params.raw.parameter);
    const paramDefs = getParamDefMap();
    const paramDef = paramDefs.get(parameter)!;

    const rawNumeric = Number(params.raw.value);
    const originalUnit =
      typeof params.raw.unit === 'string'
        ? params.raw.unit.trim()
        : typeof params.raw.originalUnit === 'string'
          ? params.raw.originalUnit.trim()
          : '';

    let canonicalValue = rawNumeric;
    let canonicalUnit = paramDef.canonicalUnit;
    let unitConversionError: string | null = null;
    let turbidityConventionWarning: string | null = null;
    let unitConversionFormula = 'none';

    try {
      const conv = convertToCanonicalUnit(parameter, rawNumeric, originalUnit);
      canonicalValue = conv.canonicalValue;
      canonicalUnit = conv.canonicalUnit;
      unitConversionFormula = conv.conversionFormula;
      turbidityConventionWarning = conv.turbidityConventionWarning ?? null;
    } catch (err) {
      unitConversionError = err instanceof Error ? err.message : 'Incompatible measurement unit.';
    }

    const rawTs =
      typeof params.raw.measuredAt === 'string'
        ? params.raw.measuredAt
        : typeof params.raw.originalTimestamp === 'string'
          ? params.raw.originalTimestamp
          : '';
    const explicitTz =
      typeof params.raw.timezone === 'string'
        ? params.raw.timezone
        : typeof params.raw.originalTimezone === 'string'
          ? params.raw.originalTimezone
          : undefined;
    const tsResult = normalizeScientificTimestamp(rawTs, explicitTz);

    const sampleCollectedRaw =
      typeof params.raw.sampleCollectedAt === 'string' && params.raw.sampleCollectedAt.trim()
        ? params.raw.sampleCollectedAt.trim()
        : rawTs;
    const sampleTsResult = normalizeScientificTimestamp(sampleCollectedRaw, explicitTz);

    const spatial = validateSpatialMetadata({
      lat: params.raw.lat as number | string | null | undefined,
      lng: params.raw.lng as number | string | null | undefined,
      crs: params.raw.crs as string | null | undefined,
      horizontalUncertaintyM: params.raw.horizontalUncertaintyM as number | string | null | undefined,
    });

    const instrumentId =
      typeof params.raw.instrumentId === 'string' ? params.raw.instrumentId.trim().slice(0, 128) : '';
    const instrument = instrumentId ? repo.getInstrument(instrumentId) : null;
    const calRecords = instrument ? repo.listCalibrationRecords(instrument.id) : [];

    const metadataRaw =
      params.raw.metadata && typeof params.raw.metadata === 'object' && !Array.isArray(params.raw.metadata)
        ? (params.raw.metadata as MeasurementScientificMetadata)
        : {};
    const metadata: MeasurementScientificMetadata = {
      ...metadataRaw,
      isSyntheticTestData: Boolean(
        params.raw.isSyntheticTestData ?? metadataRaw.isSyntheticTestData ?? false,
      ),
    };
    if (params.raw.temperatureC !== undefined && params.raw.temperatureC !== '') {
      metadata.temperatureC = Number(params.raw.temperatureC);
    }
    if (params.raw.referenceTemperatureC !== undefined && params.raw.referenceTemperatureC !== '') {
      metadata.referenceTemperatureC = Number(params.raw.referenceTemperatureC);
    }
    if (params.raw.barometricPressureHpa !== undefined && params.raw.barometricPressureHpa !== '') {
      metadata.barometricPressureHpa = Number(params.raw.barometricPressureHpa);
    }
    if (params.raw.salinityPpt !== undefined && params.raw.salinityPpt !== '') {
      metadata.salinityPpt = Number(params.raw.salinityPpt);
    }

    const id =
      typeof params.raw.id === 'string' && isValidEntityId(params.raw.id.trim())
        ? params.raw.id.trim()
        : `meas-${crypto.randomUUID().slice(0, 12)}`;

    const uncInput =
      params.raw.uncertainty && typeof params.raw.uncertainty === 'object'
        ? (params.raw.uncertainty as UncertaintyInputComponents)
        : undefined;
    const uncertainty = calculateMeasurementUncertainty(id, uncInput, nowIso);

    const watershedAssociation = spatial.validCoordinates && spatial.hasCoordinates
      ? resolveWatershedAssociationForPoint(db, spatial.lat, spatial.lng)
      : {
          status: 'NONE' as const,
          spatialMethod: 'NONE' as const,
          crs: spatial.crs,
          note: 'No valid coordinates supplied for watershed lookup.',
        };

    const repNumRaw = Number(params.raw.replicateNumber ?? 1);
    const replicateNumber = Number.isFinite(repNumRaw) && repNumRaw >= 1 ? Math.round(repNumRaw) : 1;

    const dataSource = params.defaultSource ?? normalizeDataSource(params.raw.dataSource);

    const record: ScienceMeasurementRecord = {
      id,
      parameter,
      value: Number.isFinite(rawNumeric) ? rawNumeric : 0,
      originalValue: Number.isFinite(rawNumeric) ? rawNumeric : 0,
      originalUnit,
      canonicalValue: Number.isFinite(canonicalValue) ? canonicalValue : 0,
      canonicalUnit,
      measuredAt: tsResult.normalizedUtcIso ?? nowIso,
      originalTimestamp: tsResult.originalTimestamp,
      originalTimezone: tsResult.originalTimezone,
      timezoneKnown: tsResult.timezoneKnown,
      sampleCollectedAt: sampleTsResult.normalizedUtcIso ?? tsResult.normalizedUtcIso ?? nowIso,
      sampleId: typeof params.raw.sampleId === 'string' ? params.raw.sampleId.trim().slice(0, 120) : '',
      campaignId: typeof params.raw.campaignId === 'string' ? params.raw.campaignId.trim().slice(0, 120) : '',
      siteId: typeof params.raw.siteId === 'string' ? params.raw.siteId.trim().slice(0, 120) : '',
      siteLabel:
        typeof params.raw.siteLabel === 'string' && params.raw.siteLabel.trim()
          ? params.raw.siteLabel.trim().slice(0, 160)
          : typeof params.raw.siteId === 'string'
            ? params.raw.siteId.trim().slice(0, 120)
            : '',
      lat: spatial.lat,
      lng: spatial.lng,
      crs: spatial.crs,
      horizontalUncertaintyM: spatial.horizontalUncertaintyM,
      coordinatePrecisionDecimals: spatial.precisionDecimals,
      instrumentId,
      instrumentModel:
        instrument?.model ||
        (typeof params.raw.instrumentModel === 'string' ? params.raw.instrumentModel.trim().slice(0, 120) : ''),
      calibrationRef:
        typeof params.raw.calibrationRef === 'string' ? params.raw.calibrationRef.trim().slice(0, 120) : '',
      observerId:
        typeof params.raw.observerId === 'string' && params.raw.observerId.trim()
          ? params.raw.observerId.trim().slice(0, 120)
          : params.ownerDisplay,
      dataSource,
      samplingMethod:
        typeof params.raw.samplingMethod === 'string' ? params.raw.samplingMethod.trim().slice(0, 120) : '',
      measurementMethod:
        typeof params.raw.measurementMethod === 'string' ? params.raw.measurementMethod.trim().slice(0, 120) : '',
      designation: normalizeDesignation(params.raw.designation),
      replicateNumber,
      ownerUid: params.ownerUid,
      dataEntryAt: nowIso,
      validationStatus: 'PENDING',
      qualityFlags: [],
      metadata,
      provenance: {
        source: dataSource,
        importBatchId: params.importMeta?.batchId ?? null,
        originalFilename: params.importMeta?.filename ?? null,
        originalRowNumber: params.importMeta?.rowNumber ?? null,
        importedAt: params.importMeta ? nowIso : null,
        operatorUid: params.ownerUid,
        operatorDisplay: params.ownerDisplay,
        transformationHistory: [
          {
            timestamp: nowIso,
            step: 'UNIT_NORMALIZATION',
            detail: unitConversionError ? `Rejected: ${unitConversionError}` : unitConversionFormula,
          },
          {
            timestamp: nowIso,
            step: 'TIMESTAMP_NORMALIZATION',
            detail: tsResult.valid
              ? `Preserved '${tsResult.originalTimestamp}' (${tsResult.originalTimezone}) -> ${tsResult.normalizedUtcIso}`
              : `Rejected: ${tsResult.error}`,
          },
        ],
        recordVersion: 1,
      },
      watershedAssociation,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const existingList = [
      ...repo.listMeasurements({ parameter, limit: 500 }).records,
      ...(params.additionalExisting ?? []),
    ];

    const { qaResult, duplicateMatch } = evaluateMeasurementQaQc({
      measurement: record,
      parameterDef: paramDef,
      instrument,
      calibrationRecords: calRecords,
      uncertainty,
      existingMeasurements: existingList,
      unitConversionError,
      turbidityConventionWarning,
      timestampValid: tsResult.valid,
      timestampError: tsResult.error,
      spatialWarnings: spatial.warnings,
      spatialErrors: spatial.errors,
      nowIso,
    });

    record.validationStatus =
      qaResult.overallStatus === 'PASS'
        ? 'VALIDATED'
        : qaResult.overallStatus === 'REJECTED'
          ? 'REJECTED'
          : qaResult.overallStatus === 'REVIEW_REQUIRED'
            ? 'REVIEW_REQUIRED'
            : 'WARNING';
    record.qualityFlags = Array.from(new Set(qaResult.flags.map((f) => f.code)));

    let duplicateReviewCreated: MeasurementDuplicateReviewRecord | null = null;
    if (
      duplicateMatch &&
      (duplicateMatch.classification === 'EXACT_DUPLICATE' ||
        duplicateMatch.classification === 'LIKELY_DUPLICATE')
    ) {
      duplicateReviewCreated = {
        id: `dup-${crypto.randomUUID().slice(0, 12)}`,
        primaryMeasurementId: duplicateMatch.existingRecord.id,
        suspectedDuplicateId: record.id,
        classification: duplicateMatch.classification,
        matchScore: duplicateMatch.score,
        matchReason: duplicateMatch.reason,
        status: 'PENDING',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    }

    if (params.persist) {
      repo.saveMeasurement(record);
      repo.saveUncertainty(uncertainty);
      repo.saveQaResult(qaResult, params.ownerUid);
      if (duplicateReviewCreated) {
        repo.saveDuplicateReview(duplicateReviewCreated);
      }
      if (record.sampleId) {
        recomputeReplicateGroup(record.sampleId, record.parameter);
      }
    }

    return {
      record,
      qaResult,
      uncertainty,
      duplicateReviewCreated,
      unitConversionFormula,
    };
  };

  /* --------------------------------------------------------------------------
     GET /status & /parameters
     -------------------------------------------------------------------------- */
  router.get('/status', (_req: Request, res: Response) => {
    const parameters = repo.listParameterDefinitions();
    res.json({
      ok: true,
      service: 'science-water-quality-qaqc',
      version: '1.0.0',
      qaRuleVersion: QAQC_RULE_VERSION,
      parameters,
      canonicalUnits: Object.fromEntries(parameters.map((p) => [p.code, p.canonicalUnit])),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/parameters', (_req: Request, res: Response) => {
    res.json({ ok: true, parameters: repo.listParameterDefinitions() });
  });

  router.patch(
    '/parameters/:code',
    ...requireVerified,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      try {
        const code = parseWaterParameter(req.params.code);
        const minValid = Number(req.body?.minValid);
        const maxValid = Number(req.body?.maxValid);
        const warnMin = Number(req.body?.warnMin);
        const warnMax = Number(req.body?.warnMax);
        if (
          ![minValid, maxValid, warnMin, warnMax].every(Number.isFinite) ||
          minValid >= maxValid ||
          warnMin < minValid ||
          warnMax > maxValid ||
          warnMin >= warnMax
        ) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'INVALID_PARAMETER_BOUNDS',
              message: 'Requires minValid <= warnMin < warnMax <= maxValid with finite numbers.',
            },
          });
          return;
        }
        const updated = repo.updateParameterDefinition(
          code,
          {
            minValid,
            maxValid,
            warnMin,
            warnMax,
            scientificNotes:
              typeof req.body?.scientificNotes === 'string' ? req.body.scientificNotes.slice(0, 600) : undefined,
          },
          req.principal!.uid,
        );
        repo.appendScienceAuditEvent({
          entityType: 'parameter_definition',
          entityId: code,
          actorUid: req.principal!.uid,
          actorDisplay: req.principal!.displayName,
          action: 'PARAMETER_RANGE_UPDATED',
          detail: { code, version: updated.version, minValid, maxValid, warnMin, warnMax },
        });
        res.json({ ok: true, parameter: updated });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'PARAMETER_UPDATE_FAILED',
            message: err instanceof Error ? err.message : 'Unable to update parameter configuration.',
          },
        });
      }
    },
  );

  /* --------------------------------------------------------------------------
     Measurements CRUD & Validation
     -------------------------------------------------------------------------- */
  router.get('/records', ...requireVerified, (req: Request, res: Response) => {
    const p = req.principal!;
    const canViewAll = hasAnyRole(p.roles, ['researcher', 'reviewer', 'admin']);
    const { records, total } = repo.listMeasurements({
      parameter: typeof req.query.parameter === 'string' ? req.query.parameter : undefined,
      siteId: typeof req.query.siteId === 'string' ? req.query.siteId : undefined,
      sampleId: typeof req.query.sampleId === 'string' ? req.query.sampleId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      instrumentId: typeof req.query.instrumentId === 'string' ? req.query.instrumentId : undefined,
      fromIso: typeof req.query.fromIso === 'string' ? req.query.fromIso : undefined,
      toIso: typeof req.query.toIso === 'string' ? req.query.toIso : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      sortBy:
        req.query.sortBy === 'parameter' ||
        req.query.sortBy === 'canonicalValue' ||
        req.query.sortBy === 'validationStatus'
          ? req.query.sortBy
          : 'measuredAt',
      sortDir: req.query.sortDir === 'asc' ? 'asc' : 'desc',
      limit: Number(req.query.limit) || 50,
      offset: Number(req.query.offset) || 0,
    });

    const scoped = canViewAll
      ? records
      : records.filter((r) => r.ownerUid === p.uid || r.validationStatus === 'VALIDATED');

    res.json({
      ok: true,
      records: scoped,
      total: canViewAll ? total : scoped.length,
    });
  });

  router.post('/records', ...requireVerified, (req: Request, res: Response) => {
    try {
      const p = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      // Enforce strict unit conversion rejection on direct submission when unit is blatantly invalid/missing
      const param = parseWaterParameter(body.parameter);
      const val = Number(body.value);
      const unit = typeof body.unit === 'string' ? body.unit.trim() : typeof body.originalUnit === 'string' ? body.originalUnit.trim() : '';

      if (!Number.isFinite(val)) {
        res.status(400).json({
          ok: false,
          error: { code: 'NON_FINITE_VALUE', message: 'Measurement value must be a finite numeric value.' },
        });
        return;
      }

      // Verify unit compatibility up-front (reject incompatible conversions cleanly)
      try {
        convertToCanonicalUnit(param, val, unit);
      } catch (unitErr) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'UNIT_INVALID',
            message: unitErr instanceof Error ? unitErr.message : 'Incompatible measurement unit.',
          },
        });
        return;
      }

      const rawTs = typeof body.measuredAt === 'string' ? body.measuredAt : typeof body.originalTimestamp === 'string' ? body.originalTimestamp : '';
      const tz = typeof body.timezone === 'string' ? body.timezone : typeof body.originalTimezone === 'string' ? body.originalTimezone : undefined;
      const tsCheck = normalizeScientificTimestamp(rawTs, tz);
      if (!tsCheck.valid) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'TIMESTAMP_INVALID',
            message: tsCheck.error || 'Invalid ISO 8601 timestamp.',
          },
        });
        return;
      }

      const result = db.runTransaction(() => {
        const out = buildAndEvaluateMeasurement({
          raw: body,
          ownerUid: p.uid,
          ownerDisplay: p.displayName,
          persist: true,
        });
        repo.appendScienceAuditEvent({
          measurementId: out.record.id,
          entityType: 'measurement',
          entityId: out.record.id,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'MEASUREMENT_CREATED',
          detail: {
            parameter: out.record.parameter,
            canonicalValue: out.record.canonicalValue,
            canonicalUnit: out.record.canonicalUnit,
            validationStatus: out.record.validationStatus,
            isSyntheticTestData: Boolean(out.record.metadata?.isSyntheticTestData),
          },
        });
        ledgerService.recordIntegrationEvent(
          {
            idempotencyKey: `measurement:${out.record.id}:v${out.record.provenance.recordVersion}:RECORDED`,
            eventType: 'MEASUREMENT_RECORDED',
            sourceType: 'scientific_measurement',
            sourceRecordId: out.record.id,
            actorId: p.uid,
            actorRole: p.roles.includes('admin') ? 'admin' : p.roles.includes('researcher') ? 'researcher' : p.roles[0] || 'member',
            occurredAt: out.record.measuredAt || out.record.originalTimestamp,
            payload: {
              measurementId: out.record.id,
              parameter: out.record.parameter,
              canonicalValue: out.record.canonicalValue,
              canonicalUnit: out.record.canonicalUnit,
              samplingSiteId: out.record.siteId || null,
              instrumentId: out.record.instrumentId || null,
              qaqcStatus: out.record.validationStatus,
              qualityFlags: out.record.qualityFlags,
              combinedUncertainty: out.uncertainty.expandedUncertainty ?? null,
              recordVersion: out.record.provenance.recordVersion,
              isSyntheticTestData: Boolean(out.record.metadata?.isSyntheticTestData),
            },
          },
          { insideTransaction: true },
        );
        return out;
      });

      res.status(201).json({
        ok: true,
        record: result.record,
        qaResult: result.qaResult,
        uncertainty: result.uncertainty,
        duplicateReview: result.duplicateReviewCreated,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'MEASUREMENT_CREATE_FAILED',
          message: err instanceof Error ? err.message : 'Unable to register measurement.',
        },
      });
    }
  });

  router.get('/records/:id', ...requireVerified, (req: Request, res: Response) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid measurement identifier.' } });
      return;
    }
    const rec = repo.getMeasurement(id);
    if (!rec) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Measurement record not found.' } });
      return;
    }
    const p = req.principal!;
    const privileged = hasAnyRole(p.roles, ['researcher', 'reviewer', 'admin']);
    if (!privileged && rec.ownerUid !== p.uid && rec.validationStatus !== 'VALIDATED') {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied to this measurement record.' } });
      return;
    }

    res.json({
      ok: true,
      record: rec,
      qaResult: repo.getQaResult(id),
      uncertainty: repo.getUncertainty(id),
      history: repo.listValidationHistory(id),
    });
  });

  router.patch('/records/:id', ...requireVerified, (req: Request, res: Response) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid measurement identifier.' } });
      return;
    }
    const existing = repo.getMeasurement(id);
    if (!existing) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Measurement record not found.' } });
      return;
    }
    const p = req.principal!;
    const isAdminOrReviewer = hasAnyRole(p.roles, ['reviewer', 'admin']);
    if (existing.ownerUid !== p.uid && !isAdminOrReviewer) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'You do not have permission to modify this record.' } });
      return;
    }

    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      // Reviewer/admin explicit review decision override
      if (body.reviewDecision !== undefined) {
        if (!isAdminOrReviewer) {
          res.status(403).json({
            ok: false,
            error: { code: 'FORBIDDEN', message: 'Only verified reviewers or admins may record scientific review approvals/rejections.' },
          });
          return;
        }
        const decision = String(body.reviewDecision).toUpperCase();
        if (!['VALIDATED', 'REJECTED', 'REVIEW_REQUIRED'].includes(decision)) {
          res.status(400).json({
            ok: false,
            error: { code: 'INVALID_DECISION', message: 'reviewDecision must be VALIDATED, REJECTED, or REVIEW_REQUIRED.' },
          });
          return;
        }
        const nowIso = new Date().toISOString();
        const updated: ScienceMeasurementRecord = {
          ...existing,
          validationStatus: decision as ScienceMeasurementRecord['validationStatus'],
          provenance: {
            ...existing.provenance,
            recordVersion: existing.provenance.recordVersion + 1,
            transformationHistory: [
              ...existing.provenance.transformationHistory,
              {
                timestamp: nowIso,
                step: 'REVIEWER_DECISION',
                detail: `${decision} by ${p.displayName}: ${String(body.reviewNotes || 'No notes')}`,
              },
            ],
          },
          updatedAt: nowIso,
        };
        db.runTransaction(() => {
          repo.saveMeasurement(updated);
          repo.appendScienceAuditEvent({
            measurementId: id,
            entityType: 'measurement',
            entityId: id,
            actorUid: p.uid,
            actorDisplay: p.displayName,
            action: 'MEASUREMENT_REVIEW_DECISION',
            detail: { decision, notes: body.reviewNotes || '' },
          });
          const ledgerEvType =
            decision === 'VALIDATED'
              ? 'MEASUREMENT_VALIDATED'
              : decision === 'REJECTED'
                ? 'MEASUREMENT_REJECTED'
                : 'MEASUREMENT_FLAGGED';
          ledgerService.recordIntegrationEvent(
            {
              idempotencyKey: `measurement:${id}:v${updated.provenance.recordVersion}:${ledgerEvType}`,
              eventType: ledgerEvType,
              sourceType: 'scientific_measurement',
              sourceRecordId: id,
              actorId: p.uid,
              actorRole: p.roles.includes('admin') ? 'admin' : 'reviewer',
              occurredAt: nowIso,
              payload: {
                measurementId: id,
                parameter: updated.parameter,
                previousStatus: existing.validationStatus,
                newStatus: decision,
                recordVersion: updated.provenance.recordVersion,
              },
            },
            { insideTransaction: true },
          );
        });
        res.json({ ok: true, record: updated });
        return;
      }

      // Field update & automatic re-validation
      const mergedInput: Record<string, unknown> = {
        ...existing,
        ...body,
        id: existing.id,
        value: body.value !== undefined ? body.value : existing.originalValue,
        unit: body.unit !== undefined ? body.unit : existing.originalUnit,
        measuredAt: body.measuredAt !== undefined ? body.measuredAt : existing.originalTimestamp,
        timezone: body.timezone !== undefined ? body.timezone : existing.originalTimezone,
      };
      const result = buildAndEvaluateMeasurement({
        raw: mergedInput,
        ownerUid: existing.ownerUid,
        ownerDisplay: p.displayName,
        defaultSource: existing.dataSource,
        persist: true,
      });
      result.record.provenance.recordVersion = existing.provenance.recordVersion + 1;
      result.record.provenance.transformationHistory = [
        ...existing.provenance.transformationHistory,
        ...result.record.provenance.transformationHistory,
      ];
      db.runTransaction(() => {
        repo.saveMeasurement(result.record);
        repo.appendScienceAuditEvent({
          measurementId: id,
          entityType: 'measurement',
          entityId: id,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'MEASUREMENT_UPDATED',
          detail: { version: result.record.provenance.recordVersion, status: result.record.validationStatus },
        });
        ledgerService.recordIntegrationEvent(
          {
            idempotencyKey: `measurement:${id}:v${result.record.provenance.recordVersion}:CORRECTED`,
            eventType: 'MEASUREMENT_CORRECTED',
            sourceType: 'scientific_measurement',
            sourceRecordId: id,
            actorId: p.uid,
            actorRole: p.roles.includes('admin') ? 'admin' : p.roles[0] || 'member',
            occurredAt: result.record.updatedAt,
            payload: {
              measurementId: id,
              parameter: result.record.parameter,
              previousValue: existing.canonicalValue,
              newValue: result.record.canonicalValue,
              canonicalUnit: result.record.canonicalUnit,
              qaqcStatus: result.record.validationStatus,
              recordVersion: result.record.provenance.recordVersion,
            },
          },
          { insideTransaction: true },
        );
      });
      res.json({
        ok: true,
        record: result.record,
        qaResult: result.qaResult,
        uncertainty: result.uncertainty,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'UPDATE_FAILED',
          message: err instanceof Error ? err.message : 'Unable to update measurement.',
        },
      });
    }
  });

  router.post(
    '/records/:id/validate',
    ...requireVerified,
    auth.requireRoles(['researcher', 'reviewer', 'admin']),
    (req: Request, res: Response) => {
      const id = req.params.id;
      const existing = repo.getMeasurement(id);
      if (!existing) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Measurement record not found.' } });
        return;
      }

      const paramDefs = getParamDefMap();
      const paramDef = paramDefs.get(existing.parameter)!;
      const instrument = existing.instrumentId ? repo.getInstrument(existing.instrumentId) : null;
      const calRecords = instrument ? repo.listCalibrationRecords(instrument.id) : [];
      let unc = repo.getUncertainty(id);
      if (req.body?.uncertainty) {
        unc = calculateMeasurementUncertainty(id, req.body.uncertainty as UncertaintyInputComponents);
        repo.saveUncertainty(unc);
      }

      const spatial = validateSpatialMetadata({
        lat: existing.lat,
        lng: existing.lng,
        crs: existing.crs,
        horizontalUncertaintyM: existing.horizontalUncertaintyM,
      });
      const tsRes = normalizeScientificTimestamp(existing.originalTimestamp, existing.originalTimezone);
      const { records: peers } = repo.listMeasurements({ parameter: existing.parameter, limit: 500 });

      const { qaResult, duplicateMatch } = evaluateMeasurementQaQc({
        measurement: existing,
        parameterDef: paramDef,
        instrument,
        calibrationRecords: calRecords,
        uncertainty: unc,
        existingMeasurements: peers,
        timestampValid: tsRes.valid,
        timestampError: tsRes.error,
        spatialWarnings: spatial.warnings,
        spatialErrors: spatial.errors,
      });

      const nextStatus: ScienceMeasurementRecord['validationStatus'] =
        qaResult.overallStatus === 'PASS'
          ? 'VALIDATED'
          : qaResult.overallStatus === 'REJECTED'
            ? 'REJECTED'
            : qaResult.overallStatus === 'REVIEW_REQUIRED'
              ? 'REVIEW_REQUIRED'
              : 'WARNING';

      const updated: ScienceMeasurementRecord = {
        ...existing,
        validationStatus: nextStatus,
        qualityFlags: Array.from(new Set(qaResult.flags.map((f) => f.code))),
        updatedAt: new Date().toISOString(),
      };
      repo.saveMeasurement(updated);
      repo.saveQaResult(qaResult, req.principal!.uid);
      if (duplicateMatch && (duplicateMatch.classification === 'EXACT_DUPLICATE' || duplicateMatch.classification === 'LIKELY_DUPLICATE')) {
        repo.saveDuplicateReview({
          id: `dup-${crypto.randomUUID().slice(0, 12)}`,
          primaryMeasurementId: duplicateMatch.existingRecord.id,
          suspectedDuplicateId: existing.id,
          classification: duplicateMatch.classification,
          matchScore: duplicateMatch.score,
          matchReason: duplicateMatch.reason,
          status: 'PENDING',
          createdAt: qaResult.evaluatedAt,
          updatedAt: qaResult.evaluatedAt,
        });
      }
      if (updated.sampleId) recomputeReplicateGroup(updated.sampleId, updated.parameter);

      repo.appendScienceAuditEvent({
        measurementId: id,
        entityType: 'measurement',
        entityId: id,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
        action: 'QAQC_EVALUATED',
        detail: { overallStatus: qaResult.overallStatus, flagCount: qaResult.flags.length },
      });
      ledgerService.recordIntegrationEvent({
        idempotencyKey: `measurement:${id}:qaqc:${qaResult.id}`,
        eventType:
          nextStatus === 'VALIDATED'
            ? 'MEASUREMENT_VALIDATED'
            : nextStatus === 'REJECTED'
              ? 'MEASUREMENT_REJECTED'
              : 'MEASUREMENT_FLAGGED',
        sourceType: 'scientific_measurement',
        sourceRecordId: id,
        actorId: req.principal!.uid,
        actorRole: req.principal!.roles[0] || 'researcher',
        occurredAt: qaResult.evaluatedAt,
        payload: {
          measurementId: id,
          parameter: updated.parameter,
          overallStatus: qaResult.overallStatus,
          validationStatus: nextStatus,
          flagCount: qaResult.flags.length,
          qualityFlags: updated.qualityFlags,
        },
      });

      res.json({ ok: true, record: updated, qaResult, uncertainty: unc });
    },
  );

  router.get('/records/:id/qa', ...requireVerified, (req: Request, res: Response) => {
    const qa = repo.getQaResult(req.params.id);
    if (!qa) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'QA/QC evaluation not found for record.' } });
      return;
    }
    res.json({ ok: true, qaResult: qa });
  });

  router.get('/records/:id/uncertainty', ...requireVerified, (req: Request, res: Response) => {
    const unc = repo.getUncertainty(req.params.id);
    if (!unc) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Uncertainty record not found.' } });
      return;
    }
    res.json({ ok: true, uncertainty: unc });
  });

  router.get('/records/:id/history', ...requireVerified, (req: Request, res: Response) => {
    const rec = repo.getMeasurement(req.params.id);
    if (!rec) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Measurement not found.' } });
      return;
    }
    res.json({
      ok: true,
      validationHistory: repo.listValidationHistory(req.params.id),
      provenance: rec.provenance,
    });
  });

  /* --------------------------------------------------------------------------
     Instruments & Immutable Calibration Management
     -------------------------------------------------------------------------- */
  router.get('/instruments', ...requireVerified, (_req: Request, res: Response) => {
    res.json({ ok: true, instruments: repo.listInstruments() });
  });

  router.post(
    '/instruments',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const manufacturer = typeof body.manufacturer === 'string' ? body.manufacturer.trim() : '';
        const model = typeof body.model === 'string' ? body.model.trim() : '';
        const serialNumber = typeof body.serialNumber === 'string' ? body.serialNumber.trim() : '';
        if (!name || !manufacturer || !model || !serialNumber) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'MISSING_INSTRUMENT_FIELDS',
              message: 'Instrument name, manufacturer, model, and serialNumber are required.',
            },
          });
          return;
        }
        const rawParams = Array.isArray(body.supportedParameters) ? body.supportedParameters : ['PH'];
        const supportedParameters = rawParams.map(parseWaterParameter);
        const nowIso = new Date().toISOString();
        const id =
          typeof body.id === 'string' && isValidEntityId(body.id.trim())
            ? body.id.trim()
            : `inst-${crypto.randomUUID().slice(0, 10)}`;

        const inst: ScienceInstrumentRecord = {
          id,
          name: name.slice(0, 120),
          manufacturer: manufacturer.slice(0, 120),
          model: model.slice(0, 120),
          serialNumber: serialNumber.slice(0, 120),
          supportedParameters,
          measurementRangeByParam:
            body.measurementRangeByParam && typeof body.measurementRangeByParam === 'object'
              ? (body.measurementRangeByParam as ScienceInstrumentRecord['measurementRangeByParam'])
              : {},
          accuracySpec: typeof body.accuracySpec === 'string' ? body.accuracySpec.trim().slice(0, 120) : '',
          accuracyNumeric: body.accuracyNumeric !== undefined ? Number(body.accuracyNumeric) : null,
          accuracyUnit: typeof body.accuracyUnit === 'string' ? body.accuracyUnit.trim().slice(0, 40) : undefined,
          resolution: typeof body.resolution === 'string' ? body.resolution.trim().slice(0, 80) : '',
          resolutionNumeric: body.resolutionNumeric !== undefined ? Number(body.resolutionNumeric) : null,
          calibrationIntervalDays: Math.max(1, Math.min(3650, Number(body.calibrationIntervalDays ?? 90))),
          currentCalibrationStatus: 'NOT_CALIBRATED',
          lastCalibrationAt: null,
          nextCalibrationDueAt: null,
          responsibleOrganization:
            typeof body.responsibleOrganization === 'string' ? body.responsibleOrganization.trim().slice(0, 160) : '',
          documentationRef: typeof body.documentationRef === 'string' ? body.documentationRef.trim().slice(0, 200) : '',
          ownerUid: req.principal!.uid,
          isActive: body.isActive !== false,
          notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '',
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        repo.saveInstrument(inst);
        repo.appendScienceAuditEvent({
          entityType: 'instrument',
          entityId: inst.id,
          actorUid: req.principal!.uid,
          actorDisplay: req.principal!.displayName,
          action: 'INSTRUMENT_REGISTERED',
          detail: { name: inst.name, serialNumber: inst.serialNumber, parameters: inst.supportedParameters },
        });
        res.status(201).json({ ok: true, instrument: repo.getInstrument(inst.id) });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INSTRUMENT_CREATE_FAILED',
            message: err instanceof Error ? err.message : 'Unable to register instrument.',
          },
        });
      }
    },
  );

  router.get('/instruments/:id', ...requireVerified, (req: Request, res: Response) => {
    const inst = repo.getInstrument(req.params.id);
    if (!inst) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
      return;
    }
    res.json({
      ok: true,
      instrument: inst,
      calibrations: repo.listCalibrationRecords(inst.id),
    });
  });

  router.patch(
    '/instruments/:id',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      const existing = repo.getInstrument(req.params.id);
      if (!existing) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
        return;
      }
      const p = req.principal!;
      if (existing.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin'])) {
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Only the instrument owner or an administrator may edit this instrument.' },
        });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const updated: ScienceInstrumentRecord = {
        ...existing,
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : existing.name,
        accuracySpec: typeof body.accuracySpec === 'string' ? body.accuracySpec.trim().slice(0, 120) : existing.accuracySpec,
        resolution: typeof body.resolution === 'string' ? body.resolution.trim().slice(0, 80) : existing.resolution,
        calibrationIntervalDays:
          body.calibrationIntervalDays !== undefined
            ? Math.max(1, Math.min(3650, Number(body.calibrationIntervalDays)))
            : existing.calibrationIntervalDays,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
        notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : existing.notes,
        updatedAt: new Date().toISOString(),
      };
      repo.saveInstrument(updated);
      repo.appendScienceAuditEvent({
        entityType: 'instrument',
        entityId: updated.id,
        actorUid: p.uid,
        actorDisplay: p.displayName,
        action: 'INSTRUMENT_UPDATED',
        detail: { isActive: updated.isActive },
      });
      res.json({ ok: true, instrument: repo.getInstrument(updated.id) });
    },
  );

  router.get('/calibrations', ...requireVerified, (req: Request, res: Response) => {
    const instId = typeof req.query.instrumentId === 'string' ? req.query.instrumentId : undefined;
    res.json({ ok: true, calibrations: repo.listCalibrationRecords(instId) });
  });

  router.post(
    '/calibrations',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const instrumentId = typeof body.instrumentId === 'string' ? body.instrumentId.trim() : '';
        const inst = repo.getInstrument(instrumentId);
        if (!inst) {
          res.status(404).json({ ok: false, error: { code: 'INSTRUMENT_NOT_FOUND', message: 'Referenced instrument does not exist.' } });
          return;
        }
        const p = req.principal!;
        if (inst.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin'])) {
          res.status(403).json({
            ok: false,
            error: { code: 'FORBIDDEN', message: 'Only the instrument owner or administrator can log calibrations for this instrument.' },
          });
          return;
        }

        const parameter = parseWaterParameter(body.parameter);
        const calTs = normalizeScientificTimestamp(String(body.calibrationDate || ''));
        const expTs = normalizeScientificTimestamp(String(body.expirationDate || ''));
        if (!calTs.valid || !expTs.valid || !calTs.normalizedUtcIso || !expTs.normalizedUtcIso) {
          res.status(400).json({
            ok: false,
            error: { code: 'INVALID_CALIBRATION_DATES', message: 'Valid ISO 8601 calibrationDate and expirationDate are required.' },
          });
          return;
        }

        const refVal = Number(body.referenceValue);
        const obsVal = Number(body.observedValue);
        const tolPct = Number(body.acceptanceTolerancePct ?? 2.0);
        if (![refVal, obsVal, tolPct].every(Number.isFinite) || tolPct <= 0) {
          res.status(400).json({
            ok: false,
            error: { code: 'INVALID_CALIBRATION_VALUES', message: 'referenceValue, observedValue, and positive acceptanceTolerancePct are required.' },
          });
          return;
        }

        const { errorAbs, errorPct } = computeCalibrationErrorMetrics(refVal, obsVal);
        const withinTolerance = Math.abs(errorPct) <= tolPct;
        const outcome: ScienceCalibrationRecord['outcome'] =
          body.outcome === 'FAIL' || !withinTolerance
            ? 'FAIL'
            : body.outcome === 'CONDITIONAL'
              ? 'CONDITIONAL'
              : 'PASS';

        const nowIso = new Date().toISOString();
        const calRec: ScienceCalibrationRecord = {
          id: `cal-${crypto.randomUUID().slice(0, 12)}`,
          instrumentId: inst.id,
          parameter,
          calibrationDate: calTs.normalizedUtcIso,
          expirationDate: expTs.normalizedUtcIso,
          calibrationMethod:
            typeof body.calibrationMethod === 'string' && body.calibrationMethod.trim()
              ? body.calibrationMethod.trim().slice(0, 160)
              : 'Multi-point standard verification',
          referenceStandard:
            typeof body.referenceStandard === 'string' && body.referenceStandard.trim()
              ? body.referenceStandard.trim().slice(0, 160)
              : 'NIST-traceable buffer/standard',
          referenceValue: refVal,
          observedValue: obsVal,
          calibrationErrorAbs: errorAbs,
          calibrationErrorPct: errorPct,
          acceptanceTolerancePct: tolPct,
          outcome,
          technician:
            typeof body.technician === 'string' && body.technician.trim()
              ? body.technician.trim().slice(0, 120)
              : p.displayName,
          documentRef: typeof body.documentRef === 'string' ? body.documentRef.trim().slice(0, 200) : '',
          ownerUid: p.uid,
          auditHistory: [
            {
              timestamp: nowIso,
              actorUid: p.uid,
              action: 'IMMUTABLE_CALIBRATION_RECORDED',
              note: `Outcome ${outcome}; error ${errorPct}% vs tolerance ±${tolPct}%`,
            },
          ],
          createdAt: nowIso,
        };

        repo.appendCalibrationRecord(calRec);
        repo.appendScienceAuditEvent({
          entityType: 'calibration',
          entityId: calRec.id,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'CALIBRATION_LOGGED',
          detail: { instrumentId: inst.id, parameter, outcome, errorPct },
        });

        const updatedInstrument = repo.getInstrument(inst.id);
        const assessment = deriveCalibrationStatus(updatedInstrument, repo.listCalibrationRecords(inst.id), parameter);
        res.status(201).json({
          ok: true,
          calibration: calRec,
          instrument: updatedInstrument,
          assessment,
        });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'CALIBRATION_LOG_FAILED',
            message: err instanceof Error ? err.message : 'Unable to save calibration record.',
          },
        });
      }
    },
  );

  /* --------------------------------------------------------------------------
     Replicates & Duplicate Resolution
     -------------------------------------------------------------------------- */
  router.get('/replicates', ...requireVerified, (req: Request, res: Response) => {
    const sampleId = typeof req.query.sampleId === 'string' ? req.query.sampleId.trim() : '';
    const parameter = typeof req.query.parameter === 'string' ? req.query.parameter.trim().toUpperCase() : '';
    let stats = repo.listReplicateStatistics();
    if (sampleId) stats = stats.filter((s) => s.sampleId.toLowerCase().includes(sampleId.toLowerCase()));
    if (parameter) stats = stats.filter((s) => s.parameter === parameter);
    res.json({ ok: true, replicates: stats });
  });

  router.get('/duplicates', ...requireVerified, (req: Request, res: Response) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ ok: true, duplicates: repo.listDuplicateReviews(status) });
  });

  router.post(
    '/duplicates/:id/resolve',
    ...requireVerified,
    auth.requireRoles(['researcher', 'reviewer', 'admin']),
    (req: Request, res: Response) => {
      const status = String(req.body?.status || '').toUpperCase();
      if (!['CONFIRMED_DUPLICATE', 'LEGITIMATE_REPLICATE', 'DISMISSED'].includes(status)) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INVALID_RESOLUTION_STATUS',
            message: 'status must be CONFIRMED_DUPLICATE, LEGITIMATE_REPLICATE, or DISMISSED.',
          },
        });
        return;
      }
      const notes = typeof req.body?.resolutionNotes === 'string' ? req.body.resolutionNotes.trim().slice(0, 500) : '';
      const resolved = repo.resolveDuplicateReview(
        req.params.id,
        status as 'CONFIRMED_DUPLICATE' | 'LEGITIMATE_REPLICATE' | 'DISMISSED',
        req.principal!.uid,
        notes,
      );
      if (!resolved) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Duplicate review case not found.' } });
        return;
      }

      // If confirmed duplicate, add DUPLICATE_CONFIRMED flag without silently deleting measurement
      if (status === 'CONFIRMED_DUPLICATE') {
        const suspect = repo.getMeasurement(resolved.suspectedDuplicateId);
        if (suspect) {
          const flags = new Set(suspect.qualityFlags);
          flags.add('DUPLICATE_CONFIRMED');
          suspect.qualityFlags = Array.from(flags);
          suspect.validationStatus = 'REJECTED';
          suspect.updatedAt = new Date().toISOString();
          repo.saveMeasurement(suspect);
        }
      }

      repo.appendScienceAuditEvent({
        measurementId: resolved.suspectedDuplicateId,
        entityType: 'duplicate_review',
        entityId: resolved.id,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
        action: 'DUPLICATE_RESOLVED',
        detail: { status, primaryId: resolved.primaryMeasurementId, suspectId: resolved.suspectedDuplicateId, notes },
      });
      ledgerService.recordIntegrationEvent({
        idempotencyKey: `measurement:${resolved.suspectedDuplicateId}:dup:${resolved.id}:${status}`,
        eventType: status === 'CONFIRMED_DUPLICATE' ? 'MEASUREMENT_SUPERSEDED' : 'MEASUREMENT_REVIEWED',
        sourceType: 'scientific_measurement',
        sourceRecordId: resolved.suspectedDuplicateId,
        actorId: req.principal!.uid,
        actorRole: req.principal!.roles[0] || 'reviewer',
        occurredAt: resolved.updatedAt,
        payload: {
          measurementId: resolved.suspectedDuplicateId,
          primaryMeasurementId: resolved.primaryMeasurementId,
          duplicateReviewId: resolved.id,
          resolutionStatus: status,
        },
      });

      res.json({ ok: true, duplicateReview: resolved });
    },
  );

  /* --------------------------------------------------------------------------
     CSV Bulk Import Wizard (Preview + Idempotent Transaction Commit)
     -------------------------------------------------------------------------- */
  router.post(
    '/imports/preview',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      try {
        const p = req.principal!;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const csvText = typeof body.csvText === 'string' ? body.csvText : '';
        const rawFilename = typeof body.filename === 'string' ? body.filename : 'import.csv';
        const safeFilename = rawFilename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);

        if (!csvText.trim()) {
          res.status(400).json({ ok: false, error: { code: 'EMPTY_CSV', message: 'CSV text payload is empty.' } });
          return;
        }
        if (Buffer.byteLength(csvText, 'utf8') > 2 * 1024 * 1024) {
          res.status(413).json({ ok: false, error: { code: 'CSV_TOO_LARGE', message: 'CSV exceeds 2 MB import limit.' } });
          return;
        }

        const parsed = parseCsvText(csvText, 1000);
        const mapping =
          body.columnMapping && typeof body.columnMapping === 'object' && !Array.isArray(body.columnMapping)
            ? (body.columnMapping as Record<string, string>)
            : {};

        const getCol = (row: Record<string, string>, canonicalKey: string, fallbacks: string[]): string => {
          const mappedHeader = mapping[canonicalKey];
          if (mappedHeader && row[mappedHeader] !== undefined) return row[mappedHeader];
          if (row[canonicalKey] !== undefined) return row[canonicalKey];
          for (const fb of fallbacks) {
            if (row[fb] !== undefined) return row[fb];
          }
          return '';
        };

        const batchId = `imp-${crypto.randomUUID().slice(0, 12)}`;
        const stagedExisting: ScienceMeasurementRecord[] = [];
        const previews: ImportRowPreview[] = [];

        for (let idx = 0; idx < parsed.rows.length; idx++) {
          const row = parsed.rows[idx];
          const rowNumber = idx + 1;
          try {
            const rawParam = getCol(row, 'parameter', ['param', 'parameter_code']);
            const parameter = parseWaterParameter(rawParam);
            const valueStr = getCol(row, 'value', ['original_value', 'reading']);
            const valueNum = Number(valueStr);
            if (!valueStr || !Number.isFinite(valueNum)) {
              throw new Error(`Invalid numeric value '${valueStr}'`);
            }
            const unitStr = getCol(row, 'unit', ['original_unit', 'units']);
            convertToCanonicalUnit(parameter, valueNum, unitStr);

            const tsStr = getCol(row, 'measuredAt', ['measured_at', 'timestamp', 'date']);
            const tzStr = getCol(row, 'timezone', ['tz', 'original_timezone']);
            const tsRes = normalizeScientificTimestamp(tsStr, tzStr);
            if (!tsRes.valid) {
              throw new Error(tsRes.error || 'Invalid timestamp');
            }

            const rawInput: Record<string, unknown> = {
              parameter,
              value: valueNum,
              unit: unitStr,
              measuredAt: tsStr,
              timezone: tzStr,
              sampleId: getCol(row, 'sampleId', ['sample_id', 'sample']),
              campaignId: getCol(row, 'campaignId', ['campaign_id', 'campaign']),
              siteId: getCol(row, 'siteId', ['site_id', 'site']),
              siteLabel: getCol(row, 'siteLabel', ['site_label', 'location']),
              lat: getCol(row, 'lat', ['latitude']),
              lng: getCol(row, 'lng', ['longitude', 'lon']),
              crs: getCol(row, 'crs', ['spatial_crs']) || 'EPSG:4326',
              horizontalUncertaintyM: getCol(row, 'horizontalUncertaintyM', ['horizontal_uncertainty_m', 'gps_accuracy_m']),
              instrumentId: getCol(row, 'instrumentId', ['instrument_id', 'instrument']),
              calibrationRef: getCol(row, 'calibrationRef', ['calibration_ref']),
              observerId: getCol(row, 'observerId', ['observer_id', 'observer', 'analyst']),
              samplingMethod: getCol(row, 'samplingMethod', ['sampling_method']),
              measurementMethod: getCol(row, 'measurementMethod', ['measurement_method', 'method']),
              designation: getCol(row, 'designation', ['lab_or_field']),
              replicateNumber: getCol(row, 'replicateNumber', ['replicate_number', 'replicate']) || '1',
              temperatureC: getCol(row, 'temperatureC', ['temperature_c', 'temp_c']),
              referenceTemperatureC: getCol(row, 'referenceTemperatureC', ['reference_temperature_c', 'ref_temp_c']),
              isSyntheticTestData:
                Boolean(body.isSyntheticTestData) ||
                getCol(row, 'isSyntheticTestData', ['is_synthetic_test_data']).toLowerCase() === 'true',
            };

            const evaluated = buildAndEvaluateMeasurement({
              raw: rawInput,
              ownerUid: p.uid,
              ownerDisplay: p.displayName,
              defaultSource: 'CSV_IMPORT',
              importMeta: { batchId, filename: safeFilename, rowNumber },
              additionalExisting: stagedExisting,
              persist: false,
            });

            if (evaluated.qaResult.overallStatus !== 'REJECTED') {
              stagedExisting.push(evaluated.record);
            }

            const status: ImportRowPreview['status'] =
              evaluated.qaResult.overallStatus === 'REJECTED'
                ? 'REJECTED'
                : evaluated.duplicateReviewCreated
                  ? 'DUPLICATE_SUSPECTED'
                  : evaluated.qaResult.overallStatus === 'REVIEW_REQUIRED'
                    ? 'REVIEW_REQUIRED'
                    : evaluated.qaResult.overallStatus === 'WARNING'
                      ? 'WARNING'
                      : 'ACCEPTED';

            previews.push({
              rowNumber,
              status,
              rejectionReason:
                status === 'REJECTED'
                  ? evaluated.qaResult.flags.map((f) => f.explanation).join('; ')
                  : null,
              rawRow: row,
              normalizedInput: rawInput,
              qaPreview: evaluated.qaResult,
              duplicateClassification: evaluated.qaResult.duplicateClassification,
              matchedExistingId: evaluated.duplicateReviewCreated?.primaryMeasurementId ?? null,
            });
          } catch (rowErr) {
            previews.push({
              rowNumber,
              status: 'REJECTED',
              rejectionReason: rowErr instanceof Error ? rowErr.message : 'Row validation failed.',
              rawRow: row,
            });
          }
        }

        const nowIso = new Date().toISOString();
        const validRows = previews.filter((r) => r.status !== 'REJECTED').length;
        const rejectedRows = previews.filter((r) => r.status === 'REJECTED').length;
        const duplicateRows = previews.filter((r) => r.status === 'DUPLICATE_SUSPECTED').length;

        const batch: ImportBatchRecord = {
          id: batchId,
          ownerUid: p.uid,
          filename: safeFilename,
          totalRows: previews.length,
          validRows,
          rejectedRows,
          duplicateRows,
          status: 'PREVIEWING',
          columnMapping: mapping,
          committedMeasurementIds: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        repo.saveImportBatch(batch, previews);

        res.json({
          ok: true,
          batch: { ...batch, rows: previews },
          headers: parsed.headers,
        });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'CSV_PREVIEW_FAILED',
            message: err instanceof Error ? err.message : 'Failed to parse or preview CSV.',
          },
        });
      }
    },
  );

  router.post(
    '/imports/commit',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      const p = req.principal!;
      const batchId = typeof req.body?.batchId === 'string' ? req.body.batchId.trim() : '';
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
          ? req.body.idempotencyKey.trim().slice(0, 128)
          : undefined;

      if (idempotencyKey) {
        const prev = repo.getImportBatchByIdempotencyKey(p.uid, idempotencyKey);
        if (prev && prev.status === 'COMMITTED') {
          const loaded = repo.getImportBatch(prev.id);
          res.json({ ok: true, idempotentReplay: true, batch: prev, rows: loaded?.rows ?? [] });
          return;
        }
      }

      const loaded = repo.getImportBatch(batchId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: { code: 'BATCH_NOT_FOUND', message: 'Import preview batch not found.' } });
        return;
      }
      if (loaded.batch.ownerUid !== p.uid && !hasAnyRole(p.roles, ['admin'])) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Cannot commit another user’s import batch.' } });
        return;
      }
      if (loaded.batch.status === 'COMMITTED') {
        res.json({ ok: true, idempotentReplay: true, batch: loaded.batch, rows: loaded.rows });
        return;
      }

      const includeSuspectedDuplicates = Boolean(req.body?.includeSuspectedDuplicates ?? true);

      try {
        const committedIds: string[] = [];
        db.runTransaction(() => {
          for (const row of loaded.rows) {
            if (row.status === 'REJECTED' || !row.normalizedInput) continue;
            if (row.status === 'DUPLICATE_SUSPECTED' && !includeSuspectedDuplicates) continue;
            const out = buildAndEvaluateMeasurement({
              raw: row.normalizedInput,
              ownerUid: p.uid,
              ownerDisplay: p.displayName,
              defaultSource: 'CSV_IMPORT',
              importMeta: {
                batchId: loaded.batch.id,
                filename: loaded.batch.filename,
                rowNumber: row.rowNumber,
              },
              persist: true,
            });
            committedIds.push(out.record.id);
          }

          const updatedBatch: ImportBatchRecord = {
            ...loaded.batch,
            idempotencyKey,
            status: 'COMMITTED',
            committedMeasurementIds: committedIds,
            updatedAt: new Date().toISOString(),
          };
          repo.saveImportBatch(updatedBatch, loaded.rows);
          repo.appendScienceAuditEvent({
            entityType: 'import_batch',
            entityId: loaded.batch.id,
            actorUid: p.uid,
            actorDisplay: p.displayName,
            action: 'CSV_IMPORT_COMMITTED',
            detail: {
              filename: loaded.batch.filename,
              committedCount: committedIds.length,
              rejectedCount: loaded.batch.rejectedRows,
            },
          });
        });

        const finalLoaded = repo.getImportBatch(batchId)!;
        res.status(201).json({
          ok: true,
          batch: finalLoaded.batch,
          rows: finalLoaded.rows,
          committedCount: committedIds.length,
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: {
            code: 'IMPORT_COMMIT_FAILED',
            message: err instanceof Error ? err.message : 'Transactional import commit failed.',
          },
        });
      }
    },
  );

  router.get('/imports/:id', ...requireVerified, (req: Request, res: Response) => {
    const loaded = repo.getImportBatch(req.params.id);
    if (!loaded) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Import batch not found.' } });
      return;
    }
    res.json({ ok: true, batch: loaded.batch, rows: loaded.rows });
  });

  router.get('/imports/:id/report', ...requireVerified, (req: Request, res: Response) => {
    const loaded = repo.getImportBatch(req.params.id);
    if (!loaded) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Import batch not found.' } });
      return;
    }
    res.json({
      ok: true,
      report: {
        batchId: loaded.batch.id,
        filename: loaded.batch.filename,
        status: loaded.batch.status,
        totalRows: loaded.batch.totalRows,
        validRows: loaded.batch.validRows,
        rejectedRows: loaded.batch.rejectedRows,
        duplicateRows: loaded.batch.duplicateRows,
        committedMeasurementIds: loaded.batch.committedMeasurementIds,
        rejectedDetails: loaded.rows
          .filter((r) => r.status === 'REJECTED')
          .map((r) => ({ rowNumber: r.rowNumber, reason: r.rejectionReason, rawRow: r.rawRow })),
        createdAt: loaded.batch.createdAt,
        updatedAt: loaded.batch.updatedAt,
      },
    });
  });

  /* --------------------------------------------------------------------------
     Reports Summary & Verified SHA-256 Exports
     -------------------------------------------------------------------------- */
  router.get('/reports/summary', ...requireVerified, (_req: Request, res: Response) => {
    const { records } = repo.listMeasurements({ limit: 1000 });
    const instruments = repo.listInstruments();
    const calibrations = repo.listCalibrationRecords();
    const duplicates = repo.listDuplicateReviews();
    const uncertainties = repo.listAllUncertainties();
    const replicates = repo.listReplicateStatistics();
    const imports = repo.listImportBatches(15);
    const exportsList = repo.listExports(20);
    const recentAudit = repo.listScienceAuditEvents(25);

    const uncById = new Map(uncertainties.map((u) => [u.measurementId, u]));
    const missingUncertaintyCount = records.filter((r) => {
      const u = uncById.get(r.id);
      return !u || u.combinedStandardUncertainty === null;
    }).length;

    const kpis = {
      totalMeasurements: records.length,
      validatedMeasurements: records.filter((r) => r.validationStatus === 'VALIDATED').length,
      reviewRequiredMeasurements: records.filter((r) => r.validationStatus === 'REVIEW_REQUIRED').length,
      warningMeasurements: records.filter((r) => r.validationStatus === 'WARNING').length,
      rejectedMeasurements: records.filter((r) => r.validationStatus === 'REJECTED').length,
      expiredOrOutOfTolInstruments: instruments.filter(
        (i) => i.currentCalibrationStatus === 'EXPIRED' || i.currentCalibrationStatus === 'OUT_OF_TOLERANCE',
      ).length,
      pendingDuplicateReviews: duplicates.filter((d) => d.status === 'PENDING').length,
      missingUncertaintyRecords: missingUncertaintyCount,
      syntheticTestRecords: records.filter((r) => Boolean(r.metadata?.isSyntheticTestData)).length,
    };

    // Parameter summary stats over valid measurements
    const paramSummary: ReplicateGroupStatistics[] = [];
    for (const code of ['PH', 'DO', 'EC', 'TURBIDITY', 'WATER_TEMPERATURE'] as WaterParameterCode[]) {
      const subset = records.filter((r) => r.parameter === code);
      if (subset.length > 0) {
        paramSummary.push(
          computeReplicateGroupStatistics(`ALL_${code}`, code, subset[0].canonicalUnit, subset),
        );
      }
    }

    res.json({
      ok: true,
      kpis,
      parameterSummaries: paramSummary,
      replicates,
      recentImports: imports,
      recentExports: exportsList,
      recentAudit,
      calibrationsCount: calibrations.length,
      instrumentsCount: instruments.length,
    });
  });

  router.post(
    '/exports',
    ...requireVerified,
    auth.requireRoles(['researcher', 'reviewer', 'admin']),
    (req: Request, res: Response) => {
      try {
        const p = req.principal!;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const exportType = String(body.exportType || 'MEASUREMENTS_CSV').toUpperCase() as ScienceExportRecord['exportType'];

        const { records } = repo.listMeasurements({
          parameter: typeof body.parameter === 'string' ? body.parameter : undefined,
          siteId: typeof body.siteId === 'string' ? body.siteId : undefined,
          status: typeof body.status === 'string' ? body.status : undefined,
          limit: 1000,
        });
        const qaResults = repo.listAllQaResults();
        const qaById = new Map(qaResults.map((q) => [q.measurementId, q]));
        const uncertainties = repo.listAllUncertainties();
        const uncById = new Map(uncertainties.map((u) => [u.measurementId, u]));
        const instruments = repo.listInstruments();
        const calibrations = repo.listCalibrationRecords();
        const replicates = repo.listReplicateStatistics();

        const nowIso = new Date().toISOString();
        const exportId = `exp-${crypto.randomUUID().slice(0, 12)}`;
        let format: ScienceExportRecord['format'] = 'JSON';
        let mimeType = 'application/json; charset=utf-8';
        let fileName = `${exportId}.json`;
        let contentBuf: Buffer;

        if (exportType === 'MEASUREMENTS_CSV') {
          format = 'CSV';
          mimeType = 'text/csv; charset=utf-8';
          fileName = `ecosphere-f05-measurements-${exportId}.csv`;
          contentBuf = Buffer.from(buildMeasurementsCsv(records, qaById, uncById), 'utf8');
        } else if (exportType === 'MEASUREMENTS_GEOJSON') {
          format = 'GEOJSON';
          mimeType = 'application/geo+json; charset=utf-8';
          fileName = `ecosphere-f05-measurements-${exportId}.geojson`;
          const fc = buildMeasurementsGeoJson(records, qaById);
          contentBuf = Buffer.from(JSON.stringify(fc, null, 2), 'utf8');
        } else if (exportType === 'LAB_PDF_REPORT') {
          format = 'PDF';
          mimeType = 'application/pdf';
          fileName = `ecosphere-f05-lab-report-${exportId}.pdf`;
          const lines = [
            `Generated: ${nowIso}`,
            `Operator: ${p.displayName}`,
            `Measurements: ${records.length} | Instruments: ${instruments.length} | Calibrations: ${calibrations.length}`,
            `NOTE: Synthetic test records validate software behavior only.`,
            '',
            'MEASUREMENT REGISTRY SUMMARY:',
            ...records.slice(0, 60).map(
              (r) =>
                `${r.id} | ${r.parameter} | ${r.canonicalValue} ${r.canonicalUnit} (orig ${r.originalValue} ${r.originalUnit}) | ${r.validationStatus} | ${r.siteId || 'no-site'}${r.metadata?.isSyntheticTestData ? ' [SYNTHETIC]' : ''}`,
            ),
            '',
            'CALIBRATION STATUS:',
            ...instruments.slice(0, 20).map(
              (i) => `${i.name} (${i.serialNumber}): ${i.currentCalibrationStatus} | Due: ${i.nextCalibrationDueAt || 'N/A'}`,
            ),
          ];
          contentBuf = buildSimpleLabPdfBuffer('EcoSphere AI F05 Scientific Water Quality QA/QC Report', lines);
        } else {
          format = 'JSON';
          mimeType = 'application/json; charset=utf-8';
          fileName = `ecosphere-f05-${exportType.toLowerCase()}-${exportId}.json`;
          const payload = buildScientificReportPayload({
            exportType,
            generatedAt: nowIso,
            generatedByUid: p.uid,
            records,
            qaResults,
            uncertainties,
            instruments,
            calibrations,
            replicates,
          });
          contentBuf = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
        }

        const saved = repo.saveExportArtifact(
          {
            id: exportId,
            ownerUid: p.uid,
            exportType,
            format,
            fileName,
            mimeType,
            recordCount: records.length,
            metadata: { filters: { parameter: body.parameter, siteId: body.siteId, status: body.status } },
            createdAt: nowIso,
          },
          contentBuf,
        );

        repo.appendScienceAuditEvent({
          entityType: 'export',
          entityId: saved.id,
          actorUid: p.uid,
          actorDisplay: p.displayName,
          action: 'EXPORT_GENERATED',
          detail: { exportType, format, sha256: saved.sha256, sizeBytes: saved.sizeBytes },
        });

        res.status(201).json({ ok: true, exportRecord: saved });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'EXPORT_FAILED',
            message: err instanceof Error ? err.message : 'Unable to generate scientific export.',
          },
        });
      }
    },
  );

  router.get('/exports/:id', ...requireVerified, (req: Request, res: Response) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Invalid export ID.' } });
      return;
    }
    const found = repo.getExportArtifact(id);
    if (!found) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Export artifact not found.' } });
      return;
    }
    const p = req.principal!;
    const privileged = hasAnyRole(p.roles, ['researcher', 'reviewer', 'admin']);
    if (!privileged && found.record.ownerUid !== p.uid) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied to this export artifact.' } });
      return;
    }

    res.setHeader('Content-Type', found.record.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${found.record.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('ETag', `"${found.record.sha256}"`);
    res.setHeader('X-Artifact-SHA256', found.record.sha256);
    res.send(found.bytes);
  });

  return router;
}
