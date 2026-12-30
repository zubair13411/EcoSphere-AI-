import React, { useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import type {
  MeasurementDuplicateReviewRecord,
  MeasurementQaResult,
  MeasurementUncertaintyRecord,
  ReplicateGroupStatistics,
  ScienceMeasurementRecord,
  ValidationHistoryEntry,
} from '../../server/science/scienceTypes';
import { Alert, Badge, Button, EmptyState, Panel, TextField, useToast } from '../../components/ui';
import {
  resolveScienceDuplicate,
  revalidateScienceRecord,
  reviewScienceRecordDecision,
} from './scienceService';

export interface ScienceQaQcLabPanelProps {
  selectedDetail: {
    record: ScienceMeasurementRecord;
    qaResult: MeasurementQaResult | null;
    uncertainty: MeasurementUncertaintyRecord | null;
    history: ValidationHistoryEntry[];
  } | null;
  duplicates: MeasurementDuplicateReviewRecord[];
  replicates: ReplicateGroupStatistics[];
  canRevalidate: boolean;
  canReviewerDecide: boolean;
  onRefresh: () => void;
  onReloadDetail: (id: string) => void;
}

function statusBadgeTone(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  if (status === 'PASS' || status === 'VALIDATED' || status === 'CONSISTENT') return 'success';
  if (status === 'REJECTED' || status === 'CONFIRMED_DUPLICATE') return 'error';
  if (status === 'REVIEW_REQUIRED' || status === 'PENDING' || status === 'INCONSISTENT') return 'warning';
  if (status === 'WARNING') return 'info';
  return 'neutral';
}

export const ScienceQaQcLabPanel: React.FC<ScienceQaQcLabPanelProps> = ({
  selectedDetail,
  duplicates,
  replicates,
  canRevalidate,
  canReviewerDecide,
  onRefresh,
  onReloadDetail,
}) => {
  const { pushToast } = useToast();
  const [uInst, setUInst] = useState('0.02');
  const [uCal, setUCal] = useState('0.015');
  const [uRep, setURep] = useState('0.01');
  const [reviewNotes, setReviewNotes] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleRevalidate = async (withUnc: boolean) => {
    if (!selectedDetail) return;
    setBusyId('revalidate');
    try {
      const unc = withUnc
        ? {
            instrumentUncertainty: Number(uInst),
            calibrationUncertainty: Number(uCal),
            repeatabilityUncertainty: Number(uRep),
          }
        : undefined;
      const res = await revalidateScienceRecord(selectedDetail.record.id, unc);
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || 'QA/QC re-evaluation failed.' });
        return;
      }
      pushToast({ tone: 'success', message: `QA/QC re-evaluated: ${res.data?.qaResult.overallStatus}` });
      onReloadDetail(selectedDetail.record.id);
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewerDecision = async (decision: 'VALIDATED' | 'REJECTED') => {
    if (!selectedDetail) return;
    setBusyId(decision);
    try {
      const res = await reviewScienceRecordDecision(selectedDetail.record.id, decision, reviewNotes);
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || 'Review decision failed.' });
        return;
      }
      pushToast({ tone: 'success', message: `Reviewer recorded decision: ${decision}` });
      onReloadDetail(selectedDetail.record.id);
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveDuplicate = async (
    dupId: string,
    status: 'CONFIRMED_DUPLICATE' | 'LEGITIMATE_REPLICATE' | 'DISMISSED',
  ) => {
    setBusyId(dupId);
    try {
      const res = await resolveScienceDuplicate(dupId, status, 'Reviewed in Water Quality QA/QC Laboratory');
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || 'Duplicate resolution failed.' });
        return;
      }
      pushToast({ tone: 'success', message: `Duplicate case marked ${status}.` });
      onRefresh();
      if (selectedDetail) onReloadDetail(selectedDetail.record.id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <Panel
        eyebrow="Explainable QA/QC & Uncertainty"
        title={
          selectedDetail
            ? `Inspection: ${selectedDetail.record.id} (${selectedDetail.record.parameter})`
            : 'Select a Measurement to Inspect QA/QC Findings'
        }
        actions={
          selectedDetail && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                text={selectedDetail.record.validationStatus}
                tone={statusBadgeTone(selectedDetail.record.validationStatus)}
              />
              {selectedDetail.record.metadata?.isSyntheticTestData && (
                <Badge text="Synthetic Test Data" tone="simulated" />
              )}
              <Button
                variant="secondary"
                size="sm"
                isLoading={busyId === 'revalidate'}
                disabled={!canRevalidate}
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => handleRevalidate(false)}
              >
                Re-run QA/QC
              </Button>
            </div>
          )
        }
      >
        {!selectedDetail ? (
          <EmptyState
            title="No measurement selected"
            reason="Select any measurement row in the Registry tab to inspect explainable rule findings, GUM uncertainty, watershed intersection, and validation history."
          />
        ) : (
          <div className="space-y-6">
            {/* Value, Provenance & Watershed Context */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-b border-[var(--color-border-subtle)] pb-4">
              <div>
                <p className="type-caption text-[var(--color-text-muted)]">Canonical Value vs Submitted</p>
                <p className="type-heading-m font-mono tabular-nums text-[var(--color-text-primary)]">
                  {selectedDetail.record.canonicalValue} {selectedDetail.record.canonicalUnit}
                </p>
                <p className="type-body-s font-mono text-[var(--color-text-secondary)]">
                  Original: {selectedDetail.record.originalValue} {selectedDetail.record.originalUnit}
                </p>
              </div>
              <div>
                <p className="type-caption text-[var(--color-text-muted)]">Timestamps & Spatial CRS</p>
                <p className="type-body-s font-mono tabular-nums text-[var(--color-text-primary)]">
                  UTC: {selectedDetail.record.measuredAt}
                </p>
                <p className="type-body-s font-mono text-[var(--color-text-secondary)]">
                  Orig: {selectedDetail.record.originalTimestamp} ({selectedDetail.record.originalTimezone})
                </p>
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  {selectedDetail.record.lat !== null && selectedDetail.record.lng !== null
                    ? `${selectedDetail.record.lat}, ${selectedDetail.record.lng} (${selectedDetail.record.crs}, ±${selectedDetail.record.horizontalUncertaintyM ?? '?'} m)`
                    : 'No spatial coordinates'}
                </p>
              </div>
              <div>
                <p className="type-caption text-[var(--color-text-muted)]">Watershed Intersection</p>
                <p className="type-body-s font-medium text-[var(--color-text-primary)]">
                  {selectedDetail.record.watershedAssociation?.status || 'NONE'}
                </p>
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  {selectedDetail.record.watershedAssociation?.note || 'No watershed linkage evaluated.'}
                </p>
              </div>
            </div>

            {/* Explainable QA/QC Flags */}
            <div className="space-y-3">
              <h3 className="type-heading-s text-[var(--color-text-primary)]">
                QA/QC Rule Findings ({selectedDetail.qaResult?.flags.length ?? 0})
              </h3>
              <div className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
                {(selectedDetail.qaResult?.flags ?? []).map((f, idx) => (
                  <div key={idx} className="p-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge text={f.code} tone={statusBadgeTone(f.severity)} size="sm" />
                        <span className="type-label text-[var(--color-text-primary)]">{f.category}</span>
                        <span className="type-mono-s text-[var(--color-text-muted)]">
                          Field: {f.affectedField} · Rule {f.detectionRule} ({f.ruleVersion})
                        </span>
                      </div>
                    </div>
                    <p className="type-body-s text-[var(--color-text-secondary)]">{f.explanation}</p>
                    <p className="type-body-s text-[var(--color-text-muted)]">
                      Action: {f.suggestedAction}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* GUM Uncertainty Assessment */}
            <div className="border-t border-[var(--color-border-subtle)] pt-4 space-y-3">
              <h3 className="type-heading-s text-[var(--color-text-primary)]">
                Measurement Uncertainty (GUM Propagation)
              </h3>
              {selectedDetail.uncertainty && selectedDetail.uncertainty.combinedStandardUncertainty !== null ? (
                <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <p className="type-caption text-[var(--color-text-muted)]">Combined Standard Uncertainty (u_c)</p>
                    <p className="type-heading-m font-mono tabular-nums text-[var(--color-text-primary)]">
                      ±{selectedDetail.uncertainty.combinedStandardUncertainty} {selectedDetail.record.canonicalUnit}
                    </p>
                  </div>
                  <div>
                    <p className="type-caption text-[var(--color-text-muted)]">
                      Expanded Uncertainty (U, k={selectedDetail.uncertainty.coverageFactor})
                    </p>
                    <p className="type-heading-m font-mono tabular-nums text-[var(--color-text-primary)]">
                      ±{selectedDetail.uncertainty.expandedUncertainty} {selectedDetail.record.canonicalUnit}
                    </p>
                  </div>
                  <div className="type-body-s text-[var(--color-text-secondary)]">
                    {selectedDetail.uncertainty.coverageInterpretation}
                  </div>
                </div>
              ) : (
                <Alert
                  tone="warning"
                  title="UNCERTAINTY_MISSING"
                  message={
                    selectedDetail.uncertainty?.inputProvenance ||
                    'No uncertainty components supplied; uncertainty is not fabricated.'
                  }
                />
              )}

              {canRevalidate && (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end pt-2">
                  <TextField label="u_inst" type="number" step="any" value={uInst} onChange={(e) => setUInst(e.target.value)} />
                  <TextField label="u_cal" type="number" step="any" value={uCal} onChange={(e) => setUCal(e.target.value)} />
                  <TextField label="u_rep" type="number" step="any" value={uRep} onChange={(e) => setURep(e.target.value)} />
                  <Button
                    variant="secondary"
                    isLoading={busyId === 'revalidate'}
                    onClick={() => handleRevalidate(true)}
                  >
                    Compute GUM Uncertainty
                  </Button>
                </div>
              )}
            </div>

            {/* Reviewer Sign-off */}
            {canReviewerDecide && (
              <div className="border-t border-[var(--color-border-subtle)] pt-4 flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[240px]">
                  <TextField
                    label="Reviewer Audit Note"
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="Document verification decision rationale..."
                  />
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={busyId === 'VALIDATED'}
                  leadingIcon={<CheckCircle2 className="h-4 w-4" />}
                  onClick={() => handleReviewerDecision('VALIDATED')}
                >
                  Approve Record
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  isLoading={busyId === 'REJECTED'}
                  leadingIcon={<ShieldAlert className="h-4 w-4" />}
                  onClick={() => handleReviewerDecision('REJECTED')}
                >
                  Reject Record
                </Button>
              </div>
            )}

            {/* Validation History */}
            <div className="border-t border-[var(--color-border-subtle)] pt-4 space-y-2">
              <h3 className="type-heading-s text-[var(--color-text-primary)]">
                Immutable Validation History ({selectedDetail.history.length})
              </h3>
              <ul className="space-y-1.5 text-sm">
                {selectedDetail.history.map((h) => (
                  <li
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-[var(--color-border-subtle)]"
                  >
                    <span className="font-mono text-xs text-[var(--color-text-secondary)]">
                      {h.evaluatedAt} · {h.ruleVersion}
                    </span>
                    <Badge text={h.overallStatus} tone={statusBadgeTone(h.overallStatus)} size="sm" />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Panel>

      {/* Duplicate Detection & Resolution Queue */}
      <Panel
        eyebrow="Deterministic Deduplication"
        title={`Suspected Duplicate Cases (${duplicates.length})`}
        provenanceSummary="Suspected duplicates are never deleted automatically. Resolve each pair with an auditable decision."
      >
        {duplicates.length === 0 ? (
          <EmptyState
            title="No duplicate cases queued"
            reason="Exact and likely duplicate measurement pairs appear here automatically when detected."
          />
        ) : (
          <div className="divide-y divide-[var(--color-border-subtle)]">
            {duplicates.map((d) => (
              <div key={d.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 min-w-[260px] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge text={d.classification} tone="warning" size="sm" />
                    <Badge text={d.status} tone={statusBadgeTone(d.status)} size="sm" />
                    <span className="type-mono-s text-[var(--color-text-muted)]">
                      Primary: {d.primaryMeasurementId} ↔ Suspect: {d.suspectedDuplicateId}
                    </span>
                  </div>
                  <p className="type-body-s text-[var(--color-text-secondary)]">{d.matchReason}</p>
                </div>
                {d.status === 'PENDING' && canRevalidate && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="danger"
                      isLoading={busyId === d.id}
                      onClick={() => handleResolveDuplicate(d.id, 'CONFIRMED_DUPLICATE')}
                    >
                      Confirm Duplicate
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      isLoading={busyId === d.id}
                      onClick={() => handleResolveDuplicate(d.id, 'LEGITIMATE_REPLICATE')}
                    >
                      Mark Replicate
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Replicate Statistics Table */}
      <Panel
        eyebrow="Inferential & Descriptive Dispersion"
        title={`Replicate Group Statistics (${replicates.length})`}
        provenanceSummary="Distinguishes sample SD (n-1), population SD (n), SE, and 95% Student's t CI. Omits CV% on logarithmic/interval scales (pH, °C)."
      >
        {replicates.length === 0 ? (
          <EmptyState
            title="No replicate groups recorded"
            reason="Submit multiple measurements sharing a Sample ID and Parameter to compute replicate statistics."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2 pr-3 font-medium">Sample ID</th>
                  <th className="py-2 pr-3 font-medium">Param</th>
                  <th className="py-2 pr-3 font-medium">Valid / Total</th>
                  <th className="py-2 pr-3 font-medium">Mean ± Sample SD</th>
                  <th className="py-2 pr-3 font-medium">95% t-CI</th>
                  <th className="py-2 pr-3 font-medium">CV% / Note</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border-subtle)]">
                {replicates.map((rep) => (
                  <tr key={rep.id}>
                    <td className="py-2 pr-3 font-mono text-xs">{rep.sampleId}</td>
                    <td className="py-2 pr-3 font-medium">{rep.parameter}</td>
                    <td className="py-2 pr-3 font-mono tabular-nums">
                      {rep.validCount}/{rep.totalCount}
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums">
                      {rep.mean !== null ? `${rep.mean} ± ${rep.sampleStdDev ?? 0} ${rep.canonicalUnit}` : 'N/A'}
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-xs">
                      {rep.confidenceInterval95
                        ? `[${rep.confidenceInterval95.lower}, ${rep.confidenceInterval95.upper}]`
                        : rep.insufficientDataReason || 'Insufficient'}
                    </td>
                    <td className="py-2 pr-3 text-xs text-[var(--color-text-secondary)]">
                      {rep.cvMeaningful && rep.coefficientOfVariationPct !== null
                        ? `${rep.coefficientOfVariationPct}%`
                        : rep.cvNote}
                    </td>
                    <td className="py-2">
                      <Badge text={rep.replicateConsistencyStatus} tone={statusBadgeTone(rep.replicateConsistencyStatus)} size="sm" />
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
