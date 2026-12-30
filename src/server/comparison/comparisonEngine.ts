import crypto from 'node:crypto';
import { convertToCanonicalUnit, DEFAULT_PARAMETER_DEFINITIONS } from '../science/unitEngine';
import type { WaterParameterCode } from '../science/scienceTypes';
import {
  COMPARISON_RULE_VERSION,
  DEFAULT_COMPARABILITY_THRESHOLDS,
  DEFAULT_COMPARABILITY_WEIGHTS,
  type CanonicalMeasurementView,
  type CanonicalSiteSummary,
  type ComparabilityDimensionResult,
  type ComparabilityEligibility,
  type ComparabilityThresholds,
  type ComparabilityWeights,
  type ComparisonCoverageSummary,
  type ComparisonGroupRecord,
  type DisqualifierFlag,
  type ObservationDecisionEntry,
} from './comparisonTypes';

/* ============================================================================
   Pure Helpers: Geospatial, Parameter & Unit Harmonisation, Statistics
   ============================================================================ */

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(4));
}

export function normalizeThresholds(raw?: Partial<ComparabilityThresholds> | null): ComparabilityThresholds {
  const t = raw ?? {};
  const clampNum = (v: unknown, def: number, min: number, max: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.min(max, Math.max(min, n));
  };
  return {
    minBeforeObservations: Math.round(clampNum(t.minBeforeObservations, DEFAULT_COMPARABILITY_THRESHOLDS.minBeforeObservations, 1, 500)),
    minAfterObservations: Math.round(clampNum(t.minAfterObservations, DEFAULT_COMPARABILITY_THRESHOLDS.minAfterObservations, 1, 500)),
    maxDistanceKm: clampNum(t.maxDistanceKm, DEFAULT_COMPARABILITY_THRESHOLDS.maxDistanceKm, 0.5, 5000),
    minTemporalOverlapRatio: clampNum(t.minTemporalOverlapRatio, DEFAULT_COMPARABILITY_THRESHOLDS.minTemporalOverlapRatio, 0.1, 1),
    eligibleScoreThreshold: clampNum(t.eligibleScoreThreshold, DEFAULT_COMPARABILITY_THRESHOLDS.eligibleScoreThreshold, 0.3, 0.99),
    provisionalScoreThreshold: clampNum(t.provisionalScoreThreshold, DEFAULT_COMPARABILITY_THRESHOLDS.provisionalScoreThreshold, 0.2, 0.95),
    requireValidatedQa: Boolean(t.requireValidatedQa),
    excludeExpiredCalibration: t.excludeExpiredCalibration !== false,
    minBaselineCorrelationPairs: Math.round(clampNum(t.minBaselineCorrelationPairs, DEFAULT_COMPARABILITY_THRESHOLDS.minBaselineCorrelationPairs, 3, 200)),
  };
}

export function normalizeWeights(raw?: Partial<ComparabilityWeights> | null): ComparabilityWeights {
  const w = raw ?? {};
  const pos = (v: unknown, def: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : def;
  };
  return {
    geographic: pos(w.geographic, DEFAULT_COMPARABILITY_WEIGHTS.geographic),
    hydrological: pos(w.hydrological, DEFAULT_COMPARABILITY_WEIGHTS.hydrological),
    temporal: pos(w.temporal, DEFAULT_COMPARABILITY_WEIGHTS.temporal),
    parameter: pos(w.parameter, DEFAULT_COMPARABILITY_WEIGHTS.parameter),
    dataQuality: pos(w.dataQuality, DEFAULT_COMPARABILITY_WEIGHTS.dataQuality),
    environmental: pos(w.environmental, DEFAULT_COMPARABILITY_WEIGHTS.environmental),
    interventionExposure: pos(w.interventionExposure, DEFAULT_COMPARABILITY_WEIGHTS.interventionExposure),
    baselineTrend: pos(w.baselineTrend, DEFAULT_COMPARABILITY_WEIGHTS.baselineTrend),
  };
}

const F05_PARAM_ALIASES: Record<string, WaterParameterCode> = {
  ph: 'PH',
  do: 'DO',
  dissolved_oxygen: 'DO',
  ec: 'EC',
  conductivity: 'EC',
  electrical_conductivity: 'EC',
  turbidity: 'TURBIDITY',
  water_temperature: 'WATER_TEMPERATURE',
  temperature: 'WATER_TEMPERATURE',
  temp: 'WATER_TEMPERATURE',
};

const CONCENTRATION_PARAMS = new Set([
  'bod', 'cod', 'tss', 'tds', 'nitrate', 'phosphate', 'ammonia', 'tn', 'tp', 'pm25', 'pm10', 'nitrogen', 'phosphorus', 'potassium',
]);

const MASS_CONC_FACTORS_TO_MGL: Record<string, number> = {
  'mg/l': 1,
  'mgl-1': 1,
  'ppm': 1,
  'ug/l': 0.001,
  'µg/l': 0.001,
  'ppb': 0.001,
  'g/l': 1000,
  'g/m3': 1,
};

const AIR_CONC_FACTORS_TO_UGM3: Record<string, number> = {
  'ug/m3': 1,
  'µg/m3': 1,
  'mg/m3': 1000,
};

export function normalizeParameterCode(raw: string): string {
  const k = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (k === 'dissolved_oxygen') return 'do';
  if (k === 'electrical_conductivity' || k === 'conductivity') return 'ec';
  if (k === 'temp' || k === 'water_temperature') return 'water_temperature';
  if (k === 'ph_units') return 'ph';
  return k;
}

export interface HarmonisedUnitResult {
  compatible: boolean;
  canonicalValue: number | null;
  canonicalUnit: string;
  conversionApplied: boolean;
  conversionFormula: string;
  warning?: string;
  error?: string;
}

/**
 * Explicit, non-silent parameter + unit harmonisation delegating to F05 unitEngine
 * for canonical water parameters and enforcing strict unit family checks for all others.
 */
