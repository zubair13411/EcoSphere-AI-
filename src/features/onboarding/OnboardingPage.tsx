import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, MapPin, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import {
  DEMO_AREA_SUGGESTIONS,
  ENVIRONMENTAL_TOPIC_OPTIONS,
  PARTICIPATION_OPTIONS,
  validateOnboardingStep,
  type EnvironmentalTopic,
  type OnboardingDraft,
  type OnboardingStepErrors,
  type ParticipationType,
} from '../../app/auth/authLogic';
import { ROLE_LABELS } from '../../app/roles';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Panel,
  Stepper,
  TextArea,
  TextField,
  type StepItem,
} from '../../components/ui';
import type { RouteMeta } from '../../app/routeCatalog';

const ONBOARDING_STEPS: StepItem[] = [
  {
    id: 'welcome-identity',
    label: 'Identity & welcome',
    description: 'Display name and optional self-declared affiliation',
  },
  {
    id: 'area-topics',
    label: 'Area & focus topics',
    description: 'General basin interest, environmental domains, participation',
  },
  {
    id: 'experience-privacy',
    label: 'Privacy & notifications',
    description: 'Experience note, safety consent, and own-report alerts',
  },
  {
    id: 'review-complete',
    label: 'Review & complete',
    description: 'Confirm your local profile and enter the workspace',
  },
];

