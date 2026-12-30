import crypto from 'node:crypto';
import type {
  MeasurementQaResult,
  MeasurementUncertaintyRecord,
  ReplicateGroupStatistics,
  ScienceCalibrationRecord,
  ScienceInstrumentRecord,
  ScienceMeasurementRecord,
} from './scienceTypes';

export interface ParsedCsvData {
  headers: string[];
  rows: Array<Record<string, string>>;
}

/**
 * RFC 4180 compliant CSV parser handling quoted fields, escaped double-quotes,
 * embedded commas/newlines, and UTF-8 BOM stripping.
 */
export function parseCsvText(rawText: string, maxRows = 5000): ParsedCsvData {
  const clean = rawText.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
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
      if (clean[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((c) => c.trim() !== '')) records.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((c) => c.trim() !== '')) records.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
    if (records.length > maxRows + 1) {
      throw new Error(`CSV exceeds maximum allowed row limit (${maxRows}).`);
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) records.push(row);
  }

  if (records.length === 0) {
    throw new Error('CSV file contains no header or data rows.');
  }

  const headers = records[0].map((h) => h.trim());
  if (headers.some((h) => !h)) {
    throw new Error('CSV header row contains blank column names.');
  }

  const rows: Array<Record<string, string>> = [];
  for (let r = 1; r < records.length; r++) {
    const rec = records[r];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = (rec[c] ?? '').trim();
    }
    rows.push(obj);
  }

  return { headers, rows };
}

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let s = String(val);
  // Prevent CSV formula injection in spreadsheet tools
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildMeasurementsCsv(
  records: ScienceMeasurementRecord[],
  qaById: Map<string, MeasurementQaResult>,
  uncById: Map<string, MeasurementUncertaintyRecord>,
): string {
  const columns = [
    'id',
    'parameter',
    'canonical_value',
    'canonical_unit',
    'original_value',
    'original_unit',
    'measured_at_utc',
    'original_timestamp',
    'original_timezone',
    'sample_id',
    'campaign_id',
    'site_id',
    'site_label',
    'lat',
    'lng',
    'crs',
    'horizontal_uncertainty_m',
    'instrument_id',
    'instrument_model',
    'calibration_ref',
    'observer_id',
    'data_source',
    'designation',
    'replicate_number',
    'validation_status',
    'quality_flags',
    'combined_uncertainty',
    'expanded_uncertainty_k',
    'watershed_status',
    'watershed_label',
    'is_synthetic_test_data',
  ];

  const lines = [columns.join(',')];
  for (const r of records) {
    const qa = qaById.get(r.id);
    const unc = uncById.get(r.id);
    const vals = [
      r.id,
      r.parameter,
      r.canonicalValue,
      r.canonicalUnit,
      r.originalValue,
      r.originalUnit,
      r.measuredAt,
      r.originalTimestamp,
      r.originalTimezone,
      r.sampleId,
      r.campaignId,
      r.siteId,
      r.siteLabel,
      r.lat ?? '',
      r.lng ?? '',
      r.crs,
      r.horizontalUncertaintyM ?? '',
      r.instrumentId,
      r.instrumentModel,
      r.calibrationRef,
      r.observerId,
      r.dataSource,
      r.designation,
      r.replicateNumber,
      qa?.overallStatus ?? r.validationStatus,
      r.qualityFlags.join(';'),
      unc?.combinedStandardUncertainty ?? '',
      unc?.expandedUncertainty !== null && unc?.expandedUncertainty !== undefined
        ? `${unc.expandedUncertainty} (k=${unc.coverageFactor})`
        : '',
      r.watershedAssociation?.status ?? 'NONE',
      r.watershedAssociation?.watershedLabel ?? '',
      r.metadata?.isSyntheticTestData ? 'true' : 'false',
    ];
    lines.push(vals.map(escapeCsvCell).join(','));
  }

  return lines.join('\n') + '\n';
}

