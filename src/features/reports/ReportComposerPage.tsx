import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  Save,
  Send,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  ErrorState,
  Panel,
  RadioGroup,
  Select,
  Stepper,
  TextArea,
  TextField,
  useToast,
} from '../../components/ui';
import type {
  CommunityReportRecord,
  EnvironmentalCategory,
  EvidenceItem,
  ObservationFrequency,
} from '../../data/types';
import { applyGeographicPrivacyMask } from '../dashboard/dashboardLogic';
import {
  OBSERVATION_FREQUENCY_OPTIONS,
  REPORT_AREA_PRESETS,
  REPORT_CATEGORIES,
  getReportCategoryMeta,
} from './reportCatalog';
import {
  type ReportDraftInput,
  type ReportViewerContext,
  type ValidationIssue,
  authorizeReportAction,
  isNeedsMoreInfoStatus,
  validateFullReportForSubmission,
  validateReportDraftStep,
} from './reportLifecycle';
import { ReportEvidenceCard } from './ReportEvidencePreview';
import { ReportStepEvidence } from './ReportStepEvidence';
import { ReportStepLocation } from './ReportStepLocation';
import { ReportStepMeasurements } from './ReportStepMeasurements';
import { defaultReportService } from './reportService';
import { apiRequest } from '../../services/apiClient';

const COMPOSER_STEPS = [
  { id: 'category', label: 'Category', description: 'Issue type & subcategory' },
  { id: 'details', label: 'Details', description: 'Description, date & frequency' },
  { id: 'location', label: 'Location & privacy', description: 'Area & public masking' },
  { id: 'measurements', label: 'Measurements', description: 'Optional field values' },
  { id: 'evidence', label: 'Evidence', description: 'Photos or PDF documents' },
  { id: 'review', label: 'Review & submit', description: 'Check duplicates & confirm' },
];

function createDefaultDraftInput(
  profileAreaOfInterest: string | undefined,
  defaultPrecision: ReportDraftInput['publicLocationPrecision'],
): ReportDraftInput {
  const matchedPreset =
    REPORT_AREA_PRESETS.find((a) =>
      profileAreaOfInterest?.toLowerCase().includes(a.areaCode),
    ) ?? REPORT_AREA_PRESETS[0];

  const today = new Date().toISOString().slice(0, 10);
  const firstCat = REPORT_CATEGORIES[0];

  return {
    category: firstCat.id,
    subcategory: firstCat.subcategories[0],
    title: '',
    description: '',
    observationDate: today,
    approximateTime: '12:00',
    frequency: 'ONE_TIME',
    observedImpact: '',
    contextNotes: '',
    areaCode: matchedPreset.areaCode,
    locationLabel: profileAreaOfInterest?.trim() || matchedPreset.label,
    locationMethod: profileAreaOfInterest ? 'profile_area' : 'manual_area',
    lat: matchedPreset.lat,
    lng: matchedPreset.lng,
    publicLocationPrecision: defaultPrecision,
    measurements: [],
  };
}

function hydrateInputFromReport(
  report: CommunityReportRecord,
  fallbackPrecision: ReportDraftInput['publicLocationPrecision'],
): ReportDraftInput {
  const coords = report.privateCoordinates ?? report.location;
  return {
    id: report.id,
    category: report.category,
    subcategory: report.subcategory ?? getReportCategoryMeta(report.category).subcategories[0],
    title: report.title === 'Untitled observation draft' ? '' : report.title,
    description: report.description,
    observationDate: report.observationDate ?? report.observedAt.slice(0, 10),
    approximateTime: report.approximateTime ?? '12:00',
    frequency: report.frequency ?? 'ONE_TIME',
    observedImpact: report.observedImpact ?? '',
    contextNotes: report.contextNotes ?? '',
    areaCode: coords?.areaCode ?? REPORT_AREA_PRESETS[0].areaCode,
    locationLabel: coords?.label ?? REPORT_AREA_PRESETS[0].label,
    locationMethod: report.locationMethod ?? 'manual_area',
    lat: coords?.lat ?? REPORT_AREA_PRESETS[0].lat,
    lng: coords?.lng ?? REPORT_AREA_PRESETS[0].lng,
    publicLocationPrecision: report.publicLocationPrecision ?? fallbackPrecision,
    measurements: report.measurements ? [...report.measurements] : [],
  };
}

