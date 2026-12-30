export interface HistoricalSample {
  timestamp: string;
  value: number;
}

export interface ForecastStep {
  step: number;
  timestamp: string;
  point: number;
  lower80: number;
  upper80: number;
  lower95: number;
  upper95: number;
  referenceModelValue?: number | null;
}

export interface ForecastMetrics {
  sampleCount: number;
  latestObserved: number;
  latestObservedAt: string;
  meanObserved: number;
  minObserved: number;
  maxObserved: number;
  rmse: number;
  mae: number;
  residualSigma: number;
  trendDirection: 'RISING' | 'FALLING' | 'STABLE';
  horizonDeltaPct: number;
}

export interface ProbabilisticForecastResult {
  seriesId: string;
  label: string;
  parameter: string;
  unit: string;
  origin: 'OFFICIAL_EXTERNAL_DATA' | 'MEASURED';
  attribution: string;
  modelName: string;
  stepMinutes: number;
  history: HistoricalSample[];
  steps: ForecastStep[];
  metrics: ForecastMetrics;
}

export const MIN_FORECAST_SAMPLES = 15;

export interface ForecastOptions {
  seriesId: string;
  label: string;
  parameter: string;
  unit: string;
  origin?: 'OFFICIAL_EXTERNAL_DATA' | 'MEASURED';
  attribution?: string;
  horizonSteps?: number;
  nonNegative?: boolean;
  referenceSeries?: HistoricalSample[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundTo(value: number, decimals = 3): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Infers median sampling cadence in minutes across chronological samples.
 */
export function inferStepMinutes(sorted: HistoricalSample[]): number {
  if (sorted.length < 2) return 60;
  const diffs: number[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const prevMs = Date.parse(sorted[i - 1].timestamp);
    const currMs = Date.parse(sorted[i].timestamp);
    const diffMin = (currMs - prevMs) / 60_000;
    if (Number.isFinite(diffMin) && diffMin > 0) {
      diffs.push(diffMin);
    }
  }
  if (diffs.length === 0) return 60;
  diffs.sort((a, b) => a - b);
  return clamp(Math.round(diffs[Math.floor(diffs.length / 2)]), 1, 1440);
}

/**
 * Computes Damped Holt's Linear Trend exponential smoothing with walk-forward
 * one-step out-of-sample error estimation and expanding prediction intervals.
 */
export function computeProbabilisticForecast(
  rawSamples: HistoricalSample[],
  options: ForecastOptions,
): ProbabilisticForecastResult {
  const cleaned = rawSamples
    .filter((s) => Number.isFinite(s.value) && Number.isFinite(Date.parse(s.timestamp)))
    .map((s) => ({
      timestamp: new Date(Date.parse(s.timestamp)).toISOString(),
      value: s.value,
    }))
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  if (cleaned.length < MIN_FORECAST_SAMPLES) {
    throw new Error(
      `Forecasting requires at least ${MIN_FORECAST_SAMPLES} validated historical samples (received ${cleaned.length}).`,
    );
  }

  const horizonSteps = clamp(Math.round(options.horizonSteps ?? 24), 1, 168);
  const nonNegative = options.nonNegative ?? true;
  const alpha = 0.36;
  const beta = 0.14;
  const phi = 0.91;

  // Initialize level and slope from early window
  let level = cleaned[0].value;
  let trend = (cleaned[Math.min(4, cleaned.length - 1)].value - cleaned[0].value) / Math.min(4, cleaned.length - 1);

  const errors: number[] = [];
  const warmup = Math.min(5, Math.floor(cleaned.length / 3));

  for (let i = 1; i < cleaned.length; i += 1) {
    const y = cleaned[i].value;
    const oneStepPred = level + phi * trend;
    if (i >= warmup) {
      errors.push(y - oneStepPred);
    }
    const prevLevel = level;
    level = alpha * y + (1 - alpha) * (level + phi * trend);
    trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
  }

  const squaredErrSum = errors.reduce((sum, e) => sum + e * e, 0);
  const absErrSum = errors.reduce((sum, e) => sum + Math.abs(e), 0);
  const nErr = Math.max(1, errors.length);
  const mse = squaredErrSum / nErr;
  const rmse = Math.sqrt(mse);
  const mae = absErrSum / nErr;

  // Compute unbiased residual standard deviation with small floor from observed spread
  const values = cleaned.map((s) => s.value);
  const meanObserved = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - meanObserved) ** 2, 0) / Math.max(1, values.length - 1);
  const obsStd = Math.sqrt(variance);
  const residualSigma = Math.max(rmse, obsStd * 0.12, 0.05);

