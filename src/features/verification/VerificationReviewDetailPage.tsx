import React, { useState, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { AppShell } from '../../components/layout/AppShell';
import { Panel, Badge, Button, TextArea, Alert } from '../../components/ui';
import { useAuth } from '../../app/authContext';
import { defaultVerificationService } from './verificationService';
import { defaultReportService } from '../reports/reportService';
import type { ReportViewerContext } from '../reports/reportLifecycle';
import { TrustScorePanel } from './TrustScorePanel';
import { EvidenceAssessmentPanel } from './EvidenceAssessmentPanel';
import type { ReviewDecisionChoice, VerificationCriterionResult } from './verificationTypes';

export const VerificationReviewDetailPage: React.FC = () => {
  const { reportId, observationId } = useParams<{ reportId?: string; observationId?: string }>();
  const targetId = reportId || observationId;
  const navigate = useNavigate();
  const { isAuthenticated, personaKey, roles, profile } = useAuth();

  const viewer: ReportViewerContext = useMemo(
    () => ({
      isAuthenticated,
      personaKey,
      roles,
      displayName: profile.displayName,
    }),
    [isAuthenticated, personaKey, roles, profile.displayName],
  );

  const [, setRevision] = useState(0);
  React.useEffect(() => {
    return defaultVerificationService.subscribe(() => setRevision((r) => r + 1));
  }, []);

  const reportRes = targetId ? defaultReportService.getReportById(targetId, viewer) : undefined;
  const report = reportRes && reportRes.ok ? reportRes.data : undefined;
  const assessment = targetId ? defaultVerificationService.getAssessment(targetId) : undefined;
  const trustScore = targetId ? defaultVerificationService.getTrustScore(targetId) : undefined;
  const trustScoreHistory = targetId ? defaultVerificationService.getTrustScoreHistory(targetId) : [];
  const reviews = targetId ? defaultVerificationService.getReviews(targetId) : [];

  const [decision, setDecision] = useState<ReviewDecisionChoice>('SUPPORT');
  const [explanation, setExplanation] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Dispute state
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeOpen, setDisputeOpen] = useState(false);

  if (!report) {
    return (
      <AppShell
        routeMeta={{
          id: 'app-verification-detail',
          path: '/app/verification/:reportId',
          title: 'Verification Detail',
          shell: 'app',
          accessLabel: 'Reviewer',
          purpose: 'Examine verification case.',
          primaryAction: 'Back',
        }}
      >
        <div className="p-8 text-center space-y-4">
          <Alert tone="info" title="Choose a verification report" message="Select a report from the Verification workspace to continue." />
          <Button variant="primary" onClick={() => navigate('/app/verification')}>Back to Queue</Button>
        </div>
      </AppShell>
    );
  }

  const isAuthor = viewer.personaKey === report.ownerPersonaKey || viewer.displayName === report.ownerDisplay;
  const activeReviewRole = viewer.roles.includes('admin')
    ? 'admin'
    : viewer.roles.includes('reviewer')
      ? 'reviewer'
      : viewer.roles[0] || 'member';

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAuthor) {
      setErrorMsg('A separate reviewer must complete this report so the verification decision remains independent.');
      return;
    }
    if (!explanation.trim()) {
      setErrorMsg('Please provide a structured explanation and rationale for your decision.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    const criteriaResults: VerificationCriterionResult[] = [
      { criterionKey: 'evidence_validity', criterionLabel: 'Evidence validity & hash integrity', passed: decision === 'SUPPORT' },
      { criterionKey: 'location_consistency', criterionLabel: 'Geographic location consistency', passed: true },
      { criterionKey: 'category_alignment', criterionLabel: 'Category and description alignment', passed: decision !== 'MISLEADING' },
    ];

    const result = await defaultVerificationService.submitReview(
      report.id,
      viewer.personaKey,
      viewer.personaKey,
      activeReviewRole,
      viewer.displayName,
      decision,
      criteriaResults,
      explanation
    );

    setIsSubmitting(false);
    if (!result.success) {
      setErrorMsg(result.error || 'Failed to submit review.');
    } else {
      setSuccessMsg('Independent verification decision successfully recorded and audit log updated.');
    }
  };

  const handleFileDispute = () => {
    if (!disputeReason.trim()) return;
    defaultVerificationService.submitDispute(report.id, viewer.personaKey, viewer.displayName, disputeReason, []);
    setDisputeOpen(false);
    setSuccessMsg('Dispute successfully filed and routed to administrative escalation.');
  };

  const routeMeta = {
    id: 'app-verification-detail',
    path: '/app/verification/:reportId',
    title: `Verify: ${report.title}`,
    shell: 'app' as const,
    accessLabel: 'Reviewer, Administrator',
    purpose: 'Examine evidence assessment, TrustScore, and record independent review consensus decision.',
    primaryAction: 'Submit decision',
    breadcrumbs: [
      { label: 'Participate' },
      { label: 'Verification Queue', to: '/app/verification' },
      { label: 'Inspect' },
    ],
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Badge text={`Status: ${report.status}`} tone="info" />
              <Badge text={`Category: ${report.category}`} tone="neutral" />
            </div>
            <h2 className="text-2xl font-bold text-[var(--color-text-primary)]">{report.title}</h2>
            <p className="type-body-m text-[var(--color-text-secondary)]">{report.description}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => navigate(`/app/reports/${report.id}`)}>
              View Full Report Details
            </Button>
            <Button variant="secondary" onClick={() => setDisputeOpen(true)}>
              File Dispute / Appeal
            </Button>
          </div>
        </div>

        {errorMsg && <Alert tone="warning" title="Review needs attention" message={errorMsg} />}
        {successMsg && <Alert tone="success" title="Success" message={successMsg} />}
        {isAuthor && <Alert tone="warning" title="Independent Review Required" message="This report is yours. A separate reviewer must complete the verification so the outcome stays independent." />}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <TrustScorePanel trustScore={trustScore} history={trustScoreHistory} />
            <EvidenceAssessmentPanel assessment={assessment} />

            <Panel title="Existing Review History" eyebrow="Independent evaluations recorded for this case">
              <div className="space-y-3">
                {reviews.length === 0 ? (
                  <p className="type-body-s text-[var(--color-text-secondary)]">No reviews recorded yet.</p>
                ) : (
                  reviews.map((rev) => (
                    <div key={rev.id} className="p-4 bg-[var(--color-surface-sunken)] rounded-xl space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="type-label font-semibold text-[var(--color-text-primary)]">{rev.reviewerDisplay}</span>
                        <div className="flex items-center gap-2">
                          <Badge text={rev.decision.replace(/_/g, ' ')} tone={rev.decision === 'SUPPORT' ? 'success' : 'error'} size="sm" />
                          <span className="type-mono-s text-[var(--color-text-muted)]">{new Date(rev.createdAt).toLocaleString()}</span>
                        </div>
                      </div>
                      <p className="type-body-s text-[var(--color-text-secondary)]">{rev.explanation}</p>
                    </div>
                  ))
                )}
              </div>
            </Panel>
          </div>

          <div className="space-y-6">
            <Panel title="Record Verification Decision" eyebrow="Authorized reviewer consensus action">
              <form onSubmit={handleSubmitReview} className="space-y-4">
                <div>
                  <label className="type-label block text-[var(--color-text-primary)] mb-2">Decision</label>
                  <select
                    className="w-full p-2.5 rounded-lg bg-[var(--color-surface-sunken)] border border-[var(--color-border)] text-[var(--color-text-primary)] type-body-m"
                    value={decision}
                    onChange={(e) => setDecision(e.target.value as ReviewDecisionChoice)}
                    disabled={isAuthor}
                  >
                    <option value="SUPPORT">Support Report (Verify)</option>
                    <option value="DO_NOT_SUPPORT">Do Not Support (Reject)</option>
                    <option value="NEEDS_INFO">Request Additional Info</option>
                    <option value="DUPLICATE">Mark as Duplicate</option>
                    <option value="MISLEADING">Mark as Potentially Misleading</option>
                  </select>
                </div>

                <div>
                  <TextArea
                    label="Structured Explanation & Rationale *"
                    rows={4}
                    value={explanation}
                    onChange={(e) => setExplanation(e.target.value)}
                    placeholder="Provide detailed scientific or observational rationale..."
                    disabled={isAuthor}
                  />
                </div>

                <Button type="submit" variant="primary" size="lg" className="w-full" disabled={isAuthor}>
                  Submit Immutable Decision
                </Button>
              </form>
            </Panel>
          </div>
        </div>

        {disputeOpen && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
            <div className="bg-[var(--color-surface)] p-6 rounded-2xl max-w-lg w-full space-y-4 border border-[var(--color-border)]">
              <h3 className="text-lg font-bold text-[var(--color-text-primary)]">File Dispute / Appeal</h3>
              <p className="type-body-s text-[var(--color-text-secondary)]">
                Submit an formal appeal or dispute regarding the verification status of this report.
              </p>
              <TextArea
                label="Dispute Reason & Details"
                rows={4}
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="Explain grounds for dispute or requested reassessment..."
              />
              <div className="flex justify-end gap-3">
                <Button variant="secondary" onClick={() => setDisputeOpen(false)}>Cancel</Button>
                <Button variant="danger" onClick={handleFileDispute}>Submit Dispute</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
};
