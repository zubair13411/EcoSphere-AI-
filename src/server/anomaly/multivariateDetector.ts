import { calculateRobustStats } from './robustStatistics';
import { IsolationForestModel } from './isolationForest';

export interface MultivariateMeasurement {
  measuredAt: string;
  parameters: Record<string, number>; // e.g. { ph: 7.2, dissolved_oxygen: 6.5 }
}

export interface MultivariateAnomalyResult {
  isAnomaly: boolean;
  score: number;
  parametersAnalyzed: string[];
  contributingParameters: string[];
  sampleCount: number;
  status: 'EVALUATED' | 'INSUFFICIENT_DATA';
  explanation: string;
}

export function evaluateMultivariateAnomaly(
  historicalSamples: MultivariateMeasurement[],
  currentSample: MultivariateMeasurement,
  paramKeys: string[],
): MultivariateAnomalyResult {
  if (paramKeys.length < 2) {
    return {
      isAnomaly: false,
      score: 0,
      parametersAnalyzed: paramKeys,
      contributingParameters: [],
      sampleCount: historicalSamples.length,
      status: 'INSUFFICIENT_DATA',
      explanation: 'Multivariate detection requires at least 2 synchronized parameters.',
    };
  }

  // Filter historical samples that have all required parameter values
  const validHistory = historicalSamples.filter((sample) =>
    paramKeys.every(
      (k) =>
        typeof sample.parameters[k] === 'number' &&
        !Number.isNaN(sample.parameters[k]) &&
        Number.isFinite(sample.parameters[k]),
    ),
  );

  const currentValid = paramKeys.every(
    (k) =>
      typeof currentSample.parameters[k] === 'number' &&
      !Number.isNaN(currentSample.parameters[k]) &&
      Number.isFinite(currentSample.parameters[k]),
  );

  if (!currentValid || validHistory.length < 20) {
    return {
      isAnomaly: false,
      score: 0,
      parametersAnalyzed: paramKeys,
      contributingParameters: [],
      sampleCount: validHistory.length,
      status: 'INSUFFICIENT_DATA',
      explanation: `Insufficient synchronized multivariate baseline (found ${validHistory.length}, minimum required 20).`,
    };
  }

  // 1. Calculate robust baseline statistics per parameter independently
  const baselines: Record<string, { median: number; scale: number }> = {};
  for (const k of paramKeys) {
    const vals = validHistory.map((s) => s.parameters[k]);
    const stats = calculateRobustStats(vals);
    const scale = stats.mad > 1e-6 ? stats.mad : stats.iqr > 1e-6 ? stats.iqr / 1.349 : 1.0;
    baselines[k] = { median: stats.median, scale };
  }

  // 2. Build normalized feature vectors: (val - median) / scale
  const trainingVectors: number[][] = validHistory.map((sample) =>
    paramKeys.map((k) => (sample.parameters[k] - baselines[k].median) / baselines[k].scale),
  );

  const currentVector = paramKeys.map(
    (k) => (currentSample.parameters[k] - baselines[k].median) / baselines[k].scale,
  );

  // 3. Train multi-dimensional Isolation Forest
  const iForest = new IsolationForestModel({
    nTrees: 50,
    subsampleSize: 64,
    minTrainingSamples: 20,
    anomalyThreshold: 0.60,
  });
  const trained = iForest.train(trainingVectors);

  if (!trained) {
    return {
      isAnomaly: false,
      score: 0,
      parametersAnalyzed: paramKeys,
      contributingParameters: [],
      sampleCount: validHistory.length,
      status: 'INSUFFICIENT_DATA',
      explanation: 'Could not train multivariate isolation forest on available samples.',
    };
  }

  const result = iForest.score(currentVector);

  // Identify top contributing parameters (largest absolute standardized deviation)
  const deviations = paramKeys.map((k, idx) => ({
    key: k,
    absDev: Math.abs(currentVector[idx]),
  }));
  deviations.sort((a, b) => b.absDev - a.absDev);
  const contributing = deviations.filter((d) => d.absDev >= 2.0).map((d) => d.key);

  return {
    isAnomaly: result.isAnomaly,
    score: result.anomalyScore,
    parametersAnalyzed: paramKeys,
    contributingParameters: contributing.length > 0 ? contributing : [deviations[0].key],
    sampleCount: validHistory.length,
    status: 'EVALUATED',
    explanation: result.isAnomaly
      ? `Multivariate combination of [${paramKeys.join(', ')}] deviates from normal correlation structure (score ${result.anomalyScore}). Top factor: ${deviations[0].key}.`
      : `Synchronized parameters [${paramKeys.join(', ')}] conform to expected multi-parameter baseline (score ${result.anomalyScore}).`,
  };
}
