import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Plus,
  Trash2,
} from 'lucide-react';
import type { RouteMeta } from '../../app/routeCatalog';
import { useAuth } from '../../app/authContext';
import { AppShell } from '../../components/layout';
import { Button, useToast } from '../../components/ui';
import type { EnvironmentalCategory, Origin } from '../../data/types';
import { VALID_F16_CATEGORIES } from '../../server/interventions/interventionTypes';
import { categoryLabel, validateInterventionDraftStep } from './interventionLogic';
import {
  createIntervention,
  fetchEvidenceLinkOptions,
  type EvidenceLinkOptions,
} from './interventionService';

interface WizardPrefillState {
  title?: string;
  description?: string;
  location?: string;
  category?: string;
  recommendationId?: string;
  reportId?: string;
}

function mapPrefillCategory(raw?: string): EnvironmentalCategory {
  if (!raw) return 'water';
  const lower = raw.toLowerCase();
  if ((VALID_F16_CATEGORIES as string[]).includes(lower)) return lower as EnvironmentalCategory;
  if (lower.includes('green') || lower.includes('tree') || lower.includes('canopy') || lower.includes('heat')) return 'trees';
  if (lower.includes('water') || lower.includes('river') || lower.includes('drain')) return 'water';
  if (lower.includes('waste') || lower.includes('plastic') || lower.includes('dump')) return 'waste';
  if (lower.includes('soil') || lower.includes('erosion')) return 'soil';
  if (lower.includes('air') || lower.includes('emission')) return 'air';
  if (lower.includes('bio') || lower.includes('habitat')) return 'biodiversity';
  if (lower.includes('land') || lower.includes('runoff')) return 'land';
  return 'other';
}

const STEPS = [
  { num: 1, label: 'Problem' },
  { num: 2, label: 'Location' },
  { num: 3, label: 'Action' },
  { num: 4, label: 'People & resources' },
  { num: 5, label: 'Timeline' },
  { num: 6, label: 'Baseline & indicators' },
  { num: 7, label: 'Review & submit' },
];

