import React, { useState } from 'react';
import { Download, FileSpreadsheet, FileText, RefreshCw } from 'lucide-react';
import { Badge, Button, Panel, useToast } from '../../components/ui';
import type {
  BaciObservationSelectionRecord,
  ImpactEvaluationRecord,
  ImpactHistoryEventRecord,
  ImpactReportArtifactRecord,
} from '../../server/impact/impactTypes';
import { downloadBaciArtifact, generateBaciReport, recalculateBaciEvaluation } from './baciService';

interface Props {
  evaluation: ImpactEvaluationRecord | null;
  history: ImpactHistoryEventRecord[];
  artifacts: ImpactReportArtifactRecord[];
  observations: BaciObservationSelectionRecord[];
  onRefresh: () => void;
  isVerifiedCloud: boolean;
}

export const BaciHistoryAndReportsPanel: React.FC<Props> = ({
  evaluation,
  history,
  artifacts,
  observations,
  onRefresh,
  isVerifiedCloud,
}) => {
  const { pushToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'INCLUDED' | 'EXCLUDED'>('ALL');

  if (!evaluation) {
    return (
      <Panel title="Evaluation History, Provenance & Reports">
        <p className="text-sm text-slate-600">Select an evaluation to inspect immutable snapshot versions, screened observations, and SHA-256 report exports.</p>
      </Panel>
    );
  }

  const handleRecalculate = async () => {
    setBusy('recalc');
    try {
      const res = await recalculateBaciEvaluation(evaluation.id);
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || 'Recalculation failed.' });
      } else {
        pushToast({ tone: 'success', message: `Recalculated deterministically from snapshot (v${res.data?.evaluation.version}).` });
        onRefresh();
      }
    } finally {
      setBusy(null);
    }
  };

  const handleGenerate = async (format: 'CSV' | 'JSON' | 'PDF') => {
    setBusy(format);
    try {
      const res = await generateBaciReport(evaluation.id, format);
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || `Failed to generate ${format} report.` });
      } else {
        pushToast({ tone: 'success', message: `Generated SHA-256 verified ${format} artifact.` });
        onRefresh();
      }
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = async (art: ImpactReportArtifactRecord) => {
    const out = await downloadBaciArtifact(art.id, art.fileName);
    if (!out.ok) {
      pushToast({ tone: 'error', message: out.error || 'Download failed.' });
    } else {
      pushToast({ tone: 'success', message: `Downloaded ${art.fileName} (SHA-256: ${(out.sha256 || art.sha256).slice(0, 12)}…).` });
    }
  };

  const includedCount = observations.filter((o) => o.status === 'INCLUDED').length;
  const excludedCount = observations.filter((o) => o.status === 'EXCLUDED').length;
  const filteredObs = observations.filter((o) => filterStatus === 'ALL' || o.status === filterStatus).slice(0, 100);

  return (
    <div className="space-y-5">
      <Panel title="Reproducibility & SHA-256 Report Exports">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="text-xs text-slate-600 space-y-1">
            <div><span className="font-semibold">Evaluation ID:</span> <code className="bg-slate-100 px-1.5 py-0.5 rounded">{evaluation.id}</code> · Version <strong>v{evaluation.version}</strong></div>
            <div><span className="font-semibold">Input Snapshot SHA-256:</span> <code className="bg-slate-100 px-1.5 py-0.5 rounded break-all">{evaluation.inputSnapshotSha256 || 'Not yet executed'}</code></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
              disabled={!isVerifiedCloud || busy !== null}
              onClick={handleRecalculate}
            >
              {busy === 'recalc' ? 'Recalculating…' : 'Recalculate from Snapshot'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}
              disabled={!isVerifiedCloud || busy !== null}
              onClick={() => handleGenerate('CSV')}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<FileText className="h-3.5 w-3.5" />}
              disabled={!isVerifiedCloud || busy !== null}
              onClick={() => handleGenerate('JSON')}
            >
              Export JSON
            </Button>
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<FileText className="h-3.5 w-3.5" />}
              disabled={!isVerifiedCloud || busy !== null}
              onClick={() => handleGenerate('PDF')}
            >
              Export PDF Report
            </Button>
          </div>
        </div>

        {artifacts.length > 0 && (
          <div className="overflow-x-auto border-t border-slate-200 pt-3">
            <table className="min-w-full text-xs border-collapse">
              <thead>
                <tr className="text-left uppercase text-slate-500 border-b border-slate-200">
                  <th className="py-1.5 pr-3">File</th>
                  <th className="py-1.5 pr-3">Format</th>
                  <th className="py-1.5 pr-3">Size</th>
                  <th className="py-1.5 pr-3">SHA-256</th>
                  <th className="py-1.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {artifacts.map((art) => (
                  <tr key={art.id}>
                    <td className="py-2 pr-3 font-mono text-slate-800">{art.fileName}</td>
                    <td className="py-2 pr-3"><Badge text={art.format} tone="info" /></td>
                    <td className="py-2 pr-3">{(art.sizeBytes / 1024).toFixed(1)} KB</td>
                    <td className="py-2 pr-3 font-mono text-slate-500">{art.sha256.slice(0, 16)}…</td>
                    <td className="py-2">
                      <Button
                        variant="tertiary"
                        size="sm"
                        leadingIcon={<Download className="h-3.5 w-3.5" />}
                        onClick={() => handleDownload(art)}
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

      <Panel title="Version & Recalculation History">
        {history.length === 0 ? (
          <p className="text-sm text-slate-600">No history events recorded.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-xs">
            {history.map((h) => (
              <li key={h.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Badge text={`v${h.version} · ${h.eventType}`} tone="info" />
                  <span className="ml-2 text-slate-800">{h.summary}</span>
                </div>
                <span className="text-slate-500">{new Date(h.createdAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={`Observation Screening Audit (${includedCount} included · ${excludedCount} excluded)`}>
        <div className="flex flex-wrap gap-2 mb-3">
          {(['ALL', 'INCLUDED', 'EXCLUDED'] as const).map((st) => (
            <Button
              key={st}
              size="sm"
              variant={filterStatus === st ? 'primary' : 'secondary'}
              onClick={() => setFilterStatus(st)}
            >
              {st}
            </Button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs border-collapse">
            <thead>
              <tr className="text-left uppercase text-slate-500 border-b border-slate-200">
                <th className="py-1.5 pr-3">Record</th>
                <th className="py-1.5 pr-3">Site / Group</th>
                <th className="py-1.5 pr-3">Period</th>
                <th className="py-1.5 pr-3">Timestamp (UTC)</th>
                <th className="py-1.5 pr-3">Value</th>
                <th className="py-1.5 pr-3">QA / Cal</th>
                <th className="py-1.5">Status / Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredObs.map((o) => (
                <tr key={o.id}>
                  <td className="py-1.5 pr-3 font-mono">{o.sourceRecordId}</td>
                  <td className="py-1.5 pr-3">{o.siteId} <span className="text-slate-400">({o.siteGroup})</span></td>
                  <td className="py-1.5 pr-3">{o.periodRole}</td>
                  <td className="py-1.5 pr-3 font-mono text-slate-600">{o.measuredAtUtc.slice(0, 19)}</td>
                  <td className="py-1.5 pr-3 font-mono">
                    {o.canonicalValue !== null ? `${o.canonicalValue.toFixed(3)} ${o.canonicalUnit || ''}` : 'MISSING'}
                  </td>
                  <td className="py-1.5 pr-3">{o.qaStatus} / {o.calibrationStatus}</td>
                  <td className="py-1.5">
                    <Badge text={o.status} tone={o.status === 'INCLUDED' ? 'success' : 'warning'} />
                    {o.exclusionReason && <span className="ml-1.5 text-slate-600">{o.exclusionReason}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {observations.length > 100 && (
            <p className="text-xs text-slate-500 mt-2">Showing first 100 records; export CSV for the complete audit log.</p>
          )}
        </div>
      </Panel>
    </div>
  );
};
