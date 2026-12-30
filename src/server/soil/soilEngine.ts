import {
  ALL_SOIL_PARAMETERS,
  CORE_SOIL_PARAMETERS,
  NUTRIENT_SOIL_PARAMETERS,
  SOIL_COPY,
  SOIL_PARAMETER_DEFINITIONS,
  type CreateSoilSampleInput,
  type SoilConditionItem,
  type SoilConditionStatus,
  type SoilDiscreteSeries,
  type SoilMoistureBasis,
  type SoilParameter,
  type SoilParameterRangeRecord,
  type SoilSampleRecord,
} from './soilTypes';

export interface ValidationIssue {
  field: string;
  message: string;
}

export const LONG_GAP_DAYS = 45;

export function isValidSoilParameter(value: unknown): value is SoilParameter {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SOIL_PARAMETER_DEFINITIONS, value);
}

export function formatDepthLabel(depthCm: number): string {
  const clean = Number.isInteger(depthCm) ? String(depthCm) : depthCm.toFixed(1).replace(/\.0$/, '');
  return `${clean} cm`;
}

export function normalizeMoistureBasis(
  parameter: SoilParameter,
  raw: unknown,
): SoilMoistureBasis | null {
  if (parameter !== 'moisture') return null;
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'VOLUMETRIC' || upper === 'GRAVIMETRIC') {
    return upper;
  }
  return null;
}

export function validateSoilSiteInput(input: {
  name?: unknown;
  region?: unknown;
  lat?: unknown;
  lng?: unknown;
  precisionM?: unknown;
  elevationM?: unknown;
}): { valid: boolean; errors: ValidationIssue[] } {
  const errors: ValidationIssue[] = [];
  if (typeof input.name !== 'string' || input.name.trim().length < 2 || input.name.trim().length > 140) {
    errors.push({ field: 'name', message: 'Site name must be between 2 and 140 characters.' });
  }
  if (typeof input.region !== 'string' || input.region.trim().length < 2 || input.region.trim().length > 100) {
    errors.push({ field: 'region', message: 'Region must be between 2 and 100 characters.' });
  }
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.push({ field: 'lat', message: 'Latitude must be between -90 and 90.' });
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    errors.push({ field: 'lng', message: 'Longitude must be between -180 and 180.' });
  }
  if (input.precisionM !== undefined && input.precisionM !== null) {
    const p = Number(input.precisionM);
    if (!Number.isFinite(p) || p < 1 || p > 50000) {
      errors.push({ field: 'precisionM', message: 'Location precision must be between 1 and 50,000 m.' });
    }
  }
  if (input.elevationM !== undefined && input.elevationM !== null && input.elevationM !== '') {
    const elev = Number(input.elevationM);
    if (!Number.isFinite(elev) || elev < -500 || elev > 9000) {
      errors.push({ field: 'elevationM', message: 'Elevation must be between -500 and 9,000 m.' });
    }
  }
  return { valid: errors.length === 0, errors };
}

