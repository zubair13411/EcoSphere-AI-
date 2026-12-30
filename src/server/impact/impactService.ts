import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Role } from '../../app/roles';
import { buildSimpleLabPdfBuffer, parseCsvText, sha256Hex } from '../science/csvImportExportEngine';
import { ImpactRepository } from './impactRepository';
import { LedgerService } from '../ledger/ledgerService';
import {
  BACI_SCIENTIFIC_DISCLAIMER,
  type BaciObservationSelectionRecord,
  type ImpactAssumptionRecord,
  type ImpactEvaluationRecord,
  type ImpactEvaluationResultRecord,
  type ImpactObservationDatasetRecord,
  type ImpactReportArtifactRecord,
  type ImpactSensitivityRunRecord,
  type ImpactSiteRecord,
  type InterventionRecord,
  type ObservationInputRecord,
  type SiteAssignmentRecord,
  type StudyPeriodInput,
} from './impactTypes';
import { runPythonBaciOp } from './pythonBridge';

function csvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let s = String(val);
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export class ImpactService {
  constructor(readonly repo: ImpactRepository) {}

  canRead(ownerUid: string, actorUid: string, roles: Role[]): boolean {
    if (ownerUid === actorUid) return true;
    return roles.includes('admin') || roles.includes('reviewer');
  }

  canModify(ownerUid: string, actorUid: string, roles: Role[]): boolean {
    if (ownerUid === actorUid) return true;
    return roles.includes('admin');
  }

  async getStatusAndDependencies() {
    let engine: Record<string, unknown> = { available: false };
    try {
      const st = await runPythonBaciOp('status', {});
      engine = { available: true, ...st };
    } catch (err) {
      engine = { available: false, error: err instanceof Error ? err.message : String(err) };
    }

    const f05 = this.repo.getF05SummaryCounts();
    const f04Watersheds = this.repo.listF04Watersheds(30);
    const f04Connectivity = this.repo.listF04ConnectivityRuns(30);
    const f03Runs = this.repo.listF03SatelliteRuns(30);

    return {
      engine,
      disclaimer: BACI_SCIENTIFIC_DISCLAIMER,
      dependencies: {
        f05Measurements: { available: f05.total >= 0, ...f05 },
        f04Watersheds: { available: f04Watersheds.length > 0, count: f04Watersheds.length },
        f04Connectivity: { available: f04Connectivity.length > 0, count: f04Connectivity.length },
        f03SatelliteRuns: { available: f03Runs.length > 0, count: f03Runs.length },
        f11ComparisonEngine: (() => {
          try {
            const gRow = this.repo.db.db.prepare('SELECT COUNT(*) AS cnt FROM comparison_groups').get() as { cnt?: number } | undefined;
            const dRow = this.repo.db.db.prepare("SELECT COUNT(*) AS cnt FROM comparison_datasets WHERE status = 'APPROVED'").get() as { cnt?: number } | undefined;
            return {
              available: true,
              groupsCount: Number(gRow?.cnt ?? 0),
              approvedDatasetsCount: Number(dRow?.cnt ?? 0),
              route: '/app/impact/comparison',
              note: 'Feature 11 Comparison Engine is active and integrated with F07 BACI via versioned dataset handoff.',
            };
          } catch {
            return {
              available: true,
              note: 'Feature 11 Comparison Engine is installed.',
            };
          }
        })(),
      },
    };
  }

  importCsvDataset(params: {
    ownerUid: string;
    name: string;
    parameterCode: string;
    originalUnit: string;
    canonicalUnit?: string;
    csvText: string;
    isSyntheticTestData?: boolean;
    dataOriginLabel?: string;
  }): ImpactObservationDatasetRecord {
    const parsed = parseCsvText(params.csvText, 5000);
    const requiredCols = ['site_id', 'measured_at', 'value'];
    const lowerHeaders = new Map(parsed.headers.map((h) => [h.toLowerCase(), h]));
    for (const col of requiredCols) {
      if (!lowerHeaders.has(col)) {
        throw new Error(`CSV is missing required column '${col}'. Required columns: site_id, measured_at, value (optional: unit, parameter, qa_status, calibration_status, uncertainty_sd, sample_id).`);
      }
    }

    const records: ObservationInputRecord[] = parsed.rows.map((row, idx) => {
      const get = (key: string) => {
        const hdr = lowerHeaders.get(key);
        return hdr ? row[hdr] : '';
      };
      const rawVal = get('value');
      const numVal = rawVal === '' ? null : Number(rawVal);
      const uncRaw = get('uncertainty_sd');
      const uncVal = uncRaw === '' ? null : Number(uncRaw);
      return {
        id: get('id') || `csv-${idx + 1}`,
        sourceTable: 'impact_observation_datasets',
        siteId: get('site_id'),
        sampleId: get('sample_id') || '',
        parameter: get('parameter') || params.parameterCode,
        measuredAtUtc: get('measured_at'),
        value: numVal !== null && Number.isFinite(numVal) ? numVal : null,
        unit: get('unit') || params.originalUnit,
        uncertaintySd: uncVal !== null && Number.isFinite(uncVal) ? uncVal : null,
        qaStatus: (get('qa_status') || 'VALIDATED').toUpperCase(),
        calibrationStatus: (get('calibration_status') || 'VALID').toUpperCase(),
        flags: get('flags') ? get('flags').split(';').filter(Boolean) : [],
        isSyntheticTestData: Boolean(params.isSyntheticTestData),
      };
    });

    const nowIso = new Date().toISOString();
    const sha256 = sha256Hex(params.csvText);
    const ds: ImpactObservationDatasetRecord = {
      id: `f07ds-${crypto.randomUUID().slice(0, 10)}`,
      ownerUid: params.ownerUid,
      workspaceId: 'default',
      name: params.name.trim(),
      sourceType: params.isSyntheticTestData ? 'SYNTHETIC_FIXTURE' : 'CSV_IMPORT',
      dataOriginLabel:
        params.dataOriginLabel ||
        (params.isSyntheticTestData ? 'SYNTHETIC_TEST_DATA' : 'USER_IMPORTED_CSV'),
      isSyntheticTestData: Boolean(params.isSyntheticTestData),
      parameterCode: params.parameterCode.trim().toLowerCase(),
      originalUnit: params.originalUnit.trim(),
      canonicalUnit: (params.canonicalUnit || params.originalUnit).trim(),
      recordCount: records.length,
      sha256,
      records,
      metadata: { headers: parsed.headers },
      createdAt: nowIso,
    };
    this.repo.saveDataset(ds);
    return ds;
  }

  deriveF04ConnectivityContext(
    f04ConnectivityId: string | null,
    assignments: SiteAssignmentRecord[],
    sitesById: Map<string, ImpactSiteRecord>,
  ): {
    hasF04ConnectivityEvidence: boolean;
    controlDownstreamOfTreatment: string[];
    sharedWatershedControls: string[];
    detail: Record<string, unknown>;
  } {
    const treatmentSites = assignments.filter((a) => a.siteGroup === 'TREATMENT').map((a) => sitesById.get(a.siteId)).filter(Boolean) as ImpactSiteRecord[];
    const controlSites = assignments.filter((a) => a.siteGroup === 'CONTROL').map((a) => sitesById.get(a.siteId)).filter(Boolean) as ImpactSiteRecord[];

    const downstreamControls: string[] = [];
    const sharedWatershedControls: string[] = [];

    const treatmentWatersheds = new Set(treatmentSites.map((s) => s.watershedId).filter(Boolean));
    for (const c of controlSites) {
      if (c.hydrologicalPosition === 'DOWNSTREAM') {
        downstreamControls.push(c.id);
      } else if (c.watershedId && treatmentWatersheds.has(c.watershedId)) {
        sharedWatershedControls.push(c.id);
      }
    }

    let hasEvidence = Boolean(f04ConnectivityId);
    let payload: Record<string, unknown> = {};
    if (f04ConnectivityId) {
      const conn = this.repo.getF04ConnectivityById(f04ConnectivityId);
      if (conn) {
        hasEvidence = true;
        payload = {
          connectivityId: conn.connectivityId,
          status: conn.status,
          confidenceCategory: conn.confidenceCategory,
        };
        const connPayload = conn.payload as Record<string, unknown>;
        const isConnected = String(conn.status).toUpperCase().includes('CONNECTED') && !String(conn.status).toUpperCase().includes('NOT_CONNECTED');
        const targetRole = String(connPayload.targetSiteId || '');
        if (isConnected) {
          for (const c of controlSites) {
            if (targetRole && (c.id === targetRole || c.siteCode === targetRole) && !downstreamControls.includes(c.id)) {
              downstreamControls.push(c.id);
            }
          }
        }
      }
    }

    return {
      hasF04ConnectivityEvidence: hasEvidence,
      controlDownstreamOfTreatment: downstreamControls,
      sharedWatershedControls,
      detail: payload,
    };
  }

  async runEvaluation(params: {
    evaluationId: string;
    actorUid: string;
    actorDisplay: string;
    recalculateFromSnapshot?: boolean;
    overrideModelConfig?: Partial<ImpactEvaluationRecord['modelConfig']>;
    overrideStudyPeriods?: Partial<StudyPeriodInput>;
    overrideOptions?: Record<string, unknown>;
    connectivityContextOverride?: {
      hasF04ConnectivityEvidence?: boolean;
      controlDownstreamOfTreatment?: string[];
      sharedWatershedControls?: string[];
    };
  }): Promise<{
    evaluation: ImpactEvaluationRecord;
    result: ImpactEvaluationResultRecord;
    assumptions: ImpactAssumptionRecord[];
    sensitivityRuns: ImpactSensitivityRunRecord[];
    selectionCounts: Record<string, unknown>;
  }> {
    const existing = this.repo.getEvaluation(params.evaluationId);
    if (!existing) throw new Error('Evaluation not found.');

    const assignments = this.repo.listSiteAssignments(existing.id);
    if (assignments.length < 2) {
      throw new Error('At least one TREATMENT and one CONTROL site must be assigned.');
    }

    const hasTreatment = assignments.some((a) => a.siteGroup === 'TREATMENT');
    const hasControl = assignments.some((a) => a.siteGroup === 'CONTROL');
    if (!hasTreatment || !hasControl) {
      throw new Error('Both TREATMENT and CONTROL groups require at least one assigned site.');
    }

    const sitesById = new Map<string, ImpactSiteRecord>();
    for (const a of assignments) {
      const s = this.repo.getSite(a.siteId);
      if (s) sitesById.set(s.id, s);
    }

    // Build siteAssignments map keyed by both site.id and site.siteCode for seamless matching
    const pySiteAssignments: Record<string, Record<string, unknown>> = {};
    for (const a of assignments) {
      const site = sitesById.get(a.siteId);
      const val = {
        siteId: a.siteId,
        siteGroup: a.siteGroup,
        isPaired: a.isPaired,
        pairGroupKey: a.pairGroupKey,
      };
      pySiteAssignments[a.siteId] = val;
      if (site?.siteCode) {
        pySiteAssignments[site.siteCode] = val;
      }
    }

    // Collect observations either from immutable snapshot (recalculate) or fresh sources
    let observations: ObservationInputRecord[] = [];
    let studyPeriods: StudyPeriodInput = {
      ...existing.studyDesign.studyPeriods,
      ...(params.overrideStudyPeriods ?? {}),
    };

    if (params.recalculateFromSnapshot) {
      const snap = this.repo.getEvaluationSnapshot(existing.id);
      if (!snap || !Array.isArray(snap.observations)) {
        throw new Error('No immutable input snapshot exists for this evaluation to recalculate from.');
      }
      observations = snap.observations as ObservationInputRecord[];
      if (snap.studyPeriods && !params.overrideStudyPeriods) {
        studyPeriods = snap.studyPeriods as StudyPeriodInput;
      }
    } else {
      const seenIds = new Set<string>();
      for (const dsId of existing.studyDesign.datasetIds || []) {
        const ds = this.repo.getDataset(dsId);
        if (!ds) continue;
        for (const r of ds.records) {
          const siteByCode = Array.from(sitesById.values()).find((s) => s.siteCode === r.siteId || s.id === r.siteId);
          const resolvedSiteId = siteByCode ? siteByCode.id : r.siteId;
          const k = `${ds.id}:${r.id}`;
          if (!seenIds.has(k)) {
            seenIds.add(k);
            observations.push({ ...r, siteId: resolvedSiteId });
          }
        }
      }
      if (existing.studyDesign.includeF05Canonical) {
        const f05Rows = this.repo.queryF05CanonicalMeasurements({
          parameter: existing.parameterCode,
          siteIds: existing.studyDesign.f05SiteFilter,
          limit: 3000,
        });
        for (const r of f05Rows) {
          const siteByCode = Array.from(sitesById.values()).find((s) => s.siteCode === r.siteId || s.id === r.siteId);
          const resolvedSiteId = siteByCode ? siteByCode.id : r.siteId;
          observations.push({ ...r, siteId: resolvedSiteId });
        }
      }
    }

    const derivedConn = this.deriveF04ConnectivityContext(existing.f04ConnectivityId, assignments, sitesById);
    const connectivityContext = {
      ...derivedConn,
      ...(params.connectivityContextOverride ?? {}),
    };

    const modelConfig = {
      ...existing.modelConfig,
      ...(params.overrideModelConfig ?? {}),
    };

    const pyResult = await runPythonBaciOp<Record<string, unknown>>('evaluate', {
      parameterCode: existing.parameterCode,
      canonicalUnit: existing.canonicalUnit,
      observations,
      siteAssignments: pySiteAssignments,
      studyPeriods,
      connectivityContext,
      confounders: existing.studyDesign.confounders ?? [],
      options: {
        ...modelConfig,
        randomSeed: existing.randomSeed,
        ...(params.overrideOptions ?? {}),
      },
    });

    const nowIso = new Date().toISOString();
    const nextVersion = existing.latestResultId ? existing.version + 1 : existing.version;
    const resultId = `f07r-${crypto.randomUUID().slice(0, 10)}`;
    const primaryModel = (pyResult.primaryModel ?? {}) as Record<string, unknown>;
    const groupSummaries = (pyResult.groupSummaries ?? {}) as Record<string, unknown>;
    const models = (pyResult.models ?? {}) as Record<string, Record<string, unknown>>;
    const diagnostics = (pyResult.diagnostics ?? {}) as Record<string, unknown>;
    const timeSeries = (pyResult.timeSeries ?? {}) as Record<string, unknown>;
    const warnings = (pyResult.warnings ?? []) as string[];
    const limitations = (pyResult.limitations ?? []) as string[];
    const inputSha = String(pyResult.inputSnapshotSha256 || '');
    const isSynthetic = Boolean(pyResult.isSyntheticTestData);
    const originSummary = String(pyResult.dataOriginSummary || 'UNKNOWN');
    const baciEst = typeof groupSummaries.baciEstimate === 'number' ? groupSummaries.baciEstimate : null;
    const newStatus: ImpactEvaluationRecord['status'] = baciEst === null ? 'INSUFFICIENT_DATA' : 'COMPLETED';

    const resultRecord: ImpactEvaluationResultRecord = {
      id: resultId,
      evaluationId: existing.id,
      version: nextVersion,
      inputSnapshotSha256: inputSha,
      baciEstimate: baciEst,
      baciStandardError: typeof primaryModel.standardError === 'number' ? primaryModel.standardError : null,
      ciLower95: typeof primaryModel.ciLower95 === 'number' ? primaryModel.ciLower95 : null,
      ciUpper95: typeof primaryModel.ciUpper95 === 'number' ? primaryModel.ciUpper95 : null,
      testStatistic: typeof primaryModel.testStatistic === 'number' ? primaryModel.testStatistic : null,
      degreesOfFreedom: typeof primaryModel.degreesOfFreedom === 'number' ? primaryModel.degreesOfFreedom : null,
      pValue: typeof primaryModel.pValue === 'number' ? primaryModel.pValue : null,
      relativeChangePct: typeof groupSummaries.relativeChangePct === 'number' ? groupSummaries.relativeChangePct : null,
      primaryModelType: String(pyResult.primaryModelType || 'BACI_FOUR_CELL_WELCH'),
      ecologicalDirection: String(pyResult.ecologicalDirection || 'CONTEXT_DEPENDENT'),
      interpretationCategory: String(pyResult.interpretationCategory || 'INSUFFICIENT_DATA'),
      interpretationSummary: String(pyResult.interpretationSummary || ''),
      causalQualification: String(pyResult.causalQualification || 'QUASI_EXPERIMENTAL_ASSOCIATION_NOT_PROOF'),
      groupSummaries,
      models,
      diagnostics,
      timeSeries,
      warnings,
      limitations,
      provenance: {
        engineName: pyResult.engineName,
        engineVersion: pyResult.engineVersion,
        randomSeed: pyResult.randomSeed,
        recalculatedFromSnapshot: Boolean(params.recalculateFromSnapshot),
        eligibilityCounts: pyResult.eligibilityCounts,
        dataOriginSummary: originSummary,
        isSyntheticTestData: isSynthetic,
        connectivityContext,
      },
      createdAt: nowIso,
    };

    const incObs = ((pyResult.includedObservations ?? []) as Array<Record<string, unknown>>).map(
      (o): BaciObservationSelectionRecord => ({
        id: `f07obs-${crypto.randomUUID().slice(0, 10)}`,
        evaluationId: existing.id,
        resultId,
        sourceTable: String(o.sourceTable || 'unknown'),
        sourceRecordId: String(o.sourceRecordId || ''),
        siteId: String(o.siteId || ''),
        siteGroup: String(o.siteGroup || ''),
        periodRole: String(o.periodRole || ''),
        measuredAtUtc: String(o.measuredAtUtc || ''),
        originalValue: typeof o.originalValue === 'number' ? o.originalValue : null,
        originalUnit: o.originalUnit ? String(o.originalUnit) : null,
        canonicalValue: typeof o.canonicalValue === 'number' ? o.canonicalValue : null,
        canonicalUnit: o.canonicalUnit ? String(o.canonicalUnit) : null,
        uncertaintySd: typeof o.uncertaintySd === 'number' ? o.uncertaintySd : null,
        qaStatus: String(o.qaStatus || 'UNKNOWN'),
        calibrationStatus: String(o.calibrationStatus || 'UNKNOWN'),
        isSyntheticTestData: Boolean(o.isSyntheticTestData),
        status: 'INCLUDED',
        exclusionReason: null,
        flags: Array.isArray(o.flags) ? o.flags.map(String) : [],
        createdAt: nowIso,
      }),
    );

    const excObs = ((pyResult.excludedObservations ?? []) as Array<Record<string, unknown>>).map(
      (o): BaciObservationSelectionRecord => ({
        id: `f07obs-${crypto.randomUUID().slice(0, 10)}`,
        evaluationId: existing.id,
        resultId,
        sourceTable: String(o.sourceTable || 'unknown'),
        sourceRecordId: String(o.sourceRecordId || ''),
        siteId: String(o.siteId || ''),
        siteGroup: String(o.siteGroup || ''),
        periodRole: String(o.periodRole || ''),
        measuredAtUtc: String(o.measuredAtUtc || ''),
        originalValue: typeof o.originalValue === 'number' ? o.originalValue : null,
        originalUnit: o.originalUnit ? String(o.originalUnit) : null,
        canonicalValue: typeof o.canonicalValue === 'number' ? o.canonicalValue : null,
        canonicalUnit: o.canonicalUnit ? String(o.canonicalUnit) : null,
        uncertaintySd: typeof o.uncertaintySd === 'number' ? o.uncertaintySd : null,
        qaStatus: String(o.qaStatus || 'UNKNOWN'),
        calibrationStatus: String(o.calibrationStatus || 'UNKNOWN'),
        isSyntheticTestData: Boolean(o.isSyntheticTestData),
        status: 'EXCLUDED',
        exclusionReason: o.exclusionReason ? String(o.exclusionReason) : null,
        flags: Array.isArray(o.flags) ? o.flags.map(String) : [],
        createdAt: nowIso,
      }),
    );

    const assumptions: ImpactAssumptionRecord[] = ((pyResult.assumptions ?? []) as Array<Record<string, unknown>>).map((a) => ({
      id: `f07a-${crypto.randomUUID().slice(0, 10)}`,
      evaluationId: existing.id,
      resultId,
      assumptionCode: String(a.assumptionCode || 'GENERAL'),
      title: String(a.title || ''),
      status: String(a.status || 'UNASSESSED'),
      evidenceSummary: String(a.evidenceSummary || ''),
      metrics: (a.metrics ?? {}) as Record<string, unknown>,
      limitations: Array.isArray(a.limitations) ? a.limitations.map(String) : [],
      assessedBy: 'ecosphere-baci-python',
      createdAt: nowIso,
    }));

    const sensitivityRuns: ImpactSensitivityRunRecord[] = (
      (pyResult.sensitivityRuns ?? []) as Array<Record<string, unknown>>
    ).map((s) => ({
      id: `f07sr-${crypto.randomUUID().slice(0, 10)}`,
      evaluationId: existing.id,
      ownerUid: existing.ownerUid,
      scenarioLabel: String(s.scenarioLabel || ''),
      scenarioType: String(s.scenarioType || 'CUSTOM'),
      config: (s.config ?? {}) as Record<string, unknown>,
      estimate: typeof s.estimate === 'number' ? s.estimate : null,
      standardError: typeof s.standardError === 'number' ? s.standardError : null,
      ciLower95: typeof s.ciLower95 === 'number' ? s.ciLower95 : null,
      ciUpper95: typeof s.ciUpper95 === 'number' ? s.ciUpper95 : null,
      pValue: typeof s.pValue === 'number' ? s.pValue : null,
      deltaFromPrimary: typeof s.deltaFromPrimary === 'number' ? s.deltaFromPrimary : null,
      directionConsistent: typeof s.directionConsistent === 'boolean' ? s.directionConsistent : null,
      includedN: Number(s.includedN || 0),
      status: String(s.status || 'UNKNOWN'),
      details: (s.details ?? {}) as Record<string, unknown>,
      createdAt: nowIso,
    }));

    const updatedEval: ImpactEvaluationRecord = {
      ...existing,
      version: nextVersion,
      status: newStatus,
      dataOriginSummary: originSummary,
      isSyntheticTestData: isSynthetic,
      inputSnapshotSha256: inputSha,
      latestResultId: resultId,
      modelConfig,
      updatedAt: nowIso,
    };

    this.repo.db.runTransaction(() => {
      // Save immutable snapshot only when executing fresh (or preserve existing snapshot on recalculate)
      const snapshotToPersist = params.recalculateFromSnapshot
        ? undefined
        : { observations, studyPeriods, siteAssignments: pySiteAssignments, capturedAt: nowIso };
      this.repo.saveEvaluation(updatedEval, snapshotToPersist);
      this.repo.saveEvaluationResult(resultRecord);
      this.repo.saveStatisticalModels(existing.id, resultId, resultRecord.primaryModelType, models, nowIso);
      this.repo.saveObservationSelections([...incObs, ...excObs]);
      this.repo.saveAssumptions(existing.id, resultId, assumptions);
      if (sensitivityRuns.length > 0) this.repo.saveSensitivityRuns(sensitivityRuns);

      // Update site assignments spillover flags from derived connectivity
      const updatedAssignments = assignments.map((a) => {
        if (a.siteGroup === 'CONTROL') {
          if (connectivityContext.controlDownstreamOfTreatment.includes(a.siteId)) {
            return { ...a, spilloverRisk: 'HIGH_DOWNSTREAM_OF_TREATMENT', f04Relationship: 'DOWNSTREAM' };
          }
          if (connectivityContext.sharedWatershedControls.includes(a.siteId)) {
            return { ...a, spilloverRisk: 'MODERATE_SHARED_WATERSHED', f04Relationship: 'SHARED_WATERSHED' };
          }
          if (connectivityContext.hasF04ConnectivityEvidence) {
            return { ...a, spilloverRisk: 'LOW', f04Relationship: 'NO_SURFACE_CONNECTIVITY_FLAGGED' };
          }
        }
        return a;
      });
      this.repo.replaceSiteAssignments(existing.id, updatedAssignments);

      this.repo.appendHistoryEvent({
        id: `f07h-${crypto.randomUUID().slice(0, 10)}`,
        evaluationId: existing.id,
        version: nextVersion,
        eventType: params.recalculateFromSnapshot ? 'RECALCULATED_FROM_SNAPSHOT' : 'EVALUATION_EXECUTED',
        actorUid: params.actorUid,
        actorDisplay: params.actorDisplay,
        summary: `v${nextVersion} ${newStatus} (BACI=${baciEst !== null ? baciEst.toFixed(4) : 'N/A'} ${existing.canonicalUnit}, model=${resultRecord.primaryModelType})`,
        snapshotSha256: inputSha,
        resultId,
        metadata: { eligibilityCounts: pyResult.eligibilityCounts },
        createdAt: nowIso,
      });

      this.repo.appendAuditEvent({
        id: `f07aud-${crypto.randomUUID().slice(0, 10)}`,
        evaluationId: existing.id,
        interventionId: existing.interventionId,
        actorUid: params.actorUid,
        actorDisplay: params.actorDisplay,
        action: params.recalculateFromSnapshot ? 'BACI_RECALCULATED' : 'BACI_EVALUATED',
        detail: {
          version: nextVersion,
          resultId,
          status: newStatus,
          baciEstimate: baciEst,
          snapshotSha256: inputSha,
        },
        createdAt: nowIso,
      });

      new LedgerService(this.repo.db).recordIntegrationEvent(
        {
          idempotencyKey: `intervention:${existing.interventionId}:eval:${existing.id}:v${nextVersion}`,
          eventType: 'INTERVENTION_EVALUATED',
          sourceType: 'intervention',
          sourceRecordId: existing.interventionId,
          actorId: params.actorUid,
          actorRole: 'researcher',
          occurredAt: nowIso,
          payload: {
            interventionId: existing.interventionId,
            evaluationId: existing.id,
            resultId,
            version: nextVersion,
            status: newStatus,
            baciEstimate: baciEst,
            snapshotSha256: inputSha,
            isSyntheticTestData: isSynthetic,
          },
        },
        { insideTransaction: true },
      );
    });

    return {
      evaluation: updatedEval,
      result: resultRecord,
      assumptions,
      sensitivityRuns,
      selectionCounts: (pyResult.eligibilityCounts ?? {}) as Record<string, unknown>,
    };
  }

  generateArtifact(params: {
    evaluation: ImpactEvaluationRecord;
    intervention: InterventionRecord | null;
    format: 'CSV' | 'JSON' | 'PDF';
    actorUid: string;
    actorDisplay: string;
  }): ImpactReportArtifactRecord {
    const result = this.repo.getLatestResult(params.evaluation.id);
    if (!result) throw new Error('Run the BACI evaluation before generating reports.');

    const selections = this.repo.listObservationSelections(params.evaluation.id, result.id);
    const assumptions = this.repo.listAssumptions(params.evaluation.id, result.id);
    const sensitivity = this.repo.listSensitivityRuns(params.evaluation.id);
    const assignments = this.repo.listSiteAssignments(params.evaluation.id);

    const artId = `f07art-${crypto.randomUUID().slice(0, 10)}`;
    const safeBase = params.evaluation.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const ext = params.format.toLowerCase();
    const safeStorageName = `${safeBase}-v${result.version}-${artId}.${ext}`;
    const fileName = `ecosphere-baci-${safeBase}-v${result.version}.${ext}`;
    const targetPath = path.resolve(this.repo.db.impactArtifactsDir, safeStorageName);

    // Path confinement check
    const baseResolved = path.resolve(this.repo.db.impactArtifactsDir);
    if (!targetPath.startsWith(baseResolved + path.sep)) {
      throw new Error('Invalid artifact target path.');
    }

    let contentBuf: Buffer;
    let mimeType: string;

    if (params.format === 'CSV') {
      mimeType = 'text/csv; charset=utf-8';
      const header = [
        'evaluation_id',
        'version',
        'source_table',
        'source_record_id',
        'site_id',
        'site_group',
        'period_role',
        'measured_at_utc',
        'original_value',
        'original_unit',
        'canonical_value',
        'canonical_unit',
        'uncertainty_sd',
        'qa_status',
        'calibration_status',
        'is_synthetic_test_data',
        'status',
        'exclusion_reason',
      ];
      const rows = [header.join(',')];
      for (const s of selections) {
        rows.push(
          [
            params.evaluation.id,
            result.version,
            s.sourceTable,
            s.sourceRecordId,
            s.siteId,
            s.siteGroup,
            s.periodRole,
            s.measuredAtUtc,
            s.originalValue,
            s.originalUnit,
            s.canonicalValue,
            s.canonicalUnit,
            s.uncertaintySd,
            s.qaStatus,
            s.calibrationStatus,
            s.isSyntheticTestData ? 'true' : 'false',
            s.status,
            s.exclusionReason,
          ]
            .map(csvCell)
            .join(','),
        );
      }
      contentBuf = Buffer.from(rows.join('\n') + '\n', 'utf8');
    } else if (params.format === 'JSON') {
      mimeType = 'application/json; charset=utf-8';
      const payload = {
        schemaVersion: 'ecosphere-f07-baci-report-1.0',
        generatedAt: new Date().toISOString(),
        scientificDisclaimer: BACI_SCIENTIFIC_DISCLAIMER,
        intervention: params.intervention,
        evaluation: params.evaluation,
        siteAssignments: assignments,
        result,
        assumptions,
        sensitivityRuns: sensitivity,
        observationsCount: {
          included: selections.filter((s) => s.status === 'INCLUDED').length,
          excluded: selections.filter((s) => s.status === 'EXCLUDED').length,
        },
        observations: selections,
      };
      contentBuf = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
    } else {
      mimeType = 'application/pdf';
      const lines = [
        `Evaluation ID: ${params.evaluation.id} (Version v${result.version})`,
        `Title: ${params.evaluation.title}`,
        `Intervention: ${params.intervention?.title ?? params.evaluation.interventionId} [${params.intervention?.status ?? 'UNKNOWN'}]`,
        `Parameter: ${params.evaluation.parameterCode.toUpperCase()} (${params.evaluation.canonicalUnit})`,
        `Data Origin: ${params.evaluation.dataOriginSummary} (synthetic=${params.evaluation.isSyntheticTestData})`,
        `Input Snapshot SHA-256: ${result.inputSnapshotSha256}`,
        `Engine: ${params.evaluation.engineName} v${params.evaluation.engineVersion} (seed=${params.evaluation.randomSeed})`,
        '',
        '--- PRIMARY BACI RESULT ---',
        `BACI Estimate: ${result.baciEstimate !== null ? `${result.baciEstimate.toFixed(4)} ${params.evaluation.canonicalUnit}` : 'INSUFFICIENT_DATA'}`,
        `Standard Error: ${result.baciStandardError !== null ? result.baciStandardError.toFixed(4) : 'N/A'}`,
        `95% CI: ${result.ciLower95 !== null && result.ciUpper95 !== null ? `[${result.ciLower95.toFixed(4)}, ${result.ciUpper95.toFixed(4)}]` : 'N/A'}`,
        `p-value: ${result.pValue !== null ? result.pValue.toPrecision(4) : 'N/A'}`,
        `Primary Model: ${result.primaryModelType}`,
        `Ecological Direction: ${result.ecologicalDirection}`,
        `Interpretation Category: ${result.interpretationCategory}`,
        `Causal Qualification: ${result.causalQualification}`,
        `Summary: ${result.interpretationSummary}`,
        '',
        '--- OBSERVATION SCREENING ---',
        `Included: ${selections.filter((s) => s.status === 'INCLUDED').length} | Excluded: ${selections.filter((s) => s.status === 'EXCLUDED').length}`,
        '',
        '--- ASSUMPTION ASSESSMENTS ---',
        ...assumptions.map((a) => `[${a.status}] ${a.title}: ${a.evidenceSummary}`),
        '',
        '--- SENSITIVITY SUMMARY ---',
        ...sensitivity.slice(0, 12).map((s) => `${s.scenarioLabel}: est=${s.estimate !== null ? s.estimate.toFixed(4) : 'N/A'} (p=${s.pValue !== null ? s.pValue.toPrecision(3) : 'N/A'}, consistent=${s.directionConsistent})`),
        '',
        '--- SCIENTIFIC DISCLAIMER ---',
        BACI_SCIENTIFIC_DISCLAIMER,
      ];
      contentBuf = buildSimpleLabPdfBuffer('EcoSphere AI Feature 07 — BACI Evaluation Report', lines);
    }

    fs.mkdirSync(this.repo.db.impactArtifactsDir, { recursive: true });
    fs.writeFileSync(targetPath, contentBuf);
    const sha256 = sha256Hex(contentBuf);
    const nowIso = new Date().toISOString();

    const art: ImpactReportArtifactRecord = {
      id: artId,
      evaluationId: params.evaluation.id,
      resultId: result.id,
      ownerUid: params.evaluation.ownerUid,
      format: params.format,
      fileName,
      safeStorageName,
      mimeType,
      sizeBytes: contentBuf.byteLength,
      sha256,
      metadata: {
        resultVersion: result.version,
        inputSnapshotSha256: result.inputSnapshotSha256,
      },
      createdAt: nowIso,
    };

    this.repo.saveArtifact(art);
    this.repo.appendAuditEvent({
      id: `f07aud-${crypto.randomUUID().slice(0, 10)}`,
      evaluationId: params.evaluation.id,
      interventionId: params.evaluation.interventionId,
      actorUid: params.actorUid,
      actorDisplay: params.actorDisplay,
      action: 'BACI_REPORT_GENERATED',
      detail: { artifactId: art.id, format: art.format, sha256: art.sha256, sizeBytes: art.sizeBytes },
      createdAt: nowIso,
    });
    return art;
  }
}
