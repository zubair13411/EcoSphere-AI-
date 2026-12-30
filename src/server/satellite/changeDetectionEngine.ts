import {
  encodeFloat32GeoTiff,
  encodeRgbaToPng,
  type DecodedGeoTiffRaster,
} from './rasterGeoUtils';
import type {
  CloudMaskPolicy,
  CompositeStrategy,
  NormalizedAoi,
  SatelliteRunStatus,
  SpectralIndexType,
  TemporalChangeAnalysisResult,
  TemporalChangeCategoryStat,
  TemporalIndexDeltaSummary,
} from './satelliteTypes';
import {
  buildValidatedPixelGrid,
  computeSpectralIndexGrid,
  SPECTRAL_INDEX_SPECS,
} from './spectralEngine';
import { COPERNICUS_ATTRIBUTION } from './copernicusClient';

export interface TemporalChangeThresholds {
  waterIndex?: 'NDWI' | 'MNDWI';
  waterThreshold?: number;
  waterDeltaThreshold?: number;
  vegetationDeltaThreshold?: number;
  builtUpDeltaThreshold?: number;
}

const CHANGE_PALETTE: Record<TemporalChangeCategoryStat['category'], [number, number, number, number]> = {
  WATER_GAIN_CANDIDATE: [2, 132, 199, 235],         // vivid cyan-blue
  WATER_LOSS_CANDIDATE: [234, 88, 12, 235],          // amber-orange
  VEGETATION_GAIN_CANDIDATE: [22, 163, 74, 230],     // emerald green
  VEGETATION_LOSS_CANDIDATE: [220, 38, 38, 235],     // crimson red
  BUILT_UP_INCREASE_CANDIDATE: [168, 85, 247, 230],  // purple
  STABLE_SURFACE: [148, 163, 184, 75],               // subtle neutral slate
  MASKED_EITHER_PERIOD: [0, 0, 0, 0],                // strictly masked transparent
};

function computeStatsFromArray(arr: number[]): {
  mean: number | null;
  median: number | null;
  p10: number | null;
  p90: number | null;
} {
  if (arr.length === 0) {
    return { mean: null, median: null, p10: null, p90: null };
  }
  const sorted = [...arr].sort((a, b) => a - b);
  let sum = 0;
  for (const v of sorted) sum += v;
  const q = (pct: number) => {
    const pos = pct * (sorted.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] * (1 - (pos - lo)) + sorted[hi] * (pos - lo);
  };
  const r = (x: number) => Number(x.toFixed(4));
  return {
    mean: r(sum / sorted.length),
    median: r(q(0.5)),
    p10: r(q(0.1)),
    p90: r(q(0.9)),
  };
}