export const ReportComposerPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { reportId: paramReportId } = useParams<{ reportId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const authSession = useAuth();
  const { isAuthenticated, personaKey, roles, profile, settings } = authSession;

  const viewer = useMemo<ReportViewerContext>(
    () => ({
      isAuthenticated,
      personaKey,
      roles,
      displayName: profile.displayName,
    }),
    [isAuthenticated, personaKey, roles, profile.displayName],
  );

  const queryDraftId = searchParams.get('draft');
  const activeTargetId = paramReportId ?? queryDraftId ?? undefined;

  const [stepIndex, setStepIndex] = useState(0);
  const [input, setInput] = useState<ReportDraftInput>(() =>
    createDefaultDraftInput(profile.areaOfInterest, settings.privacy.publicLocationPrecision),
  );
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [resubmitNote, setResubmitNote] = useState('');
  const [loadedReport, setLoadedReport] = useState<CommunityReportRecord | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [stepIssues, setStepIssues] = useState<ValidationIssue[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [hasUserInteracted, setHasUserInteracted] = useState(false);
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(null);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const hydratedIdRef = useRef<string | undefined>(undefined);

  // Hydrate existing draft or editable report (for reload recovery & /edit route)
  useEffect(() => {
    if (!activeTargetId) {
      if (hydratedIdRef.current !== undefined) {
        hydratedIdRef.current = undefined;
        setLoadedReport(null);
        setAccessError(null);
      }
      return;
    }
    if (hydratedIdRef.current === activeTargetId) return;

    const res = defaultReportService.getReportById(activeTargetId, viewer);
    if (!res.ok) {
      setAccessError(res.error.message);
      setLoadedReport(null);
      return;
    }

    const rep = res.data;
    const canEditDraft = authorizeReportAction('edit_draft', rep, viewer).allowed;
    const canResubmit = authorizeReportAction('resubmit_report', rep, viewer).allowed;
    if (!canEditDraft && !canResubmit) {
      setAccessError(
        'This report cannot be edited here because it is either owned by another contributor or already closed/under review.',
      );
      setLoadedReport(null);
      return;
    }

    hydratedIdRef.current = rep.id;
    setLoadedReport(rep);
    setAccessError(null);
    setInput(hydrateInputFromReport(rep, settings.privacy.publicLocationPrecision));
    setEvidence(rep.evidence ?? []);
    setIsDirty(false);
    setHasUserInteracted(false);
    if (rep.lastAutosavedAt) {
      setLastSavedLabel(`Restored saved draft from ${new Date(rep.lastAutosavedAt).toUTCString().slice(17, 22)} UTC`);
    }
  }, [activeTargetId, settings.privacy.publicLocationPrecision, viewer]);

  const isResubmitMode = Boolean(loadedReport && isNeedsMoreInfoStatus(loadedReport.status));

  // Browser reload warning when dirty
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  // Local draft autosave when editing/creating a new draft
  useEffect(() => {
    if (!hasUserInteracted || isResubmitMode || accessError || isSubmitting) return;
    const timer = window.setTimeout(() => {
      const saved = defaultReportService.saveDraft({
        input,
        evidence,
        viewer,
        isAutosave: true,
      });
      if (saved.ok) {
        hydratedIdRef.current = saved.data.id;
        setInput((prev) => (prev.id === saved.data.id ? prev : { ...prev, id: saved.data.id }));
        setLoadedReport(saved.data);
        setIsDirty(false);
        const nowStr = new Date().toISOString().slice(11, 16);
        setLastSavedLabel(`Autosaved locally at ${nowStr} UTC`);
        if (!paramReportId && searchParams.get('draft') !== saved.data.id) {
          setSearchParams({ draft: saved.data.id }, { replace: true });
        }
      }
    }, 450);

    return () => window.clearTimeout(timer);
  }, [
    accessError,
    evidence,
    hasUserInteracted,
    input,
    isResubmitMode,
    isSubmitting,
    paramReportId,
    searchParams,
    setSearchParams,
    viewer,
  ]);

  const patchInput = useCallback((patch: Partial<ReportDraftInput>) => {
    setHasUserInteracted(true);
    setIsDirty(true);
    setSubmitError(null);
    setInput((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleEvidenceChange = useCallback((next: EvidenceItem[]) => {
    setHasUserInteracted(true);
    setIsDirty(true);
    setSubmitError(null);
    setEvidence(next);
  }, []);

  const handleExplicitSaveDraft = () => {
    if (isResubmitMode) return;
    const res = defaultReportService.saveDraft({ input, evidence, viewer, isAutosave: false });
    if (!res.ok) {
      setSubmitError(res.error.message);
      return;
    }
    hydratedIdRef.current = res.data.id;
    setLoadedReport(res.data);
    setInput((prev) => ({ ...prev, id: res.data.id }));
    setIsDirty(false);
    setLastSavedLabel(`Draft saved locally at ${new Date().toISOString().slice(11, 16)} UTC`);
    if (!paramReportId) {
      setSearchParams({ draft: res.data.id }, { replace: true });
    }
    pushToast({ tone: 'success', message: 'Draft saved locally on this browser.' });
  };

  const handleNextStep = () => {
    const issues = validateReportDraftStep(stepIndex, input);
    setStepIssues(issues);
    if (issues.length > 0) {
      return;
    }
    setStepIndex((idx) => Math.min(COMPOSER_STEPS.length - 1, idx + 1));
  };

  const handlePrevStep = () => {
    setStepIssues([]);
    setStepIndex((idx) => Math.max(0, idx - 1));
  };

  const potentialDuplicates = useMemo(() => {
    if (stepIndex < 5) return [];
    return defaultReportService.previewDuplicatesForInput(input, evidence);
  }, [evidence, input, stepIndex]);

  const handleRequestSubmit = () => {
    const allIssues = validateFullReportForSubmission(input);
    setStepIssues(allIssues);
    if (allIssues.length > 0) {
      setSubmitError(allIssues[0].message);
      return;
    }
    if (isResubmitMode && resubmitNote.trim().length < 5) {
      setSubmitError('Add a short response note explaining the additional details or evidence.');
      return;
    }
    setSubmitError(null);
    setConfirmSubmitOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);

    const res =
      isResubmitMode && loadedReport
        ? await defaultReportService.resubmitReport({
            reportId: loadedReport.id,
            input,
            evidence,
            contributorResponseNote: resubmitNote,
            viewer,
            settings,
            userEmail: profile.email,
          })
        : await defaultReportService.submitReport({
            input,
            evidence,
            viewer,
            settings,
            userEmail: profile.email,
          });

    setIsSubmitting(false);
    setConfirmSubmitOpen(false);

    if (!res.ok) {
      setSubmitError(res.error.message);
      return;
    }

    setIsDirty(false);
    setHasUserInteracted(false);
    pushToast({
      tone: 'success',
      message: isResubmitMode
        ? 'Updated observation resubmitted for reviewer assessment.'
        : 'Observation report submitted locally and added to the review queue.',
    });
    navigate(`/app/reports/${res.data.id}`, { replace: true });
  };

  const selectedCategoryMeta = getReportCategoryMeta(input.category);

  const publicLocationPreview = useMemo(
    () =>
      applyGeographicPrivacyMask(
        {
          lat: input.lat,
          lng: input.lng,
          precisionM: 25,
          label: input.locationLabel,
          areaCode: input.areaCode,
        },
        input.publicLocationPrecision,
        { isPublicStation: false },
      ),
    [input.areaCode, input.lat, input.lng, input.locationLabel, input.publicLocationPrecision],
  );

  if (accessError) {
    return (
      <AppShell routeMeta={routeMeta}>
        <ErrorState
          variant="panel"
          kind="server"
          message={accessError}
          onRetry={() => navigate('/app/reports')}
        />
      </AppShell>
    );
  }

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        {isResubmitMode && loadedReport?.publicFeedback && (
          <Alert
            tone="warning"
            title="Reviewer requested additional information"
            message={loadedReport.publicFeedback}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              text={isResubmitMode ? 'Resubmission mode' : input.id ? `Draft ID: ${input.id}` : 'New local draft'}
              tone="info"
              size="sm"
            />
            {lastSavedLabel && (
              <span className="type-body-s text-[var(--color-text-muted)]">{lastSavedLabel}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isResubmitMode && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<Save className="h-4 w-4" />}
                onClick={handleExplicitSaveDraft}
              >
                Save draft
              </Button>
            )}
            <Button
              type="button"
              variant="tertiary"
              size="sm"
              onClick={() => {
                if (isDirty) {
                  setConfirmLeaveOpen(true);
                } else {
                  navigate('/app/reports');
                }
              }}
            >
              Back to reports
            </Button>
          </div>
        </div>

        {/* Responsive Stepper + Active Form Step */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:hidden">
            <Panel>
              <Stepper
                steps={COMPOSER_STEPS}
                currentIndex={stepIndex}
                variant="compact"
                onStepSelect={(idx) => {
                  setStepIssues([]);
                  setStepIndex(idx);
                }}
              />
            </Panel>
          </div>

          <aside className="hidden lg:block lg:col-span-4">
            <Panel eyebrow="Guided steps" title="Observation Composer">
              <Stepper
                steps={COMPOSER_STEPS}
                currentIndex={stepIndex}
                variant="side"
                onStepSelect={(idx) => {
                  setStepIssues([]);
                  setStepIndex(idx);
                }}
              />
            </Panel>
          </aside>

          <div className="lg:col-span-8">
            <Panel
              eyebrow={`Step ${stepIndex + 1} of ${COMPOSER_STEPS.length}`}
              title={COMPOSER_STEPS[stepIndex].label}
              footer={
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    leadingIcon={<ArrowLeft className="h-4 w-4" />}
                    disabled={stepIndex === 0}
                    onClick={handlePrevStep}
                  >
                    Previous
                  </Button>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isResubmitMode && stepIndex < COMPOSER_STEPS.length - 1 && (
                      <Button
                        type="button"
                        variant="tertiary"
                        size="md"
                        onClick={handleExplicitSaveDraft}
                      >
                        Save draft
                      </Button>
                    )}

                    {stepIndex < COMPOSER_STEPS.length - 1 ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        trailingIcon={<ArrowRight className="h-4 w-4" />}
                        onClick={handleNextStep}
                      >
                        Continue
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        isLoading={isSubmitting}
                        leadingIcon={<Send className="h-4 w-4" />}
                        onClick={handleRequestSubmit}
                      >
                        {isResubmitMode ? 'Resubmit report' : 'Submit report'}
                      </Button>
                    )}
                  </div>
                </div>
              }
            >
              <div className="space-y-5">
                {stepIssues.length > 0 && (
                  <Alert
                    tone="error"
                    title="Please review this step before continuing"
                    message={stepIssues[0].message}
                    isUrgent
                  />
                )}

                {submitError && (
                  <Alert
                    tone="error"
                    title="Submission check failed"
                    message={submitError}
                    isUrgent
                    onDismiss={() => setSubmitError(null)}
                  />
                )}

                {/* STEP 0: Category & Subcategory */}
                {stepIndex === 0 && (
                  <div className="space-y-5">
                    <fieldset className="border-0 p-0 m-0 space-y-2.5">
                      <legend className="type-label text-[var(--color-text-primary)]">
                        Environmental issue category
                      </legend>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {REPORT_CATEGORIES.map((cat) => {
                          const selected = input.category === cat.id;
                          return (
                            <label
                              key={cat.id}
                              className={`flex flex-col gap-1.5 p-3.5 rounded-[var(--radius-s)] border cursor-pointer transition-colors ${
                                selected
                                  ? 'border-2 border-[var(--color-action-primary)] bg-[var(--color-bg-selected)]'
                                  : 'border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] hover:border-[var(--color-border-control)]'
                              }`}
                            >
                              <input
                                type="radio"
                                name="report-category"
                                value={cat.id}
                                checked={selected}
                                onChange={() =>
                                  patchInput({
                                    category: cat.id as EnvironmentalCategory,
                                    subcategory: cat.subcategories[0],
                                  })
                                }
                                className="sr-only"
                              />
                              <div className="flex items-center justify-between gap-2">
                                <span className="type-heading-s text-[var(--color-text-primary)]">
                                  {cat.label}
                                </span>
                                {selected && (
                                  <CheckCircle2
                                    className="h-4 w-4 text-[var(--color-action-primary)] shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                              <span className="type-body-s text-[var(--color-text-secondary)]">
                                {cat.description}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>

                    <Select
                      label="Subcategory"
                      value={
                        selectedCategoryMeta.subcategories.includes(input.subcategory)
                          ? input.subcategory
                          : selectedCategoryMeta.subcategories[0]
                      }
                      onChange={(e) => patchInput({ subcategory: e.target.value })}
                      options={selectedCategoryMeta.subcategories.map((sub) => ({
                        value: sub,
                        label: sub,
                      }))}
                    />
                  </div>
                )}

                {/* STEP 1: Observation Details */}
                {stepIndex === 1 && (
                  <div className="space-y-4">
                    <TextField
                      label="Observation title"
                      value={input.title}
                      onChange={(e) => patchInput({ title: e.target.value })}
                      placeholder="e.g. Cloudy orange runoff below Sample Creek culvert"
                      maxLength={140}
                      error={stepIssues.find((i) => i.field === 'title')?.message}
                      hint="Use plain descriptive terms without accusing specific private individuals."
                    />

                    <TextArea
                      label="What did you observe?"
                      value={input.description}
                      onChange={(e) => patchInput({ description: e.target.value })}
                      placeholder="Describe visual cues, extent, odour, weather conditions, or changes compared with typical baseline."
                      maxLength={2000}
                      error={stepIssues.find((i) => i.field === 'description')?.message}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <TextField
                        label="Observation date"
                        type="date"
                        value={input.observationDate}
                        max={new Date().toISOString().slice(0, 10)}
                        onChange={(e) => patchInput({ observationDate: e.target.value })}
                        error={stepIssues.find((i) => i.field === 'observationDate')?.message}
                      />
                      <TextField
                        label="Approximate time (UTC)"
                        type="time"
                        isOptional
                        value={input.approximateTime}
                        onChange={(e) => patchInput({ approximateTime: e.target.value })}
                      />
                    </div>

                    <RadioGroup
                      label="Observation frequency"
                      name="observation-frequency"
                      value={input.frequency}
                      onChange={(val) => patchInput({ frequency: val as ObservationFrequency })}
                      options={OBSERVATION_FREQUENCY_OPTIONS}
                    />

                    <TextField
                      label="Observed local impact"
                      isOptional
                      value={input.observedImpact}
                      onChange={(e) => patchInput({ observedImpact: e.target.value })}
                      placeholder="e.g. Reduced water clarity for ~20 m downstream"
                      maxLength={240}
                    />

                    <TextArea
                      label="Contextual notes (weather, recent rain, access safety)"
                      isOptional
                      value={input.contextNotes}
                      onChange={(e) => patchInput({ contextNotes: e.target.value })}
                      placeholder="e.g. Heavy overnight rain; footpath slippery near culvert outlet"
                      maxLength={800}
                    />
                  </div>
                )}

                {/* STEP 2: Location & Geographic Privacy */}
                {stepIndex === 2 && (
                  <ReportStepLocation
                    input={input}
                    profileAreaOfInterest={profile.areaOfInterest}
                    issues={stepIssues}
                    onChange={patchInput}
                  />
                )}

                {/* STEP 3: Optional Structured Measurements */}
                {stepIndex === 3 && (
                  <ReportStepMeasurements
                    measurements={input.measurements}
                    issues={stepIssues}
                    onChange={(next) => patchInput({ measurements: next })}
                  />
                )}

                {/* STEP 4: Evidence Attachments */}
                {stepIndex === 4 && (
                  <ReportStepEvidence
                    evidence={evidence}
                    viewer={viewer}
                    reportId={input.id}
                    onChange={handleEvidenceChange}
                  />
                )}

                {/* STEP 5: Final Review, Duplicate Check & Submission */}
                {stepIndex === 5 && (
                  <div className="space-y-5">
                    <Alert
                      tone="info"
                      title="Community reporting provenance notice"
                      message="Submitted observations appear as COMMUNITY-REPORTED until assessed by a reviewer. Passing community review never represents laboratory testing or legal certification."
                    />

                    {potentialDuplicates.length > 0 && (
                      <div className="rounded-[var(--radius-s)] border border-[var(--color-warning)]/60 bg-[var(--color-bg-warning)]/65 p-4 space-y-2.5">
                        <div className="flex items-start gap-2">
                          <AlertTriangle
                            className="h-5 w-5 text-[var(--color-warning)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <div>
                            <p className="type-heading-s text-[var(--color-text-primary)]">
                              Potential similar reports found ({potentialDuplicates.length})
                            </p>
                            <p className="type-body-s text-[var(--color-text-secondary)]">
                              Suggested matches are non-binding and will never auto-reject your report. A reviewer will decide whether these describe the same incident.
                            </p>
                          </div>
                        </div>
                        <ul className="space-y-1.5 pl-7">
                          {potentialDuplicates.map((cand) => (
                            <li key={cand.candidateReportId} className="type-body-s">
                              <Link
                                to={`/app/reports/${cand.candidateReportId}`}
                                className="font-medium text-[var(--color-link)] hover:underline"
                              >
                                {cand.candidateTitle} ({cand.candidateReportId})
                              </Link>{' '}
                              <span className="text-[var(--color-text-muted)]">
                                — {cand.reasons.join('; ')}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40 p-4 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge text={selectedCategoryMeta.label} tone="neutral" size="sm" />
                        <Badge text={input.subcategory} tone="neutral" size="sm" />
                        <Badge text="COMMUNITY-REPORTED" tone="neutral" size="sm" />
                      </div>
                      <h3 className="type-heading-m text-[var(--color-text-primary)]">
                        {input.title || 'Untitled observation'}
                      </h3>
                      <p className="type-body-m text-[var(--color-text-secondary)] whitespace-pre-line">
                        {input.description}
                      </p>

                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--color-border-subtle)] type-body-s">
                        <div>
                          <dt className="text-[var(--color-text-muted)]">Observation date &amp; frequency</dt>
                          <dd className="text-[var(--color-text-primary)] font-medium">
                            {input.observationDate} {input.approximateTime} UTC ·{' '}
                            {input.frequency.replace(/_/g, ' ')}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[var(--color-text-muted)]">Public masked location</dt>
                          <dd className="text-[var(--color-text-primary)] font-medium">
                            {publicLocationPreview.label} (±{publicLocationPreview.precisionM} m)
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[var(--color-text-muted)]">Internal coordinates (owner/reviewer only)</dt>
                          <dd className="type-mono-s text-[var(--color-text-primary)]">
                            {input.lat.toFixed(4)}, {input.lng.toFixed(4)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[var(--color-text-muted)]">Measurements &amp; attachments</dt>
                          <dd className="text-[var(--color-text-primary)] font-medium">
                            {input.measurements.length} reading(s) · {evidence.length} file(s)
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {evidence.length > 0 && (
                      <div className="space-y-2.5">
                        <p className="type-label text-[var(--color-text-primary)] inline-flex items-center gap-1.5">
                          <FileCheck2 className="h-4 w-4 text-[var(--color-text-accent)]" aria-hidden="true" />
                          Attached evidence preview ({evidence.length})
                        </p>
                        <div className="space-y-3">
                          {evidence.map((ev) => (
                            <ReportEvidenceCard
                              key={ev.id}
                              item={ev}
                              viewer={viewer}
                              canViewOriginal
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {isResubmitMode && (
                      <TextArea
                        label="Response to reviewer feedback"
                        value={resubmitNote}
                        onChange={(e) => setResubmitNote(e.target.value)}
                        placeholder="Summarize what clarification or new evidence you added for the reviewer."
                        maxLength={600}
                      />
                    )}
                  </div>
                )}
              </div>
            </Panel>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmSubmitOpen}
        onClose={() => setConfirmSubmitOpen(false)}
        onConfirm={() => void handleConfirmSubmit()}
        title={isResubmitMode ? 'Resubmit updated report?' : 'Submit observation report?'}
        consequence={`Your observation will be queued for reviewer assessment with public location masked to ±${publicLocationPreview.precisionM} m and image EXIF stripped for public previews.`}
        confirmLabel={isResubmitMode ? 'Confirm resubmission' : 'Submit report'}
        tone="primary"
        isBusy={isSubmitting}
      />

      <ConfirmDialog
        isOpen={confirmLeaveOpen}
        onClose={() => setConfirmLeaveOpen(false)}
        onConfirm={() => {
          setConfirmLeaveOpen(false);
          navigate('/app/reports');
        }}
        title="Leave with unsaved changes?"
        consequence="Recent edits have not completed autosave yet. Leaving now may lose the latest un-saved change."
        confirmLabel="Leave page"
        cancelLabel="Stay and finish"
        tone="danger"
      />
    </AppShell>
  );
};