export const InterventionWizardPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { firebaseUid, profile } = useAuth();
  const { pushToast } = useToast();

  const prefill = (location.state ?? {}) as WizardPrefillState;
  const queryReportId = searchParams.get('reportId') || prefill.reportId || '';
  const queryRecId = searchParams.get('recommendationId') || prefill.recommendationId || '';

  const today = new Date().toISOString().slice(0, 10);
  const plus30 = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

  const [step, setStep] = useState(1);
  const [stepErrors, setStepErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Evidence link options
  const [evidenceOptions, setEvidenceOptions] = useState<EvidenceLinkOptions | null>(null);
  const [evidenceOptionsError, setEvidenceOptionsError] = useState<string | null>(null);

  // Step 1: Problem
  const [category, setCategory] = useState<EnvironmentalCategory>(() => mapPrefillCategory(prefill.category));
  const [title, setTitle] = useState(prefill.title || '');
  const [problem, setProblem] = useState(prefill.description || '');
  const [linkedEvidence, setLinkedEvidence] = useState<string[]>(() =>
    [queryReportId, queryRecId].filter(Boolean),
  );
  const [manualEvidenceRef, setManualEvidenceRef] = useState('');
  const [linkedRecommendationId, setLinkedRecommendationId] = useState(queryRecId);
  const [f04WatershedId, setF04WatershedId] = useState('');
  const [f03AnalysisRunId, setF03AnalysisRunId] = useState('');

  // Step 2: Location
  const [locationLabel, setLocationLabel] = useState(prefill.location || '');
  const [areaCode, setAreaCode] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [isApproximate, setIsApproximate] = useState(true);

  // Step 3: Action
  const [action, setAction] = useState('');
  const [expectedOutcome, setExpectedOutcome] = useState('');
  const [safetyPermissions, setSafetyPermissions] = useState('');

  // Step 4: People & resources
  const [leadDisplay, setLeadDisplay] = useState(profile.displayName || '');
  const [participants, setParticipants] = useState<Array<{ displayName: string; roleLabel: 'PARTICIPANT' | 'INVITED' }>>([]);
  const [resources, setResources] = useState<Array<{ item: string; quantityPlanned: string; status: 'ESTIMATED' | 'CONFIRMED'; notes: string }>>([]);

  // Step 5: Timeline
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(plus30);
  const [milestones, setMilestones] = useState<Array<{ title: string; dueDate: string; ownerDisplay: string }>>([
    { title: 'Site preparation & baseline confirmation', dueDate: today, ownerDisplay: profile.displayName || '' },
  ]);

  // Step 6: Baseline & indicators
  const [indicators, setIndicators] = useState<
    Array<{ name: string; unit: string; method: string; before: string; origin: Origin; notes: string }>
  >([{ name: '', unit: '', method: '', before: '', origin: 'COMMUNITY_REPORTED', notes: '' }]);
  const [limitationsNotes, setLimitationsNotes] = useState('');

  useEffect(() => {
    if (profile.displayName && !leadDisplay) {
      setLeadDisplay(profile.displayName);
      setMilestones((prev) =>
        prev.map((m, idx) => (idx === 0 && !m.ownerDisplay ? { ...m, ownerDisplay: profile.displayName || '' } : m)),
      );
    }
  }, [profile.displayName, leadDisplay]);

  useEffect(() => {
    let active = true;
    fetchEvidenceLinkOptions()
      .then((opts) => {
        if (active) setEvidenceOptions(opts);
      })
      .catch((err) => {
        if (active) setEvidenceOptionsError(err instanceof Error ? err.message : 'Unable to load evidence options.');
      });
    return () => {
      active = false;
    };
  }, []);

  const draftSnapshot = {
    category,
    title,
    problem,
    locationLabel,
    action,
    safetyPermissions,
    leadDisplay,
    start,
    end,
    milestones,
    indicators,
  };

  const toggleEvidenceRef = (ref: string) => {
    setLinkedEvidence((prev) => (prev.includes(ref) ? prev.filter((x) => x !== ref) : [...prev, ref]));
  };

  const addManualEvidence = () => {
    const trimmed = manualEvidenceRef.trim();
    if (!trimmed) return;
    if (!linkedEvidence.includes(trimmed)) {
      setLinkedEvidence((prev) => [...prev, trimmed]);
    }
    setManualEvidenceRef('');
  };

  const goNext = () => {
    const errs = validateInterventionDraftStep(step, draftSnapshot);
    if (errs.length > 0) {
      setStepErrors(errs);
      return;
    }
    setStepErrors([]);
    setStep((s) => Math.min(7, s + 1));
  };

  const goBack = () => {
    setStepErrors([]);
    setStep((s) => Math.max(1, s - 1));
  };

  const hasMissingBaseline = indicators.some((i) => i.name.trim() && i.before.trim() === '');

  const handleSubmit = async (submitProposal: boolean) => {
    // Validate all required steps 1..6
    const allErrors: string[] = [];
    for (let s = 1; s <= 6; s++) {
      const errs = validateInterventionDraftStep(s, draftSnapshot);
      for (const e of errs) allErrors.push(`Step ${s}: ${e}`);
    }
    if (allErrors.length > 0) {
      setStepErrors(allErrors);
      pushToast({ tone: 'error', message: 'Please complete the required fields before saving.' });
      return;
    }

    const parsedLat = lat.trim() !== '' ? Number(lat) : null;
    const parsedLng = lng.trim() !== '' ? Number(lng) : null;
    if (
      (parsedLat !== null && (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90)) ||
      (parsedLng !== null && (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180))
    ) {
      setStepErrors(['Latitude must be between -90 and 90; longitude between -180 and 180.']);
      return;
    }

    setSubmitting(true);
    setStepErrors([]);
    try {
      const res = await createIntervention({
        title: title.trim(),
        category,
        problem: problem.trim(),
        action: action.trim(),
        expectedOutcome: expectedOutcome.trim(),
        safetyPermissions: safetyPermissions.trim(),
        linkedEvidence,
        linkedRecommendationId: linkedRecommendationId.trim() || null,
        f04WatershedId: f04WatershedId.trim() || null,
        f03AnalysisRunId: f03AnalysisRunId.trim() || null,
        locationLabel: locationLabel.trim(),
        areaCode: areaCode.trim() || null,
        lat: parsedLat,
        lng: parsedLng,
        isApproximate,
        leadUid: firebaseUid ?? undefined,
        leadDisplay: leadDisplay.trim(),
        participants: participants.filter((p) => p.displayName.trim()),
        resources: resources.filter((r) => r.item.trim() && r.quantityPlanned.trim()),
        start,
        end,
        milestones: milestones
          .filter((m) => m.title.trim() && m.dueDate.trim())
          .map((m) => ({
            title: m.title.trim(),
            dueDate: m.dueDate.trim(),
            ownerDisplay: m.ownerDisplay.trim() || leadDisplay.trim(),
          })),
        indicators: indicators
          .filter((i) => i.name.trim() && i.unit.trim() && i.method.trim())
          .map((i) => ({
            name: i.name.trim(),
            unit: i.unit.trim(),
            method: i.method.trim(),
            before: i.before.trim() === '' ? null : Number.isFinite(Number(i.before)) ? Number(i.before) : null,
            origin: i.origin,
            notes: i.notes.trim(),
          })),
        submitProposal,
        limitationsNotes: limitationsNotes.trim(),
      });
      pushToast({ tone: 'success', message: res.message });
      navigate(`/app/interventions/${encodeURIComponent(res.intervention.id)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save intervention.';
      setStepErrors([msg]);
      pushToast({ tone: 'error', message: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="max-w-4xl space-y-6 pb-16">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--color-border-subtle)] pb-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => navigate('/app/interventions')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-link)] hover:underline underline-offset-4 mb-1"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to interventions
            </button>
            <h2 className="type-heading-l text-[var(--color-text-primary)]">New Intervention Proposal</h2>
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Document the problem, linked evidence, proposed action, milestones, and indicators. Missing baselines stay marked &ldquo;Not measured&rdquo;.
            </p>
          </div>
        </div>

        {/* 7-Step Indicator */}
        <ol className="flex items-center gap-1.5 overflow-x-auto pb-1" aria-label="Proposal steps">
          {STEPS.map((s) => {
            const isCurrent = s.num === step;
            const isDone = s.num < step;
            return (
              <li key={s.num} className="shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (s.num <= step) {
                      setStepErrors([]);
                      setStep(s.num);
                    }
                  }}
                  disabled={s.num > step}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-[var(--radius-s)] border transition-colors ${
                    isCurrent
                      ? 'bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] border-[var(--color-action-primary)]'
                      : isDone
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200 cursor-pointer'
                        : 'bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)] border-[var(--color-border-subtle)] cursor-not-allowed'
                  }`}
                >
                  <span className="font-mono font-bold">{isDone ? <Check className="h-3 w-3" /> : s.num}</span>
                  <span>{s.label}</span>
                </button>
              </li>
            );
          })}
        </ol>

        {stepErrors.length > 0 && (
          <div
            role="alert"
            className="p-4 rounded-[var(--radius-s)] border border-rose-300 bg-rose-50 text-rose-900 text-sm space-y-1"
          >
            <div className="font-semibold">Please resolve the following before continuing:</div>
            <ul className="list-disc pl-5 text-xs space-y-0.5">
              {stepErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Step Content Panel */}
        <div className="p-6 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <h2 className="type-heading-m text-[var(--color-text-primary)]">1. Problem & Linked Evidence</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as EnvironmentalCategory)}
                    className="w-full h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                  >
                    {VALID_F16_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {categoryLabel(c)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Intervention Title *
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Creek bank riparian buffer planting"
                    className="w-full h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                  Problem Statement *
                </label>
                <textarea
                  rows={4}
                  value={problem}
                  onChange={(e) => setProblem(e.target.value)}
                  placeholder="Describe the environmental issue observed, who/what is affected, and why action is warranted."
                  className="w-full p-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                />
              </div>

              <div className="space-y-2 pt-2 border-t border-[var(--color-border-subtle)]">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  Linked Evidence (Reports, Recommendations, Watersheds, Satellite Runs)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualEvidenceRef}
                    onChange={(e) => setManualEvidenceRef(e.target.value)}
                    placeholder="Enter report ID, measurement ref, or URL..."
                    className="flex-1 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                  />
                  <Button variant="secondary" size="sm" onClick={addManualEvidence}>
                    Add ref
                  </Button>
                </div>
                {linkedEvidence.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {linkedEvidence.map((ref) => (
                      <span
                        key={ref}
                        className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-mono bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-[var(--radius-xs)]"
                      >
                        {ref}
                        <button
                          type="button"
                          onClick={() => toggleEvidenceRef(ref)}
                          aria-label={`Remove ${ref}`}
                          className="text-emerald-700 hover:text-rose-700"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {evidenceOptionsError && (
                  <p className="text-xs text-amber-800">{evidenceOptionsError}</p>
                )}

                {evidenceOptions && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 text-xs">
                    {evidenceOptions.reports.length > 0 && (
                      <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40 max-h-40 overflow-y-auto space-y-1.5">
                        <div className="font-semibold text-[var(--color-text-secondary)]">Citizen Reports</div>
                        {evidenceOptions.reports.slice(0, 15).map((r) => (
                          <label key={r.id} className="flex items-start gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={linkedEvidence.includes(r.id)}
                              onChange={() => toggleEvidenceRef(r.id)}
                              className="mt-0.5 accent-[var(--color-action-primary)]"
                            />
                            <span className="text-[var(--color-text-primary)]">
                              {r.title} <span className="text-[var(--color-text-muted)] font-mono">({r.id})</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                    {evidenceOptions.recommendations.length > 0 && (
                      <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40 max-h-40 overflow-y-auto space-y-1.5">
                        <div className="font-semibold text-[var(--color-text-secondary)]">Recommendations</div>
                        {evidenceOptions.recommendations.slice(0, 15).map((r) => (
                          <label key={r.id} className="flex items-start gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={linkedEvidence.includes(r.id)}
                              onChange={() => {
                                toggleEvidenceRef(r.id);
                                if (!linkedEvidence.includes(r.id)) setLinkedRecommendationId(r.id);
                              }}
                              className="mt-0.5 accent-[var(--color-action-primary)]"
                            />
                            <span className="text-[var(--color-text-primary)]">{r.title}</span>
                          </label>
                        ))}
                      </div>
                    )}
                    {evidenceOptions.watersheds.length > 0 && (
                      <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40">
                        <label className="font-semibold text-[var(--color-text-secondary)] block mb-1">
                          Link Watershed (optional)
                        </label>
                        <select
                          value={f04WatershedId}
                          onChange={(e) => setF04WatershedId(e.target.value)}
                          className="w-full h-8 px-2 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                        >
                          <option value="">None</option>
                          {evidenceOptions.watersheds.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {evidenceOptions.satelliteRuns.length > 0 && (
                      <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40">
                        <label className="font-semibold text-[var(--color-text-secondary)] block mb-1">
                          Link Satellite Analysis (optional)
                        </label>
                        <select
                          value={f03AnalysisRunId}
                          onChange={(e) => setF03AnalysisRunId(e.target.value)}
                          className="w-full h-8 px-2 text-xs rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                        >
                          <option value="">None</option>
                          {evidenceOptions.satelliteRuns.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.id} ({s.status})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h2 className="type-heading-m text-[var(--color-text-primary)]">2. Target Location</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Area / Site Label *
                  </label>
                  <input
                    type="text"
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    placeholder="e.g. North Creek Reach 3"
                    className="w-full h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Area / Zone Code (optional)
                  </label>
                  <input
                    type="text"
                    value={areaCode}
                    onChange={(e) => setAreaCode(e.target.value)}
                    placeholder="e.g. ZONE-N3"
                    className="w-full h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Latitude (WGS84, optional)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    placeholder="e.g. 37.7749"
                    className="w-full h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] tabular-nums-lining"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Longitude (WGS84, optional)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={lng}
                    onChange={(e) => setLng(e.target.value)}
                    placeholder="e.g. -122.4194"
                    className="w-full h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] tabular-nums-lining"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-sm text-[var(--color-text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isApproximate}
                  onChange={(e) => setIsApproximate(e.target.checked)}
                  className="accent-[var(--color-action-primary)]"
                />
                Location coordinates are approximate (recommended for sensitive or shared sites)
              </label>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="type-heading-m text-[var(--color-text-primary)]">3. Proposed Action & Safety</h2>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                  Action Description *
                </label>
                <textarea
                  rows={4}
                  value={action}
                  onChange={(e) => setAction(e.target.value)}
                  placeholder="Describe the specific steps your team will execute on site."
                  className="w-full p-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                  Expected Outcome (optional)
                </label>
                <textarea
                  rows={2}
                  value={expectedOutcome}
                  onChange={(e) => setExpectedOutcome(e.target.value)}
                  placeholder="Describe the intended measurable improvement without overstating certainty."
                  className="w-full p-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                  Safety Notes & Site Permissions *
                </label>
                <textarea
                  rows={3}
                  value={safetyPermissions}
                  onChange={(e) => setSafetyPermissions(e.target.value)}
                  placeholder="e.g. Municipal park access permit #2025-14; gloves, waders, high-vis vests required; avoid sharp/hazardous waste."
                  className="w-full p-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                />
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <h2 className="type-heading-m text-[var(--color-text-primary)]">4. People & Resources</h2>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                  Intervention Lead *
                </label>
                <input
                  type="text"
                  value={leadDisplay}
                  onChange={(e) => setLeadDisplay(e.target.value)}
                  className="w-full h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                    Invited Participants (optional)
                  </label>
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => setParticipants((p) => [...p, { displayName: '', roleLabel: 'INVITED' }])}
                  >
                    Add person
                  </Button>
                </div>
                {participants.map((p, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={p.displayName}
                      onChange={(e) =>
                        setParticipants((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, displayName: e.target.value } : row)),
                        )
                      }
                      placeholder="Display name or team label"
                      className="flex-1 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    />
                    <button
                      type="button"
                      onClick={() => setParticipants((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove participant"
                      className="p-2 text-[var(--color-text-muted)] hover:text-rose-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-[var(--color-border-subtle)]">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                    Resources & Materials (optional)
                  </label>
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() =>
                      setResources((r) => [...r, { item: '', quantityPlanned: '', status: 'ESTIMATED', notes: '' }])
                    }
                  >
                    Add resource
                  </Button>
                </div>
                {resources.map((r, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={r.item}
                      onChange={(e) =>
                        setResources((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, item: e.target.value } : row)),
                        )
                      }
                      placeholder="Item (e.g. Native saplings)"
                      className="sm:col-span-5 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    />
                    <input
                      type="text"
                      value={r.quantityPlanned}
                      onChange={(e) =>
                        setResources((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, quantityPlanned: e.target.value } : row)),
                        )
                      }
                      placeholder="Planned qty (e.g. 40 trees)"
                      className="sm:col-span-3 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    />
                    <select
                      value={r.status}
                      onChange={(e) =>
                        setResources((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, status: e.target.value as 'ESTIMATED' | 'CONFIRMED' } : row,
                          ),
                        )
                      }
                      className="sm:col-span-3 h-9 px-2 text-xs rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    >
                      <option value="ESTIMATED">Estimated</option>
                      <option value="CONFIRMED">Confirmed</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setResources((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove resource"
                      className="sm:col-span-1 p-2 text-[var(--color-text-muted)] hover:text-rose-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-5">
              <h2 className="type-heading-m text-[var(--color-text-primary)]">5. Timeline & Milestones</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Start Date *
                  </label>
                  <input
                    type="date"
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                    className="w-full h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                    Target End Date *
                  </label>
                  <input
                    type="date"
                    value={end}
                    onChange={(e) => setEnd(e.target.value)}
                    className="w-full h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                    Milestones * (at least 1)
                  </label>
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() =>
                      setMilestones((prev) => [...prev, { title: '', dueDate: end, ownerDisplay: leadDisplay }])
                    }
                  >
                    Add milestone
                  </Button>
                </div>
                {milestones.map((ms, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={ms.title}
                      onChange={(e) =>
                        setMilestones((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row)),
                        )
                      }
                      placeholder="Milestone title"
                      className="sm:col-span-5 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    />
                    <input
                      type="date"
                      value={ms.dueDate}
                      onChange={(e) =>
                        setMilestones((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, dueDate: e.target.value } : row)),
                        )
                      }
                      className="sm:col-span-3 h-9 px-2 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    />
                    <input
                      type="text"
                      value={ms.ownerDisplay}
                      onChange={(e) =>
                        setMilestones((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, ownerDisplay: e.target.value } : row)),
                        )
                      }
                      placeholder="Owner"
                      className="sm:col-span-3 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                    />
                    <button
                      type="button"
                      disabled={milestones.length <= 1}
                      onClick={() => setMilestones((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove milestone"
                      className="sm:col-span-1 p-2 text-[var(--color-text-muted)] hover:text-rose-700 disabled:opacity-30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-4">
              <h2 className="type-heading-m text-[var(--color-text-primary)]">6. Baseline & Indicators</h2>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Define how outcome change will be measured. Leave the baseline value blank if not yet collected — it will be stored as <span className="font-semibold">Not measured</span> (never coerced to 0).
              </p>

              {hasMissingBaseline && (
                <div className="p-3 rounded-[var(--radius-s)] border border-amber-300 bg-amber-50 text-amber-950 text-xs flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                  <span>
                    One or more indicators have no baseline value yet. You can still submit this proposal; a &ldquo;No baseline&rdquo; warning will remain visible until measured.
                  </span>
                </div>
              )}

              <div className="flex justify-end">
                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() =>
                    setIndicators((prev) => [
                      ...prev,
                      { name: '', unit: '', method: '', before: '', origin: 'COMMUNITY_REPORTED', notes: '' },
                    ])
                  }
                >
                  Add indicator
                </Button>
              </div>

              <div className="space-y-3">
                {indicators.map((ind, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={ind.name}
                        onChange={(e) =>
                          setIndicators((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                          )
                        }
                        placeholder="Indicator (e.g. Turbidity)"
                        className="sm:col-span-4 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <input
                        type="text"
                        value={ind.unit}
                        onChange={(e) =>
                          setIndicators((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value } : row)),
                          )
                        }
                        placeholder="Unit (e.g. NTU, kg, %)"
                        className="sm:col-span-2 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <input
                        type="text"
                        value={ind.method}
                        onChange={(e) =>
                          setIndicators((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, method: e.target.value } : row)),
                          )
                        }
                        placeholder="Collection method"
                        className="sm:col-span-3 h-9 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                      />
                      <input
                        type="number"
                        step="any"
                        value={ind.before}
                        onChange={(e) =>
                          setIndicators((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, before: e.target.value } : row)),
                          )
                        }
                        placeholder="Baseline (optional)"
                        className="sm:col-span-2 h-9 px-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] tabular-nums-lining"
                      />
                      <button
                        type="button"
                        disabled={indicators.length <= 1}
                        onClick={() => setIndicators((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove indicator"
                        className="sm:col-span-1 p-2 text-[var(--color-text-muted)] hover:text-rose-700 disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                  Known Limitations / Confounders (optional)
                </label>
                <textarea
                  rows={2}
                  value={limitationsNotes}
                  onChange={(e) => setLimitationsNotes(e.target.value)}
                  placeholder="Note seasonal rainfall, upstream construction, or sampling limitations."
                  className="w-full p-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)]"
                />
              </div>
            </div>
          )}

          {step === 7 && (
            <div className="space-y-5">
              <h2 className="type-heading-m text-[var(--color-text-primary)]">7. Review & Submit</h2>
              {hasMissingBaseline && (
                <div className="p-3 rounded-[var(--radius-s)] border border-amber-300 bg-amber-50 text-amber-950 text-xs flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                  <span>
                    Baseline measurements are incomplete. Missing values are preserved as &ldquo;Not measured&rdquo;.
                  </span>
                </div>
              )}

              <dl className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/40 border border-[var(--color-border-subtle)]">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Title & Category</dt>
                  <dd className="font-semibold text-[var(--color-text-primary)] mt-1">{title || '—'}</dd>
                  <dd className="text-xs text-[var(--color-text-secondary)]">{categoryLabel(category)}</dd>
                </div>
                <div className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/40 border border-[var(--color-border-subtle)]">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Location & Timeline</dt>
                  <dd className="font-medium text-[var(--color-text-primary)] mt-1">{locationLabel || '—'}</dd>
                  <dd className="text-xs text-[var(--color-text-secondary)] tabular-nums-lining">
                    {start} to {end} ({milestones.filter((m) => m.title.trim()).length} milestones)
                  </dd>
                </div>
                <div className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/40 border border-[var(--color-border-subtle)] md:col-span-2">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Problem & Action</dt>
                  <dd className="text-xs text-[var(--color-text-secondary)] mt-1">{problem}</dd>
                  <dd className="text-xs text-[var(--color-text-primary)] mt-1.5 font-medium">{action}</dd>
                  <dd className="text-xs text-[var(--color-text-muted)] mt-1">Safety / Permissions: {safetyPermissions}</dd>
                </div>
                <div className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/40 border border-[var(--color-border-subtle)]">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Linked Evidence</dt>
                  <dd className="text-xs text-[var(--color-text-secondary)] mt-1 font-mono">
                    {linkedEvidence.length > 0 ? linkedEvidence.join(', ') : 'None linked yet'}
                  </dd>
                </div>
                <div className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/40 border border-[var(--color-border-subtle)]">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Indicators</dt>
                  <dd className="text-xs text-[var(--color-text-secondary)] mt-1 space-y-0.5">
                    {indicators
                      .filter((i) => i.name.trim())
                      .map((i, idx) => (
                        <div key={idx}>
                          {i.name} ({i.unit}) — Baseline: {i.before.trim() === '' ? 'Not measured' : i.before}
                        </div>
                      ))}
                  </dd>
                </div>
              </dl>

              <p className="text-xs text-[var(--color-text-muted)]">
                Note: Proposals require independent approval by a Reviewer or Administrator who is not a participant before field execution begins.
              </p>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--color-border-subtle)]">
            <Button
              variant="secondary"
              size="md"
              leadingIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={goBack}
              disabled={step === 1 || submitting}
            >
              Back
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              {step < 7 ? (
                <Button
                  variant="primary"
                  size="md"
                  trailingIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={goNext}
                >
                  Continue
                </Button>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    size="md"
                    isLoading={submitting}
                    onClick={() => void handleSubmit(false)}
                  >
                    Save draft
                  </Button>
                  <Button
                    variant="primary"
                    size="md"
                    isLoading={submitting}
                    onClick={() => void handleSubmit(true)}
                  >
                    Submit proposal
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
};