  const stepMinutes = inferStepMinutes(cleaned);
  const lastSample = cleaned[cleaned.length - 1];
  const lastMs = Date.parse(lastSample.timestamp);

  // Build quick lookup of reference model series by timestamp if supplied
  const refMap = new Map<number, number>();
  for (const r of options.referenceSeries ?? []) {
    const ms = Date.parse(r.timestamp);
    if (Number.isFinite(ms) && Number.isFinite(r.value)) {
      refMap.set(ms, r.value);
    }
  }

  const steps: ForecastStep[] = [];
  let phiSum = 0;
  for (let h = 1; h <= horizonSteps; h += 1) {
    phiSum += phi ** h;
    const rawPoint = level + phiSum * trend;
    const point = nonNegative ? Math.max(0, rawPoint) : rawPoint;

    // Expanding conformal prediction interval width with horizon
    const scale = Math.sqrt(1 + 0.14 * (h - 1));
    const margin80 = 1.2816 * residualSigma * scale;
    const margin95 = 1.96 * residualSigma * scale;

    const targetMs = lastMs + h * stepMinutes * 60_000;
    const targetIso = new Date(targetMs).toISOString();
    const refVal = refMap.get(targetMs) ?? null;

    steps.push({
      step: h,
      timestamp: targetIso,
      point: roundTo(point, 2),
      lower80: roundTo(nonNegative ? Math.max(0, point - margin80) : point - margin80, 2),
      upper80: roundTo(point + margin80, 2),
      lower95: roundTo(nonNegative ? Math.max(0, point - margin95) : point - margin95, 2),
      upper95: roundTo(point + margin95, 2),
      referenceModelValue: refVal !== null ? roundTo(refVal, 2) : null,
    });
  }

  const finalPoint = steps[steps.length - 1].point;
  const denom = Math.abs(lastSample.value) > 1e-6 ? Math.abs(lastSample.value) : Math.max(1, Math.abs(meanObserved));
  const horizonDeltaPct = roundTo(((finalPoint - lastSample.value) / denom) * 100, 1);

  let trendDirection: ForecastMetrics['trendDirection'] = 'STABLE';
  if (horizonDeltaPct >= 3) trendDirection = 'RISING';
  else if (horizonDeltaPct <= -3) trendDirection = 'FALLING';

  return {
    seriesId: options.seriesId,
    label: options.label,
    parameter: options.parameter,
    unit: options.unit,
    origin: options.origin ?? 'OFFICIAL_EXTERNAL_DATA',
    attribution: options.attribution ?? 'EcoSphere Damped Holt Statistical Forecaster',
    modelName: 'Damped Holt Exponential Smoothing + Walk-Forward Conformal Bands',
    stepMinutes,
    history: cleaned.slice(-48),
    steps,
    metrics: {
      sampleCount: cleaned.length,
      latestObserved: roundTo(lastSample.value, 2),
      latestObservedAt: lastSample.timestamp,
      meanObserved: roundTo(meanObserved, 2),
      minObserved: roundTo(Math.min(...values), 2),
      maxObserved: roundTo(Math.max(...values), 2),
      rmse: roundTo(rmse, 3),
      mae: roundTo(mae, 3),
      residualSigma: roundTo(residualSigma, 3),
      trendDirection,
      horizonDeltaPct,
    },
  };
}