export function validateSoilSampleInput(input: Partial<CreateSoilSampleInput>): {
  valid: boolean;
  errors: ValidationIssue[];
  normalized?: CreateSoilSampleInput;
} {
  const errors: ValidationIssue[] = [];

  if (!isValidSoilParameter(input.parameter)) {
    errors.push({ field: 'parameter', message: `Unsupported soil parameter. Allowed: ${ALL_SOIL_PARAMETERS.join(', ')}.` });
    return { valid: false, errors };
  }

  const def = SOIL_PARAMETER_DEFINITIONS[input.parameter];

  // Timestamp check
  if (typeof input.sampledAt !== 'string' || !input.sampledAt.trim()) {
    errors.push({ field: 'sampledAt', message: 'Sampling date/time is required.' });
  } else {
    const parsedMs = Date.parse(input.sampledAt);
    if (!Number.isFinite(parsedMs)) {
      errors.push({ field: 'sampledAt', message: 'Sampling date/time must be a valid ISO-8601 date.' });
    } else if (parsedMs > Date.now() + 24 * 60 * 60 * 1000) {
      errors.push({ field: 'sampledAt', message: 'Sampling date cannot be more than 24 hours in the future.' });
    }
  }

  // Depth check
  const depthCm = Number(input.depthCm);
  if (!Number.isFinite(depthCm) || depthCm < 0 || depthCm > 500) {
    errors.push({ field: 'depthCm', message: 'Sampling depth must be between 0 and 500 cm.' });
  }

  // Unit check
  const unit = (typeof input.unit === 'string' && input.unit.trim()) || def.defaultUnit;
  const canonicalUnit = unit === 'C' || unit === 'degC' ? '°C' : unit;
  if (!def.allowedUnits.includes(canonicalUnit)) {
    errors.push({
      field: 'unit',
      message: `Invalid unit "${unit}" for ${def.label}. Allowed: ${def.allowedUnits.join(', ')}.`,
    });
  }

  // Numeric value check with blueprint-exact pH copy
  const value = Number(input.value);
  if (!Number.isFinite(value)) {
    errors.push({ field: 'value', message: `${def.label} value must be a finite number.` });
  } else {
    if (input.parameter === 'ph' && (value < 0 || value > 14)) {
      errors.push({ field: 'value', message: 'pH must be between 0 and 14.' });
    } else if (input.parameter === 'moisture' && (value < 0 || value > 100)) {
      errors.push({ field: 'value', message: 'Moisture must be between 0 and 100%.' });
    } else if (input.parameter === 'temperature' && (value < -50 || value > 80)) {
      errors.push({ field: 'value', message: 'Soil temperature must be between -50 and 80 °C.' });
    } else if (input.parameter === 'ec' && (value < 0 || value > 200)) {
      errors.push({ field: 'value', message: 'Electrical conductivity must be between 0 and 200 dS/m.' });
    } else if (value < def.minPhysical || value > def.maxPhysical) {
      errors.push({ field: 'value', message: def.validationRule });
    } else if (input.parameter === 'organic_carbon' && canonicalUnit === '%' && value > 100) {
      errors.push({ field: 'value', message: 'Organic carbon percentage must be between 0 and 100%.' });
    } else if (def.isNutrient && canonicalUnit === '%' && value > 100) {
      errors.push({ field: 'value', message: `${def.label} percentage must be between 0 and 100%.` });
    }
  }

  // Moisture basis requirement — never mix volumetric and gravimetric
  let moistureBasis: SoilMoistureBasis | null = null;
  if (input.parameter === 'moisture') {
    moistureBasis = normalizeMoistureBasis('moisture', input.moistureBasis);
    if (!moistureBasis) {
      errors.push({
        field: 'moistureBasis',
        message: 'Moisture basis is required: choose VOLUMETRIC (% v/v) or GRAVIMETRIC (% w/w).',
      });
    }
  }

  // Method requirement (blueprint mandates method*)
  const method = typeof input.method === 'string' ? input.method.trim() : '';
  if (method.length < 2 || method.length > 160) {
    errors.push({
      field: 'method',
      message: `Sampling or lab method is required (2–160 characters). ${def.requiresMethodNote}`,
    });
  }

  const origin = input.dataOrigin ?? 'MEASURED';
  if (!['MEASURED', 'IMPORTED', 'SIMULATED', 'DEMO'].includes(origin)) {
    errors.push({ field: 'dataOrigin', message: 'Unsupported data origin.' });
  }
  const providerName = typeof input.providerName === 'string' ? input.providerName.trim() : '';
  if (origin === 'IMPORTED' && providerName.length < 2) {
    errors.push({ field: 'providerName', message: 'Lab/provider name is required for IMPORTED records.' });
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    normalized: {
      sampledAt: new Date(Date.parse(input.sampledAt!)).toISOString(),
      depthCm: Math.round(depthCm * 100) / 100,
      parameter: input.parameter,
      value: Math.round(value * 10000) / 10000,
      unit: canonicalUnit,
      moistureBasis,
      method,
      extractMethod: typeof input.extractMethod === 'string' ? input.extractMethod.trim().slice(0, 160) : '',
      instrumentOrLab: typeof input.instrumentOrLab === 'string' ? input.instrumentOrLab.trim().slice(0, 160) : '',
      dataOrigin: origin,
      providerName: providerName.slice(0, 160),
      note: typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : '',
      idempotencyKey: typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim()
        ? input.idempotencyKey.trim().slice(0, 128)
        : null,
      supersedesSampleId: typeof input.supersedesSampleId === 'string' && input.supersedesSampleId.trim()
        ? input.supersedesSampleId.trim()
        : null,
      importBatchId: typeof input.importBatchId === 'string' && input.importBatchId.trim()
        ? input.importBatchId.trim()
        : null,
      isDemo: Boolean(input.isDemo) || origin === 'DEMO',
      isSimulated: Boolean(input.isSimulated) || origin === 'SIMULATED',
    },
  };
}