export const OnboardingPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const {
    profile,
    roles,
    onboarding,
    onboardingDraft,
    saveOnboardingProgress,
    completeOnboarding,
    skipOnboarding,
  } = useAuth();
  const navigate = useNavigate();

  const [stepIndex, setStepIndex] = useState<number>(() =>
    Math.min(3, Math.max(0, onboarding.currentStep)),
  );
  const [completedSteps, setCompletedSteps] = useState<number[]>(() => onboarding.completedSteps);
  const [draft, setDraft] = useState<OnboardingDraft>(() => onboardingDraft);
  const [errors, setErrors] = useState<OnboardingStepErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Device location consent flow (§10.3: explain before triggering browser prompt)
  const [showLocationExplain, setShowLocationExplain] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);

  // Sync draft when persona switches
  useEffect(() => {
    setDraft(onboardingDraft);
    setStepIndex(Math.min(3, Math.max(0, onboarding.currentStep)));
    setCompletedSteps(onboarding.completedSteps);
  }, [profile.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateDraftFields = (patch: Partial<OnboardingDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    saveOnboardingProgress(stepIndex, patch, completedSteps);
    setErrors((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const k of Object.keys(patch)) {
        if (k in next) {
          delete next[k as keyof OnboardingStepErrors];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const updateDraft = <K extends keyof OnboardingDraft>(field: K, value: OnboardingDraft[K]) => {
    updateDraftFields({ [field]: value } as Partial<OnboardingDraft>);
  };

  const toggleTopic = (topicId: EnvironmentalTopic) => {
    const exists = draft.environmentalInterests.includes(topicId);
    const next = exists
      ? draft.environmentalInterests.filter((t) => t !== topicId)
      : [...draft.environmentalInterests, topicId];
    updateDraft('environmentalInterests', next);
  };

  const toggleParticipation = (partId: ParticipationType) => {
    const exists = draft.participationPreferences.includes(partId);
    const next = exists
      ? draft.participationPreferences.filter((p) => p !== partId)
      : [...draft.participationPreferences, partId];
    updateDraft('participationPreferences', next);
  };

  const handleRequestBrowserLocation = () => {
    setLocationNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationNotice('Browser location is unavailable here. Choose or type a general area instead.');
      setShowLocationExplain(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Round coordinates to general ~11 km region label (never storing exact residential coordinates)
        const approxLat = pos.coords.latitude.toFixed(1);
        const approxLng = pos.coords.longitude.toFixed(1);
        const areaText = `General Region (~${approxLat}, ${approxLng} — rounded)`;
        updateDraftFields({
          areaOfInterest: areaText,
          locationMethod: 'browser_requested',
        });
        setShowLocationExplain(false);
        setLocationNotice(
          'Rounded general area saved (exact coordinates are discarded during onboarding).',
        );
      },
      () => {
        setShowLocationExplain(false);
        setLocationNotice('Location access is off. Pick one of the sample areas or type a basin name.');
      },
      { enableHighAccuracy: false, timeout: 6000 },
    );
  };

  const handleContinue = () => {
    const stepErrors = validateOnboardingStep(stepIndex, draft);
    setErrors(stepErrors);
    if (Object.keys(stepErrors).length > 0) {
      return;
    }

    const nextCompleted = Array.from(new Set([...completedSteps, stepIndex]));
    const nextStep = Math.min(3, stepIndex + 1);
    setCompletedSteps(nextCompleted);
    setStepIndex(nextStep);
    saveOnboardingProgress(nextStep, draft, nextCompleted);
  };

  const handleBack = () => {
    const prevStep = Math.max(0, stepIndex - 1);
    saveOnboardingProgress(prevStep, draft, completedSteps);
    setErrors({});
    setStepIndex(prevStep);
  };

  const handleSkip = () => {
    saveOnboardingProgress(stepIndex, draft, completedSteps);
    const res = skipOnboarding();
    if (res.ok) {
      navigate(res.redirectTo ?? '/app', { replace: true });
    }
  };

  const handleFinish = async () => {
    if (isSaving) return;
    // Re-validate steps 0–2 defensively before final completion
    for (const idx of [0, 1, 2]) {
      const check = validateOnboardingStep(idx, draft);
      if (Object.keys(check).length > 0) {
        setErrors(check);
        setStepIndex(idx);
        return;
      }
    }

    setIsSaving(true);
    setSubmitError(null);
    const res = await completeOnboarding(draft);
    setIsSaving(false);

    if (!res.ok) {
      setSubmitError(res.error ?? 'Could not save onboarding. Your selections are preserved.');
      return;
    }

    navigate(res.redirectTo ?? '/app', { replace: true });
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <div className="lg:hidden">
          <Stepper
            steps={ONBOARDING_STEPS}
            currentIndex={stepIndex}
            variant="compact"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Desktop Side Stepper (3 cols per §12.5 layout pattern) */}
          <div className="hidden lg:block lg:col-span-3 space-y-4">
            <Panel title="Setup steps" eyebrow="Skippable · Saved locally">
              <Stepper
                steps={ONBOARDING_STEPS.map((s, idx) => ({
                  ...s,
                  hasError: idx === stepIndex && Object.keys(errors).length > 0,
                }))}
                currentIndex={stepIndex}
                onStepSelect={(idx) => {
                  setErrors({});
                  setStepIndex(idx);
                  saveOnboardingProgress(idx, draft, completedSteps);
                }}
              />
            </Panel>

            <Button variant="tertiary" size="sm" onClick={handleSkip}>
              Skip onboarding for now
            </Button>
          </div>

          {/* Main Wizard Form (6 cols) */}
          <div className="lg:col-span-6 space-y-5">
            {submitError && (
              <Alert
                tone="error"
                title="Could not save onboarding"
                message={submitError}
                isUrgent
              />
            )}

            <Panel
              eyebrow={`Step ${stepIndex + 1} of ${ONBOARDING_STEPS.length}`}
              title={ONBOARDING_STEPS[stepIndex].label}
              actions={<Badge text="LOCAL SETUP" tone="neutral" size="sm" />}
              footer={
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {stepIndex > 0 && (
                      <Button
                        variant="secondary"
                        size="md"
                        leadingIcon={<ArrowLeft className="h-4 w-4" />}
                        onClick={handleBack}
                      >
                        Back
                      </Button>
                    )}
                    <Button
                      variant="tertiary"
                      size="sm"
                      className="lg:hidden"
                      onClick={handleSkip}
                    >
                      Skip for now
                    </Button>
                  </div>

                  {stepIndex < 3 ? (
                    <Button
                      variant="primary"
                      size="md"
                      trailingIcon={<ArrowRight className="h-4 w-4" />}
                      onClick={handleContinue}
                    >
                      Continue
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      size="md"
                      isLoading={isSaving}
                      leadingIcon={<Check className="h-4 w-4" />}
                      onClick={() => void handleFinish()}
                    >
                      {isSaving ? 'Completing setup' : 'Complete onboarding'}
                    </Button>
                  )}
                </div>
              }
            >
              {/* STEP 1: Welcome & Identity */}
              {stepIndex === 0 && (
                <div className="space-y-5">
                  <div className="p-4 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] space-y-2">
                    <p className="type-heading-s text-[var(--color-text-primary)]">
                      Welcome to EcoSphere AI
                    </p>
                    <p className="type-body-s text-[var(--color-text-secondary)]">
                      Observations, sensor feeds, analytical estimates, and community interventions
                      each keep explicit origin and quality labels. This brief setup personalises
                      your workspace defaults on this device.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="type-body-s text-[var(--color-text-muted)]">
                        Assigned role:
                      </span>
                      {roles.map((r) => (
                        <Badge key={r} text={ROLE_LABELS[r]} tone="neutral" size="sm" />
                      ))}
                    </div>
                  </div>

                  <TextField
                    label="Display name"
                    value={draft.displayName}
                    onChange={(e) => updateDraft('displayName', e.target.value)}
                    error={errors.displayName}
                    hint="Used inside your personal workspace and profile. Public views still default to “Community member”."
                    placeholder="e.g. River Observer"
                    required
                  />

                  <TextField
                    label="Community group or institutional affiliation"
                    isOptional
                    value={draft.affiliation}
                    onChange={(e) => updateDraft('affiliation', e.target.value)}
                    hint="Affiliation is always shown as self-declared unless verified by an administrator."
                    placeholder="Optional watershed group or institution"
                  />
                </div>
              )}

              {/* STEP 2: Area, Environmental Interests & Participation */}
              {stepIndex === 1 && (
                <div className="space-y-6">
                  <div className="space-y-3">
                    <TextField
                      label="General area or watershed of interest"
                      isOptional
                      value={draft.areaOfInterest}
                      onChange={(e) =>
                        updateDraftFields({
                          areaOfInterest: e.target.value,
                          locationMethod: 'search',
                        })
                      }
                      hint="Choose a general region or basin name only. Never enter a home street address or exact residential coordinates."
                      placeholder="e.g. Area 1 — Lower Estuary"
                    />

                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sample areas of interest">
                      {DEMO_AREA_SUGGESTIONS.map((area) => {
                        const active = draft.areaOfInterest === area;
                        return (
                          <button
                            key={area}
                            type="button"
                            onClick={() =>
                              updateDraftFields({
                                areaOfInterest: area,
                                locationMethod: 'search',
                              })
                            }
                            className={`px-2.5 py-1.5 min-h-[36px] rounded-[var(--radius-xs)] border type-body-s transition-colors ${
                              active
                                ? 'bg-[var(--color-bg-selected)] border-[var(--color-action-primary)] text-[var(--color-text-primary)] font-medium'
                                : 'bg-[var(--color-bg-surface)] border-[var(--color-border-control)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-sunken)]'
                            }`}
                          >
                            {area}
                          </button>
                        );
                      })}
                    </div>

                    <div className="pt-1">
                      {!showLocationExplain ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          leadingIcon={<MapPin className="h-3.5 w-3.5" />}
                          onClick={() => setShowLocationExplain(true)}
                        >
                          Use general browser region
                        </Button>
                      ) : (
                        <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-info)]/40 bg-[var(--color-bg-info)] space-y-2.5">
                          <p className="type-label text-[var(--color-text-primary)]">
                            Before requesting browser location permission
                          </p>
                          <p className="type-body-s text-[var(--color-text-secondary)]">
                            Your browser will ask to share your location. EcoSphere AI rounds it
                            to ~11 km (0.1°) to fill a general region label and discards exact
                            coordinates immediately.
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <Button variant="primary" size="sm" onClick={handleRequestBrowserLocation}>
                              Continue to browser prompt
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setShowLocationExplain(false)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                      {locationNotice && (
                        <p className="mt-2 type-body-s text-[var(--color-text-secondary)]">
                          {locationNotice}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Environmental topics multi-select */}
                  <fieldset className="border-0 p-0 m-0 space-y-2.5">
                    <legend className="type-label text-[var(--color-text-primary)]">
                      Environmental focus topics (select at least one)
                    </legend>
                    {errors.environmentalInterests && (
                      <p role="alert" className="type-body-s text-[var(--color-error)]">
                        {errors.environmentalInterests}
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {ENVIRONMENTAL_TOPIC_OPTIONS.map((topic) => (
                        <div
                          key={topic.id}
                          className="p-2.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]"
                        >
                          <Checkbox
                            label={topic.label}
                            description={topic.description}
                            checked={draft.environmentalInterests.includes(topic.id)}
                            onChange={() => toggleTopic(topic.id)}
                          />
                        </div>
                      ))}
                    </div>
                  </fieldset>

                  {/* Participation preferences */}
                  <fieldset className="border-0 p-0 m-0 space-y-2.5">
                    <legend className="type-label text-[var(--color-text-primary)]">
                      Preferred ways to participate (optional)
                    </legend>
                    <div className="space-y-2">
                      {PARTICIPATION_OPTIONS.map((opt) => (
                        <div
                          key={opt.id}
                          className="px-3 py-1.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]"
                        >
                          <Checkbox
                            label={opt.label}
                            description={opt.description}
                            checked={draft.participationPreferences.includes(opt.id)}
                            onChange={() => toggleParticipation(opt.id)}
                          />
                        </div>
                      ))}
                    </div>
                  </fieldset>
                </div>
              )}

              {/* STEP 3: Experience, Notifications & Privacy Acknowledgements */}
              {stepIndex === 2 && (
                <div className="space-y-6">
                  <TextArea
                    label="Relevant background or research focus"
                    isOptional
                    value={draft.experienceNote}
                    onChange={(e) => updateDraft('experienceNote', e.target.value)}
                    maxLength={400}
                    hint="Help tailor suggested reading or local observations. Do not include personal phone numbers or street addresses."
                    placeholder="e.g. Interested in urban stormwater turbidity and community tree canopy care."
                  />

                  <div className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 space-y-2">
                    <p className="type-label text-[var(--color-text-primary)]">
                      Notification defaults (§10.3)
                    </p>
                    <p className="type-body-s text-[var(--color-text-secondary)]">
                      Optional alerts are off by default to avoid noise. You can adjust every category
                      later in Notification Preferences.
                    </p>
                    <Checkbox
                      label="Notify me inside the app when status changes on my own reports"
                      description="Email notifications remain disabled until an email service is connected."
                      checked={draft.reportStatusNotifications}
                      onChange={(checked) => updateDraft('reportStatusNotifications', checked)}
                    />
                  </div>

                  <fieldset className="border-0 p-0 m-0 space-y-3 pt-2 border-t border-[var(--color-border-subtle)]">
                    <legend className="type-label text-[var(--color-text-primary)]">
                      Safety &amp; privacy acknowledgements
                    </legend>

                    <Checkbox
                      label="I understand EcoSphere AI is not an emergency service and local changes remain on this device."
                      description="Urgent chemical spills, fires, or acute hazards go directly to local emergency services."
                      checked={draft.consentAcknowledged}
                      onChange={(checked) => updateDraft('consentAcknowledged', checked)}
                      error={errors.consentAcknowledged}
                    />

                    <Checkbox
                      label="I understand public attribution defaults to “Community member” and public report pins use approximate masks."
                      description="Photo location EXIF metadata is stripped automatically on public copies."
                      checked={draft.privacyMaskAcknowledged}
                      onChange={(checked) => updateDraft('privacyMaskAcknowledged', checked)}
                      error={errors.privacyMaskAcknowledged}
                    />
                  </fieldset>
                </div>
              )}

              {/* STEP 4: Review & Completion */}
              {stepIndex === 3 && (
                <div className="space-y-5">
                  <Alert
                    tone="info"
                    title="Review your onboarding choices"
                    message="Everything shown here saves to your local profile and can be updated anytime in Profile & Settings."
                  />

                  <dl className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)] bg-[var(--color-bg-surface)]">
                    <div className="p-3.5 flex items-start justify-between gap-4">
                      <div>
                        <dt className="type-eyebrow text-[var(--color-text-muted)]">Identity</dt>
                        <dd className="type-body-m text-[var(--color-text-primary)] mt-0.5">
                          {draft.displayName}
                          {draft.affiliation && (
                            <span className="block type-body-s text-[var(--color-text-secondary)]">
                              {draft.affiliation} (Self-declared)
                            </span>
                          )}
                        </dd>
                      </div>
                      <Button variant="tertiary" size="sm" onClick={() => setStepIndex(0)}>
                        Edit
                      </Button>
                    </div>

                    <div className="p-3.5 flex items-start justify-between gap-4">
                      <div>
                        <dt className="type-eyebrow text-[var(--color-text-muted)]">Area &amp; topics</dt>
                        <dd className="type-body-s text-[var(--color-text-secondary)] mt-1 space-y-1.5">
                          <p className="text-[var(--color-text-primary)]">
                            {draft.areaOfInterest || 'No general area selected yet'}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {draft.environmentalInterests.map((id) => (
                              <Badge key={id} text={id} tone="info" size="sm" />
                            ))}
                          </div>
                        </dd>
                      </div>
                      <Button variant="tertiary" size="sm" onClick={() => setStepIndex(1)}>
                        Edit
                      </Button>
                    </div>

                    <div className="p-3.5 flex items-start justify-between gap-4">
                      <div>
                        <dt className="type-eyebrow text-[var(--color-text-muted)]">
                          Participation &amp; privacy
                        </dt>
                        <dd className="type-body-s text-[var(--color-text-secondary)] mt-1 space-y-1">
                          <p>
                            Own-report in-app alerts:{' '}
                            <strong className="text-[var(--color-text-primary)]">
                              {draft.reportStatusNotifications ? 'Enabled' : 'Off'}
                            </strong>
                          </p>
                          <p>
                            Safety &amp; public privacy masking:{' '}
                            <strong className="text-[var(--color-text-primary)]">Acknowledged</strong>
                          </p>
                        </dd>
                      </div>
                      <Button variant="tertiary" size="sm" onClick={() => setStepIndex(2)}>
                        Edit
                      </Button>
                    </div>
                  </dl>
                </div>
              )}
            </Panel>
          </div>

          {/* Right Guidance Column (3 cols) */}
          <div className="lg:col-span-3 space-y-4">
            <Panel
              variant="editorial"
              eyebrow="Privacy guardrails"
              title="What we do not collect"
              actions={<ShieldCheck className="h-4 w-4 text-[var(--color-text-accent)]" aria-hidden="true" />}
            >
              <div className="space-y-2.5 type-body-s text-[var(--color-text-secondary)]">
                <p>
                  Onboarding never asks for your home street address or exact residential coordinates.
                </p>
                <p>
                  Role elevation (such as Reviewer or Researcher) is strictly governed by
                  administrators and cannot be unlocked from onboarding forms.
                </p>
              </div>
            </Panel>
          </div>
        </div>
      </div>
    </AppShell>
  );
};
