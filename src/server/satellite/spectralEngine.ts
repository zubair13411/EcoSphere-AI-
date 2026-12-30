import {
  buildAoiRasterInclusionMask,
  encodeFloat32GeoTiff,
  encodeRgbaToPng,
  type DecodedGeoTiffRaster,
} from './rasterGeoUtils';
import type {
  CloudMaskCoverageStats,
  CloudMaskPolicy,
  CompositeStrategy,
  HistogramBin,
  ImageryProductMode,
  NormalizedAoi,
  SatelliteRunStatus,
  Sentinel2BandMeta,
  SinglePeriodIndexAnalysis,
  SpectralIndexStatistics,
  SpectralIndexType,
  SurfaceCoverProxyCategory,
} from './satelliteTypes';
import { COPERNICUS_ATTRIBUTION } from './copernicusClient';

export const SENTINEL2_L2A_BANDS: Record<string, Sentinel2BandMeta> = {
  B02: {
    code: 'B02',
    commonName: 'Blue',
    centralWavelengthNm: 490,
    nativeResolutionM: 10,
    description: 'Visible blue surface reflectance (water scattering, true-color)',
  },
  B03: {
    code: 'B03',
    commonName: 'Green',
    centralWavelengthNm: 560,
    nativeResolutionM: 10,
    description: 'Visible green surface reflectance (McFeeters NDWI, Xu MNDWI)',
  },
  B04: {
    code: 'B04',
    commonName: 'Red',
    centralWavelengthNm: 665,
    nativeResolutionM: 10,
    description: 'Visible red surface reflectance (chlorophyll absorption, NDVI)',
  },
  B08: {
    code: 'B08',
    commonName: 'NIR',
    centralWavelengthNm: 842,
    nativeResolutionM: 10,
    description: 'Near-infrared surface reflectance (vegetation vigor, water absorption)',
  },
  B11: {
    code: 'B11',
    commonName: 'SWIR-1',
    centralWavelengthNm: 1610,
    nativeResolutionM: 20,
    description: 'Short-wave infrared 1 reflectance (built-up separation, moisture, MNDWI)',
  },
  SCL: {
    code: 'SCL',
    commonName: 'Scene Classification Layer',
    centralWavelengthNm: 0,
    nativeResolutionM: 20,
    description: 'ESA Sen2Cor L2A cloud, cloud shadow, water, vegetation, snow/ice mask (0..11)',
  },
};

export interface SpectralIndexSpec {
  id: SpectralIndexType;
  label: string;
  formula: string;
  citation: string;
  bands: string[];
  nativeBandResolutionsM: Record<string, number>;
  effectiveResolutionM: 10 | 20;
  useCase: string;
  interpretationGuide: string[];
}

