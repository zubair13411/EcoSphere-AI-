import React, { useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import type {
  ImportBatchRecord,
  ImportRowPreview,
  ScienceExportRecord,
} from '../../server/science/scienceTypes';
import { Alert, Badge, Button, Checkbox, EmptyState, Panel, TextArea, TextField, useToast } from '../../components/ui';
import {
  commitScienceCsvImport,
  downloadScienceExportBlob,
  generateScienceExport,
  previewScienceCsvImport,
} from './scienceService';

export interface ScienceImportExportPanelProps {
  recentExports: ScienceExportRecord[];
  canImportExport: boolean;
  onRefresh: () => void;
}

const SAMPLE_SYNTHETIC_CSV = `parameter,value,unit,measuredAt,timezone,sampleId,siteId,lat,lng,horizontalUncertaintyM,samplingMethod,measurementMethod,replicateNumber,isSyntheticTestData
PH,7.32,dimensionless,2026-12-22T09:15:00+06:00,+06:00,SYN-IMP-01,turag-station-01,23.8055,90.3485,5,Grab surface 0.3m,APHA 4500-H+,1,true
DO,0.0071,g/L,2026-12-22T09:18:00+06:00,+06:00,SYN-IMP-01,turag-station-01,23.8055,90.3485,5,Grab surface 0.3m,ISO 17289 optical,1,true
EC,0.45,mS/cm,2026-12-22T09:20:00+06:00,+06:00,SYN-IMP-01,turag-station-01,23.8055,90.3485,5,Grab surface 0.3m,APHA 2510-B,1,true
WATER_TEMPERATURE,77,°F,2026-12-22T09:22:00+06:00,+06:00,SYN-IMP-01,turag-station-01,23.8055,90.3485,5,Grab surface 0.3m,Thermistor probe,1,true`;

export const ScienceImportExportPanel: React.FC<ScienceImportExportPanelProps> = ({
  recentExports,
  canImportExport,
  onRefresh,
}) => {
  const { pushToast } = useToast();
  const [filename, setFilename] = useState('synthetic-water-quality-batch.csv');
  const [csvText, setCsvText] = useState(SAMPLE_SYNTHETIC_CSV);
  const [markSynthetic, setMarkSynthetic] = useState(true);
  const [previewData, setPreviewData] = useState<(ImportBatchRecord & { rows: ImportRowPreview[] }) | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [exportBusy, setExportBusy] = useState<string | null>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const text = await file.text();
    setCsvText(text);
    setPreviewData(null);
  };

  const handlePreview = async () => {
    setPreviewing(true);
    try {
      const res = await previewScienceCsvImport({
        csvText,
        filename,
        isSyntheticTestData: markSynthetic,
      });
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'CSV preview failed.' });
        return;
      }
      setPreviewData(res.data.batch);
      pushToast({
        tone: 'info',
        message: `Preview ready: ${res.data.batch.validRows} valid, ${res.data.batch.rejectedRows} rejected.`,
      });
    } finally {
      setPreviewing(false);
    }
  };

  const handleCommit = async () => {
    if (!previewData) return;
    setCommitting(true);
    try {
      const res = await commitScienceCsvImport({
        batchId: previewData.id,
        idempotencyKey: `commit-${previewData.id}`,
        includeSuspectedDuplicates: true,
      });
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Transactional CSV commit failed.' });
        return;
      }
      setPreviewData({ ...res.data.batch, rows: res.data.rows });
      pushToast({
        tone: 'success',
        message: `Committed ${res.data.committedCount} measurement record(s) atomically.`,
      });
      onRefresh();
    } finally {
      setCommitting(false);
    }
  };

  const handleGenerateExport = async (exportType: ScienceExportRecord['exportType']) => {
    setExportBusy(exportType);
    try {
      const res = await generateScienceExport({ exportType });
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Failed to generate export.' });
        return;
      }
      await downloadScienceExportBlob(res.data.exportRecord.id, res.data.exportRecord.fileName);
      pushToast({
        tone: 'success',
        message: `Exported ${res.data.exportRecord.fileName} (SHA-256 ${res.data.exportRecord.sha256.slice(0, 12)}…)`,
      });
      onRefresh();
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Download failed.',
      });
    } finally {
      setExportBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* CSV Import Wizard */}
      <Panel
        eyebrow="Transactional Batch Ingestion"
        title="CSV Import & QA/QC Preview Wizard"
        provenanceSummary="Validates units, normalizes ISO 8601 timestamps, detects duplicates, and commits accepted rows inside a single SQLite transaction."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <TextField label="Batch Filename" value={filename} onChange={(e) => setFilename(e.target.value)} />
            <div>
              <label className="type-label block mb-1.5 text-[var(--color-text-primary)]">
                Upload CSV File (optional)
              </label>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileUpload}
                className="block w-full text-sm text-[var(--color-text-secondary)] file:mr-3 file:py-2 file:px-3 file:rounded-[var(--radius-s)] file:border file:border-[var(--color-border-control)] file:bg-[var(--color-bg-surface)] file:text-[var(--color-text-primary)]"
              />
            </div>
          </div>

          <TextArea
            label="CSV Payload"
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setPreviewData(null);
            }}
            maxLength={100000}
            className="font-mono text-xs"
          />

          <Checkbox
            label="Tag imported rows as synthetic QA/QC test data"
            checked={markSynthetic}
            onChange={setMarkSynthetic}
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              isLoading={previewing}
              disabled={!canImportExport}
              leadingIcon={<FileSpreadsheet className="h-4 w-4" />}
              onClick={handlePreview}
            >
              1. Parse & Preview QA/QC
            </Button>
            <Button
              variant="primary"
              isLoading={committing}
              disabled={!canImportExport || !previewData || previewData.status === 'COMMITTED' || previewData.validRows === 0}
              leadingIcon={<Upload className="h-4 w-4" />}
              onClick={handleCommit}
            >
              2. Commit Accepted Rows ({previewData?.validRows ?? 0})
            </Button>
          </div>

          {previewData && (
            <div className="space-y-3 pt-3 border-t border-[var(--color-border-subtle)]">
              <Alert
                tone={previewData.rejectedRows > 0 ? 'warning' : 'success'}
                title={`Batch ${previewData.id} · ${previewData.status}`}
                message={`Total: ${previewData.totalRows} · Eligible: ${previewData.validRows} · Rejected: ${previewData.rejectedRows} · Duplicate Suspected: ${previewData.duplicateRows}`}
              />
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                      <th className="py-2 pr-3">Row</th>
                      <th className="py-2 pr-3">Parameter</th>
                      <th className="py-2 pr-3">Submitted</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">QA / Rejection Explanation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {previewData.rows.map((r) => (
                      <tr key={r.rowNumber}>
                        <td className="py-2 pr-3 font-mono">{r.rowNumber}</td>
                        <td className="py-2 pr-3 font-medium">{r.rawRow.parameter || '—'}</td>
                        <td className="py-2 pr-3 font-mono tabular-nums">
                          {r.rawRow.value} {r.rawRow.unit}
                        </td>
                        <td className="py-2 pr-3">
                          <Badge
                            text={r.status}
                            tone={
                              r.status === 'REJECTED'
                                ? 'error'
                                : r.status === 'ACCEPTED'
                                  ? 'success'
                                  : 'warning'
                            }
                            size="sm"
                          />
                        </td>
                        <td className="py-2 text-[var(--color-text-secondary)]">
                          {r.rejectionReason ||
                            r.qaPreview?.flags.map((f) => f.code).join(', ') ||
                            'Ready'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* Scientific Exports & Checksums */}
      <Panel
        eyebrow="Reproducible Artifacts"
        title="Scientific Reports & SHA-256 Verified Exports"
        provenanceSummary="Every generated file is persisted on disk with a cryptographic SHA-256 digest and unit/provenance metadata."
      >
        <div className="flex flex-wrap gap-2 mb-5">
          {(
            [
              ['MEASUREMENTS_CSV', 'Export CSV'],
              ['MEASUREMENTS_JSON', 'Export JSON Bundle'],
              ['MEASUREMENTS_GEOJSON', 'Export GeoJSON'],
              ['QA_REPORT', 'Scientific QA/QC Report'],
              ['CALIBRATION_REPORT', 'Calibration Report'],
              ['UNCERTAINTY_REPORT', 'Uncertainty Report'],
              ['REPLICATE_REPORT', 'Replicate Stats Report'],
              ['LAB_PDF_REPORT', 'Download PDF Lab Report'],
            ] as Array<[ScienceExportRecord['exportType'], string]>
          ).map(([type, label]) => (
            <Button
              key={type}
              variant="secondary"
              size="sm"
              isLoading={exportBusy === type}
              disabled={!canImportExport}
              leadingIcon={<Download className="h-3.5 w-3.5" />}
              onClick={() => handleGenerateExport(type)}
            >
              {label}
            </Button>
          ))}
        </div>

        {recentExports.length === 0 ? (
          <EmptyState
            title="No exports generated yet"
            reason="Generate CSV, JSON, GeoJSON, or PDF scientific reports above to view their SHA-256 checksums."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2 pr-3">File</th>
                  <th className="py-2 pr-3">Format</th>
                  <th className="py-2 pr-3">Records</th>
                  <th className="py-2 pr-3">SHA-256 Checksum</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border-subtle)]">
                {recentExports.map((exp) => (
                  <tr key={exp.id}>
                    <td className="py-2 pr-3 font-mono">{exp.fileName}</td>
                    <td className="py-2 pr-3">{exp.format}</td>
                    <td className="py-2 pr-3 font-mono tabular-nums">{exp.recordCount}</td>
                    <td className="py-2 pr-3 font-mono">{exp.sha256}</td>
                    <td className="py-2">
                      <Button
                        size="sm"
                        variant="tertiary"
                        onClick={() => downloadScienceExportBlob(exp.id, exp.fileName)}
                      >
                        Download
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};
