import { RobustStatsResult } from './anomalyTypes';

export function calculateMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function calculatePercentile(sortedValues: number[], percentile: number): number {
  if (sortedValues.length === 0) return 0;
  if (percentile <= 0) return sortedValues[0];
  if (percentile >= 100) return sortedValues[sortedValues.length - 1];

  const index = (percentile / 100) * (sortedValues.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;

  if (lower === upper) return sortedValues[lower];
  return sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
}

export function calculateRobustStats(values: number[]): RobustStatsResult {
  const valid = values.filter((v) => typeof v === 'number' && !Number.isNaN(v) && Number.isFinite(v));
  if (valid.length === 0) {
    return { median: 0, mad: 0, iqr: 0, sampleCount: 0, min: 0, max: 0 };
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const median = calculateMedian(sorted);
  const absDeviations = sorted.map((v) => Math.abs(v - median));
  const mad = calculateMedian(absDeviations);

  const q25 = calculatePercentile(sorted, 25);
  const q75 = calculatePercentile(sorted, 75);
  const iqr = Math.max(0, q75 - q25);

  return {
    median,
    mad,
    iqr,
    sampleCount: valid.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
}

export function calculateModifiedZScore(
  value: number,
  baseline: RobustStatsResult,
): { modifiedZScore: number; scaleDenominator: number; methodNote: string } {
  if (baseline.sampleCount === 0) {
    return { modifiedZScore: 0, scaleDenominator: 0, methodNote: 'No baseline samples available' };
  }

  const delta = value - baseline.median;

  if (baseline.mad > 1e-9) {
    const mz = (0.6745 * delta) / baseline.mad;
    return {
      modifiedZScore: mz,
      scaleDenominator: baseline.mad,
      methodNote: 'Standard MAD scale applied (0.6745 * delta / MAD)',
    };
  }

  // Fallback 1: Use IQR if MAD is zero (e.g. discrete or plateaued measurements)
  if (baseline.iqr > 1e-9) {
    const pseudoMad = baseline.iqr / 1.349;
    const mz = (0.6745 * delta) / pseudoMad;
    return {
      modifiedZScore: mz,
      scaleDenominator: pseudoMad,
      methodNote: 'Zero MAD detected; scaled using IQR fallback (IQR / 1.349)',
    };
  }

  // Fallback 2: Both MAD and IQR are zero (near-constant readings in baseline)
  if (Math.abs(delta) < 1e-9) {
    return {
      modifiedZScore: 0,
      scaleDenominator: 0,
      methodNote: 'Value matches constant baseline exactly',
    };
  }

  // If there's an actual divergence from a flat baseline, scale relative to absolute value or unit step
  const minScale = Math.max(0.1, Math.abs(baseline.median) * 0.05);
  const mz = (0.6745 * delta) / minScale;
  return {
    modifiedZScore: mz,
    scaleDenominator: minScale,
    methodNote: 'Constant baseline variation; scaled using 5% baseline magnitude floor',
  };
}