export function harmoniseParameterUnit(
  targetParameter: string,
  targetCanonicalUnit: string,
  measuredParameter: string,
  value: number | null,
  originalUnit: string,
): HarmonisedUnitResult {
  const normTarget = normalizeParameterCode(targetParameter);
  const normMeas = normalizeParameterCode(measuredParameter);

  if (normTarget !== normMeas) {
    return {
      compatible: false,
      canonicalValue: null,
      canonicalUnit: targetCanonicalUnit,
      conversionApplied: false,
      conversionFormula: 'rejected (incompatible parameter)',
      error: `Parameter mismatch: expected '${normTarget}' but observation recorded '${normMeas}'.`,
    };
  }

  const trimmedUnit = (originalUnit || '').trim();
  const unitKey = trimmedUnit.toLowerCase().replace(/\s+/g, '');
  if (!trimmedUnit) {
    return {
      compatible: false,
      canonicalValue: null,
      canonicalUnit: targetCanonicalUnit,
      conversionApplied: false,
      conversionFormula: 'rejected (missing unit)',
      error: `Missing measurement unit for parameter '${normMeas}'.`,
    };
  }

  if (value === null) {
    return {
      compatible: true,
      canonicalValue: null,
      canonicalUnit: targetCanonicalUnit || trimmedUnit,
      conversionApplied: false,
      conversionFormula: 'null preserved as UNAVAILABLE',
    };
  }

  const f05Code = F05_PARAM_ALIASES[normTarget];
  if (f05Code) {
    try {
      const conv = convertToCanonicalUnit(f05Code, value, trimmedUnit);
      return {
        compatible: true,
        canonicalValue: conv.canonicalValue,
        canonicalUnit: conv.canonicalUnit,
        conversionApplied: conv.conversionApplied,
        conversionFormula: conv.conversionFormula,
        warning: conv.turbidityConventionWarning,
      };
    } catch (err) {
      return {
        compatible: false,
        canonicalValue: null,
        canonicalUnit: DEFAULT_PARAMETER_DEFINITIONS[f05Code].canonicalUnit,
        conversionApplied: false,
        conversionFormula: 'rejected (unsupported F05 unit conversion)',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const targetUnitKey = (targetCanonicalUnit || '').trim().toLowerCase().replace(/\s+/g, '');

  // Exact match
  if (targetUnitKey && unitKey === targetUnitKey) {
    return {
      compatible: true,
      canonicalValue: value,
      canonicalUnit: targetCanonicalUnit,
      conversionApplied: false,
      conversionFormula: `identity (${targetCanonicalUnit})`,
    };
  }

  // Supported concentration families (strictly bounded to known parameters)
  if (CONCENTRATION_PARAMS.has(normTarget)) {
    if (normTarget === 'pm25' || normTarget === 'pm10') {
      const fromF = AIR_CONC_FACTORS_TO_UGM3[unitKey];
      const toF = AIR_CONC_FACTORS_TO_UGM3[targetUnitKey || 'µg/m3'];
      if (fromF && toF) {
        return {
          compatible: true,
          canonicalValue: Number(((value * fromF) / toF).toPrecision(12)),
          canonicalUnit: targetCanonicalUnit || 'µg/m3',
          conversionApplied: fromF !== toF || trimmedUnit !== (targetCanonicalUnit || 'µg/m3'),
          conversionFormula: `value * (${fromF} / ${toF}) (${trimmedUnit} -> ${targetCanonicalUnit || 'µg/m3'})`,
        };
      }
    } else if (MASS_CONC_FACTORS_TO_MGL[unitKey] && (!targetUnitKey || MASS_CONC_FACTORS_TO_MGL[targetUnitKey])) {
      const toUnit = targetCanonicalUnit || 'mg/L';
      const fromF = MASS_CONC_FACTORS_TO_MGL[unitKey];
      const toF = MASS_CONC_FACTORS_TO_MGL[targetUnitKey || 'mg/l'];
      return {
        compatible: true,
        canonicalValue: Number(((value * fromF) / toF).toPrecision(12)),
        canonicalUnit: toUnit,
        conversionApplied: fromF !== toF || trimmedUnit !== toUnit,
        conversionFormula: `value * (${fromF} / ${toF}) (${trimmedUnit} -> ${toUnit})`,
      };
    }
  }

  if (!targetUnitKey) {
    return {
      compatible: true,
      canonicalValue: value,
      canonicalUnit: trimmedUnit,
      conversionApplied: false,
      conversionFormula: `identity (${trimmedUnit})`,
    };
  }

  return {
    compatible: false,
    canonicalValue: null,
    canonicalUnit: targetCanonicalUnit,
    conversionApplied: false,
    conversionFormula: 'rejected (unsupported unit conversion)',
    error: `Unsupported or incompatible unit conversion from '${trimmedUnit}' to '${targetCanonicalUnit}' for parameter '${normTarget}'.`,
  };
}

export function getCanonicalUnitHint(parameterCode: string, fallback = ''): string {
  const norm = normalizeParameterCode(parameterCode);
  const f05Code = F05_PARAM_ALIASES[norm];
  if (f05Code) return DEFAULT_PARAMETER_DEFINITIONS[f05Code].canonicalUnit;
  if (['bod', 'cod', 'tss', 'tds', 'nitrate', 'phosphate', 'ammonia', 'tn', 'tp'].includes(norm)) return 'mg/L';
  if (['pm25', 'pm10'].includes(norm)) return 'µg/m3';
  if (norm === 'ecoli') return 'CFU/100mL';
  return fallback;
}

export function classifyPeriod(
  measuredAtIso: string,
  beforeStartIso: string,
  beforeEndIso: string,
  afterStartIso: string,
  afterEndIso: string,
): 'BEFORE' | 'AFTER' | 'OUTSIDE_WINDOW' {
  const t = Date.parse(measuredAtIso);
  if (Number.isNaN(t)) return 'OUTSIDE_WINDOW';
  const bs = Date.parse(beforeStartIso);
  const be = Date.parse(beforeEndIso);
  const as = Date.parse(afterStartIso);
  const ae = Date.parse(afterEndIso);
  if (!Number.isNaN(bs) && !Number.isNaN(be) && t >= bs && t <= be) return 'BEFORE';
  if (!Number.isNaN(as) && !Number.isNaN(ae) && t >= as && t <= ae) return 'AFTER';
  return 'OUTSIDE_WINDOW';
}

function mean(vals: number[]): number | null {
  if (vals.length === 0) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function variance(vals: number[]): number | null {
  if (vals.length < 2) return null;
  const m = mean(vals)!;
  return vals.reduce((acc, v) => acc + (v - m) * (v - m), 0) / (vals.length - 1);
}

function linearSlopePerDay(points: Array<{ tMs: number; y: number }>): number | null {
  if (points.length < 3) return null;
  const xs = points.map((p) => (p.tMs - points[0].tMs) / 86_400_000);
  const ys = points.map((p) => p.y);
  const mx = mean(xs)!;
  const my = mean(ys)!;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i += 1) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) * (xs[i] - mx);
  }
  if (den <= 1e-12) return null;
  return num / den;
}

function pearsonCorrelation(xs: number[], ys: number[]): number | null {
  if (xs.length !== ys.length || xs.length < 3) return null;
  const mx = mean(xs)!;
  const my = mean(ys)!;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i += 1) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const den = Math.sqrt(dx * dy);
  if (den <= 1e-12) return null;
  return Math.max(-1, Math.min(1, num / den));
}

function round4(n: number): number {
  return Number(n.toFixed(4));
}

/* ============================================================================
   8-Dimension Explainable Comparability Engine
   ============================================================================ */

export interface HydrologyCheckInput {
  connectivityId: string | null;
  hasF04ConnectivityRecord: boolean;
  isCandidateDownstreamOfTreatment: boolean;
  sharesWatershed: boolean;
  candidateHydrologicalPosition: string;
  relationshipDetail: string;
}

export interface InterventionExposureInput {
  candidateInInterventionZone: boolean;
  linkedInterventionTitles: string[];
  potentialSpillover: boolean;
  exposureDetail: string;
}

export interface ComparabilityEvaluationInput {
  group: ComparisonGroupRecord;
  treatmentSite: CanonicalSiteSummary | null;
  candidateSite: CanonicalSiteSummary;
  candidateMeasurements: CanonicalMeasurementView[];
  treatmentMeasurements: CanonicalMeasurementView[];
  hydrology: HydrologyCheckInput;
  exposure: InterventionExposureInput;
}

export interface ComparabilityEvaluationOutput {
  aggregateScore: number | null;
  effectiveWeightSum: number;
  eligibilityStatus: ComparabilityEligibility;
  baselineEvidenceStatus: 'EVALUATED' | 'INSUFFICIENT_BASELINE_EVIDENCE';
  disqualifiers: DisqualifierFlag[];
  dimensions: ComparabilityDimensionResult[];
  warnings: string[];
  missingInformation: string[];
}