export function resolveConfiguredRange(
  ranges: SoilParameterRangeRecord[],
  parameter: SoilParameter,
  unit: string | null,
  moistureBasis: SoilMoistureBasis | null,
  depthCm: number | null,
  siteId: string,
): { range: SoilParameterRangeRecord; scope: 'site' | 'global' } | null {
  const candidates = ranges.filter((r) => {
    if (r.parameter !== parameter) return false;
    if (unit && r.unit !== unit) return false;
    if (parameter === 'moisture' && moistureBasis && r.moistureBasis && r.moistureBasis !== moistureBasis) {
      return false;
    }
    if (r.depthCm !== null && depthCm !== null && Math.abs(r.depthCm - depthCm) > 0.01) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) return null;

  // Prefer site-specific > global, depth-specific > general, basis-specific > general
  candidates.sort((a, b) => {
    const siteScoreA = a.siteId === siteId ? 4 : 0;
    const siteScoreB = b.siteId === siteId ? 4 : 0;
    const depthScoreA = a.depthCm !== null ? 2 : 0;
    const depthScoreB = b.depthCm !== null ? 2 : 0;
    const basisScoreA = a.moistureBasis !== null ? 1 : 0;
    const basisScoreB = b.moistureBasis !== null ? 1 : 0;
    return siteScoreB + depthScoreB + basisScoreB - (siteScoreA + depthScoreA + basisScoreA);
  });

  const best = candidates[0];
  return { range: best, scope: best.siteId === siteId ? 'site' : 'global' };
}

/**
 * Evaluates each parameter independently — NO composite soil health score in version 1 (§12.9).
 * Excludes INVALID samples from latest condition evaluation when valid/not-assessed alternatives exist.
 */
export function buildConditionOverview(
  siteId: string,
  samples: SoilSampleRecord[],
  ranges: SoilParameterRangeRecord[],
  options?: { depthCm?: number | null; method?: string | null; moistureBasis?: SoilMoistureBasis | null },
): {
  items: SoilConditionItem[];
  hasNutrients: boolean;
  nutrientMessage: string | null;
} {
  const filtered = samples.filter((s) => {
    if (options?.depthCm !== undefined && options.depthCm !== null && Math.abs(s.depthCm - options.depthCm) > 0.01) {
      return false;
    }
    if (options?.method && s.method !== options.method) {
      return false;
    }
    if (options?.moistureBasis && s.parameter === 'moisture' && s.moistureBasis !== options.moistureBasis) {
      return false;
    }
    return true;
  });

  const hasNutrients = filtered.some((s) => NUTRIENT_SOIL_PARAMETERS.includes(s.parameter));
  const paramsToRender: SoilParameter[] = hasNutrients
    ? [...ALL_SOIL_PARAMETERS]
    : [...CORE_SOIL_PARAMETERS];

  const items: SoilConditionItem[] = paramsToRender.map((param) => {
    const def = SOIL_PARAMETER_DEFINITIONS[param];
    const pSamples = filtered
      .filter((s) => s.parameter === param && s.qualityStatus !== 'INVALID')
      .sort((a, b) => Date.parse(b.sampledAt) - Date.parse(a.sampledAt));

    if (pSamples.length === 0) {
      return {
        parameter: param,
        label: def.label,
        isNutrient: def.isNutrient,
        status: 'NO_DATA' as SoilConditionStatus,
        statusLabel: SOIL_COPY.conditionLabels.NO_DATA,
        latestValue: null,
        unit: null,
        moistureBasis: null,
        method: null,
        depthCm: null,
        sampledAt: null,
        dataOrigin: null,
        qualityStatus: null,
        sampleCount: 0,
        trendAvailable: false,
        trendMessage: null,
        mixedMethodsWarning: false,
        distinctMethods: [],
        distinctMoistureBases: [],
        range: null,
      };
    }

    const latest = pSamples[0];
    const distinctMethods = Array.from(new Set(pSamples.map((s) => s.method)));
    const distinctBases = Array.from(
      new Set(pSamples.map((s) => s.moistureBasis).filter((b): b is SoilMoistureBasis => b !== null)),
    );
    const mixedMethodsWarning = distinctMethods.length > 1 || distinctBases.length > 1;

    const matchedRange = resolveConfiguredRange(
      ranges,
      param,
      latest.unit,
      latest.moistureBasis,
      latest.depthCm,
      siteId,
    );

    let status: SoilConditionStatus = 'NO_RANGE_CONFIGURED';
    if (matchedRange) {
      status =
        latest.value >= matchedRange.range.minValue && latest.value <= matchedRange.range.maxValue
          ? 'WITHIN_RANGE'
          : 'OUTSIDE_RANGE';
    }

    // Trend availability only if >= 2 comparable samples exist in latest method+basis group
    const comparable = pSamples.filter(
      (s) => s.method === latest.method && s.moistureBasis === latest.moistureBasis,
    );
    const trendAvailable = comparable.length >= 2;

    return {
      parameter: param,
      label: def.label,
      isNutrient: def.isNutrient,
      status,
      statusLabel: SOIL_COPY.conditionLabels[status],
      latestValue: latest.value,
      unit: latest.unit,
      moistureBasis: latest.moistureBasis,
      method: latest.method,
      depthCm: latest.depthCm,
      sampledAt: latest.sampledAt,
      dataOrigin: latest.dataOrigin,
      qualityStatus: latest.qualityStatus,
      sampleCount: pSamples.length,
      trendAvailable,
      trendMessage: trendAvailable ? null : SOIL_COPY.singleSampleTrend,
      mixedMethodsWarning,
      distinctMethods,
      distinctMoistureBases: distinctBases,
      range: matchedRange
        ? {
            id: matchedRange.range.id,
            minValue: matchedRange.range.minValue,
            maxValue: matchedRange.range.maxValue,
            unit: matchedRange.range.unit,
            referenceStandard: matchedRange.range.referenceStandard,
            scope: matchedRange.scope,
          }
        : null,
    };
  });

  return {
    items,
    hasNutrients,
    nutrientMessage: hasNutrients ? null : SOIL_COPY.nutrientsUnavailable,
  };
}

/**
 * Separates series strictly by parameter + unit + method + moistureBasis so volumetric/gravimetric
 * moisture and differing extraction/suspension methods are NEVER mixed in one series.
 */
export function buildDiscreteSeries(
  samples: SoilSampleRecord[],
  parameter: SoilParameter,
): { series: SoilDiscreteSeries[]; mixedMethodsWarning: boolean } {
  const matching = samples
    .filter((s) => s.parameter === parameter && s.qualityStatus !== 'INVALID')
    .sort((a, b) => Date.parse(a.sampledAt) - Date.parse(b.sampledAt));

  const groups = new Map<string, SoilSampleRecord[]>();
  for (const s of matching) {
    const key = `${s.parameter}|${s.unit}|${s.moistureBasis || ''}|${s.method}|${s.dataOrigin}`;
    const arr = groups.get(key) ?? [];
    arr.push(s);
    groups.set(key, arr);
  }

  const def = SOIL_PARAMETER_DEFINITIONS[parameter];
  const series: SoilDiscreteSeries[] = [];
  for (const [key, rows] of groups.entries()) {
    const first = rows[0];
    const points = rows.map((r, idx) => {
      let gapDays: number | null = null;
      if (idx > 0) {
        gapDays = (Date.parse(r.sampledAt) - Date.parse(rows[idx - 1].sampledAt)) / (1000 * 60 * 60 * 24);
      }
      return {
        sampleId: r.id,
        sampledAt: r.sampledAt,
        value: r.value,
        depthCm: r.depthCm,
        qualityStatus: r.qualityStatus,
        instrumentOrLab: r.instrumentOrLab,
        gapFromPreviousDays: gapDays !== null ? Math.round(gapDays * 10) / 10 : null,
      };
    });

    const basisLabel = first.moistureBasis ? ` (${first.moistureBasis.toLowerCase()})` : '';
    series.push({
      seriesId: key,
      parameter,
      label: `${def.shortLabel}${basisLabel} — ${first.method}`,
      unit: first.unit,
      method: first.method,
      moistureBasis: first.moistureBasis,
      depthCm: first.depthCm,
      dataOrigin: first.dataOrigin,
      points,
    });
  }

  const distinctMethods = new Set(matching.map((s) => s.method));
  const distinctBases = new Set(matching.map((s) => s.moistureBasis).filter(Boolean));
  return {
    series,
    mixedMethodsWarning: distinctMethods.size > 1 || distinctBases.size > 1,
  };
}

/**
 * RFC 4180 CSV parser supporting quoted commas, doubled quotes, and CRLF/LF newlines.
 */
export function parseRfc4180Csv(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const text = raw.replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function formatSoilSamplesCsv(samples: SoilSampleRecord[], siteName: string): string {
  const headers = [
    'sample_id',
    'site_id',
    'site_name',
    'sampled_at_utc',
    'depth_cm',
    'parameter',
    'value',
    'unit',
    'moisture_basis',
    'method',
    'extract_method',
    'instrument_or_lab',
    'data_origin',
    'provider_name',
    'quality_status',
    'quality_flags',
    'note',
    'attachment_name',
    'attachment_sha256',
    'recorded_by_role',
    'created_at_utc',
  ];
  const lines = [headers.join(',')];
  for (const s of samples) {
    lines.push(
      [
        s.id,
        s.siteId,
        siteName,
        s.sampledAt,
        s.depthCm,
        s.parameter,
        s.value,
        s.unit,
        s.moistureBasis ?? '',
        s.method,
        s.extractMethod,
        s.instrumentOrLab,
        s.dataOrigin,
        s.providerName,
        s.qualityStatus,
        s.qualityFlags.join(';'),
        s.note,
        s.attachmentName ?? '',
        s.attachmentSha256 ?? '',
        s.recordedByRole,
        s.createdAt,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}