export const SPECTRAL_INDEX_SPECS: Record<SpectralIndexType, SpectralIndexSpec> = {
  NDVI: {
    id: 'NDVI',
    label: 'Normalized Difference Vegetation Index',
    formula: '(B08 - B04) / (B08 + B04)',
    citation: 'Rouse et al. (1974)',
    bands: ['B08', 'B04'],
    nativeBandResolutionsM: { B08: 10, B04: 10 },
    effectiveResolutionM: 10,
    useCase: 'Vegetation photosynthetic density and canopy vigor indicator.',
    interpretationGuide: [
      'Values < 0.0 typically indicate water bodies, bare rock, or clouds/shadow.',
      '0.1 to 0.25 indicates sparse vegetation, fallow soil, or urban mixes.',
      '0.25 to 0.5 indicates moderate herbaceous or shrub vegetation.',
      '> 0.5 indicates dense healthy green canopy.',
    ],
  },
  NDWI: {
    id: 'NDWI',
    label: 'Normalized Difference Water Index (McFeeters)',
    formula: '(B03 - B08) / (B03 + B08)',
    citation: 'McFeeters (1996)',
    bands: ['B03', 'B08'],
    nativeBandResolutionsM: { B03: 10, B08: 10 },
    effectiveResolutionM: 10,
    useCase: 'Open surface-water extent mapping (note: can mix with bright urban rooftops).',
    interpretationGuide: [
      '> 0.1 to 0.2 generally indicates open surface water.',
      'Bright built-up surfaces may exhibit weak positive NDWI — cross-check with MNDWI.',
      'Reflects optical surface-water extent only; never measures dissolved chemical pollutants.',
    ],
  },
  MNDWI: {
    id: 'MNDWI',
    label: 'Modified Normalized Difference Water Index (Xu)',
    formula: '(B03 - B11) / (B03 + B11)',
    citation: 'Xu (2006)',
    bands: ['B03', 'B11'],
    nativeBandResolutionsM: { B03: 10, B11: 20 },
    effectiveResolutionM: 20,
    useCase: 'Surface-water extent with suppressed built-up urban noise using 20m SWIR-1.',
    interpretationGuide: [
      '> 0.05 to 0.2 strongly separates open water from urban concrete and soil.',
      'Effective spatial resolution is 20m due to Sentinel-2 B11 native 20m GSD.',
      'Narrow urban canals (<20m) suffer sub-pixel mixing with bank edges.',
    ],
  },
  NDBI: {
    id: 'NDBI',
    label: 'Normalized Difference Built-up Index',
    formula: '(B11 - B08) / (B11 + B08)',
    citation: 'Zha et al. (2003)',
    bands: ['B11', 'B08'],
    nativeBandResolutionsM: { B11: 20, B08: 10 },
    effectiveResolutionM: 20,
    useCase: 'Impervious urban surfaces and dry bare soil proxy.',
    interpretationGuide: [
      '> 0.0 often coincides with impervious built-up materials or dry fallow soil.',
      'Cannot distinguish urban concrete from dry harvested barren fields without context.',
      'Effective resolution is 20m (SWIR-1 B11 is 20m native).',
    ],
  },
  NDMI: {
    id: 'NDMI',
    label: 'Normalized Difference Moisture Index',
    formula: '(B08 - B11) / (B08 + B11)',
    citation: 'Gao (1996)',
    bands: ['B08', 'B11'],
    nativeBandResolutionsM: { B08: 10, B11: 20 },
    effectiveResolutionM: 20,
    useCase: 'Vegetation canopy water content and surface moisture proxy.',
    interpretationGuide: [
      'Higher values (> 0.2) reflect hydrated canopy or moist soil/wetland margins.',
      'Drops during drought stress or dry barren transition.',
      'Effective resolution is 20m (SWIR-1 B11 is 20m native).',
    ],
  },
};

export const UNMEASURED_WATER_CHEMISTRY = [
  'pH',
  'dissolved oxygen (DO)',
  'biochemical / chemical oxygen demand (BOD / COD)',
  'heavy metals',
  'synthetic chemical toxins',
  'microbial pathogens',
];

export interface ValidatedPixelGrid {
  width: number;
  height: number;
  aoiInclusion: Uint8Array;
  clearMask: Uint8Array; // 1 = clear & inside AOI & valid dataMask
  sclArray: Uint8Array;
  b02: Float32Array;
  b03: Float32Array;
  b04: Float32Array;
  b08: Float32Array;
  b11: Float32Array;
  dataMask: Float32Array;
  coverage: CloudMaskCoverageStats;
}

/**
 * Evaluates ESA Sen2Cor Scene Classification Layer (SCL) + Sentinel Hub dataMask
 * + polygon boundary mask to rigorously separate valid clear pixels from clouds/shadows/nodata.
 */
