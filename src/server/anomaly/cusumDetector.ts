export interface CusumConfig {
  kAllowance: number; // reference allowance in sigma units, default 0.5
  hThreshold: number; // decision threshold in sigma units, default 4.5
  minSamples: number;
}

export const DEFAULT_CUSUM_CONFIG: CusumConfig = {
  kAllowance: 0.5,
  hThreshold: 4.5,
  minSamples: 10,
};

export interface CusumResult {
  isShiftDetected: boolean;
  shiftDirection: 'POSITIVE' | 'NEGATIVE' | 'NONE';
  maxHighSum: number;
  maxLowSum: number;
  currentHighSum: number;
  currentLowSum: number;
  threshold: number;
  shiftObservationsCount: number;
}

export function evaluateCusumSeries(
  historicalValues: number[],
  currentValue: number,
  config: CusumConfig = DEFAULT_CUSUM_CONFIG,
): CusumResult {
  const allValues = [...historicalValues, currentValue].filter(
    (v) => typeof v === 'number' && !Number.isNaN(v) && Number.isFinite(v),
  );

  if (allValues.length < config.minSamples) {
    return {
      isShiftDetected: false,
      shiftDirection: 'NONE',
      maxHighSum: 0,
      maxLowSum: 0,
      currentHighSum: 0,
      currentLowSum: 0,
      threshold: config.hThreshold,
      shiftObservationsCount: 0,
    };
  }

  // Calculate target median and robust sigma from historical readings
  const sorted = [...historicalValues].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const target = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const deviations = sorted.map((v) => Math.abs(v - target)).sort((a, b) => a - b);
  let mad = deviations[mid] || 0;
  let robustScale = 1.4826 * mad;
  if (robustScale < 0.25) {
    const q25 = sorted[Math.floor(sorted.length * 0.25)] ?? target;
    const q75 = sorted[Math.floor(sorted.length * 0.75)] ?? target;
    const iqr = q75 - q25;
    if (iqr > 0.1) {
      robustScale = iqr / 1.349;
    } else {
      robustScale = Math.max(0.5, Math.abs(target) * 0.05);
    }
  }
  const sigma = Math.max(1e-4, robustScale);

  let sHi = 0;
  let sLo = 0;
  let maxHi = 0;
  let maxLo = 0;
  let shiftCount = 0;

  for (let i = 0; i < allValues.length; i++) {
    const standardized = (allValues[i] - target) / sigma;
    sHi = Math.max(0, sHi + standardized - config.kAllowance);
    sLo = Math.max(0, sLo - standardized - config.kAllowance);

    if (sHi > maxHi) maxHi = sHi;
    if (sLo > maxLo) maxLo = sLo;

    if (sHi >= config.hThreshold || sLo >= config.hThreshold) {
      shiftCount++;
    }
  }

  const isPos = sHi >= config.hThreshold;
  const isNeg = sLo >= config.hThreshold;

  return {
    isShiftDetected: isPos || isNeg,
    shiftDirection: isPos ? 'POSITIVE' : isNeg ? 'NEGATIVE' : 'NONE',
    maxHighSum: maxHi,
    maxLowSum: maxLo,
    currentHighSum: sHi,
    currentLowSum: sLo,
    threshold: config.hThreshold,
    shiftObservationsCount: shiftCount,
  };
}
