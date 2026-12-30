import type {
  CalibrationStatus,
  ScienceCalibrationRecord,
  ScienceInstrumentRecord,
  WaterParameterCode,
} from './scienceTypes';

const EXPIRING_SOON_WINDOW_MS = 14 * 24 * 3600_000;

export interface CalibrationAssessment {
  status: CalibrationStatus;
  matchedRecord: ScienceCalibrationRecord | null;
  explanation: string;
}

/**
 * Evaluates calibration status strictly from immutable calibration evidence.
 * Optionally evaluates against a historical measurement timestamp so valid historical records
 * remain valid even if the instrument later expires, while measurements taken after expiration are flagged.
 */
export function deriveCalibrationStatus(
  instrument: ScienceInstrumentRecord | null,
  records: ScienceCalibrationRecord[],
  parameter?: WaterParameterCode,
  referenceTimestampIso: string = new Date().toISOString(),
): CalibrationAssessment {
  if (!instrument) {
    return {
      status: 'UNKNOWN',
      matchedRecord: null,
      explanation: 'Instrument record not found in scientific registry.',
    };
  }

  const refMs = Date.parse(referenceTimestampIso);
  if (!Number.isFinite(refMs)) {
    return {
      status: 'UNKNOWN',
      matchedRecord: null,
      explanation: 'Reference timestamp is invalid; calibration status cannot be evaluated.',
    };
  }

  const applicable = records
    .filter((r) => (!parameter || r.parameter === parameter))
    .sort((a, b) => Date.parse(b.calibrationDate) - Date.parse(a.calibrationDate));

  if (applicable.length === 0) {
    return {
      status: 'NOT_CALIBRATED',
      matchedRecord: null,
      explanation: parameter
        ? `No calibration history recorded for instrument ${instrument.name} (${parameter}).`
        : `No calibration history recorded for instrument ${instrument.name}.`,
    };
  }

  // Pick the latest calibration conducted on or before referenceTimestampIso, else latest overall
  const prior = applicable.find((r) => Date.parse(r.calibrationDate) <= refMs) ?? applicable[0];
  const calMs = Date.parse(prior.calibrationDate);
  const expMs = Date.parse(prior.expirationDate);

  if (calMs > refMs) {
    return {
      status: 'NOT_CALIBRATED',
      matchedRecord: prior,
      explanation: `No active calibration existed at measurement time (${referenceTimestampIso}); earliest recorded calibration is ${prior.calibrationDate}.`,
    };
  }

  if (prior.outcome === 'FAIL' || Math.abs(prior.calibrationErrorPct) > prior.acceptanceTolerancePct) {
    return {
      status: 'OUT_OF_TOLERANCE',
      matchedRecord: prior,
      explanation: `Calibration ${prior.id} failed acceptance tolerance (${prior.calibrationErrorPct.toFixed(2)}% error vs ±${prior.acceptanceTolerancePct.toFixed(2)}% limit).`,
    };
  }

  if (!Number.isFinite(expMs)) {
    return {
      status: 'UNKNOWN',
      matchedRecord: prior,
      explanation: `Calibration ${prior.id} lacks a valid expiration timestamp.`,
    };
  }

  if (refMs > expMs) {
    return {
      status: 'EXPIRED',
      matchedRecord: prior,
      explanation: `Calibration ${prior.id} expired on ${prior.expirationDate} (before evaluation time ${referenceTimestampIso}).`,
    };
  }

  if (expMs - refMs <= EXPIRING_SOON_WINDOW_MS) {
    return {
      status: 'EXPIRING_SOON',
      matchedRecord: prior,
      explanation: `Calibration ${prior.id} is valid but expires on ${prior.expirationDate} (within 14 days).`,
    };
  }

  return {
    status: 'VALID',
    matchedRecord: prior,
    explanation: `Calibration ${prior.id} valid through ${prior.expirationDate} (error ${prior.calibrationErrorPct.toFixed(2)}% within ±${prior.acceptanceTolerancePct.toFixed(2)}%).`,
  };
}

export function computeCalibrationErrorMetrics(
  referenceValue: number,
  observedValue: number,
): { errorAbs: number; errorPct: number } {
  const errorAbs = Number((observedValue - referenceValue).toFixed(6));
  const denom = Math.abs(referenceValue) > 1e-9 ? Math.abs(referenceValue) : 1;
  const errorPct = Number((((observedValue - referenceValue) / denom) * 100).toFixed(4));
  return { errorAbs, errorPct };
}
