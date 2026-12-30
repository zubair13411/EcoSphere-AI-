import React, { useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, Panel, Select, TextField, useToast } from '../../components/ui';
import type { VerificationMode, VerificationResult } from '../../server/ledger/ledgerTypes';
import {
  formatVerificationStatusLabel,
  mapVerificationBadgeTone,
  runLedgerVerification,
  truncateHash,
} from './ledgerService';

export interface LedgerVerificationPanelProps {
  isVerifiedCloud: boolean;
  history: Array<Omit<VerificationResult, 'findings'> & { triggeredByUid: string }>;
  onVerified: (result: VerificationResult) => void;
}

export const LedgerVerificationPanel: React.FC<LedgerVerificationPanelProps> = ({
  isVerifiedCloud,
  history,
  onVerified,
}) => {
  const { pushToast } = useToast();
  const [mode, setMode] = useState<VerificationMode>('full');
  const [eventId, setEventId] = useState('');
  const [startSeq, setStartSeq] = useState('1');
  const [endSeq, setEndSeq] = useState('');
  const [sourceType, setSourceType] = useState('citizen_report');
  const [sourceRecordId, setSourceRecordId] = useState('');
  const [checkpointId, setCheckpointId] = useState('');
  const [running, setRunning] = useState(false);
  const [latestResult, setLatestResult] = useState<VerificationResult | null>(null);

  const handleVerify = async (overrideMode?: VerificationMode) => {
    const activeMode = overrideMode ?? mode;
    if (!isVerifiedCloud) {
      pushToast({ tone: 'warning', message: 'Sign in with a verified Firebase account to run verification.' });
      return;
    }
    setRunning(true);
    try {
      const res = await runLedgerVerification({
        mode: activeMode,
        eventId: activeMode === 'single' ? eventId.trim() : undefined,
        startSeq: activeMode === 'range' && startSeq ? Number(startSeq) : undefined,
        endSeq: activeMode === 'range' && endSeq ? Number(endSeq) : undefined,
        sourceType: activeMode === 'source' ? sourceType : undefined,
        sourceRecordId: activeMode === 'source' ? sourceRecordId.trim() : undefined,
        checkpointId: activeMode === 'checkpoint' && checkpointId.trim() ? checkpointId.trim() : undefined,
      });
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Verification request failed.' });
        return;
      }
      setLatestResult(res.data.verification);
      onVerified(res.data.verification);
      pushToast({
        tone: res.data.verification.status === 'VERIFIED' ? 'success' : 'warning',
        message: `Verification completed: ${formatVerificationStatusLabel(res.data.verification.status)}`,
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <Panel
        title="Cryptographic Verification Workspace"
        provenanceSummary="Independently recalculates every payload hash, chain link, sequence position, and schema version from raw ledger records."
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <Select
            label="Verification mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as VerificationMode)}
            options={[
              { value: 'full', label: 'Full-chain verification' },
              { value: 'range', label: 'Sequence range verification' },
              { value: 'single', label: 'Single event verification' },
              { value: 'source', label: 'Source record history' },
              { value: 'checkpoint', label: 'Latest / specific checkpoint' },
              { value: 'post_restore', label: 'Post-restore validation' },
            ]}
          />

          {mode === 'single' && (
            <TextField
              label="Event ID"
              placeholder="evl-..."
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
            />
          )}

          {mode === 'range' && (
            <>
              <TextField
                label="Start sequence"
                type="number"
                min={1}
                value={startSeq}
                onChange={(e) => setStartSeq(e.target.value)}
              />
              <TextField
                label="End sequence (optional)"
                type="number"
                min={1}
                value={endSeq}
                onChange={(e) => setEndSeq(e.target.value)}
              />
            </>
          )}

          {mode === 'source' && (
            <>
              <Select
                label="Source type"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value)}
                options={[
                  { value: 'citizen_report', label: 'Citizen Report' },
                  { value: 'scientific_measurement', label: 'Scientific Measurement' },
                  { value: 'verification_decision', label: 'Verification Decision' },
                  { value: 'intervention', label: 'Intervention' },
                  { value: 'hydrology_analysis', label: 'Hydrology Analysis' },
                  { value: 'satellite_analysis', label: 'Satellite Analysis' },
                  { value: 'soil_sample', label: 'Soil Sample' },
                  { value: 'sensor_device', label: 'IoT Sensor Device' },
                  { value: 'comparison_dataset', label: 'Comparison Dataset' },
                ]}
              />
              <TextField
                label="Source record ID"
                placeholder="rep-... / meas-... / iv-..."
                value={sourceRecordId}
                onChange={(e) => setSourceRecordId(e.target.value)}
              />
            </>
          )}

          {mode === 'checkpoint' && (
            <TextField
              label="Checkpoint ID (blank = latest)"
              placeholder="cp-..."
              value={checkpointId}
              onChange={(e) => setCheckpointId(e.target.value)}
            />
          )}

          <div className="flex gap-2">
            <Button variant="primary" onClick={() => void handleVerify()} isLoading={running} disabled={!isVerifiedCloud}>
              {running ? 'Verifying…' : 'Run verification'}
            </Button>
            <Button variant="secondary" onClick={() => void handleVerify('full')} disabled={running || !isVerifiedCloud}>
              Verify all
            </Button>
          </div>
        </div>
      </Panel>

      {latestResult && (
        <Panel
          title={`Result: ${formatVerificationStatusLabel(latestResult.status)}`}
          provenanceSummary={`Mode: ${latestResult.mode} • Verified at ${latestResult.verifiedAt}`}
        >
          <div className="space-y-4">
            <Alert
              tone={
                latestResult.status === 'VERIFIED'
                  ? 'success'
                  : latestResult.status === 'TAMPER_DETECTED' || latestResult.status === 'VERIFICATION_ERROR'
                    ? 'error'
                    : 'warning'
              }
              title={
                latestResult.status === 'VERIFIED'
                  ? 'Integrity checks passed'
                  : latestResult.status === 'TAMPER_DETECTED'
                    ? 'TAMPERING DETECTED — Chain integrity compromised'
                    : formatVerificationStatusLabel(latestResult.status)
              }
              message={latestResult.summaryMessage}
            />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]">
                <div className="text-xs text-[var(--color-text-muted)]">Examined</div>
                <div className="text-lg font-mono font-semibold">{latestResult.totalExamined}</div>
              </div>
              <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]">
                <div className="text-xs text-[var(--color-text-muted)]">Valid</div>
                <div className="text-lg font-mono font-semibold text-[#2d6a43]">{latestResult.validCount}</div>
              </div>
              <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]">
                <div className="text-xs text-[var(--color-text-muted)]">Invalid</div>
                <div className="text-lg font-mono font-semibold text-[#a62626]">{latestResult.invalidCount}</div>
              </div>
              <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]">
                <div className="text-xs text-[var(--color-text-muted)]">Unsupported</div>
                <div className="text-lg font-mono font-semibold">{latestResult.unsupportedCount}</div>
              </div>
            </div>

            {latestResult.firstInvalidSequence !== null && (
              <div className="p-4 rounded-[var(--radius-s)] border border-[#a62626]/40 bg-[#fef2f2] space-y-2 text-xs">
                <div className="flex items-center gap-2 text-[#8f1d1d] font-medium text-sm">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  Earliest failure at sequence #{latestResult.firstInvalidSequence} ({latestResult.failureCategory})
                </div>
                <div>Affected Event ID: <span className="font-mono">{latestResult.affectedEventId || '—'}</span></div>
                <div>Expected Hash: <span className="font-mono break-all">{latestResult.expectedHash || '—'}</span></div>
                <div>Actual Hash: <span className="font-mono break-all">{latestResult.actualHash || '—'}</span></div>
              </div>
            )}

            {latestResult.orphanedSourceReferences.length > 0 && (
              <Alert
                tone="warning"
                title="Orphaned source references detected"
                message={`${latestResult.orphanedSourceReferences.length} event(s) point to source records no longer present in primary tables.`}
              />
            )}
          </div>
        </Panel>
      )}

      <Panel title="Recent Verification Runs" provenanceSummary="Persisted log of independent hash-chain verification checks.">
        {history.length === 0 ? (
          <p className="text-sm text-[var(--color-text-secondary)]">No verification runs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-border-subtle)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Mode</th>
                  <th className="py-2 pr-3">Examined / Valid / Invalid</th>
                  <th className="py-2 pr-3">Failure</th>
                  <th className="py-2">Verified At</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id || h.verifiedAt} className="border-b border-[var(--color-border-subtle)]">
                    <td className="py-2.5 pr-3">
                      <Badge
                        text={formatVerificationStatusLabel(h.status)}
                        tone={mapVerificationBadgeTone(h.status)}
                        size="sm"
                      />
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs">{h.mode}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs">
                      {h.totalExamined} / {h.validCount} / {h.invalidCount}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-[var(--color-text-secondary)]">
                      {h.firstInvalidSequence !== null
                        ? `#${h.firstInvalidSequence} (${h.failureCategory}) ${truncateHash(h.affectedEventId, 8, 4)}`
                        : (
                          <span className="inline-flex items-center gap-1 text-[#2d6a43]">
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> None
                          </span>
                        )}
                    </td>
                    <td className="py-2.5 font-mono text-xs text-[var(--color-text-muted)]">
                      {h.verifiedAt.slice(0, 19).replace('T', ' ')} UTC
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
