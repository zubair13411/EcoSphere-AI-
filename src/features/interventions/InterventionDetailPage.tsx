import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  ExternalLink,
  MessageSquarePlus,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserMinus,
} from 'lucide-react';
import type { RouteMeta } from '../../app/routeCatalog';
import { useAuth } from '../../app/authContext';
import { AppShell } from '../../components/layout';
import { Button, Dialog, ErrorState, Skeleton, useToast } from '../../components/ui';
import type { Origin } from '../../data/types';
import type {
  F16InterventionDetail,
  F16Stage,
  InterventionMilestoneServer,
} from '../../server/interventions/interventionTypes';
import {
  categoryLabel,
  formatParticipantPrivacySummary,
  stageLabel,
  verificationLabel,
} from './interventionLogic';
import {
  addIndicator,
  addMilestone,
  addParticipant,
  addResource,
  attachEvidence,
  deleteIndicator,
  deleteMilestone,
  deleteResource,
  downloadInterventionReport,
  getIntervention,
  postProgressUpdate,
  publishToImpactTracker,
  removeParticipant,
  submitOutcomeForVerification,
  submitVerificationDecision,
  transitionInterventionStage,
  updateIndicator,
  updateMilestone,
  updateResource,
} from './interventionService';
import {
  BeforeAfterComparison,
  ImpactReportView,
  LoopTracker,
  MilestoneTimeline,
  StageBadge,
  VerificationBadge,
} from './InterventionComponents';

type TabKey =
  | 'overview'
  | 'plan'
  | 'people'
  | 'progress'
  | 'indicators'
  | 'evidence'
  | 'report';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'plan', label: 'Plan & milestones' },
  { key: 'people', label: 'Participants & resources' },
  { key: 'progress', label: 'Progress' },
  { key: 'indicators', label: 'Indicators' },
  { key: 'evidence', label: 'Evidence' },
  { key: 'report', label: 'Report' },
];

