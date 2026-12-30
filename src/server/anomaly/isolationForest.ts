/**
 * Pure TypeScript Isolation Forest (iForest) Implementation.
 * Runs in-process on Node.js without external Python or native C++ dependencies.
 * Deterministic PRNG ensures reproducible scoring and testing.
 */

class SeededRandom {
  private state: number;

  constructor(seed = 42) {
    this.state = seed % 2147483647;
    if (this.state <= 0) this.state += 2147483646;
  }

  next(): number {
    this.state = (this.state * 16807) % 2147483647;
    return (this.state - 1) / 2147483646;
  }
}

interface IsolationTreeNode {
  splitFeature?: number;
  splitValue?: number;
  minVal?: number;
  maxVal?: number;
  left?: IsolationTreeNode;
  right?: IsolationTreeNode;
  size?: number; // size at leaf
}

export interface IsolationForestConfig {
  nTrees: number;
  subsampleSize: number;
  minTrainingSamples: number;
  anomalyThreshold: number; // typically 0.60 to 0.70
  randomSeed?: number;
}

export const DEFAULT_IFOREST_CONFIG: IsolationForestConfig = {
  nTrees: 100,
  subsampleSize: 128,
  minTrainingSamples: 30,
  anomalyThreshold: 0.62,
  randomSeed: 1337,
};

// Euler-Mascheroni constant
const EULER_MASCHERONI = 0.5772156649;

function averagePathLengthC(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + EULER_MASCHERONI) - (2 * (n - 1)) / n;
}

export class IsolationForestModel {
  private trees: IsolationTreeNode[] = [];
  private config: IsolationForestConfig;
  private subsampleSizeActual = 128;
  private cFactor = 1;
  private isTrained = false;

  constructor(config: Partial<IsolationForestConfig> = {}) {
    this.config = { ...DEFAULT_IFOREST_CONFIG, ...config };
  }

  public train(data: number[][]): boolean {
    if (data.length < this.config.minTrainingSamples) {
      this.isTrained = false;
      return false;
    }

    const rng = new SeededRandom(this.config.randomSeed ?? 1337);
    this.subsampleSizeActual = Math.min(this.config.subsampleSize, data.length);
    this.cFactor = averagePathLengthC(this.subsampleSizeActual);
    const maxDepth = Math.ceil(Math.log2(Math.max(2, this.subsampleSizeActual)));

    this.trees = [];
    for (let t = 0; t < this.config.nTrees; t++) {
      // Subsample data
      const sample = this.getRandomSubsample(data, this.subsampleSizeActual, rng);
      const tree = this.buildTree(sample, 0, maxDepth, rng);
      this.trees.push(tree);
    }

    this.isTrained = true;
    return true;
  }

  private getRandomSubsample(data: number[][], size: number, rng: SeededRandom): number[][] {
    const indices = Array.from({ length: data.length }, (_, i) => i);
    // Fisher-Yates partial shuffle
    for (let i = 0; i < size; i++) {
      const j = i + Math.floor(rng.next() * (indices.length - i));
      const tmp = indices[i];
      indices[i] = indices[j];
      indices[j] = tmp;
    }
    return indices.slice(0, size).map((idx) => data[idx]);
  }

  private buildTree(data: number[][], currentDepth: number, maxDepth: number, rng: SeededRandom): IsolationTreeNode {
    if (currentDepth >= maxDepth || data.length <= 1) {
      return { size: data.length };
    }

    const numFeatures = data[0].length;
    const featureIdx = Math.floor(rng.next() * numFeatures);

    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const row of data) {
      const val = row[featureIdx];
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }

    if (minVal === maxVal) {
      return { size: data.length };
    }

    const splitVal = minVal + rng.next() * (maxVal - minVal);
    const leftData = data.filter((row) => row[featureIdx] < splitVal);
    const rightData = data.filter((row) => row[featureIdx] >= splitVal);

    if (leftData.length === 0 || rightData.length === 0) {
      return { size: data.length };
    }

    return {
      splitFeature: featureIdx,
      splitValue: splitVal,
      minVal,
      maxVal,
      left: this.buildTree(leftData, currentDepth + 1, maxDepth, rng),
      right: this.buildTree(rightData, currentDepth + 1, maxDepth, rng),
    };
  }

  private computePathLength(node: IsolationTreeNode, sample: number[], currentDepth: number): number {
    if (!node.left || !node.right || node.splitFeature === undefined || node.splitValue === undefined) {
      const leafSize = node.size ?? 1;
      return currentDepth + averagePathLengthC(leafSize);
    }

    const val = sample[node.splitFeature];
    // If the sample value lies outside the training bounding box of this node, it is isolated in 1 cut
    if (node.minVal !== undefined && node.maxVal !== undefined) {
      if (val < node.minVal || val > node.maxVal) {
        return currentDepth + 1;
      }
    }

    if (val < node.splitValue) {
      return this.computePathLength(node.left, sample, currentDepth + 1);
    } else {
      return this.computePathLength(node.right, sample, currentDepth + 1);
    }
  }

  public score(sample: number[]): { anomalyScore: number; isAnomaly: boolean; isReady: boolean } {
    if (!this.isTrained || this.trees.length === 0 || this.cFactor <= 0) {
      return { anomalyScore: 0, isAnomaly: false, isReady: false };
    }

    let totalPathLength = 0;
    for (const tree of this.trees) {
      totalPathLength += this.computePathLength(tree, sample, 0);
    }
    const avgPathLength = totalPathLength / this.trees.length;

    // s(x, n) = 2 ^ (- E(h(x)) / c(n))
    const score = Math.pow(2, -avgPathLength / this.cFactor);

    return {
      anomalyScore: Number(score.toFixed(4)),
      isAnomaly: score >= this.config.anomalyThreshold,
      isReady: true,
    };
  }
}

/**
 * Feature extractor for environmental series.
 * Produces normalized feature vectors:
 * [0] standardized baseline deviation
 * [1] rate of change vs prior observation
 * [2] local variability ratio (sample window stdDev / baseline scale)
 * [3] deviation from rolling median
 */
export function extractAnomalyFeatures(
  values: number[],
  targetIndex: number,
  baselineMedian: number,
  baselineScale: number,
): number[] {
  const currentVal = values[targetIndex];
  const scale = Math.max(1e-4, baselineScale);

  // 1. Standardized baseline deviation
  const f0 = (currentVal - baselineMedian) / scale;

  // 2. Rate of change vs prior reading
  const prevVal = targetIndex > 0 ? values[targetIndex - 1] : currentVal;
  const f1 = (currentVal - prevVal) / scale;

  // 3. Local variability across last 5 readings
  const localWindow = values.slice(Math.max(0, targetIndex - 4), targetIndex + 1);
  const localMean = localWindow.reduce((a, b) => a + b, 0) / localWindow.length;
  const localVar =
    localWindow.reduce((acc, v) => acc + Math.pow(v - localMean, 2), 0) / Math.max(1, localWindow.length - 1);
  const f2 = Math.sqrt(localVar) / scale;

  // 4. Deviation from local mean
  const f3 = (currentVal - localMean) / scale;

  return [f0, f1, f2, f3];
}
