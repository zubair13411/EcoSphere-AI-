export interface SensorHealthFinding {
  isStuck: boolean;
  stuckConsecutiveCount: number;
  isDrift: boolean;
  driftMagnitude: number;
  driftDirection: 'UPWARD' | 'DOWNWARD' | 'NONE';
  isSpike: boolean;
  spikeMagnitude: number;
  isExcessiveNoise: boolean;
  noiseRatio: number;
  diagnostics: string[];
}

export function evaluateSensorHealth(
  historicalValues: number[],
  currentValue: number,
  expectedIntervalSeconds = 300,
): SensorHealthFinding {
  const allValues = [...historicalValues, currentValue].filter(
    (v) => typeof v === 'number' && !Number.isNaN(v) && Number.isFinite(v),
  );

  const diagnostics: string[] = [];

  if (allValues.length < 5) {
    return {
      isStuck: false,
      stuckConsecutiveCount: 0,
      isDrift: false,
      driftMagnitude: 0,
      driftDirection: 'NONE',
      isSpike: false,
      spikeMagnitude: 0,
      isExcessiveNoise: false,
      noiseRatio: 1,
      diagnostics: ['Insufficient readings for complete sensor health analysis (need at least 5)'],
    };
  }

  // 1. Stuck Sensor Detection (>= 8 consecutive identical readings when baseline historically had variance)
  let stuckCount = 1;
  const lastVal = allValues[allValues.length - 1];
  for (let i = allValues.length - 2; i >= 0; i--) {
    if (Math.abs(allValues[i] - lastVal) < 1e-9) {
      stuckCount++;
    } else {
      break;
    }
  }

  const isStuck = stuckCount >= 8;
  if (isStuck) {
    diagnostics.push(`Sensor appears stuck: ${stuckCount} consecutive identical readings (${lastVal})`);
  }

  // 2. Sudden Isolated Spike Detection
  // Current reading has large absolute jump vs previous, but previous 3 readings were stable
  let isSpike = false;
  let spikeMagnitude = 0;
  if (allValues.length >= 4) {
    const prev1 = allValues[allValues.length - 2];
    const prev2 = allValues[allValues.length - 3];
    const prev3 = allValues[allValues.length - 4];
    const prevLocalVar = Math.max(
      Math.abs(prev1 - prev2),
      Math.abs(prev2 - prev3),
    );
    const jump = Math.abs(currentValue - prev1);
    const baselineScale = Math.max(0.5, Math.abs(prev1) * 0.1);

    if (jump > baselineScale * 3 && jump > Math.max(0.5, prevLocalVar * 4)) {
      isSpike = true;
      spikeMagnitude = jump;
      diagnostics.push(`Isolated sudden spike detected: jump of ${jump.toFixed(2)} vs prior reading ${prev1.toFixed(2)}`);
    }
  }

  // 3. Sensor Drift Detection (Persistent progressive divergence over recent window)
  let isDrift = false;
  let driftMagnitude = 0;
  let driftDirection: 'UPWARD' | 'DOWNWARD' | 'NONE' = 'NONE';
  if (allValues.length >= 6) {
    const recent = allValues.slice(-6);
    let monoUp = true;
    let monoDown = true;
    for (let i = 1; i < recent.length; i++) {
      if (recent[i] <= recent[i - 1]) monoUp = false;
      if (recent[i] >= recent[i - 1]) monoDown = false;
    }
    const totalDelta = recent[recent.length - 1] - recent[0];
    const avgStep = Math.abs(totalDelta) / (recent.length - 1);
    if ((monoUp || monoDown) && avgStep > 0.05) {
      isDrift = true;
      driftMagnitude = Math.abs(totalDelta);
      driftDirection = monoUp ? 'UPWARD' : 'DOWNWARD';
      diagnostics.push(`Gradual monotonic drift detected: ${driftDirection.toLowerCase()} shift of ${driftMagnitude.toFixed(2)}`);
    } else if (allValues.length >= 14) {
      const firstHalf = allValues.slice(0, Math.floor(allValues.length / 2));
      const secondHalf = allValues.slice(Math.floor(allValues.length / 2));
      const mean1 = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
      const mean2 = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;
      const diff = mean2 - mean1;
      const scale = Math.max(1e-3, Math.abs(mean1) * 0.15);

      if (Math.abs(diff) >= scale) {
        isDrift = true;
        driftMagnitude = Math.abs(diff);
        driftDirection = diff > 0 ? 'UPWARD' : 'DOWNWARD';
        diagnostics.push(`Gradual drift detected: ${driftDirection.toLowerCase()} shift of ${driftMagnitude.toFixed(2)} over observation window`);
      }
    }
  }

  // 4. Excessive Sensor Noise (Recent standard deviation > 3x historical)
  let isExcessiveNoise = false;
  let noiseRatio = 1;
  if (allValues.length >= 16) {
    const older = allValues.slice(0, allValues.length - 8);
    const recent = allValues.slice(allValues.length - 8);

    const calcStd = (arr: number[]) => {
      const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
      const v = arr.reduce((acc, x) => acc + Math.pow(x - mean, 2), 0) / Math.max(1, arr.length - 1);
      return Math.sqrt(v);
    };

    const stdOlder = Math.max(1e-4, calcStd(older));
    const stdRecent = calcStd(recent);
    noiseRatio = Number((stdRecent / stdOlder).toFixed(2));

    if (noiseRatio >= 3.0 && stdRecent > 0.5) {
      isExcessiveNoise = true;
      diagnostics.push(`Excessive noise detected: short-term standard deviation is ${noiseRatio}x higher than historical baseline`);
    }
  }

  return {
    isStuck,
    stuckConsecutiveCount: stuckCount,
    isDrift,
    driftMagnitude,
    driftDirection,
    isSpike,
    spikeMagnitude,
    isExcessiveNoise,
    noiseRatio,
    diagnostics,
  };
}
