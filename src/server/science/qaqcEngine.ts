import crypto from 'node:crypto';
import type {
  CalibrationStatus,
  DuplicateClassification,
  MeasurementQaResult,
  MeasurementUncertaintyRecord,
  ParameterDefinition,
  QaFlagDetail,
  QcFlagCode,
  ScienceCalibrationRecord,
  ScienceInstrumentRecord,
  ScienceMeasurementRecord,
} from './scienceTypes';
import { deriveCalibrationStatus } from './calibrationEngine';
import { haversineDistanceMeters } from './timestampSpatialEngine';
import { computeReplicateGroupStatistics } from './uncertaintyStatisticsEngine';

export const QAQC_RULE_VERSION = 'F05-QAQC-1.0.0';

export interface DuplicateMatchCandidate {
  existingRecord: ScienceMeasurementRecord;
  classification: DuplicateClassification;
  score: number;
  reason: string;
}

export function detectMeasurementDuplicate(
  candidate: ScienceMeasurementRecord,
  existingRecords: ScienceMeasurementRecord[],
): DuplicateMatchCandidate | null {
  let best: DuplicateMatchCandidate | null = null;

  for (const existing of existingRecords) {
    if (existing.id === candidate.id) continue;
    if (existing.parameter !== candidate.parameter) continue;

    const sameSample =
      Boolean(candidate.sampleId && existing.sampleId) &&
      candidate.sampleId.trim().toLowerCase() === existing.sampleId.trim().toLowerCase();
    const sameInstrument =
      Boolean(candidate.instrumentId && existing.instrumentId) &&
      candidate.instrumentId === existing.instrumentId;
    const sameObserver =
      Boolean(candidate.observerId && existing.observerId) &&
      candidate.observerId.trim().toLowerCase() === existing.observerId.trim().toLowerCase();
    const timeDiffMs = Math.abs(Date.parse(candidate.measuredAt) - Date.parse(existing.measuredAt));
    const valDiff = Math.abs(candidate.canonicalValue - existing.canonicalValue);
    const relDiff = valDiff / Math.max(1e-6, Math.abs(existing.canonicalValue));
    const sameValue = relDiff <= 1e-4;
    const closeValue = relDiff <= 0.01;
    const distM =
      candidate.lat !== null &&
      candidate.lng !== null &&
      existing.lat !== null &&
      existing.lng !== null
        ? haversineDistanceMeters(candidate.lat, candidate.lng, existing.lat, existing.lng)
        : null;
    const sameReplicate = candidate.replicateNumber === existing.replicateNumber;

    // Legitimate replicate: same sample & parameter, distinct replicate number
    if (sameSample && !sameReplicate) {
      const repCandidate: DuplicateMatchCandidate = {
        existingRecord: existing,
        classification: 'LEGITIMATE_REPLICATE',
        score: 0.25,
        reason: `Same sampleId (${candidate.sampleId}) and parameter (${candidate.parameter}) with distinct replicate number (${candidate.replicateNumber} vs ${existing.replicateNumber}).`,
      };
      if (!best || best.classification === 'INDEPENDENT_OBSERVATION') {
        best = repCandidate;
      }
      continue;
    }

    // Exact duplicate: same sample/timestamp/instrument/value/replicate (or identical site + timestamp <= 60s + same instrument + same observer + same value + same replicate)
    const exactBySample =
      sameSample &&
      sameReplicate &&
      sameValue &&
      Number.isFinite(timeDiffMs) &&
      timeDiffMs <= 60_000 &&
      (sameInstrument || sameObserver);

    const exactBySiteTime =
      candidate.siteId &&
      candidate.siteId === existing.siteId &&
      sameReplicate &&
      sameInstrument &&
      sameObserver &&
      sameValue &&
      Number.isFinite(timeDiffMs) &&
      timeDiffMs <= 5_000;

    if (exactBySample || exactBySiteTime) {
      return {
        existingRecord: existing,
        classification: 'EXACT_DUPLICATE',
        score: 0.99,
        reason: `Identical ${candidate.parameter} value (${candidate.canonicalValue} ${candidate.canonicalUnit}), sample/site (${candidate.sampleId || candidate.siteId}), replicate #${candidate.replicateNumber}, and timestamp within ${Math.round(timeDiffMs / 1000)}s.`,
      };
    }

    // Likely duplicate: same sample+replicate or same site+close time+close coords+close value
    const likelyBySample = sameSample && sameReplicate;
    const likelyByProximity =
      Number.isFinite(timeDiffMs) &&
      timeDiffMs <= 120_000 &&
      closeValue &&
      sameReplicate &&
      (sameInstrument || (distM !== null && distM <= 25));

    if (likelyBySample || likelyByProximity) {
      const reasons: string[] = [];
      if (sameSample) reasons.push(`matching sampleId ${candidate.sampleId} replicate #${candidate.replicateNumber}`);
      if (sameInstrument) reasons.push(`same instrument ${candidate.instrumentId}`);
      if (sameObserver) reasons.push(`same observer`);
      if (closeValue) reasons.push(`value within 1%`);
      if (distM !== null && distM <= 25) reasons.push(`coordinates within ${distM.toFixed(1)} m`);
      if (Number.isFinite(timeDiffMs)) reasons.push(`time delta ${Math.round(timeDiffMs / 1000)} s`);
      const cand: DuplicateMatchCandidate = {
        existingRecord: existing,
        classification: 'LIKELY_DUPLICATE',
        score: sameSample ? 0.88 : 0.78,
        reason: `Likely duplicate (${reasons.join(', ')}).`,
      };
      if (!best || best.score < cand.score) {
        best = cand;
      }
    }
  }

  return best;
}