export function evaluateSiteComparability(input: ComparabilityEvaluationInput): ComparabilityEvaluationOutput {
  const { group, treatmentSite, candidateSite, candidateMeasurements, treatmentMeasurements, hydrology, exposure } = input;
  const thresholds = normalizeThresholds(group.thresholds);
  const weights = normalizeWeights(group.weights);
  const disqualifiers: DisqualifierFlag[] = [];
  const warnings: string[] = [];
  const missingInformation: string[] = [];
  const dimensions: ComparabilityDimensionResult[] = [];

  const targetParam = normalizeParameterCode(group.parameterCode);
  const targetUnit = group.canonicalUnit || getCanonicalUnitHint(targetParam);

  // --------------------------------------------------------------------------
  // 1. Geographic Comparability (Haversine distance; proximity alone never suffices)
  // --------------------------------------------------------------------------
  if (!treatmentSite) {
    disqualifiers.push({
      code: 'MISSING_TREATMENT_REFERENCE',
      dimension: 'geographic',
      severity: 'HARD_DISQUALIFIER',
      message: 'No treatment site is assigned to this comparison group.',
    });
    dimensions.push({
      key: 'geographic',
      label: 'Geographic comparability',
      score: null,
      weight: weights.geographic,
      status: 'UNAVAILABLE',
      method: 'Haversine great-circle distance (EPSG:4326)',
      sourceData: 'Canonical site registry',
      completeness: 0,
      reasoning: 'Cannot assess geographic comparability without an assigned treatment reference site.',
      missingInformation: ['Treatment site reference'],
      disqualifyingCondition: 'MISSING_TREATMENT_REFERENCE',
      metrics: {},
    });
    missingInformation.push('Treatment site reference missing');
  } else if (
    treatmentSite.lat === null ||
    treatmentSite.lng === null ||
    candidateSite.lat === null ||
    candidateSite.lng === null
  ) {
    missingInformation.push('Geographic coordinates missing on treatment or candidate site');
    dimensions.push({
      key: 'geographic',
      label: 'Geographic comparability',
      score: null,
      weight: weights.geographic,
      status: 'INSUFFICIENT_DATA',
      method: 'Haversine great-circle distance (EPSG:4326)',
      sourceData: `${treatmentSite.sourceEntity} & ${candidateSite.sourceEntity}`,
      completeness: 0.25,
      reasoning: 'One or both sites lack valid latitude/longitude coordinates. Coordinates are never fabricated.',
      missingInformation: ['Site coordinates (lat/lng)'],
      disqualifyingCondition: null,
      metrics: {
        regionMatch: Boolean(
          treatmentSite.region &&
            candidateSite.region &&
            treatmentSite.region.toLowerCase() === candidateSite.region.toLowerCase(),
        ),
      },
    });
  } else {
    const distanceKm = haversineDistanceKm(treatmentSite.lat, treatmentSite.lng, candidateSite.lat, candidateSite.lng);
    const sameRegion = Boolean(
      treatmentSite.region &&
        candidateSite.region &&
        treatmentSite.region.toLowerCase() === candidateSite.region.toLowerCase(),
    );
    const distRatio = Math.max(0, 1 - distanceKm / Math.max(1, thresholds.maxDistanceKm));
    const score = round4(Math.min(1, Math.max(0, distRatio * 0.8 + (sameRegion ? 0.2 : 0))));
    const status = distanceKm <= thresholds.maxDistanceKm ? (sameRegion ? 'PASS' : 'WARN') : 'FAIL';
    dimensions.push({
      key: 'geographic',
      label: 'Geographic comparability',
      score,
      weight: weights.geographic,
      status,
      method: 'Haversine great-circle distance + regional context (proximity alone does not prove comparability)',
      sourceData: `${treatmentSite.sourceEntity}:${treatmentSite.siteId} & ${candidateSite.sourceEntity}:${candidateSite.siteId}`,
      completeness: sameRegion || (treatmentSite.region && candidateSite.region) ? 1 : 0.8,
      reasoning: `Distance is ${distanceKm.toFixed(2)} km (threshold ${thresholds.maxDistanceKm} km). Region match: ${sameRegion ? 'yes' : 'no/unspecified'}.`,
      missingInformation: sameRegion || (treatmentSite.region && candidateSite.region) ? [] : ['Administrative region label'],
      disqualifyingCondition: null,
      metrics: { distanceKm, maxDistanceKm: thresholds.maxDistanceKm, sameRegion },
    });
    if (distanceKm > thresholds.maxDistanceKm) {
      warnings.push(`Candidate site is ${distanceKm.toFixed(1)} km from treatment site (exceeds ${thresholds.maxDistanceKm} km threshold).`);
    }
  }

  // --------------------------------------------------------------------------
  // 2. Hydrological Comparability (Consumes real F04 connectivity outputs)
  // --------------------------------------------------------------------------
  if (hydrology.isCandidateDownstreamOfTreatment) {
    disqualifiers.push({
      code: 'HYDROLOGICAL_SPILLOVER',
      dimension: 'hydrological',
      severity: 'HARD_DISQUALIFIER',
      message: 'Candidate comparison site is downstream of the treatment site and subject to potential spillover contamination.',
    });
    dimensions.push({
      key: 'hydrological',
      label: 'Hydrological independence',
      score: 0,
      weight: weights.hydrological,
      status: 'FAIL',
      method: hydrology.hasF04ConnectivityRecord ? 'F04 hydrology_connectivity_results check' : 'Canonical site hydrologicalPosition metadata',
      sourceData: hydrology.connectivityId ? `hydrology_connectivity_results:${hydrology.connectivityId}` : `${candidateSite.sourceEntity}:${candidateSite.siteId}`,
      completeness: 1,
      reasoning: hydrology.relationshipDetail || 'Downstream linkage from treatment site creates SUTVA spillover risk.',
      missingInformation: [],
      disqualifyingCondition: 'HYDROLOGICAL_SPILLOVER',
      metrics: {
        hasF04ConnectivityRecord: hydrology.hasF04ConnectivityRecord,
        isDownstreamOfTreatment: true,
        sharesWatershed: hydrology.sharesWatershed,
        hydrologicalPosition: hydrology.candidateHydrologicalPosition,
      },
    });
  } else if (hydrology.hasF04ConnectivityRecord) {
    const pos = (hydrology.candidateHydrologicalPosition || '').toUpperCase();
    const score = pos === 'INDEPENDENT_WATERSHED' ? 1 : pos === 'UPSTREAM' || pos === 'PAIRED_TRIBUTARY' ? 0.9 : hydrology.sharesWatershed ? 0.65 : 0.78;
    const status = hydrology.sharesWatershed && pos !== 'UPSTREAM' ? 'WARN' : 'PASS';
    dimensions.push({
      key: 'hydrological',
      label: 'Hydrological independence',
      score: round4(score),
      weight: weights.hydrological,
      status,
      method: 'F04 hydrology_connectivity_results screening',
      sourceData: `hydrology_connectivity_results:${hydrology.connectivityId}`,
      completeness: 1,
      reasoning: hydrology.relationshipDetail || 'Verified F04 connectivity output shows no downstream spillover path to this candidate.',
      missingInformation: [],
      disqualifyingCondition: null,
      metrics: {
        hasF04ConnectivityRecord: true,
        isDownstreamOfTreatment: false,
        sharesWatershed: hydrology.sharesWatershed,
        hydrologicalPosition: pos || 'UNKNOWN',
      },
    });
  } else if (candidateSite.hydrologicalPosition && candidateSite.hydrologicalPosition !== 'UNKNOWN') {
    const pos = candidateSite.hydrologicalPosition.toUpperCase();
    const score = pos === 'INDEPENDENT_WATERSHED' ? 0.9 : pos === 'UPSTREAM' || pos === 'PAIRED_TRIBUTARY' ? 0.85 : 0.4;
    dimensions.push({
      key: 'hydrological',
      label: 'Hydrological independence',
      score: round4(score),
      weight: weights.hydrological,
      status: pos === 'WITHIN_INTERVENTION_ZONE' ? 'FAIL' : 'WARN',
      method: 'Site-declared hydrological position (F04 DEM connectivity run not linked)',
      sourceData: `${candidateSite.sourceEntity}:${candidateSite.siteId}`,
      completeness: 0.6,
      reasoning: `No verified F04 connectivity run is linked; declared position is '${pos}'. Link an F04 watershed connectivity run for stronger verification.`,
      missingInformation: ['Verified F04 hydrology_connectivity_results linkage'],
      disqualifyingCondition: null,
      metrics: {
        hasF04ConnectivityRecord: false,
        sharesWatershed: hydrology.sharesWatershed,
        hydrologicalPosition: pos,
      },
    });
    missingInformation.push('F04 hydrological connectivity run not linked');
  } else {
    missingInformation.push('Hydrological connectivity assessment unavailable');
    dimensions.push({
      key: 'hydrological',
      label: 'Hydrological independence',
      score: null,
      weight: weights.hydrological,
      status: 'UNAVAILABLE',
      method: 'F04 hydrology_connectivity_results screening',
      sourceData: 'No F04 run or hydrological position metadata found',
      completeness: 0,
      reasoning: 'Hydrological relationship is unavailable because neither an F04 connectivity run nor site hydrological position metadata is present. Results are never fabricated.',
      missingInformation: ['F04 connectivity run or site hydrological position'],
      disqualifyingCondition: null,
      metrics: { hasF04ConnectivityRecord: false },
    });
  }

  // --------------------------------------------------------------------------
  // 3. Parameter & Unit Compatibility (delegates to F05 unitEngine)
  // --------------------------------------------------------------------------
  let compatibleObs = 0;
  let incompatibleParamCount = 0;
  let unsupportedUnitCount = 0;
  let convertedCount = 0;
  const turbidityWarnings: string[] = [];

  for (const m of candidateMeasurements) {
    const h = harmoniseParameterUnit(targetParam, targetUnit, m.parameter, m.originalValue, m.originalUnit);
    if (h.compatible) {
      compatibleObs += 1;
      if (h.conversionApplied) convertedCount += 1;
      if (h.warning) turbidityWarnings.push(h.warning);
    } else if (normalizeParameterCode(m.parameter) !== targetParam) {
      incompatibleParamCount += 1;
    } else {
      unsupportedUnitCount += 1;
    }
  }

  if (candidateMeasurements.length === 0) {
    dimensions.push({
      key: 'parameter',
      label: 'Parameter & unit compatibility',
      score: null,
      weight: weights.parameter,
      status: 'INSUFFICIENT_DATA',
      method: 'F05 canonical parameter identity + explicit unit conversion rules',
      sourceData: 'environmental_measurements',
      completeness: 0,
      reasoning: `No measurements found at site '${candidateSite.siteId}' for parameter '${targetParam}'.`,
      missingInformation: [`Measurements for parameter '${targetParam}'`],
      disqualifyingCondition: null,
      metrics: { totalCandidateRows: 0, compatibleObs: 0, incompatibleParamCount: 0, unsupportedUnitCount: 0 },
    });
    missingInformation.push(`No canonical measurements for '${targetParam}' at candidate site`);
  } else if (compatibleObs === 0 && (incompatibleParamCount > 0 || unsupportedUnitCount > 0)) {
    const code = unsupportedUnitCount > 0 ? 'UNSUPPORTED_UNIT_CONVERSION' : 'INCOMPATIBLE_PARAMETER';
    disqualifiers.push({
      code,
      dimension: 'parameter',
      severity: 'HARD_DISQUALIFIER',
      message:
        code === 'UNSUPPORTED_UNIT_CONVERSION'
          ? `All ${unsupportedUnitCount} measurement(s) use unsupported/incompatible units for '${targetParam}' (${targetUnit}).`
          : `All ${incompatibleParamCount} measurement(s) record parameters incompatible with '${targetParam}'.`,
    });
    dimensions.push({
      key: 'parameter',
      label: 'Parameter & unit compatibility',
      score: 0,
      weight: weights.parameter,
      status: 'FAIL',
      method: 'F05 canonical parameter identity + explicit unit conversion rules',
      sourceData: 'environmental_measurements + src/server/science/unitEngine.ts',
      completeness: 1,
      reasoning: `0 of ${candidateMeasurements.length} records are compatible with '${targetParam}' (${targetUnit}).`,
      missingInformation: [],
      disqualifyingCondition: code,
      metrics: { totalCandidateRows: candidateMeasurements.length, compatibleObs, incompatibleParamCount, unsupportedUnitCount, convertedCount },
    });
  } else {
    const compatRatio = compatibleObs / candidateMeasurements.length;
    if (unsupportedUnitCount > 0) {
      warnings.push(`${unsupportedUnitCount} observation(s) rejected due to unsupported unit conversion to '${targetUnit}'.`);
    }
    if (turbidityWarnings.length > 0) {
      warnings.push('Optical turbidity convention difference detected (FNU/FTU vs NTU).');
    }
    dimensions.push({
      key: 'parameter',
      label: 'Parameter & unit compatibility',
      score: round4(compatRatio),
      weight: weights.parameter,
      status: incompatibleParamCount === 0 && unsupportedUnitCount === 0 ? 'PASS' : 'WARN',
      method: 'F05 canonical parameter identity + explicit unit conversion rules',
      sourceData: 'environmental_measurements + src/server/science/unitEngine.ts',
      completeness: 1,
      reasoning: `${compatibleObs}/${candidateMeasurements.length} measurements match '${targetParam}' (${convertedCount} unit-converted to '${targetUnit}').`,
      missingInformation: [],
      disqualifyingCondition: null,
      metrics: { totalCandidateRows: candidateMeasurements.length, compatibleObs, incompatibleParamCount, unsupportedUnitCount, convertedCount },
    });
  }

  // --------------------------------------------------------------------------
  // 4. Temporal Coverage Comparability
  // --------------------------------------------------------------------------
  const candBefore = candidateMeasurements.filter(
    (m) => m.originalValue !== null && classifyPeriod(m.measuredAtUtc, group.beforeStart, group.beforeEnd, group.afterStart, group.afterEnd) === 'BEFORE',
  );
  const candAfter = candidateMeasurements.filter(
    (m) => m.originalValue !== null && classifyPeriod(m.measuredAtUtc, group.beforeStart, group.beforeEnd, group.afterStart, group.afterEnd) === 'AFTER',
  );

  const beforeRatio = Math.min(1, candBefore.length / Math.max(1, thresholds.minBeforeObservations));
  const afterRatio = Math.min(1, candAfter.length / Math.max(1, thresholds.minAfterObservations));
  const temporalScore = round4((beforeRatio + afterRatio) / 2);

  if (candBefore.length === 0 && candAfter.length === 0) {
    dimensions.push({
      key: 'temporal',
      label: 'Temporal coverage',
      score: 0,
      weight: weights.temporal,
      status: 'INSUFFICIENT_DATA',
      method: 'Before/after observation counts vs configurable minimum coverage thresholds',
      sourceData: 'environmental_measurements timestamps (UTC)',
      completeness: 0,
      reasoning: `0 before-period and 0 after-period observations fall inside the configured study windows (min ${thresholds.minBeforeObservations} before, ${thresholds.minAfterObservations} after).`,
      missingInformation: ['Before-period observations', 'After-period observations'],
      disqualifyingCondition: null,
      metrics: {
        beforeCount: 0,
        afterCount: 0,
        minBeforeRequired: thresholds.minBeforeObservations,
        minAfterRequired: thresholds.minAfterObservations,
      },
    });
    missingInformation.push('No measurements inside before/after study windows');
  } else {
    const meetsBoth = candBefore.length >= thresholds.minBeforeObservations && candAfter.length >= thresholds.minAfterObservations;
    dimensions.push({
      key: 'temporal',
      label: 'Temporal coverage',
      score: temporalScore,
      weight: weights.temporal,
      status: meetsBoth ? 'PASS' : 'INSUFFICIENT_DATA',
      method: 'Before/after observation counts vs configurable minimum coverage thresholds',
      sourceData: 'environmental_measurements timestamps (UTC)',
      completeness: temporalScore,
      reasoning: `Candidate has ${candBefore.length} BEFORE (min ${thresholds.minBeforeObservations}) and ${candAfter.length} AFTER (min ${thresholds.minAfterObservations}) non-null observations.`,
      missingInformation: meetsBoth
        ? []
        : [
            ...(candBefore.length < thresholds.minBeforeObservations ? [`Need ${thresholds.minBeforeObservations - candBefore.length} more BEFORE observation(s)`] : []),
            ...(candAfter.length < thresholds.minAfterObservations ? [`Need ${thresholds.minAfterObservations - candAfter.length} more AFTER observation(s)`] : []),
          ],
      disqualifyingCondition: null,
      metrics: {
        beforeCount: candBefore.length,
        afterCount: candAfter.length,
        minBeforeRequired: thresholds.minBeforeObservations,
        minAfterRequired: thresholds.minAfterObservations,
      },
    });
    if (!meetsBoth) {
      warnings.push(`Insufficient temporal coverage (${candBefore.length} before, ${candAfter.length} after).`);
    }
  }

  // --------------------------------------------------------------------------
  // 5. Data Quality & Provenance (F05 QA/QC registry)
  // --------------------------------------------------------------------------
  if (candidateMeasurements.length === 0) {
    dimensions.push({
      key: 'dataQuality',
      label: 'Data quality & provenance',
      score: null,
      weight: weights.dataQuality,
      status: 'INSUFFICIENT_DATA',
      method: 'F05 QA/QC validation status, calibration validity, uncertainty, and provenance completeness',
      sourceData: 'measurement_qa_results & measurement_uncertainty',
      completeness: 0,
      reasoning: 'No candidate measurements exist to evaluate QA/QC quality.',
      missingInformation: ['Candidate measurements for QA/QC assessment'],
      disqualifyingCondition: null,
      metrics: {},
    });
  } else {
    let validated = 0;
    let rejected = 0;
    let expiredCal = 0;
    let withUncertainty = 0;
    let missingProvenance = 0;
    for (const m of candidateMeasurements) {
      const qa = (m.qaStatus || '').toUpperCase();
      if (qa === 'VALIDATED' || qa === 'ACCEPTED' || qa === 'APPROVED') validated += 1;
      if (['REJECTED', 'INVALID', 'FAILED', 'QUARANTINED'].includes(qa)) rejected += 1;
      if (m.calibrationStatus === 'EXPIRED' || m.calibrationStatus === 'FAILED') expiredCal += 1;
      if (m.uncertaintySd !== null && Number.isFinite(m.uncertaintySd)) withUncertainty += 1;
      if (!m.sourceSystem || !m.dataOrigin) missingProvenance += 1;
    }
    const validRate = (candidateMeasurements.length - rejected) / candidateMeasurements.length;
    const calPenalty = thresholds.excludeExpiredCalibration ? expiredCal / candidateMeasurements.length : 0;
    const uncBonus = (withUncertainty / candidateMeasurements.length) * 0.15;
    const provRate = (candidateMeasurements.length - missingProvenance) / candidateMeasurements.length;
    const qScore = round4(Math.min(1, Math.max(0, validRate * 0.65 + provRate * 0.2 + uncBonus - calPenalty * 0.3)));

    if (provRate === 0) {
      disqualifiers.push({
        code: 'MISSING_PROVENANCE',
        dimension: 'dataQuality',
        severity: 'HARD_DISQUALIFIER',
        message: 'All candidate observations lack source provenance metadata (sourceSystem/dataOrigin).',
      });
    } else if (missingProvenance > 0) {
      warnings.push(`${missingProvenance} observation(s) have incomplete source provenance metadata.`);
    }

    dimensions.push({
      key: 'dataQuality',
      label: 'Data quality & provenance',
      score: qScore,
      weight: weights.dataQuality,
      status: rejected > 0 || missingProvenance > 0 || expiredCal > 0 ? (validRate < 0.5 ? 'FAIL' : 'WARN') : 'PASS',
      method: 'F05 QA/QC validation status, calibration validity, uncertainty, and provenance completeness',
      sourceData: 'measurement_qa_results, measurement_uncertainty, environmental_measurements',
      completeness: round4(provRate),
      reasoning: `${validated} validated, ${rejected} rejected/invalid, ${expiredCal} expired calibration, ${withUncertainty} with uncertainty SD, ${missingProvenance} missing provenance.`,
      missingInformation: [
        ...(withUncertainty === 0 ? ['Measurement uncertainty estimates'] : []),
        ...(missingProvenance > 0 ? ['Source provenance on some records'] : []),
      ],
      disqualifyingCondition: provRate === 0 ? 'MISSING_PROVENANCE' : null,
      metrics: { total: candidateMeasurements.length, validated, rejected, expiredCal, withUncertainty, missingProvenance },
    });
  }

  // --------------------------------------------------------------------------
  // 6. Environmental Metadata Comparability
  // --------------------------------------------------------------------------
  const tLand = (treatmentSite?.landCoverSummary || '').trim().toLowerCase();
  const cLand = (candidateSite.landCoverSummary || '').trim().toLowerCase();
  const sameCategory = treatmentSite ? treatmentSite.category === candidateSite.category : false;
  const hasBothLand = Boolean(tLand && cLand);
  if (!hasBothLand && !treatmentSite) {
    dimensions.push({
      key: 'environmental',
      label: 'Environmental similarity',
      score: null,
      weight: weights.environmental,
      status: 'INSUFFICIENT_DATA',
      method: 'Site category & land-cover metadata comparison',
      sourceData: 'Canonical site metadata',
      completeness: 0,
      reasoning: 'Missing environmental metadata and treatment reference site.',
      missingInformation: ['Land-cover / habitat metadata'],
      disqualifyingCondition: null,
      metrics: {},
    });
  } else if (!hasBothLand) {
    missingInformation.push('Land-cover summary missing on treatment or candidate site');
    dimensions.push({
      key: 'environmental',
      label: 'Environmental similarity',
      score: round4(sameCategory ? 0.55 : 0.35),
      weight: weights.environmental,
      status: 'WARN',
      method: 'Site category & land-cover metadata comparison (missing metadata lowers completeness)',
      sourceData: `${candidateSite.sourceEntity}:${candidateSite.siteId}`,
      completeness: 0.4,
      reasoning: `Land-cover description is incomplete; category match is ${sameCategory ? 'yes' : 'no'}.`,
      missingInformation: ['Complete land-cover summary on both sites'],
      disqualifyingCondition: null,
      metrics: { sameCategory, treatmentLandCover: tLand || null, candidateLandCover: cLand || null },
    });
  } else {
    const tTokens = new Set(tLand.split(/[^a-z0-9]+/).filter((x) => x.length > 2));
    const cTokens = new Set(cLand.split(/[^a-z0-9]+/).filter((x) => x.length > 2));
    const inter = Array.from(tTokens).filter((x) => cTokens.has(x)).length;
    const union = new Set([...tTokens, ...cTokens]).size;
    const jaccard = union > 0 ? inter / union : 0;
    const eScore = round4(Math.min(1, jaccard * 0.7 + (sameCategory ? 0.3 : 0)));
    dimensions.push({
      key: 'environmental',
      label: 'Environmental similarity',
      score: eScore,
      weight: weights.environmental,
      status: eScore >= 0.6 ? 'PASS' : 'WARN',
      method: 'Jaccard token overlap on documented land-cover metadata + site category match',
      sourceData: 'Canonical site land_cover_summary & category metadata',
      completeness: 1,
      reasoning: `Land-cover token overlap ${(jaccard * 100).toFixed(0)}%, category match: ${sameCategory ? 'yes' : 'no'}.`,
      missingInformation: [],
      disqualifyingCondition: null,
      metrics: { jaccard: round4(jaccard), sameCategory, treatmentLandCover: tLand, candidateLandCover: cLand },
    });
  }

  // --------------------------------------------------------------------------
  // 7. Intervention Exposure Independence
  // --------------------------------------------------------------------------
  if (exposure.candidateInInterventionZone) {
    disqualifiers.push({
      code: 'INTERVENTION_EXPOSURE_CONFLICT',
      dimension: 'interventionExposure',
      severity: 'HARD_DISQUALIFIER',
      message: `Candidate site is located within an intervention zone (${exposure.linkedInterventionTitles.join(', ') || 'active intervention'}).`,
    });
    dimensions.push({
      key: 'interventionExposure',
      label: 'Intervention exposure independence',
      score: 0,
      weight: weights.interventionExposure,
      status: 'FAIL',
      method: 'Canonical intervention record & hydrological position screening',
      sourceData: 'interventions table',
      completeness: 1,
      reasoning: exposure.exposureDetail || 'Candidate site is directly exposed to the intervention and cannot serve as an independent control.',
      missingInformation: [],
      disqualifyingCondition: 'INTERVENTION_EXPOSURE_CONFLICT',
      metrics: {
        candidateInInterventionZone: true,
        potentialSpillover: exposure.potentialSpillover,
        linkedInterventionTitles: exposure.linkedInterventionTitles,
      },
    });
  } else if (exposure.potentialSpillover) {
    warnings.push('Potential indirect intervention exposure flagged for human review.');
    dimensions.push({
      key: 'interventionExposure',
      label: 'Intervention exposure independence',
      score: 0.4,
      weight: weights.interventionExposure,
      status: 'WARN',
      method: 'Canonical intervention record & spatial proximity screening',
      sourceData: 'interventions table',
      completeness: 0.85,
      reasoning: exposure.exposureDetail || 'Potential indirect exposure requires human reviewer verification.',
      missingInformation: [],
      disqualifyingCondition: null,
      metrics: { candidateInInterventionZone: false, potentialSpillover: true },
    });
  } else {
    dimensions.push({
      key: 'interventionExposure',
      label: 'Intervention exposure independence',
      score: 1,
      weight: weights.interventionExposure,
      status: 'PASS',
      method: 'Canonical intervention record & hydrological position screening',
      sourceData: 'interventions table',
      completeness: 1,
      reasoning: exposure.exposureDetail || 'No direct intervention exposure detected in linked intervention records.',
      missingInformation: [],
      disqualifyingCondition: null,
      metrics: { candidateInInterventionZone: false, potentialSpillover: false },
    });
  }

  // --------------------------------------------------------------------------
  // 8. Baseline Trend Comparability (Descriptive + SMD + Slope + Correlation)
  // --------------------------------------------------------------------------
  const treatBefore = treatmentMeasurements
    .filter((m) => m.canonicalValue !== null && classifyPeriod(m.measuredAtUtc, group.beforeStart, group.beforeEnd, group.afterStart, group.afterEnd) === 'BEFORE')
    .sort((a, b) => Date.parse(a.measuredAtUtc) - Date.parse(b.measuredAtUtc));
  const candBeforeSorted = candBefore
    .map((m) => {
      const h = harmoniseParameterUnit(targetParam, targetUnit, m.parameter, m.originalValue, m.originalUnit);
      return { ...m, hVal: h.compatible ? h.canonicalValue : null };
    })
    .filter((m) => m.hVal !== null)
    .sort((a, b) => Date.parse(a.measuredAtUtc) - Date.parse(b.measuredAtUtc));

  const minPairs = thresholds.minBaselineCorrelationPairs;
  let baselineEvidenceStatus: 'EVALUATED' | 'INSUFFICIENT_BASELINE_EVIDENCE' = 'INSUFFICIENT_BASELINE_EVIDENCE';

  if (treatBefore.length < minPairs || candBeforeSorted.length < minPairs) {
    dimensions.push({
      key: 'baselineTrend',
      label: 'Baseline trend comparability',
      score: null,
      weight: weights.baselineTrend,
      status: 'INSUFFICIENT_DATA',
      method: 'Descriptive stats, standardized mean difference (SMD), pre-period OLS slope & Pearson correlation',
      sourceData: 'BEFORE-window canonical measurements',
      completeness: 0.25,
      reasoning: `INSUFFICIENT_BASELINE_EVIDENCE: requires at least ${minPairs} valid BEFORE observations on both sites (found ${treatBefore.length} treatment, ${candBeforeSorted.length} candidate). Non-significant tests never prove parallel trends.`,
      missingInformation: [`At least ${minPairs} paired BEFORE observations`],
      disqualifyingCondition: null,
      metrics: { treatmentBeforeCount: treatBefore.length, candidateBeforeCount: candBeforeSorted.length, minRequired: minPairs },
    });
    missingInformation.push('INSUFFICIENT_BASELINE_EVIDENCE');
  } else {
    baselineEvidenceStatus = 'EVALUATED';
    const tVals = treatBefore.map((m) => m.canonicalValue as number);
    const cVals = candBeforeSorted.map((m) => m.hVal as number);
    const tMean = mean(tVals)!;
    const cMean = mean(cVals)!;
    const tVar = variance(tVals) ?? 0;
    const cVar = variance(cVals) ?? 0;
    const pooledSd = Math.sqrt((tVar + cVar) / 2);
    const smd = pooledSd > 1e-12 ? Math.abs(tMean - cMean) / pooledSd : 0;

    const tSlope = linearSlopePerDay(treatBefore.map((m) => ({ tMs: Date.parse(m.measuredAtUtc), y: m.canonicalValue as number })));
    const cSlope = linearSlopePerDay(candBeforeSorted.map((m) => ({ tMs: Date.parse(m.measuredAtUtc), y: m.hVal as number })));

    // Bucket by UTC ISO date prefix (YYYY-MM-DD) for correlation pairing
    const tByDay = new Map<string, number>();
    for (const m of treatBefore) tByDay.set(m.measuredAtUtc.slice(0, 10), m.canonicalValue as number);
    const pairedT: number[] = [];
    const pairedC: number[] = [];
    for (const m of candBeforeSorted) {
      const key = m.measuredAtUtc.slice(0, 10);
      if (tByDay.has(key)) {
        pairedT.push(tByDay.get(key)!);
        pairedC.push(m.hVal as number);
      }
    }
    const corr = pairedT.length >= 3 ? pearsonCorrelation(pairedT, pairedC) : null;
    const corrScore = corr !== null ? (corr + 1) / 2 : 0.5;
    const smdScore = Math.max(0, 1 - smd / 2.5);
    const bScore = round4(corrScore * 0.6 + smdScore * 0.4);

    dimensions.push({
      key: 'baselineTrend',
      label: 'Baseline trend comparability',
      score: bScore,
      weight: weights.baselineTrend,
      status: corr !== null && corr >= 0.4 ? 'PASS' : 'WARN',
      method: 'Descriptive stats, SMD, pre-period OLS slope & Pearson correlation (does not prove parallel trends)',
      sourceData: 'BEFORE-window canonical measurements',
      completeness: corr !== null ? 1 : 0.65,
      reasoning: `Treatment mean ${tMean.toFixed(2)}, Candidate mean ${cMean.toFixed(2)} (SMD ${smd.toFixed(2)}). ${corr !== null ? `Day-paired Pearson r = ${corr.toFixed(2)} (n=${pairedT.length}).` : 'Insufficient same-day pairs for correlation.'} Formal parallel-trends testing belongs to F07 BACI.`,
      missingInformation: corr === null ? ['Same-day paired BEFORE observations for correlation'] : [],
      disqualifyingCondition: null,
      metrics: {
        treatmentMean: round4(tMean),
        candidateMean: round4(cMean),
        standardizedMeanDifference: round4(smd),
        treatmentSlopePerDay: tSlope !== null ? round4(tSlope) : null,
        candidateSlopePerDay: cSlope !== null ? round4(cSlope) : null,
        pairedCorrelationR: corr !== null ? round4(corr) : null,
        pairedDaysCount: pairedT.length,
      },
    });
  }

  // --------------------------------------------------------------------------
  // Weighted Aggregate Score: S = sum(w_i * s_i) / sum(w_i) over scored dims
  // Hard disqualifiers ALWAYS override aggregate score!
  // --------------------------------------------------------------------------
  let weightedSum = 0;
  let effectiveWeightSum = 0;
  for (const d of dimensions) {
    if (d.score !== null && d.weight > 0) {
      weightedSum += d.score * d.weight;
      effectiveWeightSum += d.weight;
    }
  }
  const aggregateScore = effectiveWeightSum > 0 ? round4(weightedSum / effectiveWeightSum) : null;

  const hasHardDisqualifier = disqualifiers.length > 0;
  const insufficientTemporal = candBefore.length < thresholds.minBeforeObservations || candAfter.length < thresholds.minAfterObservations;

  let eligibilityStatus: ComparabilityEligibility;
  if (hasHardDisqualifier) {
    eligibilityStatus = 'INELIGIBLE';
  } else if (aggregateScore === null || effectiveWeightSum < 0.2) {
    eligibilityStatus = 'ASSESSMENT_UNAVAILABLE';
  } else if (candidateMeasurements.length === 0 || insufficientTemporal) {
    eligibilityStatus = 'INSUFFICIENT_DATA';
  } else if (aggregateScore >= thresholds.eligibleScoreThreshold && !exposure.potentialSpillover && hydrology.hasF04ConnectivityRecord) {
    eligibilityStatus = 'ELIGIBLE';
  } else if (aggregateScore >= thresholds.provisionalScoreThreshold && !exposure.potentialSpillover) {
    eligibilityStatus = 'PROVISIONALLY_ELIGIBLE';
  } else {
    eligibilityStatus = 'REQUIRES_REVIEW';
  }

  return {
    aggregateScore,
    effectiveWeightSum: round4(effectiveWeightSum),
    eligibilityStatus,
    baselineEvidenceStatus,
    disqualifiers,
    dimensions,
    warnings,
    missingInformation: Array.from(new Set(missingInformation)),
  };
}