export function buildValidatedPixelGrid(
  raster: DecodedGeoTiffRaster,
  aoi: NormalizedAoi,
  policy: CloudMaskPolicy = {},
): ValidatedPixelGrid {
  if (raster.bands.length < 7) {
    throw new Error(
      `Expected 7-band Sentinel-2 L2A GeoTIFF (B02,B03,B04,B08,B11,SCL,dataMask), received ${raster.bands.length} band(s).`,
    );
  }

  const { width, height, bands } = raster;
  const [b02, b03, b04, b08, b11, sclFloat, dataMask] = bands;
  const totalPixels = width * height;
  const aoiInclusion = buildAoiRasterInclusionMask(aoi, width, height);
  const clearMask = new Uint8Array(totalPixels);
  const sclArray = new Uint8Array(totalPixels);

  const excludedClasses = new Set<number>([0, 1, 3, 8, 9, 10, 11]);
  if (policy.excludeDarkAreaPixels) excludedClasses.add(2);
  if (policy.excludeUnclassifiedPixels) excludedClasses.add(7);

  let totalAoiPixels = 0;
  let validPixels = 0;
  let maskedCloudShadowPixels = 0;
  let maskedSnowIcePixels = 0;
  let noDataPixels = 0;

  for (let i = 0; i < totalPixels; i++) {
    if (aoiInclusion[i] === 0) continue;
    totalAoiPixels += 1;

    const dm = dataMask[i];
    const sclCode = Number.isFinite(sclFloat[i]) ? Math.max(0, Math.min(11, Math.round(sclFloat[i]))) : 0;
    sclArray[i] = sclCode;

    const bandsFinite =
      Number.isFinite(b02[i]) &&
      Number.isFinite(b03[i]) &&
      Number.isFinite(b04[i]) &&
      Number.isFinite(b08[i]) &&
      Number.isFinite(b11[i]);

    if (!Number.isFinite(dm) || dm < 0.5 || !bandsFinite || sclCode === 0 || sclCode === 1) {
      noDataPixels += 1;
      continue;
    }

    if (sclCode === 11) {
      maskedSnowIcePixels += 1;
      continue;
    }

    if (excludedClasses.has(sclCode)) {
      maskedCloudShadowPixels += 1;
      continue;
    }

    clearMask[i] = 1;
    validPixels += 1;
  }

  const minValidCoverageThresholdPercent = Math.min(
    95,
    Math.max(1, policy.minValidCoveragePercent ?? 15),
  );
  const validCoveragePercent = totalAoiPixels > 0 ? (validPixels / totalAoiPixels) * 100 : 0;
  const aoiCloudShadowPercent =
    totalAoiPixels > 0 ? (maskedCloudShadowPixels / totalAoiPixels) * 100 : 100;

  return {
    width,
    height,
    aoiInclusion,
    clearMask,
    sclArray,
    b02,
    b03,
    b04,
    b08,
    b11,
    dataMask,
    coverage: {
      totalAoiPixels,
      validPixels,
      maskedCloudShadowPixels,
      maskedSnowIcePixels,
      noDataPixels,
      validCoveragePercent: Number(validCoveragePercent.toFixed(2)),
      aoiCloudShadowPercent: Number(aoiCloudShadowPercent.toFixed(2)),
      insufficientClearObservations:
        validPixels === 0 || validCoveragePercent < minValidCoverageThresholdPercent,
      minValidCoverageThresholdPercent,
      excludedSclClasses: Array.from(excludedClasses).sort((a, b) => a - b),
    },
  };
}