export interface QaEvaluationContext {
  measurement: ScienceMeasurementRecord;
  parameterDef: ParameterDefinition;
  instrument: ScienceInstrumentRecord | null;
  calibrationRecords: ScienceCalibrationRecord[];
  uncertainty: MeasurementUncertaintyRecord | null;
  existingMeasurements: ScienceMeasurementRecord[];
  unitConversionError?: string | null;
  turbidityConventionWarning?: string | null;
  timestampValid: boolean;
  timestampError?: string | null;
  spatialWarnings: string[];
  spatialErrors: string[];
  nowIso?: string;
}

export function evaluateMeasurementQaQc(ctx: QaEvaluationContext): {
  qaResult: MeasurementQaResult;
  duplicateMatch: DuplicateMatchCandidate | null;
} {
  const nowIso = ctx.nowIso ?? new Date().toISOString();
  const m = ctx.measurement;
  const def = ctx.parameterDef;
  const flags: QaFlagDetail[] = [];

  const pushFlag = (flag: Omit<QaFlagDetail, 'ruleVersion' | 'evaluatedAt'>) => {
    flags.push({
      ...flag,
      ruleVersion: QAQC_RULE_VERSION,
      evaluatedAt: nowIso,
    });
  };

  // 1 & 2. Unit & Numeric Integrity Validation
  if (ctx.unitConversionError) {
    pushFlag({
      code: 'UNIT_INVALID',
      severity: 'REJECTED',
      category: 'Unit Validation',
      explanation: ctx.unitConversionError,
      affectedField: 'originalUnit',
      detectionRule: 'CANONICAL_UNIT_COMPATIBILITY',
      suggestedAction: `Submit a compatible unit for ${m.parameter} (${def.supportedUnits.join(', ')}).`,
    });
  }

  // 3. Timestamp Validation
  if (!ctx.timestampValid) {
    pushFlag({
      code: 'TIMESTAMP_INVALID',
      severity: 'REJECTED',
      category: 'Timestamp Validation',
      explanation: ctx.timestampError || 'Measurement timestamp failed ISO 8601 calendar/time validation.',
      affectedField: 'originalTimestamp',
      detectionRule: 'ISO_8601_CALENDAR_CHECK',
      suggestedAction: 'Provide a valid ISO 8601 timestamp with calendar date and timezone offset.',
    });
  } else {
    const measMs = Date.parse(m.measuredAt);
    const nowMs = Date.parse(nowIso);
    if (Number.isFinite(measMs) && measMs > nowMs + 5 * 60_000) {
      pushFlag({
        code: 'TIMESTAMP_INVALID',
        severity: 'REJECTED',
        category: 'Timestamp Validation',
        explanation: `Measurement timestamp (${m.measuredAt}) lies in the future beyond 5-minute clock skew allowance.`,
        affectedField: 'measuredAt',
        detectionRule: 'NO_FUTURE_MEASUREMENT_TIMESTAMP',
        suggestedAction: 'Verify instrument clock and timezone offset before resubmitting.',
      });
    } else if (!m.timezoneKnown) {
      pushFlag({
        code: 'QC_WARNING',
        severity: 'WARNING',
        category: 'Timestamp Validation',
        explanation: `Original timestamp '${m.originalTimestamp}' lacked timezone metadata; preserved verbatim and interpreted tentatively as UTC without silent shift.`,
        affectedField: 'originalTimezone',
        detectionRule: 'EXPLICIT_TIMEZONE_RECOMMENDED',
        suggestedAction: 'Include explicit timezone offset (e.g. +06:00 or Z) or IANA zone (e.g. Asia/Dhaka).',
      });
    }
  }

  // 4. Parameter-Specific & Range Validation
  if (!Number.isFinite(m.canonicalValue)) {
    pushFlag({
      code: 'OUT_OF_RANGE',
      severity: 'REJECTED',
      category: 'Range Validation',
      explanation: `Normalized value is non-finite (${String(m.canonicalValue)}).`,
      affectedField: 'value',
      detectionRule: 'FINITE_NUMERIC_VALUE',
      suggestedAction: 'Supply a finite numeric reading.',
    });
  } else if (m.canonicalValue < def.minValid || m.canonicalValue > def.maxValid) {
    pushFlag({
      code: 'OUT_OF_RANGE',
      severity: 'REJECTED',
      category: 'Range Validation',
      explanation: `${def.name} reading ${m.canonicalValue} ${m.canonicalUnit} falls outside physically admissible range [${def.minValid}, ${def.maxValid}] ${def.canonicalUnit} (definition v${def.version}).`,
      affectedField: 'canonicalValue',
      detectionRule: 'PHYSICAL_BOUNDS_CHECK',
      suggestedAction: 'Inspect raw instrument log, unit selection, and transcription for entry errors.',
    });
  } else if (m.canonicalValue < def.warnMin || m.canonicalValue > def.warnMax) {
    pushFlag({
      code: 'OUT_OF_RANGE',
      severity: 'WARNING',
      category: 'Range Validation',
      explanation: `${def.name} reading ${m.canonicalValue} ${m.canonicalUnit} falls outside typical configured operational band [${def.warnMin}, ${def.warnMax}] ${def.canonicalUnit}.`,
      affectedField: 'canonicalValue',
      detectionRule: 'OPERATIONAL_BAND_CHECK',
      suggestedAction: 'Confirm environmental event (e.g. plume/flood) or check sensor fouling before publishing.',
    });
  }

  // Parameter-specific scientific checks (5. Method & Temperature-Compensation Checks)
  if (m.parameter === 'DO') {
    if (m.metadata.isDoSaturationCalculated && m.canonicalUnit === 'mg/L') {
      pushFlag({
        code: 'METHOD_INCOMPATIBLE',
        severity: 'REVIEW_REQUIRED',
        category: 'Method Compatibility',
        explanation: 'Dissolved oxygen record is marked as calculated saturation while stored in mg/L; verify whether reading is primary concentration or calculated % saturation.',
        affectedField: 'metadata.isDoSaturationCalculated',
        detectionRule: 'DO_MEASURED_VS_SATURATION_DISTINCTION',
        suggestedAction: 'Record primary measured mg/L concentration separately from saturation correction.',
      });
    }
    if (m.metadata.temperatureC === undefined || m.metadata.temperatureC === null) {
      pushFlag({
        code: 'QC_WARNING',
        severity: 'WARNING',
        category: 'Temperature Compensation Metadata',
        explanation: 'Dissolved oxygen submitted without water temperature, pressure, or salinity metadata; saturation corrections cannot be verified.',
        affectedField: 'metadata.temperatureC',
        detectionRule: 'DO_COMPANION_METADATA_CHECK',
        suggestedAction: 'Link companion water temperature, barometric pressure, and salinity observations.',
      });
    }
  }

  if (m.parameter === 'EC') {
    if (m.metadata.referenceTemperatureC === undefined || m.metadata.referenceTemperatureC === null) {
      pushFlag({
        code: 'QC_WARNING',
        severity: 'WARNING',
        category: 'Temperature Compensation Metadata',
        explanation: 'Electrical conductivity lacks reference temperature metadata (e.g. 25 °C) and compensation status; no silent temperature correction applied.',
        affectedField: 'metadata.referenceTemperatureC',
        detectionRule: 'EC_REFERENCE_TEMPERATURE_CHECK',
        suggestedAction: 'Document referenceTemperatureC and isTemperatureCompensated flag.',
      });
    }
  }

  if (m.parameter === 'TURBIDITY') {
    if (ctx.turbidityConventionWarning) {
      pushFlag({
        code: 'METHOD_INCOMPATIBLE',
        severity: 'WARNING',
        category: 'Method Compatibility',
        explanation: ctx.turbidityConventionWarning,
        affectedField: 'originalUnit',
        detectionRule: 'TURBIDITY_OPTICAL_CONVENTION_CHECK',
        suggestedAction: 'Specify optical convention (EPA 180.1 NTU vs ISO 7027 FNU) in measurement method metadata.',
      });
    } else if (!m.measurementMethod.trim()) {
      pushFlag({
        code: 'PROVENANCE_INCOMPLETE',
        severity: 'WARNING',
        category: 'Method Compatibility',
        explanation: 'Turbidity optical measurement method (e.g. EPA 180.1 nephelometric vs ISO 7027 IR) is not specified.',
        affectedField: 'measurementMethod',
        detectionRule: 'TURBIDITY_METHOD_REQUIRED',
        suggestedAction: 'Provide optical turbidity method designation.',
      });
    }
  }

  // 6. Instrument Compatibility & Precision
  let calStatus: CalibrationStatus = 'UNKNOWN';
  if (!ctx.instrument) {
    pushFlag({
      code: 'CALIBRATION_MISSING',
      severity: 'WARNING',
      category: 'Instrument Compatibility',
      explanation: `Instrument '${m.instrumentId || 'unspecified'}' is not registered in the F05 instrument registry; calibration and resolution specs cannot be verified.`,
      affectedField: 'instrumentId',
      detectionRule: 'REGISTERED_INSTRUMENT_CHECK',
      suggestedAction: 'Register the field/lab instrument in the Instrument & Calibration tab.',
    });
  } else {
    if (!ctx.instrument.supportedParameters.includes(m.parameter)) {
      pushFlag({
        code: 'INSTRUMENT_MISMATCH',
        severity: 'REVIEW_REQUIRED',
        category: 'Instrument Compatibility',
        explanation: `Instrument '${ctx.instrument.name}' (${ctx.instrument.model}) is configured only for [${ctx.instrument.supportedParameters.join(', ')}], not ${m.parameter}.`,
        affectedField: 'instrumentId',
        detectionRule: 'INSTRUMENT_PARAMETER_COMPATIBILITY',
        suggestedAction: 'Select an instrument certified for this parameter or update instrument parameter compatibility.',
      });
    }

    const instRange = ctx.instrument.measurementRangeByParam?.[m.parameter];
    if (instRange && Number.isFinite(m.canonicalValue)) {
      if (m.canonicalValue < instRange.min || m.canonicalValue > instRange.max) {
        pushFlag({
          code: 'OUT_OF_RANGE',
          severity: 'REVIEW_REQUIRED',
          category: 'Instrument Compatibility',
          explanation: `Reading ${m.canonicalValue} ${m.canonicalUnit} exceeds instrument rated range [${instRange.min}, ${instRange.max}] ${instRange.unit}.`,
          affectedField: 'canonicalValue',
          detectionRule: 'INSTRUMENT_RATED_RANGE_CHECK',
          suggestedAction: 'Verify dilution factor or sensor over-range condition.',
        });
      }
    }

    // 7. Calibration Validity at measurement timestamp
    const calEval = deriveCalibrationStatus(ctx.instrument, ctx.calibrationRecords, m.parameter, m.measuredAt);
    calStatus = calEval.status;
    if (calStatus === 'EXPIRED' || calStatus === 'OUT_OF_TOLERANCE') {
      pushFlag({
        code: 'CALIBRATION_EXPIRED',
        severity: 'REVIEW_REQUIRED',
        category: 'Calibration Validity',
        explanation: calEval.explanation,
        affectedField: 'calibrationRef',
        detectionRule: 'CALIBRATION_VALID_AT_MEASUREMENT',
        suggestedAction: 'Perform and log valid calibration verification or review measurement drift before acceptance.',
      });
    } else if (calStatus === 'NOT_CALIBRATED' || calStatus === 'UNKNOWN') {
      pushFlag({
        code: 'CALIBRATION_MISSING',
        severity: 'WARNING',
        category: 'Calibration Validity',
        explanation: calEval.explanation,
        affectedField: 'calibrationRef',
        detectionRule: 'CALIBRATION_RECORD_PRESENT',
        suggestedAction: 'Attach immutable calibration certificate record for this instrument and parameter.',
      });
    }

    // 8. Measurement Precision Check
    const origStr = String(m.originalValue);
    const decimals = origStr.includes('.') ? origStr.split('.')[1].length : 0;
    if (m.parameter === 'PH' && decimals === 0) {
      pushFlag({
        code: 'PRECISION_WARNING',
        severity: 'WARNING',
        category: 'Measurement Precision',
        explanation: 'pH reading has 0 decimal places; typical calibrated glass electrodes resolve to 0.01–0.1 pH units.',
        affectedField: 'originalValue',
        detectionRule: 'PH_RESOLUTION_PRECISION_CHECK',
        suggestedAction: 'Confirm whether integer rounding occurred during manual transcription.',
      });
    }
  }

  // 9. Coordinate & Spatial Metadata Validation
  if (ctx.spatialErrors.length > 0) {
    pushFlag({
      code: 'LOCATION_UNCERTAIN',
      severity: 'REJECTED',
      category: 'Coordinate Validation',
      explanation: ctx.spatialErrors.join(' '),
      affectedField: 'lat',
      detectionRule: 'WGS84_BOUNDS_CHECK',
      suggestedAction: 'Provide valid WGS84 coordinates (lat [-90, 90], lng [-180, 180]).',
    });
  } else if (ctx.spatialWarnings.length > 0) {
    pushFlag({
      code: 'LOCATION_UNCERTAIN',
      severity: 'WARNING',
      category: 'Coordinate Validation',
      explanation: ctx.spatialWarnings.join(' '),
      affectedField: 'horizontalUncertaintyM',
      detectionRule: 'SPATIAL_UNCERTAINTY_TRANSPARENCY',
      suggestedAction: 'Document horizontal GPS uncertainty in meters and CRS.',
    });
  }

  // 10. Provenance & Missing Metadata Detection
  const missingProv: string[] = [];
  if (!m.sampleId.trim()) missingProv.push('sampleId');
  if (!m.siteId.trim()) missingProv.push('siteId');
  if (!m.observerId.trim()) missingProv.push('observerId');
  if (!m.samplingMethod.trim()) missingProv.push('samplingMethod');
  if (!m.measurementMethod.trim()) missingProv.push('measurementMethod');
  if (missingProv.length > 0) {
    pushFlag({
      code: 'PROVENANCE_INCOMPLETE',
      severity: 'WARNING',
      category: 'Provenance & Missing Metadata',
      explanation: `Missing provenance metadata fields: ${missingProv.join(', ')}.`,
      affectedField: missingProv[0],
      detectionRule: 'REQUIRED_PROVENANCE_FIELDS',
      suggestedAction: `Complete ${missingProv.join(', ')} to achieve full scientific traceability.`,
    });
  }

  // 11. Uncertainty Availability
  if (!ctx.uncertainty || ctx.uncertainty.combinedStandardUncertainty === null) {
    pushFlag({
      code: 'UNCERTAINTY_MISSING',
      severity: 'WARNING',
      category: 'Uncertainty Availability',
      explanation:
        ctx.uncertainty?.inputProvenance ||
        'Standard uncertainty components (instrument, calibration, repeatability, sampling) were not supplied; combined uncertainty is marked missing.',
      affectedField: 'uncertainty',
      detectionRule: 'GUM_UNCERTAINTY_BUDGET_CHECK',
      suggestedAction: 'Supply instrument and calibration standard uncertainties to compute combined and expanded uncertainty.',
    });
  }

  // 12. Sample & Site Consistency Check
  if (m.sampleId.trim() && m.siteId.trim()) {
    const conflictingSite = ctx.existingMeasurements.find(
      (ex) =>
        ex.id !== m.id &&
        ex.sampleId.trim().toLowerCase() === m.sampleId.trim().toLowerCase() &&
        ex.siteId.trim() &&
        ex.siteId.trim() !== m.siteId.trim(),
    );
    if (conflictingSite) {
      pushFlag({
        code: 'PROVENANCE_INCOMPLETE',
        severity: 'REVIEW_REQUIRED',
        category: 'Sample and Site Consistency',
        explanation: `Sample ID '${m.sampleId}' was previously associated with site '${conflictingSite.siteId}', conflicting with '${m.siteId}'.`,
        affectedField: 'siteId',
        detectionRule: 'SAMPLE_SITE_CONSISTENCY_CHECK',
        suggestedAction: 'Verify sample ID assignment and monitoring site link.',
      });
    }
  }

  // 13. Duplicate Detection
  const dup = detectMeasurementDuplicate(m, ctx.existingMeasurements);
  let duplicateClassification = dup?.classification ?? 'INDEPENDENT_OBSERVATION';
  if (dup && (dup.classification === 'EXACT_DUPLICATE' || dup.classification === 'LIKELY_DUPLICATE')) {
    pushFlag({
      code: 'DUPLICATE_SUSPECTED',
      severity: 'REVIEW_REQUIRED',
      category: 'Duplicate Detection',
      explanation: `${dup.reason} Existing measurement: ${dup.existingRecord.id}.`,
      affectedField: 'sampleId',
      detectionRule: 'DETERMINISTIC_DUPLICATE_MATCHING',
      suggestedAction: 'Review candidate pair in the Duplicate Resolution queue (confirm duplicate or mark legitimate replicate).',
    });
  }

  // 14. Replicate Consistency Check (when multiple replicates share sampleId + parameter)
  if (m.sampleId.trim()) {
    const sameGroup = ctx.existingMeasurements.filter(
      (ex) =>
        ex.id !== m.id &&
        ex.parameter === m.parameter &&
        ex.sampleId.trim().toLowerCase() === m.sampleId.trim().toLowerCase(),
    );
    if (sameGroup.length >= 1) {
      const groupStats = computeReplicateGroupStatistics(
        m.sampleId,
        m.parameter,
        m.canonicalUnit,
        [...sameGroup, m],
        nowIso,
      );
      if (groupStats.replicateConsistencyStatus === 'INCONSISTENT') {
        pushFlag({
          code: 'REPLICATE_INCONSISTENT',
          severity: 'REVIEW_REQUIRED',
          category: 'Replicate Consistency',
          explanation: `Replicates for sample '${m.sampleId}' (${m.parameter}) show excessive spread (range ${groupStats.range} ${m.canonicalUnit}${groupStats.coefficientOfVariationPct !== null ? `, CV ${groupStats.coefficientOfVariationPct}%` : ''}).`,
          affectedField: 'replicateNumber',
          detectionRule: 'REPLICATE_DISPERSION_THRESHOLD',
          suggestedAction: 'Inspect replicate aliquot handling, contamination, or instrument drift.',
        });
      }
    }
  }

  // Determine overall QA status
  let overallStatus: MeasurementQaResult['overallStatus'] = 'PASS';
  if (flags.some((f) => f.severity === 'REJECTED')) {
    overallStatus = 'REJECTED';
  } else if (flags.some((f) => f.severity === 'REVIEW_REQUIRED')) {
    overallStatus = 'REVIEW_REQUIRED';
  } else if (flags.some((f) => f.severity === 'WARNING')) {
    overallStatus = 'WARNING';
  }

  if (flags.length === 0) {
    pushFlag({
      code: 'QC_PASS',
      severity: 'INFO',
      category: 'Overall QA/QC',
      explanation: 'Measurement satisfied all physical, unit, timestamp, calibration, spatial, provenance, and uncertainty rules.',
      affectedField: 'all',
      detectionRule: 'FULL_QAQC_PASS',
      suggestedAction: 'Eligible for downstream scientific statistics and reporting.',
    });
  } else {
    const summaryCode: QcFlagCode =
      overallStatus === 'REJECTED'
        ? 'QC_REJECTED'
        : overallStatus === 'REVIEW_REQUIRED'
          ? 'QC_REVIEW_REQUIRED'
          : 'QC_WARNING';
    // Include summary classification if not already present
    if (!flags.some((f) => f.code === summaryCode)) {
      flags.unshift({
        code: summaryCode,
        severity:
          overallStatus === 'REJECTED'
            ? 'REJECTED'
            : overallStatus === 'REVIEW_REQUIRED'
              ? 'REVIEW_REQUIRED'
              : 'WARNING',
        category: 'Overall QA/QC',
        explanation: `QA/QC evaluation classified measurement as ${overallStatus} with ${flags.length} finding(s).`,
        affectedField: 'validationStatus',
        detectionRule: 'AGGREGATE_QAQC_VERDICT',
        ruleVersion: QAQC_RULE_VERSION,
        evaluatedAt: nowIso,
        suggestedAction:
          overallStatus === 'REJECTED'
            ? 'Correct critical validation failures before accepting data.'
            : overallStatus === 'REVIEW_REQUIRED'
              ? 'Requires reviewer evaluation in the QA/QC laboratory.'
              : 'Review non-blocking scientific metadata warnings.',
      });
    }
  }

  return {
    qaResult: {
      id: `qa-${crypto.randomUUID().slice(0, 12)}`,
      measurementId: m.id,
      overallStatus,
      ruleVersion: QAQC_RULE_VERSION,
      flags,
      calibrationStatusAtMeasurement: calStatus,
      duplicateClassification,
      evaluatedAt: nowIso,
    },
    duplicateMatch: dup,
  };
}
