import React, { useState } from 'react';
import { Copy, Download, FileCode2 } from 'lucide-react';
import { Alert, Badge, Button, Panel, Select, TextField, useToast } from '../../components/ui';
import type { LedgerExportArtifactRecord } from '../../server/ledger/ledgerTypes';
import { createLedgerExport, downloadLedgerExport, truncateHash } from './ledgerService';

export interface LedgerExportsPanelProps {
  isVerifiedCloud: boolean;
  exportsList: LedgerExportArtifactRecord[];
  onRefresh: () => void;
}

export const LedgerExportsPanel: React.FC<LedgerExportsPanelProps> = ({
  isVerifiedCloud,
  exportsList,
  onRefresh,
}) => {
  const { pushToast } = useToast();
  const [format, setFormat] = useState<'JSON' | 'CSV' | 'REPORT_TXT'>('JSON');
  const [startSeq, setStartSeq] = useState('');
  const [endSeq, setEndSeq] = useState('');
  const [sourceType, setSourceType] = useState('');
  const [sourceRecordId, setSourceRecordId] = useState('');
  const [generating, setGenerating] = useState(false);

  const handleExport = async () => {
    if (!isVerifiedCloud) {
      pushToast({ tone: 'warning', message: 'Sign in with a verified Firebase account to export evidence packages.' });
      return;
    }
    setGenerating(true);
    try {
      const res = await createLedgerExport({
        format,
        startSeq: startSeq ? Number(startSeq) : undefined,
        endSeq: endSeq ? Number(endSeq) : undefined,
        sourceType: sourceType || undefined,
        sourceRecordId: sourceRecordId.trim() || undefined,
      });
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Failed to generate export.' });
        return;
      }
      await downloadLedgerExport(res.data.artifact);
      pushToast({
        tone: 'success',
        message: `Exported ${res.data.artifact.fileName} (${res.data.artifact.eventCount} event(s)).`,
      });
      onRefresh();
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Export download error.' });
    } finally {
      setGenerating(false);
    }
  };

  const verifierCmd = 'python3 scripts/verify_evidence_package.py <downloaded-package.json>';

  return (
    <div className="space-y-6">
      <Panel
        title="Portable Evidence Export"
        provenanceSummary="Exports include canonical payloads, payload hashes, previous hashes, current hashes, schema versions, and an explicit complete-vs-subset scope manifest."
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <Select
            label="Export format"
            value={format}
            onChange={(e) => setFormat(e.target.value as 'JSON' | 'CSV' | 'REPORT_TXT')}
            options={[
              { value: 'JSON', label: 'Portable JSON Verification Package' },
              { value: 'CSV', label: 'RFC 4180 CSV (formula-safe)' },
              { value: 'REPORT_TXT', label: 'Human-Readable Verification Report (.txt)' },
            ]}
          />
          <TextField
            label="Start sequence (optional)"
            type="number"
            min={1}
            placeholder="All events"
            value={startSeq}
            onChange={(e) => setStartSeq(e.target.value)}
          />
          <TextField
            label="End sequence (optional)"
            type="number"
            min={1}
            placeholder="Latest"
            value={endSeq}
            onChange={(e) => setEndSeq(e.target.value)}
          />
          <Select
            label="Filter source type (optional)"
            value={sourceType}
            onChange={(e) => setSourceType(e.target.value)}
            options={[
              { value: '', label: 'All source types' },
              { value: 'citizen_report', label: 'Citizen Report' },
              { value: 'scientific_measurement', label: 'Scientific Measurement' },
              { value: 'verification_decision', label: 'Verification Decision' },
              { value: 'intervention', label: 'Intervention' },
            ]}
          />
          <TextField
            label="Filter source record ID (optional)"
            placeholder="rep-... / meas-..."
            value={sourceRecordId}
            onChange={(e) => setSourceRecordId(e.target.value)}
          />
          <Button
            variant="primary"
            onClick={() => void handleExport()}
            isLoading={generating}
            disabled={!isVerifiedCloud}
            leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
          >
            Generate & download
          </Button>
        </div>

        {(startSeq || endSeq || sourceType || sourceRecordId) && (
          <div className="mt-4">
            <Alert
              tone="warning"
              title="Partial subset export"
              message="Because filters or sequence bounds are set, this export will be explicitly flagged isCompleteLedger: false and must not be represented as the entire ledger."
            />
          </div>
        )}
      </Panel>

      <Panel
        title="Independent Offline Verifier (Python Standard Library)"
        provenanceSummary="External reviewers can verify any exported JSON package without logging into EcoSphere AI or installing Node.js packages."
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-[var(--radius-s)] bg-[#141715] text-[#e7efe8] font-mono text-xs">
          <span className="flex items-center gap-2 break-all">
            <FileCode2 className="h-4 w-4 shrink-0 text-[#97c9a6]" aria-hidden="true" />
            {verifierCmd}
          </span>
          <Button
            variant="onDark"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(verifierCmd).catch(() => {});
              pushToast({ tone: 'success', message: 'Verification command copied.' });
            }}
            leadingIcon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Copy
          </Button>
        </div>
        <p className="text-xs text-[var(--color-text-secondary)] mt-3 leading-relaxed">
          The verifier ignores server-reported status flags, re-canonicalizes every event payload using{' '}
          <span className="font-mono">ecosphere-jcs-v1</span>, recalculates SHA-256 payload and envelope chain hashes, checks sequence continuity,
          and exits with code <span className="font-mono">0</span> only if all applicable integrity checks pass.
        </p>
      </Panel>

      <Panel title="Generated Exports" provenanceSummary="Previously exported verification artifacts with SHA-256 checksums.">
        {exportsList.length === 0 ? (
          <p className="text-sm text-[var(--color-text-secondary)]">No evidence packages exported yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-border-subtle)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="py-2 pr-3">File</th>
                  <th className="py-2 pr-3">Scope</th>
                  <th className="py-2 pr-3">Events</th>
                  <th className="py-2 pr-3">SHA-256</th>
                  <th className="py-2 text-right">Download</th>
                </tr>
              </thead>
              <tbody>
                {exportsList.map((art) => (
                  <tr key={art.id} className="border-b border-[var(--color-border-subtle)]">
                    <td className="py-2.5 pr-3 font-mono text-xs">{art.fileName}</td>
                    <td className="py-2.5 pr-3">
                      <Badge
                        text={art.isCompleteLedger ? 'COMPLETE' : 'SUBSET'}
                        tone={art.isCompleteLedger ? 'success' : 'warning'}
                        size="sm"
                      />
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs">{art.eventCount}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs">{truncateHash(art.sha256)}</td>
                    <td className="py-2.5 text-right">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void downloadLedgerExport(art).catch((e) => pushToast({ tone: 'error', message: e.message }))}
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