function medianOfSorted(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Multi-date raster compositing (`MEDIAN` or `LEAST_CLOUDY`).
 * Excludes cloudy/shadowed/nodata pixels per pixel before compositing so cloud contamination
 * does not leak into multi-date baselines.
 */
export function aggregateMultiBandRasters(
  stacks: DecodedGeoTiffRaster[],
  aoi: NormalizedAoi,
  strategy: CompositeStrategy,
  policy: CloudMaskPolicy = {},
): DecodedGeoTiffRaster {
  if (stacks.length === 0) {
    throw new Error('Cannot build satellite composite from empty raster array.');
  }
  if (stacks.length === 1 || strategy === 'SINGLE_SCENE') {
    return stacks[0];
  }

  const ref = stacks[0];
  const { width, height } = ref;
  const totalPixels = width * height;
  for (const s of stacks) {
    if (s.width !== width || s.height !== height || s.bands.length < 7) {
      throw new Error('All rasters in a multi-date composite must share exact grid dimensions and 7 bands.');
    }
  }

  const grids = stacks.map((s) => buildValidatedPixelGrid(s, aoi, policy));
  const outBands = Array.from({ length: 7 }, () => new Float32Array(totalPixels));

  if (strategy === 'LEAST_CLOUDY') {
    const orderedIdx = grids
      .map((g, idx) => ({ idx, validPct: g.coverage.validCoveragePercent }))
      .sort((a, b) => b.validPct - a.validPct)
      .map((x) => x.idx);

    for (let i = 0; i < totalPixels; i++) {
      let chosenIdx = orderedIdx[0];
      for (const idx of orderedIdx) {
        if (grids[idx].clearMask[i] === 1) {
          chosenIdx = idx;
          break;
        }
      }
      const srcBands = stacks[chosenIdx].bands;
      for (let b = 0; b < 7; b++) {
        outBands[b][i] = srcBands[b][i];
      }
      if (grids[chosenIdx].clearMask[i] === 0 && grids[chosenIdx].aoiInclusion[i] === 1) {
        outBands[6][i] = 0; // Preserve masked status
      }
    }
    return { width, height, samplesPerPixel: 7, bands: outBands, bbox: ref.bbox };
  }

  // MEDIAN composite across valid clear dates at each pixel
  const bandBuffers: number[][] = [[], [], [], [], []];
  for (let i = 0; i < totalPixels; i++) {
    for (let b = 0; b < 5; b++) bandBuffers[b].length = 0;
    let firstValidScl = 0;
    let validCount = 0;

    for (let sIdx = 0; sIdx < stacks.length; sIdx++) {
      if (grids[sIdx].clearMask[i] === 1) {
        validCount += 1;
        if (firstValidScl === 0) {
          firstValidScl = grids[sIdx].sclArray[i];
        }
        for (let b = 0; b < 5; b++) {
          bandBuffers[b].push(stacks[sIdx].bands[b][i]);
        }
      }
    }

    if (validCount > 0) {
      for (let b = 0; b < 5; b++) {
        bandBuffers[b].sort((a, c) => a - c);
        outBands[b][i] = medianOfSorted(bandBuffers[b]);
      }
      outBands[5][i] = firstValidScl;
      outBands[6][i] = 1;
    } else {
      for (let b = 0; b < 5; b++) outBands[b][i] = 0;
      outBands[5][i] = grids[0].sclArray[i];
      outBands[6][i] = 0;
    }
  }

  return { width, height, samplesPerPixel: 7, bands: outBands, bbox: ref.bbox };
}

function safeNormalizedDiff(a: number, b: number): number {
  const num = a - b;
  const den = a + b;
  if (!Number.isFinite(num) || !Number.isFinite(den) || Math.abs(den) < 1e-6) {
    return NaN;
  }
  const val = num / den;
  if (!Number.isFinite(val)) return NaN;
  return Math.max(-1, Math.min(1, val));
}

export function computeSpectralIndexGrid(
  grid: ValidatedPixelGrid,
  indexType: SpectralIndexType,
): Float32Array {
  const n = grid.width * grid.height;
  const out = new Float32Array(n);
  out.fill(NaN);

  for (let i = 0; i < n; i++) {
    if (grid.clearMask[i] !== 1) continue;
    let val = NaN;
    switch (indexType) {
      case 'NDVI':
        val = safeNormalizedDiff(grid.b08[i], grid.b04[i]);
        break;
      case 'NDWI':
        val = safeNormalizedDiff(grid.b03[i], grid.b08[i]);
        break;
      case 'MNDWI':
        val = safeNormalizedDiff(grid.b03[i], grid.b11[i]);
        break;
      case 'NDBI':
        val = safeNormalizedDiff(grid.b11[i], grid.b08[i]);
        break;
      case 'NDMI':
        val = safeNormalizedDiff(grid.b08[i], grid.b11[i]);
        break;
    }
    out[i] = val;
  }
  return out;
}

export function summarizeIndexArray(
  indexType: SpectralIndexType,
  values: Float32Array,
): SpectralIndexStatistics {
  const spec = SPECTRAL_INDEX_SPECS[indexType];
  const valid: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (Number.isFinite(values[i])) {
      valid.push(values[i]);
    }
  }

  const binCount = 10;
  const binCounts = new Array<number>(binCount).fill(0);
  for (const v of valid) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor(((v + 1) / 2) * binCount)));
    binCounts[idx] += 1;
  }

  const histogram: HistogramBin[] = binCounts.map((count, idx) => ({
    binStart: Number((-1 + idx * 0.2).toFixed(1)),
    binEnd: Number((-0.8 + idx * 0.2).toFixed(1)),
    count,
    percentOfValid: valid.length > 0 ? Number(((count / valid.length) * 100).toFixed(2)) : 0,
  }));

  if (valid.length === 0) {
    return {
      indexType,
      formula: `${spec.formula} [${spec.citation}]`,
      bandsUsed: spec.bands,
      nativeBandResolutionsM: spec.nativeBandResolutionsM,
      effectiveResolutionM: spec.effectiveResolutionM,
      unit: 'dimensionless_index',
      validPixelCount: 0,
      min: null,
      max: null,
      mean: null,
      median: null,
      stdDev: null,
      p10: null,
      p25: null,
      p75: null,
      p90: null,
      histogram,
    };
  }

  valid.sort((a, b) => a - b);
  const quantile = (q: number) => {
    const pos = q * (valid.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    const frac = pos - lo;
    return valid[lo] * (1 - frac) + valid[hi] * frac;
  };

  let sum = 0;
  for (const v of valid) sum += v;
  const mean = sum / valid.length;
  let sqDiff = 0;
  for (const v of valid) sqDiff += (v - mean) ** 2;
  const stdDev = Math.sqrt(sqDiff / valid.length);
  const round4 = (v: number) => Number(v.toFixed(4));

  return {
    indexType,
    formula: `${spec.formula} [${spec.citation}]`,
    bandsUsed: spec.bands,
    nativeBandResolutionsM: spec.nativeBandResolutionsM,
    effectiveResolutionM: spec.effectiveResolutionM,
    unit: 'dimensionless_index',
    validPixelCount: valid.length,
    min: round4(valid[0]),
    max: round4(valid[valid.length - 1]),
    mean: round4(mean),
    median: round4(medianOfSorted(valid)),
    stdDev: round4(stdDev),
    p10: round4(quantile(0.1)),
    p25: round4(quantile(0.25)),
    p75: round4(quantile(0.75)),
    p90: round4(quantile(0.9)),
    histogram,
  };
}