export const InterventionDetailPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { interventionId } = useParams<{ interventionId: string }>();
  const navigate = useNavigate();
  const { firebaseUid, roles } = useAuth();
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<F16InterventionDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  // Cancel dialog
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  // Quick progress update dialog (for mobile sticky button)
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const [updateMessage, setUpdateMessage] = useState('');

  // Add milestone form
  const [msTitle, setMsTitle] = useState('');
  const [msDue, setMsDue] = useState('');
  const [msOwner, setMsOwner] = useState('');

  // Add resource form
  const [resItem, setResItem] = useState('');
  const [resQtyPlanned, setResQtyPlanned] = useState('');
  const [resStatus, setResStatus] = useState<'ESTIMATED' | 'CONFIRMED'>('ESTIMATED');

  // Add indicator form
  const [indName, setIndName] = useState('');
  const [indUnit, setIndUnit] = useState('');
  const [indMethod, setIndMethod] = useState('');
  const [indBefore, setIndBefore] = useState('');

  // Attach evidence form
  const [evType, setEvType] = useState('DOCUMENT');
  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evRef, setEvRef] = useState('');

  // Outcome submission
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [lessonsLearned, setLessonsLearned] = useState('');
  const [unmeasurableNotes, setUnmeasurableNotes] = useState('');
  const [limitationsNotes, setLimitationsNotes] = useState('');

  // Verification panel
  const [verifyDecision, setVerifyDecision] = useState<'COMMUNITY_VERIFIED' | 'NEEDS_INFORMATION' | 'NOT_VERIFIED'>('COMMUNITY_VERIFIED');
  const [verifyNotes, setVerifyNotes] = useState('');

  const load = useCallback(async () => {
    if (!interventionId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getIntervention(interventionId);
      setDetail(data);
      setLessonsLearned(data.lessonsLearned || '');
      setUnmeasurableNotes(data.unmeasurableNotes || '');
      setLimitationsNotes(data.limitationsNotes || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load intervention.');
    } finally {
      setLoading(false);
    }
  }, [interventionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const isAdmin = roles.includes('admin');
  const isReviewerOrAdmin = roles.includes('reviewer') || isAdmin;
  const isLeadOrOwner = Boolean(detail && firebaseUid && (detail.ownerUid === firebaseUid || detail.leadUid === firebaseUid));
  const canEdit = Boolean(detail && (isAdmin || isLeadOrOwner));
  const isParticipant = Boolean(detail && firebaseUid && detail.participants.some((p) => p.userUid === firebaseUid));
  const isIndependentReviewer = Boolean(isReviewerOrAdmin && !isLeadOrOwner && !isParticipant);

  const handleStage = async (nextStage: F16Stage, reason?: string) => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await transitionInterventionStage(detail.id, nextStage, reason);
      setDetail(res.intervention);
      pushToast({ tone: 'success', message: res.message });
      if (nextStage === 'CANCELLED') {
        setCancelOpen(false);
        setCancelReason('');
      }
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Stage transition failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !msTitle.trim() || !msDue) return;
    setBusy(true);
    try {
      const res = await addMilestone(detail.id, {
        title: msTitle.trim(),
        dueDate: msDue,
        ownerDisplay: msOwner.trim() || detail.leadDisplay,
      });
      setDetail(res.intervention);
      setMsTitle('');
      setMsDue('');
      setMsOwner('');
      pushToast({ tone: 'success', message: 'Milestone added.' });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to add milestone.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMilestone = async (ms: InterventionMilestoneServer) => {
    if (!detail) return;
    setBusyItemId(ms.id);
    try {
      const updated = await updateMilestone(detail.id, ms.id, { completed: !ms.completed });
      setDetail(updated);
      pushToast({ tone: 'success', message: `Milestone marked ${!ms.completed ? 'completed' : 'open'}.` });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to update milestone.' });
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDeleteMilestone = async (ms: InterventionMilestoneServer) => {
    if (!detail) return;
    setBusyItemId(ms.id);
    try {
      const updated = await deleteMilestone(detail.id, ms.id);
      setDetail(updated);
      pushToast({ tone: 'success', message: 'Milestone deleted.' });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to delete milestone.' });
    } finally {
      setBusyItemId(null);
    }
  };

  const handleJoinOrLeave = async () => {
    if (!detail || !firebaseUid) return;
    setBusy(true);
    try {
      if (isParticipant && !isLeadOrOwner) {
        const updated = await removeParticipant(detail.id, firebaseUid);
        setDetail(updated);
        pushToast({ tone: 'success', message: 'You left this intervention.' });
      } else {
        const res = await addParticipant(detail.id);
        setDetail(res.intervention);
        pushToast({ tone: 'success', message: 'You joined this intervention.' });
      }
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to update participation.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !resItem.trim() || !resQtyPlanned.trim()) return;
    setBusy(true);
    try {
      const res = await addResource(detail.id, {
        item: resItem.trim(),
        quantityPlanned: resQtyPlanned.trim(),
        status: resStatus,
      });
      setDetail(res.intervention);
      setResItem('');
      setResQtyPlanned('');
      pushToast({ tone: 'success', message: 'Resource added.' });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to add resource.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePostUpdate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!detail || updateMessage.trim().length < 3) {
      pushToast({ tone: 'error', message: 'Enter at least 3 characters for the update.' });
      return;
    }
    setBusy(true);
    try {
      const res = await postProgressUpdate(detail.id, updateMessage.trim());
      setDetail(res.intervention);
      setUpdateMessage('');
      setUpdateDialogOpen(false);
      pushToast({ tone: 'success', message: 'Progress update posted.' });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to post update.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddIndicator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !indName.trim() || !indUnit.trim() || !indMethod.trim()) return;
    setBusy(true);
    try {
      const res = await addIndicator(detail.id, {
        name: indName.trim(),
        unit: indUnit.trim(),
        method: indMethod.trim(),
        before: indBefore.trim() === '' ? null : Number(indBefore),
        origin: 'COMMUNITY_REPORTED' as Origin,
      });
      setDetail(res.intervention);
      setIndName('');
      setIndUnit('');
      setIndMethod('');
      setIndBefore('');
      pushToast({ tone: 'success', message: 'Indicator added.' });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to add indicator.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAttachEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !evTitle.trim()) return;
    setBusy(true);
    try {
      const res = await attachEvidence(detail.id, {
        evidenceType: evType,
        title: evTitle.trim(),
        description: evDesc.trim(),
        sourceRef: evRef.trim() || null,
      });
      setDetail(res.intervention);
      setEvTitle('');
      setEvDesc('');
      setEvRef('');
      pushToast({ tone: 'success', message: 'Evidence attached.' });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to attach evidence.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitOutcome = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await submitOutcomeForVerification(detail.id, {
        lessonsLearned,
        unmeasurableNotes,
        limitationsNotes,
      });
      setDetail(res.intervention);
      setOutcomeOpen(false);
      pushToast({ tone: 'success', message: res.message });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to submit outcome.' });
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || verifyNotes.trim().length < 10) {
      pushToast({ tone: 'error', message: 'Verification rationale must be at least 10 characters.' });
      return;
    }
    setBusy(true);
    try {
      const updated = await submitVerificationDecision(detail.id, {
        decision: verifyDecision,
        notes: verifyNotes.trim(),
      });
      setDetail(updated);
      setVerifyNotes('');
      pushToast({ tone: 'success', message: `Verification recorded: ${verificationLabel(verifyDecision)}.` });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Verification failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePublishImpact = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await publishToImpactTracker(detail.id);
      setDetail(res.intervention);
      pushToast({
        tone: 'success',
        message: res.alreadyPublished
          ? 'Already published to Impact Tracker.'
          : `Published ${res.records.length} indicator record(s) to Impact Tracker.`,
      });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Publish failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (format: 'json' | 'csv') => {
    if (!detail) return;
    try {
      await downloadInterventionReport(detail.id, format);
      pushToast({ tone: 'success', message: `Exported ${format.toUpperCase()} impact report.` });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Export failed.' });
    }
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-24 md:pb-12">
        {loading ? (
          <Skeleton shape="panel" label="Loading intervention details" />
        ) : error || !detail ? (
          <ErrorState
            kind="server"
            title="Could not load intervention"
            message={error || 'Intervention not found.'}
            onRetry={() => void load()}
            secondaryAction={{ label: 'Back to list', onClick: () => navigate('/app/interventions') }}
          />
        ) : (
          <>
            {/* Top Header */}
            <div className="space-y-4 border-b border-[var(--color-border-subtle)] pb-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => navigate('/app/interventions')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-link)] hover:underline underline-offset-4"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    All interventions
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <StageBadge stage={detail.stage} />
                    <VerificationBadge state={detail.verificationState} />
                    <span className="text-[11px] font-mono text-[var(--color-text-muted)]">{detail.id}</span>
                  </div>
                  <h2 className="type-heading-l text-[var(--color-text-primary)]">{detail.title}</h2>
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    {categoryLabel(detail.category)} · {detail.locationLabel} · Lead: {detail.leadDisplay} ·{' '}
                    <span className="tabular-nums-lining">
                      {detail.start?.slice(0, 10) || '—'} to {detail.end?.slice(0, 10) || '—'}
                    </span>
                  </p>
                </div>

                {/* Lifecycle Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {detail.stage === 'DRAFT' && canEdit && (
                    <Button variant="primary" size="sm" isLoading={busy} onClick={() => void handleStage('PROPOSED')}>
                      Submit proposal
                    </Button>
                  )}
                  {detail.stage === 'PROPOSED' && isIndependentReviewer && (
                    <Button variant="primary" size="sm" isLoading={busy} onClick={() => void handleStage('APPROVED')}>
                      Approve proposal
                    </Button>
                  )}
                  {detail.stage === 'PROPOSED' && canEdit && (
                    <Button variant="secondary" size="sm" isLoading={busy} onClick={() => void handleStage('DRAFT')}>
                      Return to draft
                    </Button>
                  )}
                  {detail.stage === 'APPROVED' && canEdit && (
                    <Button variant="primary" size="sm" isLoading={busy} onClick={() => void handleStage('IN_PROGRESS')}>
                      Start intervention
                    </Button>
                  )}
                  {detail.stage === 'IN_PROGRESS' && canEdit && (
                    <>
                      <Button variant="secondary" size="sm" isLoading={busy} onClick={() => void handleStage('PAUSED')}>
                        Pause
                      </Button>
                      <Button variant="primary" size="sm" isLoading={busy} onClick={() => void handleStage('COMPLETED')}>
                        Mark completed
                      </Button>
                    </>
                  )}
                  {detail.stage === 'PAUSED' && canEdit && (
                    <Button variant="primary" size="sm" isLoading={busy} onClick={() => void handleStage('IN_PROGRESS')}>
                      Resume
                    </Button>
                  )}
                  {!isLeadOrOwner && detail.stage !== 'CANCELLED' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      isLoading={busy}
                      leadingIcon={isParticipant ? <UserMinus className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                      onClick={() => void handleJoinOrLeave()}
                    >
                      {isParticipant ? 'Leave' : 'Join'}
                    </Button>
                  )}
                  {detail.stage !== 'COMPLETED' && detail.stage !== 'CANCELLED' && canEdit && (
                    <Button variant="danger" size="sm" onClick={() => setCancelOpen(true)}>
                      Cancel
                    </Button>
                  )}
                </div>
              </div>

              {/* 5-Stage Loop Tracker */}
              <LoopTracker
                linkedEvidenceCount={detail.linkedEvidence.length + detail.evidence.length}
                stage={detail.stage}
                verificationState={detail.verificationState}
                hasAfterData={detail.hasAfterData}
              />

              {/* Warnings */}
              {detail.hasMissingBaseline && (
                <div className="p-3 rounded-[var(--radius-s)] border border-amber-300 bg-amber-50 text-amber-950 text-xs flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                  <span>
                    <strong>Missing baseline warning:</strong> One or more indicators do not have a baseline measurement yet. Missing values are shown as &ldquo;Not measured&rdquo; and never coerced to 0.
                  </span>
                </div>
              )}

              {detail.stage === 'COMPLETED' && detail.verificationState !== 'COMMUNITY_VERIFIED' && (
                <div className="p-3 rounded-[var(--radius-s)] border border-sky-200 bg-sky-50 text-sky-950 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Completed ≠ Verified.</strong> Lifecycle stage is <em>Completed</em>; verification status is currently <em>{verificationLabel(detail.verificationState)}</em>.
                  </span>
                  {canEdit && detail.verificationState === 'NOT_SUBMITTED' && (
                    <Button variant="primary" size="sm" onClick={() => setOutcomeOpen(true)}>
                      Submit outcome for verification
                    </Button>
                  )}
                </div>
              )}

              {detail.stage === 'CANCELLED' && (
                <div className="p-3 rounded-[var(--radius-s)] border border-rose-200 bg-rose-50 text-rose-950 text-xs">
                  <strong>Cancelled (retained in history):</strong> {detail.cancelReason || 'No reason recorded.'}
                </div>
              )}
            </div>

            {/* 7-Tab Navigation */}
            <div role="tablist" aria-label="Intervention sections" className="flex items-center gap-1 overflow-x-auto border-b border-[var(--color-border-subtle)] pb-1">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === t.key}
                  onClick={() => setActiveTab(t.key)}
                  className={`px-3.5 py-2 text-xs font-semibold whitespace-nowrap rounded-t-[var(--radius-xs)] border-b-2 transition-colors ${
                    activeTab === t.key
                      ? 'border-[var(--color-action-primary)] text-[var(--color-text-primary)] bg-[var(--color-bg-surface)]'
                      : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Tab Panels */}
            {activeTab === 'overview' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 space-y-5">
                  <div className="p-5 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-3 text-sm">
                    <div>
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Problem</h2>
                      <p className="text-[var(--color-text-primary)] mt-1">{detail.problem}</p>
                    </div>
                    <div className="pt-3 border-t border-[var(--color-border-subtle)]">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Proposed Action</h2>
                      <p className="text-[var(--color-text-primary)] mt-1">{detail.action}</p>
                    </div>
                    {detail.expectedOutcome && (
                      <div className="pt-3 border-t border-[var(--color-border-subtle)]">
                        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Expected Outcome</h2>
                        <p className="text-[var(--color-text-secondary)] mt-1">{detail.expectedOutcome}</p>
                      </div>
                    )}
                    <div className="pt-3 border-t border-[var(--color-border-subtle)]">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Safety & Site Permissions</h2>
                      <p className="text-[var(--color-text-secondary)] mt-1">{detail.safetyPermissions}</p>
                    </div>
                  </div>

                  {/* Independent Verification Decision Panel */}
                  <div className="p-5 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <h2 className="type-heading-m text-[var(--color-text-primary)]">Outcome & Independent Verification</h2>
                      </div>
                      <VerificationBadge state={detail.verificationState} />
                    </div>

                    {canEdit && detail.stage !== 'DRAFT' && detail.stage !== 'CANCELLED' && detail.verificationState !== 'COMMUNITY_VERIFIED' && (
                      <Button variant="secondary" size="sm" onClick={() => setOutcomeOpen(true)}>
                        Submit outcome for verification
                      </Button>
                    )}

                    {isIndependentReviewer && detail.stage !== 'DRAFT' && detail.stage !== 'CANCELLED' && (
                      <form onSubmit={(e) => void handleVerify(e)} className="space-y-3 pt-3 border-t border-[var(--color-border-subtle)]">
                        <div className="text-xs font-semibold text-[var(--color-text-secondary)]">
                          Record Independent Reviewer Decision
                        </div>
                        <select
                          value={verifyDecision}
                          onChange={(e) => setVerifyDecision(e.target.value as typeof verifyDecision)}
                          className="w-full sm:w-64 h-9 px-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                        >
                          <option value="COMMUNITY_VERIFIED">Community-verified</option>
                          <option value="NEEDS_INFORMATION">Needs information</option>
                          <option value="NOT_VERIFIED">Not verified</option>
                        </select>
                        <textarea
                          rows={2}
                          value={verifyNotes}
                          onChange={(e) => setVerifyNotes(e.target.value)}
                          placeholder="Verification rationale (at least 10 characters)..."
                          className="w-full p-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                        />
                        <Button type="submit" variant="primary" size="sm" isLoading={busy}>
                          Record decision
                        </Button>
                      </form>
                    )}

                    {isReviewerOrAdmin && !isIndependentReviewer && detail.stage !== 'DRAFT' && (
                      <p className="text-xs text-[var(--color-text-muted)]">
                        Conflict-of-interest rule: As a creator, lead, or participant, you cannot approve or verify this intervention.
                      </p>
                    )}

                    {detail.verificationState === 'COMMUNITY_VERIFIED' && isReviewerOrAdmin && (
                      <div className="pt-3 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs text-emerald-900">
                          {detail.publishedImpactRecords.length > 0
                            ? `Published ${detail.publishedImpactRecords.length} record(s) to Impact Tracker.`
                            : 'Ready to publish verified indicator results to the Impact Tracker.'}
                        </span>
                        <Button
                          variant="primary"
                          size="sm"
                          isLoading={busy}
                          onClick={() => void handlePublishImpact()}
                        >
                          {detail.publishedImpactRecords.length > 0 ? 'View published' : 'Publish to Impact Tracker'}
                        </Button>
                      </div>
                    )}

                    {detail.verifications.length > 0 && (
                      <div className="space-y-2 pt-3 border-t border-[var(--color-border-subtle)]">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                          Verification History
                        </div>
                        {detail.verifications.map((v) => (
                          <div key={v.id} className="p-2.5 rounded-[var(--radius-xs)] bg-[var(--color-bg-sunken)]/50 text-xs space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--color-text-primary)]">{v.reviewerDisplay}</span>
                              <VerificationBadge state={v.decision} />
                            </div>
                            <p className="text-[var(--color-text-secondary)]">{v.notes}</p>
                            <div className="text-[10px] text-[var(--color-text-muted)] tabular-nums-lining">{v.createdAt.slice(0, 19).replace('T', ' ')} UTC</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Rail: Metadata & EcoSphere Cross-Module Links */}
                <div className="space-y-4">
                  <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-2.5 text-xs">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                      Record Summary
                    </h3>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-secondary)]">Stage</span>
                      <span className="font-semibold">{stageLabel(detail.stage)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-secondary)]">Milestones</span>
                      <span className="tabular-nums-lining font-semibold">
                        {detail.milestonesCompleted} / {detail.milestonesTotal}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-secondary)]">Overdue</span>
                      <span className={detail.milestonesOverdue > 0 ? 'text-rose-700 font-semibold' : 'font-semibold'}>
                        {detail.milestonesOverdue}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-secondary)]">Participants</span>
                      <span className="tabular-nums-lining font-semibold">{detail.participantsCount}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-secondary)]">BACI Evaluations</span>
                      <span className="tabular-nums-lining font-semibold">{detail.baciEvaluationCount}</span>
                    </div>
                    <div className="pt-2 border-t border-[var(--color-border-subtle)] text-[11px] text-[var(--color-text-muted)]">
                      {formatParticipantPrivacySummary(detail.participantsCount)}
                    </div>
                  </div>

                  <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-2 text-xs">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                      Connected Workspaces
                    </h3>
                    <Link
                      to={`/app/impact/baci?interventionId=${encodeURIComponent(detail.id)}`}
                      className="flex items-center justify-between p-2 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-sunken)] text-[var(--color-link)]"
                    >
                      <span>BACI Evaluation</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      to={`/app/evidence/ledger?sourceType=intervention&sourceRecordId=${encodeURIComponent(detail.id)}`}
                      className="flex items-center justify-between p-2 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-sunken)] text-[var(--color-link)]"
                    >
                      <span>Evidence Ledger</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                    {detail.linkedRecommendationId && (
                      <Link
                        to={`/app/recommendations/${encodeURIComponent(detail.linkedRecommendationId)}`}
                        className="flex items-center justify-between p-2 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-sunken)] text-[var(--color-link)]"
                      >
                        <span>Source Recommendation</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'plan' && (
              <div className="space-y-5">
                <MilestoneTimeline
                  milestones={detail.milestones}
                  canEdit={canEdit}
                  onToggleComplete={(ms) => void handleToggleMilestone(ms)}
                  onDelete={(ms) => void handleDeleteMilestone(ms)}
                  busyId={busyItemId}
                />

                {canEdit && (
                  <form
                    onSubmit={(e) => void handleAddMilestone(e)}
                    className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-3"
                  >
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                      Add Milestone
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        required
                        value={msTitle}
                        onChange={(e) => setMsTitle(e.target.value)}
                        placeholder="Milestone title"
                        className="sm:col-span-5 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <input
                        type="date"
                        required
                        value={msDue}
                        onChange={(e) => setMsDue(e.target.value)}
                        className="sm:col-span-3 h-9 px-2 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <input
                        type="text"
                        value={msOwner}
                        onChange={(e) => setMsOwner(e.target.value)}
                        placeholder="Owner (default: Lead)"
                        className="sm:col-span-2 h-9 px-2 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        isLoading={busy}
                        leadingIcon={<Plus className="h-3.5 w-3.5" />}
                        className="sm:col-span-2"
                      >
                        Add
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {activeTab === 'people' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="p-5 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="type-heading-m text-[var(--color-text-primary)]">Participants</h2>
                    <span className="text-xs text-[var(--color-text-muted)] tabular-nums-lining">
                      {detail.participantsCount} total
                    </span>
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {formatParticipantPrivacySummary(detail.participantsCount)}
                  </p>
                  <ul className="divide-y divide-[var(--color-border-subtle)]">
                    {detail.participants.map((p) => (
                      <li key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                        <div>
                          <div className="font-medium text-[var(--color-text-primary)]">{p.displayName}</div>
                          <div className="text-[11px] uppercase tracking-wider text-[var(--color-text-muted)]">
                            {p.roleLabel}
                          </div>
                        </div>
                        {canEdit && p.roleLabel !== 'LEAD' && (
                          <button
                            type="button"
                            onClick={() =>
                              void removeParticipant(detail.id, p.userUid)
                                .then(setDetail)
                                .catch((e) => pushToast({ tone: 'error', message: e.message }))
                            }
                            aria-label={`Remove ${p.displayName}`}
                            className="p-1.5 text-[var(--color-text-muted)] hover:text-rose-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-5 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-3">
                  <h2 className="type-heading-m text-[var(--color-text-primary)]">Resources (Planned vs. Used)</h2>
                  {detail.resources.length === 0 ? (
                    <p className="text-xs text-[var(--color-text-secondary)]">No resources recorded yet.</p>
                  ) : (
                    <ul className="divide-y divide-[var(--color-border-subtle)]">
                      {detail.resources.map((r) => (
                        <li key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-semibold text-[var(--color-text-primary)] text-sm">{r.item}</div>
                            <div className="text-[var(--color-text-secondary)]">
                              Planned: {r.quantityPlanned} · Used: {r.quantityUsed ?? 'Not recorded'} · {r.status}
                            </div>
                          </div>
                          {canEdit && (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                defaultValue={r.quantityUsed ?? ''}
                                placeholder="Qty used"
                                onBlur={(e) => {
                                  const val = e.target.value.trim();
                                  if (val !== (r.quantityUsed ?? '')) {
                                    void updateResource(detail.id, r.id, { quantityUsed: val || null })
                                      .then(setDetail)
                                      .catch((err) => pushToast({ tone: 'error', message: err.message }));
                                  }
                                }}
                                className="w-24 h-8 px-2 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteResource(detail.id, r.id)
                                    .then(setDetail)
                                    .catch((err) => pushToast({ tone: 'error', message: err.message }))
                                }
                                aria-label={`Delete resource ${r.item}`}
                                className="p-1.5 text-[var(--color-text-muted)] hover:text-rose-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {canEdit && (
                    <form onSubmit={(e) => void handleAddResource(e)} className="pt-3 border-t border-[var(--color-border-subtle)] grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        required
                        value={resItem}
                        onChange={(e) => setResItem(e.target.value)}
                        placeholder="Item"
                        className="sm:col-span-5 h-9 px-2.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <input
                        type="text"
                        required
                        value={resQtyPlanned}
                        onChange={(e) => setResQtyPlanned(e.target.value)}
                        placeholder="Planned qty"
                        className="sm:col-span-3 h-9 px-2.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <select
                        value={resStatus}
                        onChange={(e) => setResStatus(e.target.value as 'ESTIMATED' | 'CONFIRMED')}
                        className="sm:col-span-2 h-9 px-1.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      >
                        <option value="ESTIMATED">Est.</option>
                        <option value="CONFIRMED">Conf.</option>
                      </select>
                      <Button type="submit" variant="primary" size="sm" isLoading={busy} className="sm:col-span-2">
                        Add
                      </Button>
                    </form>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'progress' && (
              <div className="space-y-4">
                {(canEdit || isParticipant) && (
                  <form
                    onSubmit={(e) => void handlePostUpdate(e)}
                    className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-2.5"
                  >
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                      Post Progress Update
                    </label>
                    <textarea
                      rows={2}
                      value={updateMessage}
                      onChange={(e) => setUpdateMessage(e.target.value)}
                      placeholder="Log field progress, conditions, or blockers..."
                      className="w-full p-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    />
                    <Button type="submit" variant="primary" size="sm" isLoading={busy}>
                      Add update
                    </Button>
                  </form>
                )}

                <div className="space-y-2.5">
                  {detail.updates.map((upd) => (
                    <div
                      key={upd.id}
                      className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--color-text-primary)]">{upd.authorDisplay}</span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] text-[var(--color-text-muted)]">
                          {upd.entryType.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-sm text-[var(--color-text-secondary)]">{upd.message}</p>
                      <div className="text-[10px] text-[var(--color-text-muted)] tabular-nums-lining">
                        {upd.createdAt.slice(0, 19).replace('T', ' ')} UTC
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'indicators' && (
              <div className="space-y-5">
                <BeforeAfterComparison indicators={detail.indicators} />

                {canEdit && (
                  <>
                    <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                        Record Measurements (blank = Not measured; never saved as 0)
                      </h3>
                      <div className="space-y-2">
                        {detail.indicators.map((ind) => (
                          <div key={ind.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs">
                            <div className="sm:col-span-5 font-medium text-[var(--color-text-primary)]">
                              {ind.name} ({ind.unit})
                            </div>
                            <input
                              type="number"
                              step="any"
                              defaultValue={ind.before ?? ''}
                              placeholder="Before"
                              aria-label={`${ind.name} before value`}
                              onBlur={(e) => {
                                const raw = e.target.value.trim();
                                const nextVal = raw === '' ? null : Number(raw);
                                if (nextVal !== ind.before) {
                                  void updateIndicator(detail.id, ind.id, { before: nextVal })
                                    .then(setDetail)
                                    .catch((err) => pushToast({ tone: 'error', message: err.message }));
                                }
                              }}
                              className="sm:col-span-3 h-8 px-2 rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] tabular-nums-lining"
                            />
                            <input
                              type="number"
                              step="any"
                              defaultValue={ind.after ?? ''}
                              placeholder="After"
                              aria-label={`${ind.name} after value`}
                              onBlur={(e) => {
                                const raw = e.target.value.trim();
                                const nextVal = raw === '' ? null : Number(raw);
                                if (nextVal !== ind.after) {
                                  void updateIndicator(detail.id, ind.id, { after: nextVal })
                                    .then(setDetail)
                                    .catch((err) => pushToast({ tone: 'error', message: err.message }));
                                }
                              }}
                              className="sm:col-span-3 h-8 px-2 rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] tabular-nums-lining"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                void deleteIndicator(detail.id, ind.id)
                                  .then(setDetail)
                                  .catch((err) => pushToast({ tone: 'error', message: err.message }))
                              }
                              aria-label={`Delete indicator ${ind.name}`}
                              className="sm:col-span-1 p-1.5 text-[var(--color-text-muted)] hover:text-rose-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <form
                      onSubmit={(e) => void handleAddIndicator(e)}
                      className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] grid grid-cols-1 sm:grid-cols-12 gap-2"
                    >
                      <input
                        type="text"
                        required
                        value={indName}
                        onChange={(e) => setIndName(e.target.value)}
                        placeholder="New indicator name"
                        className="sm:col-span-4 h-9 px-2.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <input
                        type="text"
                        required
                        value={indUnit}
                        onChange={(e) => setIndUnit(e.target.value)}
                        placeholder="Unit"
                        className="sm:col-span-2 h-9 px-2.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <input
                        type="text"
                        required
                        value={indMethod}
                        onChange={(e) => setIndMethod(e.target.value)}
                        placeholder="Method"
                        className="sm:col-span-2 h-9 px-2.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <input
                        type="number"
                        step="any"
                        value={indBefore}
                        onChange={(e) => setIndBefore(e.target.value)}
                        placeholder="Baseline (opt)"
                        className="sm:col-span-2 h-9 px-2.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <Button type="submit" variant="primary" size="sm" isLoading={busy} className="sm:col-span-2">
                        Add
                      </Button>
                    </form>
                  </>
                )}
              </div>
            )}

            {activeTab === 'evidence' && (
              <div className="space-y-5">
                <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                    Linked Source References
                  </h3>
                  {detail.linkedEvidence.length === 0 ? (
                    <p className="text-xs text-[var(--color-text-secondary)]">No source references linked.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {detail.linkedEvidence.map((ref) => (
                        <span
                          key={ref}
                          className="px-2 py-1 text-xs font-mono bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] rounded-[var(--radius-xs)]"
                        >
                          {ref}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  {detail.evidence.map((ev) => (
                    <div key={ev.id} className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-[var(--color-text-primary)]">{ev.title}</span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] rounded-[var(--radius-xs)]">
                          {ev.evidenceType}
                        </span>
                      </div>
                      {ev.description && <p className="text-xs text-[var(--color-text-secondary)]">{ev.description}</p>}
                      {ev.sourceRef && <p className="text-xs font-mono text-[var(--color-text-muted)]">Ref: {ev.sourceRef}</p>}
                    </div>
                  ))}
                </div>

                {canEdit && (
                  <form
                    onSubmit={(e) => void handleAttachEvidence(e)}
                    className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-3"
                  >
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                      Attach Field / Completion Evidence
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={evType}
                        onChange={(e) => setEvType(e.target.value)}
                        className="h-9 px-2 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      >
                        <option value="DOCUMENT">Document</option>
                        <option value="PHOTO">Photo metadata</option>
                        <option value="LAB_RESULT">Lab result</option>
                        <option value="FIELD_LOG">Field log</option>
                        <option value="PERMIT">Permit</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={evTitle}
                        onChange={(e) => setEvTitle(e.target.value)}
                        placeholder="Evidence title"
                        className="sm:col-span-2 h-9 px-2.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                    </div>
                    <input
                      type="text"
                      value={evRef}
                      onChange={(e) => setEvRef(e.target.value)}
                      placeholder="Source reference / report ID / checksum (optional)"
                      className="w-full h-9 px-2.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    />
                    <textarea
                      rows={2}
                      value={evDesc}
                      onChange={(e) => setEvDesc(e.target.value)}
                      placeholder="Description of evidence..."
                      className="w-full p-2.5 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    />
                    <Button type="submit" variant="primary" size="sm" isLoading={busy}>
                      Attach evidence
                    </Button>
                  </form>
                )}
              </div>
            )}

            {activeTab === 'report' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => void handleExport('csv')}
                  >
                    Export CSV
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => void handleExport('json')}
                  >
                    Export JSON
                  </Button>
                </div>
                <ImpactReportView detail={detail} />
              </div>
            )}

            {/* Mobile sticky "Add update" bar */}
            {(canEdit || isParticipant) && (
              <div className="fixed bottom-16 left-0 right-0 z-30 md:hidden px-4 py-2 bg-[var(--color-bg-raised)]/95 border-t border-[var(--color-border-subtle)]">
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  leadingIcon={<MessageSquarePlus className="h-4 w-4" />}
                  onClick={() => setUpdateDialogOpen(true)}
                >
                  Add update
                </Button>
              </div>
            )}

            {/* Cancel Confirmation Dialog with required reason inside focus trap */}
            <Dialog
              isOpen={cancelOpen}
              onClose={() => setCancelOpen(false)}
              title="Cancel this intervention?"
              description="The intervention will be marked Cancelled and retained permanently in project history for auditability."
              size="sm"
              isBusy={busy}
              footer={
                <>
                  <Button variant="secondary" size="md" disabled={busy} onClick={() => setCancelOpen(false)}>
                    Keep active
                  </Button>
                  <Button
                    variant="danger"
                    size="md"
                    isLoading={busy}
                    disabled={cancelReason.trim().length < 5}
                    onClick={() => void handleStage('CANCELLED', cancelReason.trim())}
                  >
                    Cancel intervention
                  </Button>
                </>
              }
            >
              <div className="space-y-2">
                <label
                  htmlFor="cancel-reason-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]"
                >
                  Cancellation reason (required, min 5 characters)
                </label>
                <textarea
                  id="cancel-reason-input"
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Site permit withdrawn by municipality"
                  className="w-full p-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)]"
                />
              </div>
            </Dialog>

            {/* Mobile Quick Update Dialog */}
            <Dialog
              isOpen={updateDialogOpen}
              onClose={() => setUpdateDialogOpen(false)}
              title="Add progress update"
              isBusy={busy}
              footer={
                <>
                  <Button variant="secondary" size="md" onClick={() => setUpdateDialogOpen(false)}>
                    Close
                  </Button>
                  <Button variant="primary" size="md" isLoading={busy} onClick={() => void handlePostUpdate()}>
                    Post update
                  </Button>
                </>
              }
            >
              <textarea
                rows={4}
                value={updateMessage}
                onChange={(e) => setUpdateMessage(e.target.value)}
                placeholder="Share field progress, measurements, or issues..."
                className="w-full p-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)]"
              />
            </Dialog>

            {/* Submit Outcome Dialog */}
            <Dialog
              isOpen={outcomeOpen}
              onClose={() => setOutcomeOpen(false)}
              title="Submit outcome for verification"
              description="An independent Reviewer or Administrator will assess your outcome separately from Completed status."
              isBusy={busy}
              footer={
                <>
                  <Button variant="secondary" size="md" onClick={() => setOutcomeOpen(false)}>
                    Cancel
                  </Button>
                  <Button variant="primary" size="md" isLoading={busy} onClick={() => void handleSubmitOutcome()}>
                    Submit for review
                  </Button>
                </>
              }
            >
              <div className="space-y-4 text-sm">
                {!detail.hasAfterData && (
                  <div className="p-3 rounded-[var(--radius-s)] border border-amber-300 bg-amber-50 text-amber-950 text-xs">
                    No post-intervention indicator values are recorded yet. Please explain below what could not be measured.
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    What Could Not Be Measured {detail.hasAfterData ? '(optional)' : '(required)'}
                  </label>
                  <textarea
                    rows={2}
                    value={unmeasurableNotes}
                    onChange={(e) => setUnmeasurableNotes(e.target.value)}
                    placeholder="e.g. Sensor offline during final week; lab sample awaiting assay."
                    className="w-full p-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Limitations & Other Possible Causes
                  </label>
                  <textarea
                    rows={2}
                    value={limitationsNotes}
                    onChange={(e) => setLimitationsNotes(e.target.value)}
                    placeholder="e.g. Heavy rainfall occurred 3 days prior to sampling."
                    className="w-full p-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Lessons Learned
                  </label>
                  <textarea
                    rows={2}
                    value={lessonsLearned}
                    onChange={(e) => setLessonsLearned(e.target.value)}
                    placeholder="Share practical takeaways for future teams."
                    className="w-full p-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)]"
                  />
                </div>
              </div>
            </Dialog>
          </>
        )}
      </div>
    </AppShell>
  );
};