export function runTemporalChangeAnalysis(params: {
  analysisId: string;
  aoi: NormalizedAoi;
  referenceRaster: DecodedGeoTiffRaster;
  comparisonRaster: DecodedGeoTiffRaster;
  referencePeriod: {
    dateFrom: string;
    dateTo: string;
    sceneId: string | null;
    compositeStrategy: CompositeStrategy;
    sunElevationDeg?: number | null;
  };
  comparisonPeriod: {
    dateFrom: string;
    dateTo: string;
    sceneId: string | null;
    compositeStrategy: CompositeStrategy;
    sunElevationDeg?: number | null;
  };
  cloudMaskPolicy?: CloudMaskPolicy;
  thresholds?: TemporalChangeThresholds;
}): {
  result: TemporalChangeAnalysisResult;
  changePngBuffer: Buffer;
  deltaGeoTiffBuffer: Buffer;
} {
  const { referenceRaster, comparisonRaster, aoi } = params;
  if (
    referenceRaster.width !== comparisonRaster.width ||
    referenceRaster.height !== comparisonRaster.height
  ) {
    throw new Error(
      `Reference raster (${referenceRaster.width}x${referenceRaster.height}) and comparison raster (${comparisonRaster.width}x${comparisonRaster.height}) dimensions do not match.`,
    );
  }

  const refGrid = buildValidatedPixelGrid(referenceRaster, aoi, params.cloudMaskPolicy);
  const compGrid = buildValidatedPixelGrid(comparisonRaster, aoi, params.cloudMaskPolicy);

  const waterIndex: 'NDWI' | 'MNDWI' = params.thresholds?.waterIndex === 'NDWI' ? 'NDWI' : 'MNDWI';
  const waterThreshold = params.thresholds?.waterThreshold ?? 0.05;
  const waterDeltaThreshold = params.thresholds?.waterDeltaThreshold ?? 0.15;
  const vegetationDeltaThreshold = params.thresholds?.vegetationDeltaThreshold ?? 0.15;
  const builtUpDeltaThreshold = params.thresholds?.builtUpDeltaThreshold ?? 0.12;

  const refNdvi = computeSpectralIndexGrid(refGrid, 'NDVI');
  const compNdvi = computeSpectralIndexGrid(compGrid, 'NDVI');
  const refNdwi = computeSpectralIndexGrid(refGrid, 'NDWI');
  const compNdwi = computeSpectralIndexGrid(compGrid, 'NDWI');
  const refMndwi = computeSpectralIndexGrid(refGrid, 'MNDWI');
  const compMndwi = computeSpectralIndexGrid(compGrid, 'MNDWI');
  const refNdbi = computeSpectralIndexGrid(refGrid, 'NDBI');
  const compNdbi = computeSpectralIndexGrid(compGrid, 'NDBI');
  const refNdmi = computeSpectralIndexGrid(refGrid, 'NDMI');
  const compNdmi = computeSpectralIndexGrid(compGrid, 'NDMI');

  const n = refGrid.width * refGrid.height;
  const rgba = new Uint8ClampedArray(n * 4);

  const deltaNdvi = new Float32Array(n).fill(NaN);
  const deltaWater = new Float32Array(n).fill(NaN);
  const deltaNdbi = new Float32Array(n).fill(NaN);
  const pairedValidFloat = new Float32Array(n).fill(0);

  const deltaCollectors: Record<SpectralIndexType, { ref: number[]; comp: number[]; delta: number[] }> = {
    NDVI: { ref: [], comp: [], delta: [] },
    NDWI: { ref: [], comp: [], delta: [] },
    MNDWI: { ref: [], comp: [], delta: [] },
    NDBI: { ref: [], comp: [], delta: [] },
    NDMI: { ref: [], comp: [], delta: [] },
  };

  const categoryCounts: Record<TemporalChangeCategoryStat['category'], number> = {
    WATER_GAIN_CANDIDATE: 0,
    WATER_LOSS_CANDIDATE: 0,
    VEGETATION_GAIN_CANDIDATE: 0,
    VEGETATION_LOSS_CANDIDATE: 0,
    BUILT_UP_INCREASE_CANDIDATE: 0,
    STABLE_SURFACE: 0,
    MASKED_EITHER_PERIOD: 0,
  };
  const categoryPrimaryDeltas: Record<TemporalChangeCategoryStat['category'], number[]> = {
    WATER_GAIN_CANDIDATE: [],
    WATER_LOSS_CANDIDATE: [],
    VEGETATION_GAIN_CANDIDATE: [],
    VEGETATION_LOSS_CANDIDATE: [],
    BUILT_UP_INCREASE_CANDIDATE: [],
    STABLE_SURFACE: [],
    MASKED_EITHER_PERIOD: [],
  };

  let totalAoiPixels = 0;
  let pairedValidPixels = 0;
  let maskedEitherPeriodPixels = 0;

  for (let i = 0; i < n; i++) {
    const px = i * 4;
    if (refGrid.aoiInclusion[i] === 0) {
      rgba[px + 3] = 0;
      continue;
    }
    totalAoiPixels += 1;

    // Crucial: if EITHER period is clouded, shadowed, snow, or nodata, DO NOT coerce to zero!
    if (refGrid.clearMask[i] !== 1 || compGrid.clearMask[i] !== 1) {
      maskedEitherPeriodPixels += 1;
      categoryCounts.MASKED_EITHER_PERIOD += 1;
      const color = CHANGE_PALETTE.MASKED_EITHER_PERIOD;
      rgba[px] = color[0];
      rgba[px + 1] = color[1];
      rgba[px + 2] = color[2];
      rgba[px + 3] = color[3];
      continue;
    }

    const rNdvi = refNdvi[i];
    const cNdvi = compNdvi[i];
    const rNdwi = refNdwi[i];
    const cNdwi = compNdwi[i];
    const rMndwi = refMndwi[i];
    const cMndwi = compMndwi[i];
    const rNdbi = refNdbi[i];
    const cNdbi = compNdbi[i];
    const rNdmi = refNdmi[i];
    const cNdmi = compNdmi[i];

    const rWater = waterIndex === 'NDWI' ? rNdwi : rMndwi;
    const cWater = waterIndex === 'NDWI' ? cNdwi : cMndwi;

    if (!Number.isFinite(rNdvi) || !Number.isFinite(cNdvi) || !Number.isFinite(rWater) || !Number.isFinite(cWater)) {
      maskedEitherPeriodPixels += 1;
      categoryCounts.MASKED_EITHER_PERIOD += 1;
      continue;
    }

    pairedValidPixels += 1;
    pairedValidFloat[i] = 1;

    const dNdvi = cNdvi - rNdvi;
    const dNdwi = cNdwi - rNdwi;
    const dMndwi = cMndwi - rMndwi;
    const dNdbi = cNdbi - rNdbi;
    const dNdmi = cNdmi - rNdmi;
    const dWater = cWater - rWater;

    deltaNdvi[i] = dNdvi;
    deltaWater[i] = dWater;
    deltaNdbi[i] = dNdbi;

    deltaCollectors.NDVI.ref.push(rNdvi);
    deltaCollectors.NDVI.comp.push(cNdvi);
    deltaCollectors.NDVI.delta.push(dNdvi);

    deltaCollectors.NDWI.ref.push(rNdwi);
    deltaCollectors.NDWI.comp.push(cNdwi);
    deltaCollectors.NDWI.delta.push(dNdwi);

    deltaCollectors.MNDWI.ref.push(rMndwi);
    deltaCollectors.MNDWI.comp.push(cMndwi);
    deltaCollectors.MNDWI.delta.push(dMndwi);

    deltaCollectors.NDBI.ref.push(rNdbi);
    deltaCollectors.NDBI.comp.push(cNdbi);
    deltaCollectors.NDBI.delta.push(dNdbi);

    deltaCollectors.NDMI.ref.push(rNdmi);
    deltaCollectors.NDMI.comp.push(cNdmi);
    deltaCollectors.NDMI.delta.push(dNdmi);

    let cat: TemporalChangeCategoryStat['category'] = 'STABLE_SURFACE';
    let primaryDelta = dNdvi;

    if (cWater >= waterThreshold && rWater < waterThreshold && dWater >= waterDeltaThreshold) {
      cat = 'WATER_GAIN_CANDIDATE';
      primaryDelta = dWater;
    } else if (rWater >= waterThreshold && cWater < waterThreshold && dWater <= -waterDeltaThreshold) {
      cat = 'WATER_LOSS_CANDIDATE';
      primaryDelta = dWater;
    } else if (dWater >= waterDeltaThreshold * 1.4 && cWater > 0) {
      cat = 'WATER_GAIN_CANDIDATE';
      primaryDelta = dWater;
    } else if (dWater <= -waterDeltaThreshold * 1.4 && rWater > 0) {
      cat = 'WATER_LOSS_CANDIDATE';
      primaryDelta = dWater;
    } else if (dNdvi <= -vegetationDeltaThreshold && rNdvi >= 0.2) {
      cat = 'VEGETATION_LOSS_CANDIDATE';
      primaryDelta = dNdvi;
    } else if (dNdvi >= vegetationDeltaThreshold && cNdvi >= 0.2) {
      cat = 'VEGETATION_GAIN_CANDIDATE';
      primaryDelta = dNdvi;
    } else if (Number.isFinite(dNdbi) && dNdbi >= builtUpDeltaThreshold && cNdbi > 0) {
      cat = 'BUILT_UP_INCREASE_CANDIDATE';
      primaryDelta = dNdbi;
    } else {
      cat = 'STABLE_SURFACE';
      primaryDelta = dNdvi;
    }

    categoryCounts[cat] += 1;
    categoryPrimaryDeltas[cat].push(primaryDelta);

    const color = CHANGE_PALETTE[cat];
    rgba[px] = color[0];
    rgba[px + 1] = color[1];
    rgba[px + 2] = color[2];
    rgba[px + 3] = color[3];
  }

  const minCoverageThreshold = Math.min(95, Math.max(1, params.cloudMaskPolicy?.minValidCoveragePercent ?? 15));
  const pairedValidCoveragePercent =
    totalAoiPixels > 0 ? Number(((pairedValidPixels / totalAoiPixels) * 100).toFixed(2)) : 0;
  const runStatus: SatelliteRunStatus =
    pairedValidPixels === 0 || pairedValidCoveragePercent < minCoverageThreshold
      ? 'INSUFFICIENT_CLEAR_OBSERVATIONS'
      : 'COMPLETED';

  const pixelAreaM2 = totalAoiPixels > 0 ? aoi.geodesicAreaM2 / totalAoiPixels : 0;

  const indexDeltas: TemporalIndexDeltaSummary[] = (['NDVI', 'NDWI', 'MNDWI', 'NDBI', 'NDMI'] as SpectralIndexType[]).map(
    (idxType) => {
      const col = deltaCollectors[idxType];
      const refStats = computeStatsFromArray(col.ref);
      const compStats = computeStatsFromArray(col.comp);
      const dStats = computeStatsFromArray(col.delta);
      return {
        indexType: idxType,
        referenceMean: refStats.mean,
        comparisonMean: compStats.mean,
        meanDelta: dStats.mean,
        medianDelta: dStats.median,
        p10Delta: dStats.p10,
        p90Delta: dStats.p90,
        validPairedPixels: col.delta.length,
      };
    },
  );

  const labels: Record<TemporalChangeCategoryStat['category'], string> = {
    WATER_GAIN_CANDIDATE: 'Water Extent Gain Candidate',
    WATER_LOSS_CANDIDATE: 'Water Extent Loss / Drying Candidate',
    VEGETATION_GAIN_CANDIDATE: 'Vegetation Increase Candidate',
    VEGETATION_LOSS_CANDIDATE: 'Vegetation Loss Candidate',
    BUILT_UP_INCREASE_CANDIDATE: 'Built-up / Bare Surface Increase Candidate',
    STABLE_SURFACE: 'Spectrally Stable Surface',
    MASKED_EITHER_PERIOD: 'Masked (Cloud / Shadow / NoData in Either Period)',
  };

  const changeCategories: TemporalChangeCategoryStat[] = (
    Object.keys(categoryCounts) as TemporalChangeCategoryStat['category'][]
  ).map((cat) => {
    const count = categoryCounts[cat];
    const areaM2 = count * pixelAreaM2;
    const dStats = computeStatsFromArray(categoryPrimaryDeltas[cat]);
    return {
      category: cat,
      label: labels[cat],
      classificationType: cat === 'MASKED_EITHER_PERIOD' ? 'MASKED_EXCLUDED' : 'OBSERVED_SURFACE_COVER_CHANGE',
      pixelCount: count,
      areaM2: Number(areaM2.toFixed(1)),
      areaHa: Number((areaM2 / 10_000).toFixed(4)),
      areaKm2: Number((areaM2 / 1_000_000).toFixed(6)),
      percentOfValidPairedPixels:
        cat === 'MASKED_EITHER_PERIOD'
          ? null
          : pairedValidPixels > 0
            ? Number(((count / pairedValidPixels) * 100).toFixed(2))
            : 0,
      percentOfTotalAoiPixels:
        totalAoiPixels > 0 ? Number(((count / totalAoiPixels) * 100).toFixed(2)) : 0,
      meanDeltaPrimaryIndex: dStats.mean,
    };
  });

  const midpointMs = (fromStr: string, toStr: string) => {
    const t1 = Date.parse(fromStr);
    const t2 = Date.parse(toStr);
    if (!Number.isFinite(t1) || !Number.isFinite(t2)) return Date.now();
    return (t1 + t2) / 2;
  };
  const daysBetweenMidpoints = Math.round(
    Math.abs(
      midpointMs(params.comparisonPeriod.dateFrom, params.comparisonPeriod.dateTo) -
        midpointMs(params.referencePeriod.dateFrom, params.referencePeriod.dateTo),
    ) / 86_400_000,
  );

  const sunElevRef = params.referencePeriod.sunElevationDeg ?? null;
  const sunElevComp = params.comparisonPeriod.sunElevationDeg ?? null;
  const solarDiff =
    sunElevRef !== null && sunElevComp !== null ? Math.abs(sunElevComp - sunElevRef) : null;

  const confoundersAndLimitations: string[] = [
    `Paired valid clear pixels: ${pairedValidPixels} of ${totalAoiPixels} (${pairedValidCoveragePercent}%). ${maskedEitherPeriodPixels} pixels were masked as cloud/shadow/nodata in at least one period and excluded from delta statistics.`,
    `Water change comparisons use ${waterIndex} (${SPECTRAL_INDEX_SPECS[waterIndex].effectiveResolutionM}m effective resolution) alongside 20m SWIR-1 built-up change proxies.`,
    'Seasonal phenology, monsoon stage, crop harvest cycles, and soil moisture differences between dates can mimic permanent land-cover transitions.',
    'These results show OBSERVED_SURFACE_COVER_CHANGE only; they cannot establish regulatory compliance, chemical water pollution, or legal attribution.',
  ];
  if (solarDiff !== null && solarDiff >= 10) {
    confoundersAndLimitations.push(
      `Solar elevation differs by ${solarDiff.toFixed(1)}° between acquisitions, which may alter terrain/building shadows.`,
    );
  }
  if (runStatus === 'INSUFFICIENT_CLEAR_OBSERVATIONS') {
    confoundersAndLimitations.unshift(
      `Clear overlapping coverage (${pairedValidCoveragePercent}%) is below minimum required (${minCoverageThreshold}%) — change map areas are withheld from high-confidence interpretation.`,
    );
  }

  const changePngBuffer = encodeRgbaToPng(refGrid.width, refGrid.height, rgba);
  const deltaGeoTiffBuffer = encodeFloat32GeoTiff({
    width: refGrid.width,
    height: refGrid.height,
    bands: [deltaNdvi, deltaWater, deltaNdbi, pairedValidFloat],
    bbox: aoi.bbox,
  });

  const result: TemporalChangeAnalysisResult = {
    analysisId: params.analysisId,
    runStatus,
    processingStatus: 'PROCESSING_READY',
    aoi,
    referencePeriod: {
      dateFrom: params.referencePeriod.dateFrom,
      dateTo: params.referencePeriod.dateTo,
      sceneId: params.referencePeriod.sceneId,
      compositeStrategy: params.referencePeriod.compositeStrategy,
      validCoveragePercent: refGrid.coverage.validCoveragePercent,
      sunElevationDeg: sunElevRef,
    },
    comparisonPeriod: {
      dateFrom: params.comparisonPeriod.dateFrom,
      dateTo: params.comparisonPeriod.dateTo,
      sceneId: params.comparisonPeriod.sceneId,
      compositeStrategy: params.comparisonPeriod.compositeStrategy,
      validCoveragePercent: compGrid.coverage.validCoveragePercent,
      sunElevationDeg: sunElevComp,
    },
    daysBetweenMidpoints,
    effectiveResolutionM: 20,
    pairedValidPixels,
    maskedEitherPeriodPixels,
    totalAoiPixels,
    pairedValidCoveragePercent,
    thresholdsUsed: {
      waterIndex,
      waterThreshold,
      waterDeltaThreshold,
      vegetationDeltaThreshold,
      builtUpDeltaThreshold,
    },
    indexDeltas,
    changeCategories,
    confoundersAndLimitations,
    methodologySummary: `Aligned two-period Sentinel-2 Level-2A comparison (Period A ${params.referencePeriod.dateFrom}..${params.referencePeriod.dateTo} vs Period B ${params.comparisonPeriod.dateFrom}..${params.comparisonPeriod.dateTo}) enforcing intersection of cloud-free ESA SCL masks across both periods and geodesic/UTM-scaled area tables (${aoi.utmZoneLabel}).`,
    attribution: COPERNICUS_ATTRIBUTION,
    createdAt: new Date().toISOString(),
    artifacts: [],
  };

  return { result, changePngBuffer, deltaGeoTiffBuffer };
}