export function computeSurfaceCoverProxies(
  grid: ValidatedPixelGrid,
  aoi: NormalizedAoi,
  ndviGrid: Float32Array,
  ndwiGrid: Float32Array,
  mndwiGrid: Float32Array,
  ndbiGrid: Float32Array,
): SurfaceCoverProxyCategory[] {
  const totalAoiPixels = Math.max(1, grid.coverage.totalAoiPixels);
  const pixelAreaM2 = aoi.geodesicAreaM2 / totalAoiPixels;

  let waterCount = 0;
  let denseVegCount = 0;
  let modVegCount = 0;
  let builtBareCount = 0;
  let otherCount = 0;
  let validCount = 0;

  const n = grid.width * grid.height;
  for (let i = 0; i < n; i++) {
    if (grid.clearMask[i] !== 1) continue;
    const ndvi = ndviGrid[i];
    const ndwi = ndwiGrid[i];
    const mndwi = mndwiGrid[i];
    const ndbi = ndbiGrid[i];
    if (!Number.isFinite(ndvi) || !Number.isFinite(mndwi)) continue;

    validCount += 1;
    if (mndwi > 0.05 || (Number.isFinite(ndwi) && ndwi > 0.1 && ndvi < 0.1)) {
      waterCount += 1;
    } else if (ndvi >= 0.45) {
      denseVegCount += 1;
    } else if (ndvi >= 0.2) {
      modVegCount += 1;
    } else if (Number.isFinite(ndbi) && ndbi > 0.0) {
      builtBareCount += 1;
    } else {
      otherCount += 1;
    }
  }

  const mkRow = (
    category: SurfaceCoverProxyCategory['category'],
    label: string,
    pixelCount: number,
    ruleSummary: string,
  ): SurfaceCoverProxyCategory => {
    const areaM2 = pixelCount * pixelAreaM2;
    return {
      category,
      label,
      classificationMethod: 'SPECTRAL_LAND_COVER_PROXY',
      pixelCount,
      areaM2: Number(areaM2.toFixed(1)),
      areaHa: Number((areaM2 / 10_000).toFixed(4)),
      areaKm2: Number((areaM2 / 1_000_000).toFixed(6)),
      percentOfValidPixels: validCount > 0 ? Number(((pixelCount / validCount) * 100).toFixed(2)) : 0,
      ruleSummary,
    };
  };

  return [
    mkRow(
      'SURFACE_WATER_CANDIDATE',
      'Surface Water Candidate',
      waterCount,
      'MNDWI > 0.05 or (NDWI > 0.10 and NDVI < 0.10)',
    ),
    mkRow(
      'DENSE_VEGETATION_CANDIDATE',
      'Dense Vegetation Canopy Proxy',
      denseVegCount,
      'Clear non-water pixel with NDVI >= 0.45',
    ),
    mkRow(
      'MODERATE_VEGETATION_CANDIDATE',
      'Sparse / Moderate Vegetation Proxy',
      modVegCount,
      'Clear non-water pixel with 0.20 <= NDVI < 0.45',
    ),
    mkRow(
      'BARE_OR_BUILT_UP_PROXY',
      'Built-up / Bare Surface Proxy',
      builtBareCount,
      'Clear pixel with NDVI < 0.20 and NDBI > 0.00',
    ),
    mkRow(
      'OTHER_CLEAR_SURFACE',
      'Other Clear Surface / Shadowed Terrain',
      otherCount,
      'Clear pixel outside water, vegetation, and positive NDBI thresholds',
    ),
  ];
}

/* ==========================================================================
   Visualization PNG Renderers (True-Color, False-Color, Indices, SCL Mask)
   ========================================================================== */

