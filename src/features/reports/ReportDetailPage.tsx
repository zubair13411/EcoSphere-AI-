import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ClipboardCheck,
  Clock,
  FileEdit,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { DataProvenanceLabel } from '../../components/data/DataProvenanceLabel';
import { formatTimestampPair } from '../../data/provenance';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  ErrorState,
  Panel,
  TextField,
  useToast,
} from '../../components/ui';
import { getReportCategoryMeta } from './reportCatalog';
import {
  type ReportViewerContext,
  authorizeReportAction,
  canTransitionReportStatus,
  isDraftStatus,
  isNeedsMoreInfoStatus,
  isReportOwner,
  isReviewerOrAdmin,
  normalizeReportStatus,
} from './reportLifecycle';
import { ReportEvidenceCard } from './ReportEvidencePreview';
import { ReportStatusBadge } from './ReportStatusBadge';
import { defaultReportService } from './reportService';

export const ReportDetailPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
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
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);

  useEffect(() => {
    const unsub = defaultReportService.subscribe(() => setRevision((r) => r + 1));
    return unsub;
  }, []);

  const lookup = useMemo(() => {
    if (!reportId) {
      return {
        ok: false as const,
        error: { code: 'NOT_FOUND' as const, message: 'Missing report identifier.' },
      };
    }
    return defaultReportService.getReportById(reportId, viewer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportId, viewer, revision]);

  const handleWithdrawConfirm = async () => {
    if (!reportId) return;
    setWithdrawBusy(true);
    const res = await defaultReportService.withdrawReport({
      reportId,
      reason: withdrawReason.trim() || 'Withdrawn by contributor.',
      viewer,
      settings,
      userEmail: profile.email,
    });
    setWithdrawBusy(false);
    setWithdrawOpen(false);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error.message });
      return;
    }
    pushToast({ tone: 'info', message: 'Report withdrawn. Status and timeline updated.' });
  };

  if (!lookup.ok) {
    return (
      <AppShell routeMeta={routeMeta}>
        <div className="space-y-4">
          <Link to="/app/reports">
            <Button type="button" variant="secondary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to all reports
            </Button>
          </Link>
          <ErrorState
            kind={lookup.error.code === 'FORBIDDEN' ? 'permission' : 'network'}
            message={lookup.error.message}
          />
        </div>
      </AppShell>
    );
  }

  const report = lookup.data;
  const catMeta = getReportCategoryMeta(report.category);
  const isOwner = isReportOwner(report, viewer);
  const canReviewRole = isReviewerOrAdmin(roles);
  const canSeeOriginalEvidence = authorizeReportAction('view_original_evidence', report, viewer).allowed;
  const canSeePrivateCoords = Boolean(report.privateCoordinates);
  const canWithdraw =
    isOwner && canTransitionReportStatus(report.status, 'WITHDRAWN') && !isDraftStatus(report.status);
  const needsMoreInfo = isOwner && isNeedsMoreInfoStatus(report.status);
  const normStatus = normalizeReportStatus(report.status);
  const observedPair = formatTimestampPair(report.observedAt);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        {/* Top Breadcrumb Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/app/reports">
            <Button type="button" variant="secondary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              All reports
            </Button>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {isOwner && isDraftStatus(report.status) && (
              <Link to={`/app/reports/${report.id}/edit`}>
                <Button type="button" variant="primary" size="sm" leadingIcon={<FileEdit className="h-4 w-4" />}>
                  Edit draft
                </Button>
              </Link>
            )}
            {needsMoreInfo && (
              <Link to={`/app/reports/${report.id}/edit`}>
                <Button type="button" variant="primary" size="sm" leadingIcon={<RefreshCw className="h-4 w-4" />}>
                  Update &amp; resubmit
                </Button>
              </Link>
            )}
            {canWithdraw && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<Undo2 className="h-4 w-4" />}
                onClick={() => setWithdrawOpen(true)}
              >
                Withdraw report
              </Button>
            )}
            {canReviewRole && !isDraftStatus(report.status) && (
              <Link to={`/app/reports/review/${report.id}`}>
                <Button
                  type="button"
                  variant={isOwner ? 'secondary' : 'primary'}
                  size="sm"
                  leadingIcon={<ClipboardCheck className="h-4 w-4" />}
                >
                  Open in Reviewer View
                </Button>
              </Link>
            )}
          </div>
        </div>

        {/* Status Alerts */}
        {needsMoreInfo && (
          <Alert
            tone="warning"
            title="Reviewer requested additional details"
            message={
              report.publicFeedback ??
              'Open Update & resubmit to attach additional context or evidence.'
            }
          />
        )}
        {normStatus === 'REJECTED' && report.rejectionReason && (
          <Alert
            tone="error"
            title="Report rejected during community review"
            message={report.rejectionReason}
          />
        )}
        {normStatus === 'DUPLICATE' && report.duplicateOf && (
          <Alert
            tone="info"
            title="Linked as duplicate submission"
            message={`This observation was linked by a reviewer to canonical report ${report.duplicateOf}.`}
          />
        )}
        {normStatus === 'WITHDRAWN' && (
          <Alert
            tone="info"
            title="Withdrawn by contributor"
            message={report.withdrawalReason ?? 'This submission was withdrawn.'}
          />
        )}
        {normStatus === 'VERIFIED' && (
          <Alert
            tone="success"
            title="Community-verified observation (non-laboratory)"
            message="Verified against community review guidelines for plausibility and supporting evidence. Community verification is distinct from accredited laboratory or scientific certification."
          />
        )}

        {/* Section 1: Contributor Observation Claim */}
        <Panel
          title={report.title}
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              <ReportStatusBadge status={report.status} size="md" />
              <DataProvenanceLabel
                provenance={{
                  origin: report.origin,
                  sourceName: report.sourceName,
                  observedAt: report.observedAt,
                  isDemo: report.isDemo,
                  isSimulated: report.isSimulated,
                  quality: report.quality,
                  reviewState: report.reviewState,
                }}
                size="sm"
              />
            </div>
          }
        >
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-muted)] -mt-2">
              Report ID: {report.id} · Submitted by {report.ownerDisplay}
            </p>

            <div className="flex flex-wrap gap-2">
              <Badge text={catMeta.label} tone="neutral" size="sm" />
              {report.subcategory && <Badge text={report.subcategory} tone="neutral" size="sm" />}
              {report.frequency && (
                <Badge text={`Frequency: ${report.frequency.replace(/_/g, ' ')}`} tone="neutral" size="sm" />
              )}
              {isOwner && <Badge text="Author view" tone="info" size="sm" />}
            </div>

            <div className="space-y-1.5">
              <p className="type-eyebrow text-[var(--color-text-muted)]">
                Contributor observation claim
              </p>
              <p className="type-body-m text-[var(--color-text-primary)] whitespace-pre-line">
                {report.description}
              </p>
            </div>

            {(report.observedImpact || report.contextNotes) && (
              <div className="grid gap-4 sm:grid-cols-2 pt-3 border-t border-[var(--color-border-subtle)]">
                {report.observedImpact && (
                  <div>
                    <p className="type-label text-[var(--color-text-secondary)]">Observed impact</p>
                    <p className="type-body-s text-[var(--color-text-primary)] mt-1">
                      {report.observedImpact}
                    </p>
                  </div>
                )}
                {report.contextNotes && (
                  <div>
                    <p className="type-label text-[var(--color-text-secondary)]">
                      Weather / site context notes
                    </p>
                    <p className="type-body-s text-[var(--color-text-primary)] mt-1">
                      {report.contextNotes}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-4 pt-3 border-t border-[var(--color-border-subtle)] type-body-s text-[var(--color-text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Observed (UTC): {observedPair.utc} ({observedPair.local})
              </span>
              {report.submittedAt && (
                <span>Submitted: {formatTimestampPair(report.submittedAt).utc}</span>
              )}
              {report.verifiedAt && (
                <span>Verified: {formatTimestampPair(report.verifiedAt).utc}</span>
              )}
            </div>
          </div>
        </Panel>

        {/* Section 2: Location & Geographic Privacy */}
        <Panel title="Location & Geographic Privacy Protection">
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Public views always mask residential or exact coordinates. Unmasked internal coordinates remain restricted to the report author, reviewers, and admins.
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="type-label text-[var(--color-text-primary)] inline-flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
                    Public Masked Location
                  </span>
                  <Badge text={`±${report.publicPrecisionM} m grid`} tone="info" size="sm" />
                </div>
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  {report.location?.label ?? 'Area-level disclosure'}
                </p>
                {report.location && (
                  <p className="type-mono-s text-[var(--color-text-muted)]">
                    Public coordinates: {report.location.lat.toFixed(4)}, {report.location.lng.toFixed(4)}
                  </p>
                )}
              </div>

              {canSeePrivateCoords && report.privateCoordinates ? (
                <div className="rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-label text-[var(--color-text-primary)] inline-flex items-center gap-1.5">
                      <Lock className="h-4 w-4 text-[var(--color-warning)]" aria-hidden="true" />
                      Restricted Reference Coordinates
                    </span>
                    <Badge text="Owner / Reviewer only" tone="warning" size="sm" />
                  </div>
                  <p className="type-mono-s text-[var(--color-text-primary)]">
                    {report.privateCoordinates.lat.toFixed(5)}, {report.privateCoordinates.lng.toFixed(5)}
                  </p>
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    Never shown to public visitors or non-reviewer community members.
                  </p>
                </div>
              ) : (
                <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40 p-3.5 space-y-1.5">
                  <span className="type-label text-[var(--color-text-secondary)] inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
                    Exact Coordinates Hidden
                  </span>
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    Exact reporter coordinates and private originals are redacted for standard public and community views.
                  </p>
                </div>
              )}
            </div>
          </div>
        </Panel>

        {/* Section 3: Optional Field Measurements */}
        <Panel title="Optional Field Measurements">
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Separate from narrative claims and community review status. Missing values stay explicit Unknown — never substituted with zero.
            </p>
            {!report.measurements || report.measurements.length === 0 ? (
              <p className="type-body-s text-[var(--color-text-muted)]">
                No optional quantitative measurements were attached to this observation.
              </p>
            ) : (
              <div className="space-y-3">
                <Alert
                  tone="info"
                  title="Unverified citizen field readings"
                  message="Manual test strips or portable meters are not calibrated regulatory laboratory equipment."
                />
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--color-border-subtle)] type-eyebrow text-[var(--color-text-muted)]">
                        <th className="py-2 pr-4">Parameter</th>
                        <th className="py-2 pr-4">Value</th>
                        <th className="py-2 pr-4">Source</th>
                        <th className="py-2">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {report.measurements.map((m) => (
                        <tr key={m.id} className="type-body-s">
                          <td className="py-2.5 pr-4 font-medium text-[var(--color-text-primary)]">
                            {m.parameter}
                          </td>
                          <td className="py-2.5 pr-4 type-mono-s text-[var(--color-text-primary)]">
                            {m.isUnknown || m.value === null
                              ? 'Unknown / Unavailable'
                              : `${m.value} ${m.unit}`}
                          </td>
                          <td className="py-2.5 pr-4">
                            <Badge
                              text={m.source === 'sensor_reference' ? 'Sensor / meter' : 'Manual entry'}
                              tone="neutral"
                              size="sm"
                            />
                          </td>
                          <td className="py-2.5 text-[var(--color-text-muted)]">
                            {m.instrumentOrNote ?? '—'}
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

        {/* Section 4: Evidence Attachments */}
        <Panel title={`Supporting Evidence (${report.evidence.length})`}>
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Public image views render EXIF-stripped derivatives stored in IndexedDB. SHA-256 checksums verify file integrity only.
            </p>
            {report.evidence.length === 0 ? (
              <p className="type-body-s text-[var(--color-text-muted)]">
                No supporting photos or PDF documents were attached to this submission.
              </p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {report.evidence.map((ev) => (
                  <ReportEvidenceCard
                    key={ev.id}
                    reportId={report.id}
                    item={ev}
                    viewer={viewer}
                    canViewOriginal={canSeeOriginalEvidence}
                  />
                ))}
              </div>
            )}
          </div>
        </Panel>

        {/* Section 5: Review Feedback & Audit History */}
        <Panel title="Review Feedback & Immutable Audit Timeline">
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Tracks submission, resubmission, reviewer actions, and withdrawal decisions. Internal reviewer notes remain hidden from public/member views.
            </p>
            {report.publicFeedback && (
              <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 p-3.5 space-y-1">
                <p className="type-label text-[var(--color-text-primary)]">Public reviewer feedback</p>
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  {report.publicFeedback}
                </p>
              </div>
            )}

            {report.internalReviewerNotes && canReviewRole && (
              <div className="rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-sunken)] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="type-label text-[var(--color-text-primary)] inline-flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-[var(--color-warning)]" aria-hidden="true" />
                    Internal Reviewer Notes (Restricted)
                  </p>
                  <Badge text="Reviewer / Admin only" tone="warning" size="sm" />
                </div>
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  {report.internalReviewerNotes}
                </p>
              </div>
            )}

            <ol className="space-y-3 border-l-2 border-[var(--color-border-subtle)] pl-4">
              {report.history.map((entry) => {
                const ts = formatTimestampPair(entry.at);
                return (
                  <li key={entry.id ?? entry.at} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="type-label text-[var(--color-text-primary)]">
                        {entry.action}
                      </span>
                      <Badge text={entry.actorDisplay} tone="neutral" size="sm" />
                      {entry.internalOnly && (
                        <Badge text="Internal only" tone="warning" size="sm" />
                      )}
                      <span className="type-mono-s text-[var(--color-text-muted)]">{ts.utc}</span>
                    </div>
                    {entry.note && (
                      <p className="type-body-s text-[var(--color-text-secondary)]">{entry.note}</p>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        </Panel>
      </div>

      <ConfirmDialog
        isOpen={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        onConfirm={() => void handleConfirmConfirmWithdraw()}
        title="Withdraw submitted report?"
        consequence="Withdrawing marks this observation as Withdrawn in the public timeline. Type WITHDRAW below to confirm."
        confirmLabel={withdrawBusy ? 'Withdrawing...' : 'Confirm withdraw'}
        tone="danger"
        requiredText="WITHDRAW"
        isBusy={withdrawBusy}
      />
    </AppShell>
  );

  async function handleConfirmConfirmWithdraw() {
    await handleWithdrawConfirm();
  }
};
