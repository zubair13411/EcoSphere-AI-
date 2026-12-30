import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  CopyCheck,
  Lock,
  MessageSquareWarning,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  ErrorState,
  Panel,
  TextArea,
  TextField,
  useToast,
} from '../../components/ui';
import type { VerificationChecklistItem } from '../../data/types';
import { DEFAULT_REVIEWER_CHECKLIST, getReportCategoryMeta } from './reportCatalog';
import {
  type ReportViewerContext,
  canTransitionReportStatus,
  isReportOwner,
  isReviewerOrAdmin,
} from './reportLifecycle';
import { ReportEvidenceCard } from './ReportEvidencePreview';
import { ReportStatusBadge } from './ReportStatusBadge';
import { defaultReportService } from './reportService';

type DecisionChoice =
  | 'UNDER_REVIEW'
  | 'ADDITIONAL_INFORMATION_REQUESTED'
  | 'VERIFIED'
  | 'REJECTED'
  | 'DUPLICATE';

export const ReviewerReportDetailPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { reportId } = useParams<{ reportId: string }>();
  const navigate = useNavigate();
  const { isAuthenticated, personaKey, roles, profile, settings } = useAuth();
  const { pushToast } = useToast();

  const viewer: ReportViewerContext = useMemo(
    () => ({
      isAuthenticated,
      personaKey,
      roles,
      displayName: profile.displayName,
    }),
    [isAuthenticated, personaKey, roles, profile.displayName],
  );

  const [revision, setRevision] = useState(0);
  const [checklist, setChecklist] = useState<VerificationChecklistItem[]>(() =>
    DEFAULT_REVIEWER_CHECKLIST.map((item) => ({ ...item })),
  );
  const [publicFeedback, setPublicFeedback] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [duplicateOf, setDuplicateOf] = useState('');
  const [pendingDecision, setPendingDecision] = useState<DecisionChoice | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);

  useEffect(() => {
    const unsub = defaultReportService.subscribe(() => setRevision((r) => r + 1));
    return unsub;
  }, []);

  const lookup = useMemo(() => {
    if (!isReviewerOrAdmin(roles)) {
      return {
        ok: false as const,
        error: {
          code: 'FORBIDDEN' as const,
          message: 'Reviewer or administrator access is required.',
        },
      };
    }
    if (!reportId) {
      return {
        ok: false as const,
        error: { code: 'NOT_FOUND' as const, message: 'Report ID missing.' },
      };
    }
    return defaultReportService.getReportById(reportId, viewer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportId, viewer, roles, revision]);

  if (!lookup.ok) {
    return (
      <AppShell routeMeta={routeMeta}>
        <div className="space-y-4">
          <Link to="/app/reports/review">
            <Button type="button" variant="secondary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to review queue
            </Button>
          </Link>
          <ErrorState kind="permission" message={lookup.error.message} />
        </div>
      </AppShell>
    );
  }

  const report = lookup.data;
  const isSelfAuthored = isReportOwner(report, viewer);
  const catMeta = getReportCategoryMeta(report.category);

  const toggleChecklist = (index: number) => {
    setChecklist((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, met: !item.met } : item)),
    );
  };

  const handleConfirmDecision = async () => {
    if (!pendingDecision) return;
    setDecisionBusy(true);
    const res = await defaultReportService.applyReviewDecision({
      reportId: report.id,
      nextStatus: pendingDecision,
      publicFeedback,
      internalNotes,
      checklist,
      duplicateOf: pendingDecision === 'DUPLICATE' ? duplicateOf : undefined,
      viewer,
      settings,
    });
    setDecisionBusy(false);
    setPendingDecision(null);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error.message });
      return;
    }
    pushToast({ tone: 'success', message: `Review decision recorded (${pendingDecision}).` });
    setPublicFeedback('');
    setInternalNotes('');
  };

  const decisionTitle: Record<DecisionChoice, string> = {
    UNDER_REVIEW: 'Move report to Under review?',
    ADDITIONAL_INFORMATION_REQUESTED: 'Request additional information from contributor?',
    VERIFIED: 'Approve report as Community-verified?',
    REJECTED: 'Reject report with explanation?',
    DUPLICATE: 'Mark report as duplicate?',
  };

  const decisionDescriptions: Record<DecisionChoice, string> = {
    UNDER_REVIEW: 'Marks this submission as actively under reviewer inspection.',
    ADDITIONAL_INFORMATION_REQUESTED:
      'Returns the submission to the contributor so they can edit and resubmit evidence.',
    VERIFIED:
      'Confirms community plausibility review passed. This does not imply laboratory or scientific certification.',
    REJECTED:
      'Closes the report with your stated explanation visible to the contributor and audit log.',
    DUPLICATE:
      `Links this submission as a duplicate of ${duplicateOf || 'the selected canonical record'}.`,
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/app/reports/review">
            <Button type="button" variant="secondary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to review queue
            </Button>
          </Link>

          <Link to={`/app/reports/${report.id}`}>
            <Button type="button" variant="tertiary" size="sm">
              Open contributor view
            </Button>
          </Link>
        </div>

        {isSelfAuthored && (
          <Alert
            tone="warning"
            title="Self-review restricted (separation of duties)"
            message="You authored this report under your active contributor profile. Another reviewer or administrator must adjudicate it."
          />
        )}

        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] items-start">
          {/* Left Column: Full Observation, Restricted Coordinates, Evidence & Audit */}
          <div className="space-y-6">
            <Panel
              title={report.title}
              actions={<ReportStatusBadge status={report.status} size="md" />}
            >
              <div className="space-y-4">
                <p className="type-body-s text-[var(--color-text-muted)] -mt-2">
                  {report.id} · Submitted by {report.ownerDisplay} · {catMeta.label}
                </p>

                <p className="type-body-m text-[var(--color-text-primary)] whitespace-pre-line">
                  {report.description}
                </p>

                {report.privateCoordinates && (
                  <div className="rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-sunken)]/50 p-3 space-y-1">
                    <p className="type-label text-[var(--color-text-primary)] inline-flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-[var(--color-warning)]" aria-hidden="true" />
                      Reviewer-authorized coordinates (private from public)
                    </p>
                    <p className="type-mono-s text-[var(--color-text-primary)]">
                      Raw: {report.privateCoordinates.lat.toFixed(5)}, {report.privateCoordinates.lng.toFixed(5)} · Public masked: {report.location?.label} (±{report.publicPrecisionM} m)
                    </p>
                  </div>
                )}

                {report.measurements && report.measurements.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-[var(--color-border-subtle)]">
                    <p className="type-label text-[var(--color-text-secondary)]">
                      Attached unverified measurements ({report.measurements.length})
                    </p>
                    <ul className="space-y-1 type-body-s text-[var(--color-text-primary)]">
                      {report.measurements.map((m) => (
                        <li key={m.id}>
                          • {m.parameter}:{' '}
                          <span className="type-mono-s">
                            {m.isUnknown || m.value === null ? 'Unknown / Unavailable' : `${m.value} ${m.unit}`}
                          </span>{' '}
                          ({m.source})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </Panel>

            {/* Potential Duplicate Candidates */}
            {report.potentialDuplicates && report.potentialDuplicates.length > 0 && (
              <Panel title="Potential Duplicate Suggestions">
                <div className="space-y-3">
                  <p className="type-body-s text-[var(--color-text-secondary)]">
                    Heuristic similarity matches (non-binding). A human reviewer decides whether to link a duplicate.
                  </p>
                  <div className="space-y-2.5">
                    {report.potentialDuplicates.map((cand) => (
                      <div
                        key={cand.candidateReportId}
                        className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40 p-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/app/reports/${cand.candidateReportId}`}
                              className="type-label text-[var(--color-link)] hover:underline underline-offset-4"
                            >
                              {cand.candidateTitle} ({cand.candidateReportId})
                            </Link>
                            <Badge
                              text={`${Math.round(cand.score * 100)}% match`}
                              tone="warning"
                              size="sm"
                            />
                          </div>
                          <p className="type-body-s text-[var(--color-text-muted)]">
                            {cand.reasons.join(' · ')}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setDuplicateOf(cand.candidateReportId)}
                        >
                          Use ID as canonical
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              </Panel>
            )}

            {/* Supporting Evidence (including original authorized download) */}
            <Panel title={`Evidence Files (${report.evidence.length})`}>
              <div className="space-y-4">
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  Reviewers can inspect EXIF-stripped public previews and download authorized unstripped originals.
                </p>
                {report.evidence.length === 0 ? (
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    No attachments included in this report.
                  </p>
                ) : (
                  <div className="grid gap-3">
                    {report.evidence.map((ev) => (
                      <ReportEvidenceCard
                        key={ev.id}
                        reportId={report.id}
                        item={ev}
                        viewer={viewer}
                        canViewOriginal
                      />
                    ))}
                  </div>
                )}
              </div>
            </Panel>
          </div>

          {/* Right Column: Reviewer Checklist & Decision Console */}
          <div className="space-y-6">
            <Panel title="Reviewer Decision & Checklist">
              <div className="space-y-5">
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  Record checklist evaluation, contributor-facing feedback, and restricted internal notes.
                </p>

                <div className="space-y-2.5">
                  <p className="type-label text-[var(--color-text-primary)]">
                    Verification criteria (TS-1 rubric)
                  </p>
                  {checklist.map((item, idx) => (
                    <Checkbox
                      key={item.criterion}
                      label={item.criterion}
                      checked={item.met}
                      onChange={() => toggleChecklist(idx)}
                      disabled={isSelfAuthored}
                    />
                  ))}
                </div>

                <TextArea
                  label="Public feedback / decision rationale"
                  value={publicFeedback}
                  onChange={(e) => setPublicFeedback(e.target.value)}
                  rows={3}
                  disabled={isSelfAuthored}
                  placeholder="Visible to contributor and audit timeline (minimum 10 characters required when requesting info, rejecting, or linking duplicate)."
                />

                <TextArea
                  label="Internal reviewer notes (restricted to reviewers & admins)"
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  rows={2}
                  disabled={isSelfAuthored}
                  placeholder="Optional internal triage context; stripped from public and standard member views."
                />

                <TextField
                  label="Canonical report ID (only if marking Duplicate)"
                  value={duplicateOf}
                  onChange={(e) => setDuplicateOf(e.target.value)}
                  disabled={isSelfAuthored}
                  placeholder="e.g. RPT-001"
                />

                <div className="grid gap-2 pt-2 border-t border-[var(--color-border-subtle)]">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={
                      isSelfAuthored || !canTransitionReportStatus(report.status, 'UNDER_REVIEW')
                    }
                    leadingIcon={<ClipboardCheck className="h-4 w-4" />}
                    onClick={() => setPendingDecision('UNDER_REVIEW')}
                  >
                    Move to Under review
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    disabled={
                      isSelfAuthored ||
                      !canTransitionReportStatus(report.status, 'ADDITIONAL_INFORMATION_REQUESTED')
                    }
                    leadingIcon={<MessageSquareWarning className="h-4 w-4" />}
                    onClick={() => setPendingDecision('ADDITIONAL_INFORMATION_REQUESTED')}
                  >
                    Request additional information
                  </Button>

                  <Button
                    type="button"
                    variant="primary"
                    disabled={
                      isSelfAuthored || !canTransitionReportStatus(report.status, 'VERIFIED')
                    }
                    leadingIcon={<CheckCircle2 className="h-4 w-4" />}
                    onClick={() => setPendingDecision('VERIFIED')}
                  >
                    Approve as Community-verified
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    disabled={
                      isSelfAuthored || !canTransitionReportStatus(report.status, 'DUPLICATE')
                    }
                    leadingIcon={<CopyCheck className="h-4 w-4" />}
                    onClick={() => setPendingDecision('DUPLICATE')}
                  >
                    Mark as duplicate
                  </Button>

                  <Button
                    type="button"
                    variant="danger"
                    disabled={
                      isSelfAuthored || !canTransitionReportStatus(report.status, 'REJECTED')
                    }
                    leadingIcon={<XCircle className="h-4 w-4" />}
                    onClick={() => setPendingDecision('REJECTED')}
                  >
                    Reject with explanation
                  </Button>
                </div>

                {!canTransitionReportStatus(report.status, 'VERIFIED') &&
                  !canTransitionReportStatus(report.status, 'UNDER_REVIEW') && (
                    <div className="rounded-[var(--radius-xs)] bg-[var(--color-bg-sunken)] p-2.5 flex items-center gap-2 type-body-s text-[var(--color-text-muted)]">
                      <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>This submission is in a closed terminal status and cannot transition further.</span>
                    </div>
                  )}
              </div>
            </Panel>

            {report.history.length > 0 && (
              <Panel title="Full Audit Log (including internal notes)">
                <ol className="space-y-2.5 text-[var(--color-text-secondary)] type-body-s">
                  {report.history.map((h) => (
                    <li key={h.id ?? h.at} className="border-b border-[var(--color-border-subtle)] pb-2 last:border-b-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="text-[var(--color-text-primary)]">{h.action}</strong>
                        {h.internalOnly && <Badge text="Internal" tone="warning" size="sm" />}
                      </div>
                      <p className="type-mono-s text-[var(--color-text-muted)]">{h.at}</p>
                      {h.note && <p className="mt-0.5">{h.note}</p>}
                    </li>
                  ))}
                </ol>
              </Panel>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(pendingDecision)}
        onClose={() => setPendingDecision(null)}
        onConfirm={() => void handleConfirmDecision()}
        title={pendingDecision ? decisionTitle[pendingDecision] : ''}
        consequence={pendingDecision ? decisionDescriptions[pendingDecision] : ''}
        confirmLabel={decisionBusy ? 'Recording decision...' : 'Confirm decision'}
        tone={pendingDecision === 'REJECTED' ? 'danger' : 'primary'}
      />
    </AppShell>
  );
};