function stretchReflectance(v: number, gain = 2.8): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  const gamma = Math.pow(Math.min(1, v * gain), 1 / 1.35);
  return Math.max(0, Math.min(255, Math.round(gamma * 255)));
}

function interpolatePalette(
  value: number,
  stops: Array<[number, [number, number, number]]>,
): [number, number, number] {
  if (value <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [v1, c1] = stops[i - 1];
    const [v2, c2] = stops[i];
    if (value <= v2) {
      const t = (value - v1) / Math.max(1e-6, v2 - v1);
      return [
        Math.round(c1[0] + (c2[0] - c1[0]) * t),
        Math.round(c1[1] + (c2[1] - c1[1]) * t),
        Math.round(c1[2] + (c2[2] - c1[2]) * t),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

const INDEX_PALETTES: Record<SpectralIndexType, Array<[number, [number, number, number]]>> = {
  NDVI: [
    [-0.4, [37, 99, 235]],   // water/blue
    [0.0, [146, 118, 92]],   // bare brown
    [0.2, [217, 198, 121]],  // sparse tan
    [0.45, [101, 163, 13]],  // moderate green
    [0.8, [20, 83, 45]],     // dense canopy
  ],
  NDWI: [
    [-0.6, [120, 53, 15]],   // dry land
    [-0.1, [203, 213, 225]], // soil/urban
    [0.1, [56, 189, 248]],   // shallow/edge water
    [0.45, [29, 78, 216]],   // deep open water
    [0.8, [30, 58, 138]],
  ],
  MNDWI: [
    [-0.6, [124, 45, 18]],
    [-0.05, [203, 213, 225]],
    [0.1, [34, 211, 238]],
    [0.45, [2, 132, 199]],
    [0.8, [12, 74, 110]],
  ],
  NDBI: [
    [-0.5, [21, 128, 61]],   // vegetated/water
    [-0.05, [226, 232, 240]],
    [0.15, [245, 158, 11]],  // moderate built-up
    [0.45, [220, 38, 38]],   // intense urban/bare
  ],
  NDMI: [
    [-0.5, [180, 83, 9]],    // dry stressed
    [0.0, [253, 230, 138]],  // low moisture
    [0.25, [52, 211, 153]],  // hydrated canopy
    [0.6, [4, 120, 87]],     // wet/high moisture
  ],
};

const SCL_COLORS: Record<number, [number, number, number]> = {
  0: [30, 41, 59],     // No data
  1: [239, 68, 68],    // Saturated/defective
  2: [71, 85, 105],    // Dark area
  3: [100, 116, 139],  // Cloud shadow
  4: [22, 163, 74],    // Vegetation
  5: [217, 119, 6],    // Not vegetated
  6: [37, 99, 235],    // Water
  7: [148, 163, 184],  // Unclassified
  8: [203, 213, 225],  // Medium prob cloud
  9: [248, 250, 252],  // High prob cloud
  10: [186, 230, 253], // Thin cirrus
  11: [103, 232, 249], // Snow/ice
};

export function renderProductPng(
  grid: ValidatedPixelGrid,
  mode: Exclude<ImageryProductMode, 'CHANGE_MAP'>,
): Buffer {
  const { width, height } = grid;
  const n = width * height;
  const rgba = new Uint8ClampedArray(n * 4);

  let indexValues: Float32Array | null = null;
  if (mode === 'NDVI' || mode === 'NDWI' || mode === 'MNDWI' || mode === 'NDBI' || mode === 'NDMI') {
    indexValues = computeSpectralIndexGrid(grid, mode);
  }

  for (let i = 0; i < n; i++) {
    const px = i * 4;
    if (grid.aoiInclusion[i] === 0) {
      rgba[px + 3] = 0;
      continue;
    }

    if (mode === 'TRUE_COLOR') {
      if (grid.dataMask[i] < 0.5) {
        rgba[px + 3] = 0;
        continue;
      }
      rgba[px] = stretchReflectance(grid.b04[i]);
      rgba[px + 1] = stretchReflectance(grid.b03[i]);
      rgba[px + 2] = stretchReflectance(grid.b02[i]);
      rgba[px + 3] = 255;
    } else if (mode === 'FALSE_COLOR') {
      if (grid.dataMask[i] < 0.5) {
        rgba[px + 3] = 0;
        continue;
      }
      rgba[px] = stretchReflectance(grid.b08[i]); // NIR -> Red
      rgba[px + 1] = stretchReflectance(grid.b04[i]); // Red -> Green
      rgba[px + 2] = stretchReflectance(grid.b03[i]); // Green -> Blue
      rgba[px + 3] = 255;
    } else if (mode === 'SCL_MASK') {
      const rgb = SCL_COLORS[grid.sclArray[i]] ?? [148, 163, 184];
      rgba[px] = rgb[0];
      rgba[px + 1] = rgb[1];
      rgba[px + 2] = rgb[2];
      rgba[px + 3] = grid.sclArray[i] === 0 ? 110 : 230;
    } else if (indexValues) {
      const val = indexValues[i];
      if (!Number.isFinite(val)) {
        // Masked cloud, shadow, snow, or nodata stays transparent over basemap
        rgba[px + 3] = 0;
        continue;
      }
      const rgb = interpolatePalette(val, INDEX_PALETTES[mode]);
      rgba[px] = rgb[0];
      rgba[px + 1] = rgb[1];
      rgba[px + 2] = rgb[2];
      rgba[px + 3] = 225;
    }
  }

  return encodeRgbaToPng(width, height, rgba);
}

export function runSinglePeriodSpectralAnalysis(params: {
  analysisId: string;
  raster: DecodedGeoTiffRaster;
  aoi: NormalizedAoi;
  dateFrom: string;
  dateTo: string;
  targetSceneId: string | null;
  compositeStrategy: CompositeStrategy;
  requestedIndices?: SpectralIndexType[];
  cloudMaskPolicy?: CloudMaskPolicy;
}): {
  analysis: SinglePeriodIndexAnalysis;
  grid: ValidatedPixelGrid;
  indexGrids: Record<SpectralIndexType, Float32Array>;
  pngBuffers: Partial<Record<ImageryProductMode, Buffer>>;
  indexGeoTiffBuffer: Buffer;
} {
  const requestedIndices: SpectralIndexType[] =
    params.requestedIndices && params.requestedIndices.length > 0
      ? params.requestedIndices
      : ['NDVI', 'NDWI', 'MNDWI', 'NDBI', 'NDMI'];

  const grid = buildValidatedPixelGrid(params.raster, params.aoi, params.cloudMaskPolicy);

  const ndviGrid = computeSpectralIndexGrid(grid, 'NDVI');
  const ndwiGrid = computeSpectralIndexGrid(grid, 'NDWI');
  const mndwiGrid = computeSpectralIndexGrid(grid, 'MNDWI');
  const ndbiGrid = computeSpectralIndexGrid(grid, 'NDBI');
  const ndmiGrid = computeSpectralIndexGrid(grid, 'NDMI');

  const indexGrids: Record<SpectralIndexType, Float32Array> = {
    NDVI: ndviGrid,
    NDWI: ndwiGrid,
    MNDWI: mndwiGrid,
    NDBI: ndbiGrid,
    NDMI: ndmiGrid,
  };

  const statsList: SpectralIndexStatistics[] = requestedIndices.map((idx) =>
    summarizeIndexArray(idx, indexGrids[idx]),
  );

  const surfaceCoverProxies = grid.coverage.insufficientClearObservations
    ? []
    : computeSurfaceCoverProxies(grid, params.aoi, ndviGrid, ndwiGrid, mndwiGrid, ndbiGrid);

  const effectiveResolutionM = requestedIndices.some(
    (idx) => SPECTRAL_INDEX_SPECS[idx].effectiveResolutionM === 20,
  )
    ? 20
    : 10;

  const runStatus: SatelliteRunStatus = grid.coverage.insufficientClearObservations
    ? 'INSUFFICIENT_CLEAR_OBSERVATIONS'
    : 'COMPLETED';

  const pngBuffers: Partial<Record<ImageryProductMode, Buffer>> = {
    TRUE_COLOR: renderProductPng(grid, 'TRUE_COLOR'),
    FALSE_COLOR: renderProductPng(grid, 'FALSE_COLOR'),
    SCL_MASK: renderProductPng(grid, 'SCL_MASK'),
  };
  for (const idx of requestedIndices) {
    pngBuffers[idx] = renderProductPng(grid, idx);
  }

  // Export multi-band Float32 GeoTIFF with [NDVI, NDWI, MNDWI, NDBI, NDMI, ClearMask]
  const clearFloat = new Float32Array(grid.clearMask.length);
  for (let i = 0; i < grid.clearMask.length; i++) {
    clearFloat[i] = grid.clearMask[i];
  }
  const indexGeoTiffBuffer = encodeFloat32GeoTiff({
    width: grid.width,
    height: grid.height,
    bands: [ndviGrid, ndwiGrid, mndwiGrid, ndbiGrid, ndmiGrid, clearFloat],
    bbox: params.aoi.bbox,
  });

  const analysis: SinglePeriodIndexAnalysis = {
    analysisId: params.analysisId,
    runStatus,
    dataOrigin: 'CALCULATED_DATA',
    processingStatus: 'PROCESSING_READY',
    aoi: params.aoi,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    targetSceneId: params.targetSceneId,
    compositeStrategy: params.compositeStrategy,
    requestedIndices,
    effectiveResolutionM,
    cloudMask: grid.coverage,
    indices: statsList,
    surfaceCoverProxies,
    waterQualityDisclaimer: {
      status: 'NOT_VALIDATED',
      message:
        'Sentinel-2 optical spectral indices (NDWI, MNDWI, NDVI, NDBI, NDMI) estimate surface-water extent, turbidity/vegetation reflectance proxies, and land-surface cover only. Optical satellite imagery CANNOT measure dissolved oxygen, pH, BOD/COD, heavy metals, chemical toxins, or microbial contamination.',
      unmeasuredChemicalParameters: UNMEASURED_WATER_CHEMISTRY,
    },
    limitations: [
      `Cloud/shadow/snow/no-data pixels masked via ESA Sen2Cor SCL (${grid.coverage.aoiCloudShadowPercent}% cloud/shadow across AOI; ${grid.coverage.validCoveragePercent}% clear valid coverage).`,
      effectiveResolutionM === 20
        ? 'Selected indices include Sentinel-2 B11 SWIR-1 (20m native), setting effective output interpretation resolution to 20m.'
        : 'All selected indices use 10m visible/NIR Sentinel-2 bands (B02/B03/B04/B08); narrow urban features (<10m) experience mixed-pixel effects.',
      'Surface-cover proxy classes are heuristic spectral thresholds (SPECTRAL_LAND_COVER_PROXY), not calibrated municipal land-use parcel surveys.',
      grid.coverage.insufficientClearObservations
        ? `Valid clear coverage (${grid.coverage.validCoveragePercent}%) fell below minimum threshold (${grid.coverage.minValidCoverageThresholdPercent}%); summary cover estimates were withheld.`
        : `AOI geodesic area (${params.aoi.geodesicAreaKm2} km²) projected context: ${params.aoi.utmZoneLabel}.`,
    ],
    methodologySummary: `Sentinel-2 Level-2A surface reflectance bands evaluated with ESA SCL cloud/shadow exclusion (${grid.coverage.excludedSclClasses.join(', ')}), ${params.compositeStrategy} compositing, and projected/geodesic pixel scaling (${params.aoi.utmZoneLabel}).`,
    attribution: COPERNICUS_ATTRIBUTION,
    createdAt: new Date().toISOString(),
    artifacts: [],
  };

  return {
    analysis,
    grid,
    indexGrids,
    pngBuffers,
    indexGeoTiffBuffer,
  };
}

export function buildSingleAnalysisCsv(analysis: SinglePeriodIndexAnalysis): string {
  const lines: string[] = [
    'section,metric,index_or_category,valid_pixels,min,max,mean,median,std_dev,p10,p25,p75,p90,area_m2,area_ha,area_km2,effective_resolution_m,utm_epsg',
  ];
  for (const idx of analysis.indices) {
    lines.push(
      [
        'SPECTRAL_INDEX',
        idx.indexType,
        idx.indexType,
        idx.validPixelCount,
        idx.min ?? '',
        idx.max ?? '',
        idx.mean ?? '',
        idx.median ?? '',
        idx.stdDev ?? '',
        idx.p10 ?? '',
        idx.p25 ?? '',
        idx.p75 ?? '',
        idx.p90 ?? '',
        '',
        '',
        '',
        idx.effectiveResolutionM,
        analysis.aoi.utmEpsg,
      ].join(','),
    );
  }
  for (const cat of analysis.surfaceCoverProxies) {
    lines.push(
      [
        'SURFACE_COVER_PROXY',
        cat.category,
        `"${cat.label}"`,
        cat.pixelCount,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        cat.areaM2,
        cat.areaHa,
        cat.areaKm2,
        analysis.effectiveResolutionM,
        analysis.aoi.utmEpsg,
      ].join(','),
    );
  }
  return lines.join('\n');
}