/* ============================================================================
   Dataset Assembly (Reproducible Decisions, Coverage & SHA-256 Digest)
   ============================================================================ */

export interface AssembleDatasetInput {
  group: ComparisonGroupRecord;
  treatmentSiteIds: string[];
  comparisonSiteIds: string[];
  measurements: CanonicalMeasurementView[];
  includeSimulated?: boolean;
  excludeWarnings?: boolean;
}

export interface AssembleDatasetOutput {
  includedRefs: ObservationDecisionEntry[];
  excludedRefs: ObservationDecisionEntry[];
  coverageSummary: ComparisonCoverageSummary;
  qualityStatus: 'VERIFIED' | 'WARNINGS_PRESENT' | 'INCOMPLETE' | 'INELIGIBLE';
  sha256: string;
}

export function assembleComparisonDataset(input: AssembleDatasetInput): AssembleDatasetOutput {
  const { group, treatmentSiteIds, comparisonSiteIds, measurements } = input;
  const thresholds = normalizeThresholds(group.thresholds);
  const treatSet = new Set(treatmentSiteIds);
  const compSet = new Set(comparisonSiteIds);
  const targetParam = normalizeParameterCode(group.parameterCode);
  const targetUnit = group.canonicalUnit || getCanonicalUnitHint(targetParam);

  const includedRefs: ObservationDecisionEntry[] = [];
  const excludedRefs: ObservationDecisionEntry[] = [];
  const seenKey = new Set<string>();
  const qaDist: Record<string, number> = {};
  const exclDist: Record<string, number> = {};
  let missingValCount = 0;
  let dupCount = 0;
  let anyConverted = false;
  let anyUnitConflict = false;

  const siteStats = new Map<
    string,
    { siteId: string; siteRole: 'TREATMENT' | 'CONTROL'; total: number; included: number; excluded: number; beforeIncluded: number; afterIncluded: number }
  >();
  const ensureSiteStat = (siteId: string, role: 'TREATMENT' | 'CONTROL') => {
    let s = siteStats.get(siteId);
    if (!s) {
      s = { siteId, siteRole: role, total: 0, included: 0, excluded: 0, beforeIncluded: 0, afterIncluded: 0 };
      siteStats.set(siteId, s);
    }
    return s;
  };
  for (const id of treatmentSiteIds) ensureSiteStat(id, 'TREATMENT');
  for (const id of comparisonSiteIds) ensureSiteStat(id, 'CONTROL');

  const sorted = [...measurements].sort((a, b) => Date.parse(a.measuredAtUtc) - Date.parse(b.measuredAtUtc) || a.id.localeCompare(b.id));

  for (const m of sorted) {
    const isTreat = treatSet.has(m.siteId);
    const isComp = compSet.has(m.siteId);
    if (!isTreat && !isComp) continue;
    const siteRole: 'TREATMENT' | 'CONTROL' = isTreat ? 'TREATMENT' : 'CONTROL';
    const stat = ensureSiteStat(m.siteId, siteRole);
    stat.total += 1;

    const period = classifyPeriod(m.measuredAtUtc, group.beforeStart, group.beforeEnd, group.afterStart, group.afterEnd);
    const qaKey = (m.qaStatus || 'UNVALIDATED').toUpperCase();
    qaDist[qaKey] = (qaDist[qaKey] ?? 0) + 1;

    const h = harmoniseParameterUnit(targetParam, targetUnit, m.parameter, m.originalValue, m.originalUnit);
    if (h.conversionApplied && h.compatible) anyConverted = true;

    const base: Omit<ObservationDecisionEntry, 'decision' | 'reasonCode' | 'reasonDetail'> = {
      measurementId: m.id,
      siteId: m.siteId,
      siteRole,
      period,
      measuredAtUtc: m.measuredAtUtc,
      parameter: normalizeParameterCode(m.parameter),
      originalValue: m.originalValue,
      originalUnit: m.originalUnit,
      canonicalValue: h.compatible ? h.canonicalValue : null,
      canonicalUnit: h.canonicalUnit || targetUnit,
      conversionApplied: h.conversionApplied,
      conversionFormula: h.conversionFormula,
      qaStatus: qaKey,
      calibrationStatus: m.calibrationStatus || 'UNKNOWN',
      uncertaintySd: m.uncertaintySd,
      dataOrigin: m.dataOrigin || 'UNKNOWN',
      ruleVersion: COMPARISON_RULE_VERSION,
    };

    const reject = (reasonCode: string, reasonDetail: string) => {
      exclDist[reasonCode] = (exclDist[reasonCode] ?? 0) + 1;
      stat.excluded += 1;
      excludedRefs.push({ ...base, decision: 'EXCLUDED', reasonCode, reasonDetail });
    };

    if (!input.includeSimulated && m.dataOrigin === 'SIMULATED_DATA') {
      reject('SIMULATED_DATA_EXCLUDED', 'Simulated telemetry is excluded from comparison datasets unless explicitly requested.');
      continue;
    }
    if (!h.compatible) {
      if (normalizeParameterCode(m.parameter) !== targetParam) {
        reject('INCOMPATIBLE_PARAMETER', h.error || 'Incompatible parameter.');
      } else {
        anyUnitConflict = true;
        reject('UNSUPPORTED_UNIT_CONVERSION', h.error || 'Unsupported unit conversion.');
      }
      continue;
    }
    if (period === 'OUTSIDE_WINDOW') {
      reject('OUTSIDE_STUDY_WINDOW', 'Observation timestamp falls outside both BEFORE and AFTER study windows.');
      continue;
    }
    if (m.originalValue === null || h.canonicalValue === null || !Number.isFinite(h.canonicalValue)) {
      missingValCount += 1;
      reject('MISSING_VALUE', 'Measurement value is null/unavailable.');
      continue;
    }
    if (['REJECTED', 'INVALID', 'FAILED', 'QUARANTINED'].includes(qaKey)) {
      reject('QA_REJECTED', `F05 QA/QC status '${qaKey}' is excluded.`);
      continue;
    }
    if (thresholds.requireValidatedQa && !['VALIDATED', 'ACCEPTED', 'APPROVED'].includes(qaKey)) {
      reject('QA_NOT_VALIDATED', `Group policy requires validated QA status (found '${qaKey}').`);
      continue;
    }
    if (input.excludeWarnings && ['SUSPECT', 'WARNING', 'FLAGGED'].includes(qaKey)) {
      reject('QA_WARNING_EXCLUDED', `Excluded warning/suspect status '${qaKey}'.`);
      continue;
    }
    if (thresholds.excludeExpiredCalibration && ['EXPIRED', 'FAILED'].includes((m.calibrationStatus || '').toUpperCase())) {
      reject('CALIBRATION_FAILED', `Sensor calibration status '${m.calibrationStatus}' is expired or failed.`);
      continue;
    }
    const dedupKey = `${m.siteId}|${m.parameter}|${m.measuredAtUtc}|${h.canonicalValue}`;
    if (seenKey.has(dedupKey)) {
      dupCount += 1;
      reject('DUPLICATE_OBSERVATION', 'Exact duplicate (site, parameter, timestamp, value) detected.');
      continue;
    }
    seenKey.add(dedupKey);

    stat.included += 1;
    if (period === 'BEFORE') stat.beforeIncluded += 1;
    if (period === 'AFTER') stat.afterIncluded += 1;
    includedRefs.push({ ...base, decision: 'INCLUDED', reasonCode: null, reasonDetail: null });
  }

  const tBefore = includedRefs.filter((r) => r.siteRole === 'TREATMENT' && r.period === 'BEFORE').length;
  const tAfter = includedRefs.filter((r) => r.siteRole === 'TREATMENT' && r.period === 'AFTER').length;
  const cBefore = includedRefs.filter((r) => r.siteRole === 'CONTROL' && r.period === 'BEFORE').length;
  const cAfter = includedRefs.filter((r) => r.siteRole === 'CONTROL' && r.period === 'AFTER').length;

  const dates = includedRefs.map((r) => r.measuredAtUtc).sort();
  const totalDiscovered = includedRefs.length + excludedRefs.length;
  const completeness = totalDiscovered > 0 ? round4(includedRefs.length / totalDiscovered) : 0;

  const coverageSummary: ComparisonCoverageSummary = {
    totalDiscoveredRecords: totalDiscovered,
    includedRecords: includedRefs.length,
    excludedRecords: excludedRefs.length,
    missingValueRecords: missingValCount,
    duplicateRecords: dupCount,
    treatmentBeforeCount: tBefore,
    treatmentAfterCount: tAfter,
    controlBeforeCount: cBefore,
    controlAfterCount: cAfter,
    unitCompatibilityStatus:
      totalDiscovered === 0
        ? 'NO_DATA'
        : anyUnitConflict
          ? 'CONFLICT_DETECTED'
          : anyConverted
            ? 'CONVERTED_WITH_RULES'
            : 'COMPATIBLE',
    qaStatusDistribution: qaDist,
    exclusionReasonDistribution: exclDist,
    dateCoverageStart: dates[0] ?? null,
    dateCoverageEnd: dates[dates.length - 1] ?? null,
    overallCompletenessRatio: completeness,
    siteCoverage: Array.from(siteStats.values()),
  };

  let qualityStatus: AssembleDatasetOutput['qualityStatus'];
  if (includedRefs.length === 0) {
    qualityStatus = 'INELIGIBLE';
  } else if (
    tBefore < thresholds.minBeforeObservations ||
    tAfter < thresholds.minAfterObservations ||
    cBefore < thresholds.minBeforeObservations ||
    cAfter < thresholds.minAfterObservations
  ) {
    qualityStatus = 'INCOMPLETE';
  } else if (anyUnitConflict || excludedRefs.length > 0) {
    qualityStatus = 'WARNINGS_PRESENT';
  } else {
    qualityStatus = 'VERIFIED';
  }

  const canonicalDigestInput = JSON.stringify({
    ruleVersion: COMPARISON_RULE_VERSION,
    groupId: group.id,
    parameter: targetParam,
    canonicalUnit: targetUnit,
    beforeStart: group.beforeStart,
    beforeEnd: group.beforeEnd,
    afterStart: group.afterStart,
    afterEnd: group.afterEnd,
    included: includedRefs.map((r) => [r.measurementId, r.siteId, r.siteRole, r.period, r.measuredAtUtc, r.canonicalValue, r.canonicalUnit]),
  });
  const sha256 = crypto.createHash('sha256').update(canonicalDigestInput).digest('hex');

  return { includedRefs, excludedRefs, coverageSummary, qualityStatus, sha256 };
}

function csvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function formatComparisonDatasetCsv(entries: ObservationDecisionEntry[]): string {
  const header = [
    'measurement_id',
    'site_id',
    'site_role',
    'period',
    'measured_at',
    'parameter',
    'original_value',
    'original_unit',
    'canonical_value',
    'canonical_unit',
    'conversion_applied',
    'qa_status',
    'calibration_status',
    'uncertainty_sd',
    'data_origin',
    'decision',
    'reason_code',
    'reason_detail',
  ];
  const lines = [header.join(',')];
  for (const r of entries) {
    lines.push(
      [
        r.measurementId,
        r.siteId,
        r.siteRole,
        r.period,
        r.measuredAtUtc,
        r.parameter,
        r.originalValue,
        r.originalUnit,
        r.canonicalValue,
        r.canonicalUnit,
        r.conversionApplied,
        r.qaStatus,
        r.calibrationStatus,
        r.uncertaintySd,
        r.dataOrigin,
        r.decision,
        r.reasonCode,
        r.reasonDetail,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n') + '\n';
}