export function buildMeasurementsGeoJson(
  records: ScienceMeasurementRecord[],
  qaById: Map<string, MeasurementQaResult>,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
  for (const r of records) {
    if (
      r.lat === null ||
      r.lng === null ||
      !Number.isFinite(r.lat) ||
      !Number.isFinite(r.lng) ||
      r.lat < -90 ||
      r.lat > 90 ||
      r.lng < -180 ||
      r.lng > 180
    ) {
      continue;
    }
    const qa = qaById.get(r.id);
    features.push({
      type: 'Feature',
      id: r.id,
      geometry: {
        type: 'Point',
        coordinates: [r.lng, r.lat],
      },
      properties: {
        id: r.id,
        parameter: r.parameter,
        canonicalValue: r.canonicalValue,
        canonicalUnit: r.canonicalUnit,
        originalValue: r.originalValue,
        originalUnit: r.originalUnit,
        measuredAt: r.measuredAt,
        sampleId: r.sampleId,
        siteId: r.siteId,
        siteLabel: r.siteLabel,
        crs: r.crs,
        horizontalUncertaintyM: r.horizontalUncertaintyM,
        instrumentId: r.instrumentId,
        designation: r.designation,
        dataSource: r.dataSource,
        validationStatus: qa?.overallStatus ?? r.validationStatus,
        qualityFlags: r.qualityFlags,
        watershedAssociation: r.watershedAssociation ?? null,
        isSyntheticTestData: Boolean(r.metadata?.isSyntheticTestData),
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

/**
 * Generates a valid PDF 1.4 laboratory report document in pure TypeScript without external binaries.
 */
export function buildSimpleLabPdfBuffer(title: string, lines: string[]): Buffer {
  const safeText = (s: string) =>
    s
      .replace(/[^\x20-\x7E]/g, (ch) => {
        if (ch === '°') return ' deg';
        if (ch === 'µ' || ch === 'μ') return 'u';
        if (ch === '–' || ch === '—') return '-';
        if (ch === '±') return '+/-';
        return '?';
      })
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  const wrapped: string[] = [title, '='.repeat(Math.min(72, title.length)), ''];
  for (const rawLine of lines) {
    if (rawLine.length <= 88) {
      wrapped.push(rawLine);
    } else {
      let rest = rawLine;
      while (rest.length > 88) {
        wrapped.push(rest.slice(0, 88));
        rest = rest.slice(88);
      }
      if (rest) wrapped.push(rest);
    }
  }

  const linesPerPage = 46;
  const pageChunks: string[][] = [];
  for (let i = 0; i < wrapped.length; i += linesPerPage) {
    pageChunks.push(wrapped.slice(i, i + linesPerPage));
  }
  if (pageChunks.length === 0) pageChunks.push([title]);

  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Font
  const fontObjNum = 3;
  const firstPageObjNum = 4;
  const pageObjNums: number[] = [];

  for (let p = 0; p < pageChunks.length; p++) {
    pageObjNums.push(firstPageObjNum + p * 2);
  }

  objects[1] = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  objects[2] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj\n`;
  objects[3] = '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n';

  for (let p = 0; p < pageChunks.length; p++) {
    const pageObj = firstPageObjNum + p * 2;
    const contentObj = pageObj + 1;
    const chunk = pageChunks[p];
    const streamLines = ['BT', '/F1 9 Tf', '42 756 Td', '14 TL'];
    for (let i = 0; i < chunk.length; i++) {
      const txt = safeText(chunk[i]);
      if (i === 0) {
        streamLines.push(`(${txt}) Tj`);
      } else {
        streamLines.push(`T* (${txt}) Tj`);
      }
    }
    streamLines.push('ET');
    const streamBody = streamLines.join('\n');
    objects[pageObj] = `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObjNum} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`;
    objects[contentObj] = `${contentObj} 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream\nendobj\n`;
  }

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'utf8')];
  const offsets: number[] = [0];
  let byteOffset = chunks[0].length;

  for (let i = 1; i < objects.length; i++) {
    offsets[i] = byteOffset;
    const buf = Buffer.from(objects[i], 'utf8');
    chunks.push(buf);
    byteOffset += buf.length;
  }

  const xrefOffset = byteOffset;
  const xrefLines = [`xref\n0 ${objects.length}\n`, '0000000000 65535 f \n'];
  for (let i = 1; i < objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'utf8'));
  return Buffer.concat(chunks);
}

export function buildScientificReportPayload(params: {
  exportType: string;
  generatedAt: string;
  generatedByUid: string;
  records: ScienceMeasurementRecord[];
  qaResults: MeasurementQaResult[];
  uncertainties: MeasurementUncertaintyRecord[];
  instruments: ScienceInstrumentRecord[];
  calibrations: ScienceCalibrationRecord[];
  replicates: ReplicateGroupStatistics[];
}) {
  const summaryCounts = {
    totalMeasurements: params.records.length,
    validated: params.records.filter((r) => r.validationStatus === 'VALIDATED').length,
    warning: params.records.filter((r) => r.validationStatus === 'WARNING').length,
    reviewRequired: params.records.filter((r) => r.validationStatus === 'REVIEW_REQUIRED').length,
    rejected: params.records.filter((r) => r.validationStatus === 'REJECTED').length,
    syntheticTestRecords: params.records.filter((r) => Boolean(r.metadata?.isSyntheticTestData)).length,
    missingUncertainty: params.uncertainties.filter((u) => u.combinedStandardUncertainty === null).length,
    instrumentsTotal: params.instruments.length,
    expiredInstruments: params.instruments.filter((i) => i.currentCalibrationStatus === 'EXPIRED' || i.currentCalibrationStatus === 'OUT_OF_TOLERANCE').length,
  };

  return {
    schemaVersion: 'ecosphere-f05-report-1.0',
    exportType: params.exportType,
    generatedAt: params.generatedAt,
    generatedByUid: params.generatedByUid,
    scientificNotice:
      'Synthetic test records (isSyntheticTestData=true) validate software behavior only and must never be reported as real field observations.',
    summaryCounts,
    replicates: params.replicates,
    instruments: params.instruments,
    calibrations: params.calibrations,
    qaResults: params.qaResults,
    uncertainties: params.uncertainties,
    measurements: params.records,
  };
}

export function sha256Hex(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
