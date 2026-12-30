import crypto from 'node:crypto';
import type {
  CanonicalUnit,
  MeasurementUncertaintyRecord,
  ReplicateGroupStatistics,
  ScienceMeasurementRecord,
  UncertaintyInputComponents,
  WaterParameterCode,
} from './scienceTypes';

// Two-sided 95% Student's t critical values (alpha = 0.05) indexed by degrees of freedom (df = n - 1)
const T_CRIT_95_BY_DF: Record<number, number> = {
  1: 12.7062,
  2: 4.3027,
  3: 3.1824,
  4: 2.7764,
  5: 2.5706,
  6: 2.4469,
  7: 2.3646,
  8: 2.306,
  9: 2.2622,
  10: 2.2281,
  11: 2.201,
  12: 2.1788,
  15: 2.1314,
  20: 2.086,
  25: 2.0595,
  30: 2.0423,
  60: 2.0003,
};

export function getTCritical95(df: number): number {
  if (df <= 0) return Number.NaN;
  if (T_CRIT_95_BY_DF[df] !== undefined) return T_CRIT_95_BY_DF[df];
  if (df > 60) return 1.96;
  const keys = Object.keys(T_CRIT_95_BY_DF).map(Number).sort((a, b) => a - b);
  for (let i = 0; i < keys.length - 1; i++) {
    if (df > keys[i] && df < keys[i + 1]) {
      const frac = (df - keys[i]) / (keys[i + 1] - keys[i]);
      return Number(
        (T_CRIT_95_BY_DF[keys[i]] + frac * (T_CRIT_95_BY_DF[keys[i + 1]] - T_CRIT_95_BY_DF[keys[i]])).toFixed(4),
      );
    }
  }
  return 1.96;
}

const COMPONENT_KEY_MAP: Record<string, keyof UncertaintyInputComponents> = {
  instrument: 'instrumentUncertainty',
  instrumentUncertainty: 'instrumentUncertainty',
  calibration: 'calibrationUncertainty',
  calibrationUncertainty: 'calibrationUncertainty',
  resolution: 'resolutionUncertainty',
  resolutionUncertainty: 'resolutionUncertainty',
  repeatability: 'repeatabilityUncertainty',
  repeatabilityUncertainty: 'repeatabilityUncertainty',
  sampling: 'samplingUncertainty',
  samplingUncertainty: 'samplingUncertainty',
  analytical: 'analyticalUncertainty',
  analyticalUncertainty: 'analyticalUncertainty',
};

function sanitizeComp(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`Uncertainty component must be a finite non-negative number, got ${String(val)}`);
  }
  return n;
}

/**
 * Computes GUM-compliant combined standard uncertainty (u_c) and expanded uncertainty (U = k * u_c).
 * Supports covariance cross-terms 2 * rho * u_a * u_b when explicitly documented.
 * Never fabricates missing instrument/calibration/analytical components.
 */
