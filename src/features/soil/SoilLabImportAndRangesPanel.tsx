import React, { useCallback, useEffect, useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import { Alert, Badge, Button, Panel, Select, TextField, useToast } from '../../components/ui';
import {
  ALL_SOIL_PARAMETERS,
  SOIL_PARAMETER_DEFINITIONS,
  type SoilImportBatchRecord,
  type SoilMoistureBasis,
  type SoilParameter,
  type SoilParameterRangeRecord,
} from '../../server/soil/soilTypes';
import {
  deleteSoilRange,
  fetchSoilImportBatches,
  importSoilCsv,
  upsertSoilRange,
} from './soilService';

export interface SoilLabImportAndRangesPanelProps {
  siteId: string;
  siteName: string;
  canWriteSamples: boolean;
  isAdmin: boolean;
  ranges: SoilParameterRangeRecord[];
  onUpdated: () => void;
}

const CSV_TEMPLATE = [
  'sampled_at,depth_cm,parameter,value,unit,moisture_basis,method,extract_method,instrument_or_lab,note',
  '2026-12-01T09:00:00Z,15,moisture,26.4,%,VOLUMETRIC,TDR probe (volumetric),,Field Probe A1,Morning reading',
  '2026-12-01T09:00:00Z,15,ph,6.4,pH,,1:2.5 soil:water suspension,1:2.5 water,Central Soil Lab,Lab replicate',
  '2026-12-01T09:00:00Z,15,ec,0.42,dS/m,,1:5 soil:water extract,1:5 water,Central Soil Lab,',
].join('\n');

export const SoilLabImportAndRangesPanel: React.FC<SoilLabImportAndRangesPanelProps> = ({
  siteId,
  siteName,
  canWriteSamples,
  isAdmin,
  ranges,
  onUpdated,
}) => {
  const { pushToast } = useToast();
  const [providerName, setProviderName] = useState('');
  const [fileName, setFileName] = useState('soil-lab-report.csv');
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importErrors, setImportErrors] = useState<Array<{ row: number; message: string }>>([]);
  const [batches, setBatches] = useState<SoilImportBatchRecord[]>([]);

  // Range configurator (admin only)
  const [rangeParam, setRangeParam] = useState<SoilParameter>('ph');
  const [rangeScope, setRangeScope] = useState<'site' | 'global'>('site');
  const [rangeMin, setRangeMin] = useState('5.5');
  const [rangeMax, setRangeMax] = useState('7.5');
  const [rangeDepth, setRangeDepth] = useState('');
  const [rangeBasis, setRangeBasis] = useState<SoilMoistureBasis>('VOLUMETRIC');
  const [rangeStandard, setRangeStandard] = useState('');
  const [savingRange, setSavingRange] = useState(false);

  const loadBatches = useCallback(async () => {
    const res = await fetchSoilImportBatches(siteId);
    if (res.ok && res.data) {
      setBatches(res.data.imports);
    }
  }, [siteId]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  const handleDownloadTemplate = () => {
    const blob = new Blob([CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ecosphere-soil-lab-template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFileName(f.name);
    const text = await f.text();
    setCsvText(text);
  };

  const handleImport = async () => {
    setImportErrors([]);
    if (!providerName.trim()) {
      pushToast({ tone: 'error', message: 'Enter the lab or provider name before importing.' });
      return;
    }
    if (!csvText.trim()) {
      pushToast({ tone: 'error', message: 'Paste CSV rows or select a .csv file first.' });
      return;
    }
    setImporting(true);
    try {
      const res = await importSoilCsv(siteId, {
        providerName: providerName.trim(),
        fileName,
        csvText,
      });
      if (!res.ok || !res.data) {
        if (Array.isArray(res.data?.errors)) setImportErrors(res.data.errors);
        pushToast({ tone: 'error', message: res.error?.message || 'CSV import failed validation.' });
        return;
      }
      setImportErrors(res.data.errors || []);
      pushToast({
        tone: res.data.errors.length > 0 ? 'warning' : 'success',
        message: `Imported ${res.data.createdCount} row(s) (${res.data.deduplicatedCount} deduplicated, ${res.data.errors.length} rejected).`,
      });
      setCsvText('');
      await loadBatches();
      onUpdated();
    } finally {
      setImporting(false);
    }
  };

  const handleSaveRange = async (e: React.FormEvent) => {
    e.preventDefault();
    const minV = Number(rangeMin);
    const maxV = Number(rangeMax);
    if (!Number.isFinite(minV) || !Number.isFinite(maxV) || maxV < minV) {
      pushToast({ tone: 'error', message: 'Min and Max must be valid numbers with Max ≥ Min.' });
      return;
    }
    const def = SOIL_PARAMETER_DEFINITIONS[rangeParam];
    setSavingRange(true);
    try {
      const res = await upsertSoilRange({
        siteId: rangeScope === 'site' ? siteId : null,
        parameter: rangeParam,
        unit: def.defaultUnit,
        moistureBasis: rangeParam === 'moisture' ? rangeBasis : null,
        depthCm: rangeDepth.trim() ? Number(rangeDepth) : null,
        minValue: minV,
        maxValue: maxV,
        referenceStandard: rangeStandard.trim(),
      });
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || 'Unable to save reference range.' });
        return;
      }
      pushToast({ tone: 'success', message: `Reference range saved for ${def.shortLabel}.` });
      onUpdated();
    } finally {
      setSavingRange(false);
    }
  };

  const handleDeleteRange = async (rangeId: string) => {
    const res = await deleteSoilRange(rangeId);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Failed to delete range.' });
      return;
    }
    pushToast({ tone: 'success', message: 'Reference range removed.' });
    onUpdated();
  };

  return (
    <div className="space-y-6">
      <Panel
        title="Laboratory CSV Import"
        provenanceSummary={`Imported rows are always tagged data origin IMPORTED with your provider attribution and anchored in the evidence ledger for ${siteName}.`}
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={handleDownloadTemplate}
            leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Download template
          </Button>
        }
      >
        {!canWriteSamples ? (
          <Alert
            tone="info"
            title="Researcher or admin role required"
            message="Lab CSV imports require a verified researcher or administrator account."
          />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TextField
                label="Lab / provider name *"
                placeholder="e.g., Central Soil Testing Lab"
                value={providerName}
                onChange={(e) => setProviderName(e.target.value)}
              />
              <div>
                <label className="block type-label text-[var(--color-text-primary)] mb-1">
                  Upload CSV file
                </label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => void handleFilePick(e)}
                  className="text-sm text-[var(--color-text-secondary)]"
                />
              </div>
            </div>

            <div>
              <label className="block type-label text-[var(--color-text-primary)] mb-1">
                CSV contents
              </label>
              <textarea
                rows={6}
                placeholder={CSV_TEMPLATE}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full p-3 font-mono text-xs rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]"
              />
            </div>

            <div className="flex justify-end">
              <Button
                variant="primary"
                onClick={() => void handleImport()}
                isLoading={importing}
                leadingIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
              >
                Validate & import CSV
              </Button>
            </div>

            {importErrors.length > 0 && (
              <Alert
                tone="warning"
                title={`${importErrors.length} row(s) rejected`}
                message={importErrors
                  .slice(0, 6)
                  .map((e) => `Row ${e.row}: ${e.message}`)
                  .join(' | ')}
              />
            )}
          </div>
        )}
      </Panel>

      <Panel
        title={`Configured Reference Ranges (${ranges.length})`}
        provenanceSummary="Used per parameter for 'Within configured range' vs 'Outside configured range' status. No composite soil health score is generated in version 1."
      >
        {ranges.length === 0 ? (
          <p className="text-sm text-[var(--color-text-secondary)] mb-4">
            No reference ranges configured yet. Parameters show &ldquo;No range configured&rdquo; until an administrator adds bounds.
          </p>
        ) : (
          <div className="overflow-x-auto mb-5">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-border-subtle)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="py-2 pr-3">Parameter</th>
                  <th className="py-2 pr-3">Bounds</th>
                  <th className="py-2 pr-3">Scope / Depth</th>
                  <th className="py-2 pr-3">Reference</th>
                  {isAdmin && <th className="py-2 text-right">Remove</th>}
                </tr>
              </thead>
              <tbody>
                {ranges.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--color-border-subtle)]">
                    <td className="py-2.5 pr-3 font-medium">
                      {SOIL_PARAMETER_DEFINITIONS[r.parameter].shortLabel}
                      {r.moistureBasis ? ` (${r.moistureBasis.toLowerCase()})` : ''}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs">
                      {r.minValue}–{r.maxValue} {r.unit}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge
                        text={`${r.siteId ? 'Site' : 'Global'}${r.depthCm !== null ? ` · ${r.depthCm} cm` : ''}`}
                        tone="neutral"
                        size="sm"
                      />
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-[var(--color-text-secondary)]">
                      {r.referenceStandard || '—'}
                    </td>
                    {isAdmin && (
                      <td className="py-2.5 text-right">
                        <Button
                          variant="tertiary"
                          size="sm"
                          onClick={() => void handleDeleteRange(r.id)}
                          aria-label="Delete range"
                          leadingIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        >
                          Remove
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {isAdmin && (
          <form onSubmit={(e) => void handleSaveRange(e)} className="pt-4 border-t border-[var(--color-border-subtle)] space-y-3">
            <h3 className="type-label text-[var(--color-text-primary)]">Configure reference range (Admin)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              <Select
                label="Parameter"
                value={rangeParam}
                onChange={(e) => setRangeParam(e.target.value as SoilParameter)}
                options={ALL_SOIL_PARAMETERS.map((k) => ({
                  value: k,
                  label: SOIL_PARAMETER_DEFINITIONS[k].shortLabel,
                }))}
              />
              <Select
                label="Scope"
                value={rangeScope}
                onChange={(e) => setRangeScope(e.target.value as 'site' | 'global')}
                options={[
                  { value: 'site', label: 'This site only' },
                  { value: 'global', label: 'All sites (global)' },
                ]}
              />
              <TextField
                label={`Min (${SOIL_PARAMETER_DEFINITIONS[rangeParam].defaultUnit})`}
                type="number"
                step="any"
                required
                value={rangeMin}
                onChange={(e) => setRangeMin(e.target.value)}
              />
              <TextField
                label={`Max (${SOIL_PARAMETER_DEFINITIONS[rangeParam].defaultUnit})`}
                type="number"
                step="any"
                required
                value={rangeMax}
                onChange={(e) => setRangeMax(e.target.value)}
              />
              <TextField
                label="Depth cm (optional)"
                type="number"
                step="0.5"
                placeholder="Any depth"
                value={rangeDepth}
                onChange={(e) => setRangeDepth(e.target.value)}
              />
              {rangeParam === 'moisture' ? (
                <Select
                  label="Moisture basis"
                  value={rangeBasis}
                  onChange={(e) => setRangeBasis(e.target.value as SoilMoistureBasis)}
                  options={[
                    { value: 'VOLUMETRIC', label: 'Volumetric' },
                    { value: 'GRAVIMETRIC', label: 'Gravimetric' },
                  ]}
                />
              ) : (
                <TextField
                  label="Reference note"
                  placeholder="FAO / local guide"
                  value={rangeStandard}
                  onChange={(e) => setRangeStandard(e.target.value)}
                />
              )}
            </div>
            <div className="flex justify-end">
              <Button variant="secondary" size="sm" type="submit" isLoading={savingRange}>
                Save range
              </Button>
            </div>
          </form>
        )}
      </Panel>

      <Panel
        title="Lab Import History"
        provenanceSummary="Audit record of CSV imports submitted to this site."
      >
        {batches.length === 0 ? (
          <p className="text-sm text-[var(--color-text-secondary)]">No CSV imports recorded for this site yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-border-subtle)] text-left uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="py-2 pr-3">Provider</th>
                  <th className="py-2 pr-3">File</th>
                  <th className="py-2 pr-3">Accepted / Rejected</th>
                  <th className="py-2 pr-3">SHA-256</th>
                  <th className="py-2">Imported</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className="border-b border-[var(--color-border-subtle)]">
                    <td className="py-2 pr-3 font-medium">{b.providerName}</td>
                    <td className="py-2 pr-3 font-mono">{b.fileName}</td>
                    <td className="py-2 pr-3 font-mono">
                      {b.acceptedCount} / {b.rejectedCount} (of {b.rowCount})
                    </td>
                    <td className="py-2 pr-3 font-mono">{b.sha256.slice(0, 12)}…</td>
                    <td className="py-2 font-mono text-[var(--color-text-muted)]">
                      {b.createdAt.slice(0, 19).replace('T', ' ')}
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
