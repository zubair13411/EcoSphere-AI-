export interface EwmaConfig {
  lambda: number; // smoothing factor, e.g. 0.2
  multiplierL: number; // control limit multiplier, e.g. 3.0
  minSamples: number; // minimum baseline observations
}

export const DEFAULT_EWMA_CONFIG: EwmaConfig = {
  lambda: 0.2,
  multiplierL: 3.0,
  minSamples: 15,
};

export interface EwmaPointResult {
  observed: number;
  ewmaValue: number;
  ucl: number;
  lcl: number;
  isAnomaly: boolean;
  deviation: number;
}

export function evaluateEwmaSeries(
  historicalValues: number[],
  currentValue: number,
  config: EwmaConfig = DEFAULT_EWMA_CONFIG,
): {
  isAnomaly: boolean;
  currentEwma: number;
  targetMedian: number;
  ucl: number;
  lcl: number;
  shiftMagnitude: number;
  series: EwmaPointResult[];
} {
  const allValues = [...historicalValues, currentValue].filter(
    (v) => typeof v === 'number' && !Number.isNaN(v) && Number.isFinite(v),
  );

  if (allValues.length < config.minSamples) {
    return {
      isAnomaly: false,
      currentEwma: currentValue,
      targetMedian: currentValue,
      ucl: currentValue,
      lcl: currentValue,
      shiftMagnitude: 0,
      series: [],
    };
  }

  // Calculate baseline target and standard deviation from historical values
  const sorted = [...historicalValues].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const targetMedian = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  // Approximate standard deviation using MAD (sigma ~= 1.4826 * MAD)
  const deviations = sorted.map((v) => Math.abs(v - targetMedian)).sort((a, b) => a - b);
  let mad = deviations[mid] || 0;
  let robustScale = 1.4826 * mad;
  if (robustScale < 0.25) {
    const q25 = sorted[Math.floor(sorted.length * 0.25)] ?? targetMedian;
    const q75 = sorted[Math.floor(sorted.length * 0.75)] ?? targetMedian;
    const iqr = q75 - q25;
    if (iqr > 0.1) {
      robustScale = iqr / 1.349;
    } else {
      robustScale = Math.max(0.5, Math.abs(targetMedian) * 0.05);
    }
  }
  const estimatedSigma = Math.max(1e-4, robustScale);

  let currentEwma = targetMedian;
  const lambda = Math.min(0.9, Math.max(0.01, config.lambda));
  const results: EwmaPointResult[] = [];

  for (let t = 1; t <= allValues.length; t++) {
    const x = allValues[t - 1];
    currentEwma = lambda * x + (1 - lambda) * currentEwma;

    // Time-varying standard error for EWMA
    const factor = Math.sqrt((lambda / (2 - lambda)) * (1 - Math.pow(1 - lambda, 2 * t)));
    const sigmaZ = estimatedSigma * factor;
    const ucl = targetMedian + config.multiplierL * sigmaZ;
    const lcl = targetMedian - config.multiplierL * sigmaZ;
    const isAnomaly = currentEwma > ucl || currentEwma < lcl;

    results.push({
      observed: x,
      ewmaValue: currentEwma,
      ucl,
      lcl,
      isAnomaly,
      deviation: currentEwma - targetMedian,
    });
  }

  const lastResult = results[results.length - 1];

  return {
    isAnomaly: lastResult ? lastResult.isAnomaly : false,
    currentEwma,
    targetMedian,
    ucl: lastResult ? lastResult.ucl : targetMedian,
    lcl: lastResult ? lastResult.lcl : targetMedian,
    shiftMagnitude: currentEwma - targetMedian,
    series: results,
  };
}