export function calculateMeasurementUncertainty(
  measurementId: string,
  input: UncertaintyInputComponents | null | undefined,
  nowIso = new Date().toISOString(),
): MeasurementUncertaintyRecord {
  const inst = sanitizeComp(input?.instrumentUncertainty);
  const cal = sanitizeComp(input?.calibrationUncertainty);
  const res = sanitizeComp(input?.resolutionUncertainty);
  const rep = sanitizeComp(input?.repeatabilityUncertainty);
  const samp = sanitizeComp(input?.samplingUncertainty);
  const anal = sanitizeComp(input?.analyticalUncertainty);

  const missingComponents: string[] = [];
  if (inst === null) missingComponents.push('instrumentUncertainty');
  if (cal === null) missingComponents.push('calibrationUncertainty');
  if (res === null) missingComponents.push('resolutionUncertainty');
  if (rep === null) missingComponents.push('repeatabilityUncertainty');
  if (samp === null) missingComponents.push('samplingUncertainty');
  if (anal === null) missingComponents.push('analyticalUncertainty');

  const presentValues: Record<string, number> = {};
  if (inst !== null) presentValues.instrumentUncertainty = inst;
  if (cal !== null) presentValues.calibrationUncertainty = cal;
  if (res !== null) presentValues.resolutionUncertainty = res;
  if (rep !== null) presentValues.repeatabilityUncertainty = rep;
  if (samp !== null) presentValues.samplingUncertainty = samp;
  if (anal !== null) presentValues.analyticalUncertainty = anal;

  const providedCount = Object.keys(presentValues).length;
  const k = input?.coverageFactor !== undefined && Number.isFinite(Number(input.coverageFactor)) && Number(input.coverageFactor) > 0
    ? Number(input.coverageFactor)
    : 2.0;

  // Require at least instrument & calibration (or >=2 explicit budget components) to compute a defensible budget
  const hasCoreBudget = inst !== null && cal !== null;
  if (providedCount === 0 || (!hasCoreBudget && providedCount < 2)) {
    return {
      id: `unc-${crypto.randomUUID().slice(0, 12)}`,
      measurementId,
      instrumentUncertainty: inst,
      calibrationUncertainty: cal,
      resolutionUncertainty: res,
      repeatabilityUncertainty: rep,
      samplingUncertainty: samp,
      analyticalUncertainty: anal,
      covarianceAdjustment: 0,
      combinedStandardUncertainty: null,
      expandedUncertainty: null,
      coverageFactor: k,
      coverageInterpretation:
        'Insufficient uncertainty inputs supplied; combined uncertainty not fabricated.',
      method: input?.method || 'GUM_JCGM_100_2008',
      version: '1.0.0',
      inputProvenance:
        providedCount === 0
          ? 'No standard uncertainty components provided.'
          : `Partial inputs (${Object.keys(presentValues).join(', ')}); missing core instrument/calibration uncertainty.`,
      isComplete: false,
      missingComponents,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  let varianceSum = 0;
  for (const v of Object.values(presentValues)) {
    varianceSum += v * v;
  }

  let covarianceAdjustment = 0;
  if (Array.isArray(input?.covariancePairs)) {
    for (const pair of input.covariancePairs) {
      const kA = COMPONENT_KEY_MAP[pair.componentA];
      const kB = COMPONENT_KEY_MAP[pair.componentB];
      const rho = Number(pair.correlationRho);
      if (!kA || !kB || kA === kB || !Number.isFinite(rho) || rho < -1 || rho > 1) {
        throw new Error('Invalid covariance pair or correlation coefficient (must be in [-1, 1]).');
      }
      const uA = presentValues[kA];
      const uB = presentValues[kB];
      if (uA !== undefined && uB !== undefined) {
        covarianceAdjustment += 2 * rho * uA * uB;
      }
    }
  }

  const totalVariance = Math.max(0, varianceSum + covarianceAdjustment);
  const uc = Number(Math.sqrt(totalVariance).toFixed(6));
  const U = Number((k * uc).toFixed(6));

  const isFullySpecified = missingComponents.length === 0;
  let coverageInterpretation: string;
  if (k === 2 && isFullySpecified) {
    coverageInterpretation =
      'Expanded uncertainty (k=2) corresponds to approximately 95% level of confidence assuming normal output distribution and independent/documented covariance inputs.';
  } else if (k === 2) {
    coverageInterpretation = `Partial budget expanded at k=2 (missing ${missingComponents.join(', ')}); treat 95% interval as conditional on omitted terms being negligible.`;
  } else {
    coverageInterpretation = `Expanded uncertainty computed with explicit coverage factor k=${k} (${isFullySpecified ? 'complete' : 'partial'} budget).`;
  }

  return {
    id: `unc-${crypto.randomUUID().slice(0, 12)}`,
    measurementId,
    instrumentUncertainty: inst,
    calibrationUncertainty: cal,
    resolutionUncertainty: res,
    repeatabilityUncertainty: rep,
    samplingUncertainty: samp,
    analyticalUncertainty: anal,
    covarianceAdjustment: Number(covarianceAdjustment.toFixed(6)),
    combinedStandardUncertainty: uc,
    expandedUncertainty: U,
    coverageFactor: k,
    coverageInterpretation,
    method: covarianceAdjustment !== 0 ? 'GUM_JCGM_100_COVARIANCE_AWARE' : input?.method || 'GUM_JCGM_100_2008',
    version: '1.0.0',
    inputProvenance: `Computed from ${Object.keys(presentValues).join(', ')}`,
    isComplete: isFullySpecified,
    missingComponents,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Computes reproducible descriptive & inferential statistics for replicate groups (same sampleId + parameter).
 * Clearly separates sample SD (n-1), population SD (n), SE, and 95% Student's t CI.
 */
export function computeReplicateGroupStatistics(
  sampleId: string,
  parameter: WaterParameterCode,
  canonicalUnit: CanonicalUnit,
  records: ScienceMeasurementRecord[],
  nowIso = new Date().toISOString(),
): ReplicateGroupStatistics {
  const totalCount = records.length;
  const validRecords = records.filter(
    (r) => r.validationStatus !== 'REJECTED' && Number.isFinite(r.canonicalValue),
  );
  const excludedCount = totalCount - validRecords.length;
  const siteId = records[0]?.siteId || '';
  const values = validRecords.map((r) => r.canonicalValue).sort((a, b) => a - b);

  if (values.length === 0) {
    return {
      id: `rep-${sampleId}-${parameter}`,
      sampleId,
      parameter,
      canonicalUnit,
      siteId,
      totalCount,
      validCount: 0,
      excludedCount,
      mean: null,
      median: null,
      min: null,
      max: null,
      range: null,
      sampleStdDev: null,
      populationStdDev: null,
      standardError: null,
      coefficientOfVariationPct: null,
      cvMeaningful: parameter !== 'PH',
      cvNote: 'No valid measurements available.',
      confidenceInterval95: null,
      insufficientDataReason: 'Zero non-rejected measurements in replicate group.',
      replicateConsistencyStatus: 'INSUFFICIENT_DATA',
      measurementIds: records.map((r) => r.id),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const n = values.length;
  const sum = values.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const median =
    n % 2 === 1 ? values[(n - 1) / 2] : (values[n / 2 - 1] + values[n / 2]) / 2;
  const min = values[0];
  const max = values[n - 1];
  const range = max - min;

  if (n < 2) {
    return {
      id: `rep-${sampleId}-${parameter}`,
      sampleId,
      parameter,
      canonicalUnit,
      siteId,
      totalCount,
      validCount: n,
      excludedCount,
      mean: Number(mean.toFixed(6)),
      median: Number(median.toFixed(6)),
      min: Number(min.toFixed(6)),
      max: Number(max.toFixed(6)),
      range: 0,
      sampleStdDev: null,
      populationStdDev: 0,
      standardError: null,
      coefficientOfVariationPct: null,
      cvMeaningful: parameter !== 'PH',
      cvNote: 'At least 2 valid replicates are required for sample dispersion and confidence intervals.',
      confidenceInterval95: null,
      insufficientDataReason: 'Insufficient valid replicates (n < 2) for sample standard deviation or 95% CI.',
      replicateConsistencyStatus: 'INSUFFICIENT_DATA',
      measurementIds: records.map((r) => r.id),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const sqDiffSum = values.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  const sampleStdDev = Math.sqrt(sqDiffSum / (n - 1));
  const populationStdDev = Math.sqrt(sqDiffSum / n);
  const standardError = sampleStdDev / Math.sqrt(n);

  let cvPct: number | null = null;
  let cvMeaningful = true;
  let cvNote = '';

  if (parameter === 'PH') {
    cvMeaningful = false;
    cvNote =
      'Coefficient of variation is scientifically omitted for pH because pH is a logarithmic (-log10[H+]) interval scale without a true zero.';
  } else if (parameter === 'WATER_TEMPERATURE') {
    cvMeaningful = false;
    cvNote =
      'Coefficient of variation in °C is omitted because Celsius has an arbitrary zero point; evaluate sample SD (°C) directly.';
  } else if (Math.abs(mean) < 1e-9) {
    cvMeaningful = false;
    cvNote = 'Coefficient of variation is undefined because the replicate mean is zero.';
  } else {
    cvPct = Number(((sampleStdDev / Math.abs(mean)) * 100).toFixed(4));
    cvNote = `Relative standard deviation (RSD / CV) = ${cvPct}% based on sample SD (n-1).`;
  }

  const tCrit = getTCritical95(n - 1);
  const halfWidth = tCrit * standardError;

  let consistency: ReplicateGroupStatistics['replicateConsistencyStatus'] = 'CONSISTENT';
  if (parameter === 'PH' && range > 0.35) {
    consistency = 'INCONSISTENT';
  } else if (parameter === 'WATER_TEMPERATURE' && range > 1.5) {
    consistency = 'INCONSISTENT';
  } else if (cvPct !== null && cvPct > 15 && range > 0.5) {
    consistency = 'INCONSISTENT';
  }

  return {
    id: `rep-${sampleId}-${parameter}`,
    sampleId,
    parameter,
    canonicalUnit,
    siteId,
    totalCount,
    validCount: n,
    excludedCount,
    mean: Number(mean.toFixed(6)),
    median: Number(median.toFixed(6)),
    min: Number(min.toFixed(6)),
    max: Number(max.toFixed(6)),
    range: Number(range.toFixed(6)),
    sampleStdDev: Number(sampleStdDev.toFixed(6)),
    populationStdDev: Number(populationStdDev.toFixed(6)),
    standardError: Number(standardError.toFixed(6)),
    coefficientOfVariationPct: cvPct,
    cvMeaningful,
    cvNote,
    confidenceInterval95: {
      lower: Number((mean - halfWidth).toFixed(6)),
      upper: Number((mean + halfWidth).toFixed(6)),
      tCritical: tCrit,
      assumptions: `Student's t-distribution (df=${n - 1}) assuming independent, approximately normal replicates.`,
    },
    insufficientDataReason: null,
    replicateConsistencyStatus: consistency,
    measurementIds: records.map((r) => r.id),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