export function buildTemporalChangeCsv(result: TemporalChangeAnalysisResult): string {
  const lines = [
    'record_type,category_or_index,classification_type,pixel_count,area_m2,area_ha,area_km2,pct_valid_paired,pct_total_aoi,ref_mean,comp_mean,mean_delta,utm_epsg',
  ];
  for (const cat of result.changeCategories) {
    lines.push(
      [
        'CHANGE_CATEGORY',
        cat.category,
        cat.classificationType,
        cat.pixelCount,
        cat.areaM2,
        cat.areaHa,
        cat.areaKm2,
        cat.percentOfValidPairedPixels ?? '',
        cat.percentOfTotalAoiPixels,
        '',
        '',
        cat.meanDeltaPrimaryIndex ?? '',
        result.aoi.utmEpsg,
      ].join(','),
    );
  }
  for (const d of result.indexDeltas) {
    lines.push(
      [
        'INDEX_DELTA',
        d.indexType,
        'OBSERVED_SURFACE_COVER_CHANGE',
        d.validPairedPixels,
        '',
        '',
        '',
        '',
        '',
        d.referenceMean ?? '',
        d.comparisonMean ?? '',
        d.meanDelta ?? '',
        result.aoi.utmEpsg,
      ].join(','),
    );
  }
  return lines.join('\n');
}

export function buildTemporalChangeGeoJson(result: TemporalChangeAnalysisResult): Record<string, unknown> {
  return {
    type: 'FeatureCollection',
    properties: {
      analysisId: result.analysisId,
      runStatus: result.runStatus,
      crsContext: result.aoi.utmZoneLabel,
      utmEpsg: result.aoi.utmEpsg,
      geodesicAreaKm2: result.aoi.geodesicAreaKm2,
      pairedValidCoveragePercent: result.pairedValidCoveragePercent,
      daysBetweenMidpoints: result.daysBetweenMidpoints,
      attribution: result.attribution,
    },
    features: [
      {
        type: 'Feature',
        geometry: result.aoi.geometry,
        properties: {
          aoiLabel: result.aoi.label,
          bbox: result.aoi.bbox,
          referencePeriod: result.referencePeriod,
          comparisonPeriod: result.comparisonPeriod,
          changeCategories: result.changeCategories,
          indexDeltas: result.indexDeltas,
          confoundersAndLimitations: result.confoundersAndLimitations,
        },
      },
    ],
  };
}
