import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { PublicShell } from '../../components/layout';
import { Badge, Button, Panel } from '../../components/ui';
import { cn } from '../../utils/ui';
import { TerrainReliefSchematic } from './PublicIllustrations';

interface CoreStage {
  id: string;
  number: string;
  title: string;
  whatHappens: string;
  whatUserSees: string;
  limitation: string;
  linkLabel: string;
  to: string;
}

const CORE_STAGES: CoreStage[] = [
  {
    id: 'observe',
    number: '01',
    title: 'Data Collection',
    whatHappens:
      'Physical or simulated sensors, lab batch CSV imports, satellite imagery metadata, and citizen field observations enter with explicit source and unit metadata.',
    whatUserSees:
      'Distinct source types tagged MEASURED, IMPORTED, COMMUNITY-REPORTED, or SIMULATED alongside UTC timestamps.',
    limitation: 'Sources must be connected; this workspace uses sample data.',
    linkLabel: 'Explore public layers',
    to: '/explore',
  },
  {
    id: 'validate',
    number: '02',
    title: 'Data Validation',
    whatHappens:
      'Automated format, expected-range, and completeness checks run on sensor ingestion while reviewers apply the TS-1 rubric to community reports.',
    whatUserSees:
      'Quality flags (GOOD, SUSPECT, POOR, MISSING) and TrustScore factor breakdowns—never hidden silently.',
    limitation: 'Checks reduce errors; they do not guarantee truth.',
    linkLabel: 'See community review rules',
    to: '/community',
  },
  {
    id: 'understand',
    number: '03',
    title: 'Environmental Intelligence',
    whatHappens:
      'Records are contextualised against station history, seasonal baselines, and documented variables in the Open Environmental Research Hub.',
    whatUserSees:
      'Time-series charts breaking cleanly over missing gaps plus accessible data tables and metadata.',
    limitation: 'Trends depend on coverage.',
    linkLabel: 'Browse Research Hub',
    to: '/research',
  },
  {
    id: 'assess-risk',
    number: '04',
    title: 'Risk Analysis',
    whatHappens:
      'Available indicators and unmeasured inputs are separated explicitly to produce a risk indication and short-horizon predictive intervals.',
    whatUserSees:
      'Risk level paired with stated confidence reason, unavailable-input list, and 80% / 95% uncertainty bands.',
    limitation: 'An estimate, not a certified conclusion.',
    linkLabel: 'Try prototype workspace',
    to: '/sign-up',
  },
  {
    id: 'act',
    number: '05',
    title: 'Community Action',
    whatHappens:
      'Confirmed issues convert into time-bound intervention proposals with milestones, baseline indicators, and safety prerequisites.',
    whatUserSees:
      'Milestone timelines, resource lists, and volunteer participation notes without unsafe cleanup encouragement.',
    limitation: 'Participation is voluntary; follow local safety rules.',
    linkLabel: 'See ways to participate',
    to: '/community',
  },
  {
    id: 'verify-impact',
    number: '06',
    title: 'Impact Verification',
    whatHappens:
      'Independent post-action measurements are compared against pre-intervention baselines and audited separately from task completion.',
    whatUserSees:
      'Before-and-after Impact records marked Measured, Calculated, or Estimated with open methodological limits.',
    limitation: 'Change observed is not always change caused.',
    linkLabel: 'Inspect Environmental Impact',
    to: '/impact',
  },
];

const TEN_STEP_WORKFLOW = [
  { step: '01', stageIndex: 0, name: 'Data collection', detail: 'Gather field observations, station streams, imported lab sheets, and imagery inputs.' },
  { step: '02', stageIndex: 0, name: 'Source identification', detail: 'Attach mandatory origin, instrument/method, location precision, and SIMULATED labels.' },
  { step: '03', stageIndex: 1, name: 'Data validation', detail: 'Flag format errors, missing packets (MISSING / UNAVAILABLE), or calibration drift (SUSPECT / POOR).' },
  { step: '04', stageIndex: 1, name: 'Community verification', detail: 'Independent reviewer assesses completeness rubric TS-1; clearly distinct from scientific certification.' },
  { step: '05', stageIndex: 2, name: 'Environmental analysis', detail: 'Compare temporal trends and spatial overlays while keeping physical vs simulated data separate.' },
  { step: '06', stageIndex: 3, name: 'Risk assessment', detail: 'Combine available inputs into a Low–Very high indication or Insufficient data when coverage is lacking.' },
  { step: '07', stageIndex: 3, name: 'Predictive analytics', detail: 'Generate horizon estimates with 80% / 95% intervals and explicit seam separation from observed history.' },
  { step: '08', stageIndex: 4, name: 'Action recommendations', detail: 'Surface proportionate interventions with rationale ("Why this?") and prerequisite cautions.' },
  { step: '09', stageIndex: 4, name: 'Environmental intervention', detail: 'Execute approved field plans, log maintenance, and track milestones against baseline measurements.' },
  { step: '10', stageIndex: 5, name: 'Impact measurement & follow-up', detail: 'Publish verified before/after changes and document confounding factors for ongoing observation.' },
];

export const HowItWorksPage: React.FC = () => {
  const location = useLocation();
  const [activeStageIndex, setActiveStageIndex] = useState(0);

  useEffect(() => {
    const hashId = location.hash.replace('#', '');
    if (!hashId) return;
    const foundIndex = CORE_STAGES.findIndex((s) => s.id === hashId);
    if (foundIndex >= 0) {
      setActiveStageIndex(foundIndex);
      const targetEl = document.getElementById(hashId);
      targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash]);

  return (
    <PublicShell>
      <div className="space-y-14">
        {/* Header */}
        <header className="space-y-4 border-b border-[var(--color-border-subtle)] pb-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="type-eyebrow text-[var(--color-text-accent)]">
              Workflow architecture
            </span>
            <Badge text="6 stages · 10 operational steps" tone="info" size="sm" />
          </div>
          <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] max-w-[18ch] outline-none">
            How observations become accountable outcomes.
          </h1>
          <p className="type-body-l text-[var(--color-text-secondary)] max-w-[66ch]">
            Every piece of environmental information moves through explicit quality, provenance, and
            verification checkpoints—preserving uncertainty at every step.
          </p>
        </header>

        {/* Desktop: sticky terrain-relief left + 6 scrolling numbered stages right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <aside className="hidden lg:block lg:col-span-5 lg:sticky lg:top-24 space-y-4">
            <TerrainReliefSchematic activeStageIndex={activeStageIndex} />

            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-2">
              <span className="type-eyebrow text-[var(--color-text-muted)]">Select stage to inspect layer</span>
              <div className="grid grid-cols-2 gap-1.5">
                {CORE_STAGES.map((stage, idx) => (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => {
                      setActiveStageIndex(idx);
                      document.getElementById(stage.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className={cn(
                      'px-2.5 py-2 rounded-[var(--radius-xs)] text-left type-body-s transition-colors',
                      activeStageIndex === idx
                        ? 'bg-[var(--color-bg-selected)] text-[var(--color-text-primary)] font-semibold border border-[var(--color-action-primary)]'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-sunken)] border border-transparent',
                    )}
                  >
                    {stage.number} · {stage.title}
                  </button>
                ))}
              </div>
            </div>
          </aside>

          {/* 6 Numbered Stages */}
          <div className="lg:col-span-7 space-y-6">
            {CORE_STAGES.map((stage, idx) => {
              const isSelected = activeStageIndex === idx;
              return (
                <article
                  key={stage.id}
                  id={stage.id}
                  onMouseEnter={() => setActiveStageIndex(idx)}
                  onFocus={() => setActiveStageIndex(idx)}
                  className={cn(
                    'scroll-mt-24 rounded-[var(--radius-m)] border p-5 md:p-6 bg-[var(--color-bg-surface)] space-y-4 transition-colors',
                    isSelected
                      ? 'border-[var(--color-action-primary)]'
                      : 'border-[var(--color-border-subtle)]',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-s)] bg-[var(--color-bg-selected)] text-[var(--color-action-primary)] type-mono-s font-semibold">
                        {stage.number}
                      </span>
                      <h2 className="type-display-s text-[var(--color-text-primary)]">
                        {stage.title}
                      </h2>
                    </div>
                    <Button
                      variant="tertiary"
                      size="sm"
                      onClick={() => setActiveStageIndex(idx)}
                      className="hidden lg:inline-flex"
                    >
                      Highlight layer
                    </Button>
                  </div>

                  {/* Mobile inline schematic preview on active stage */}
                  <div className="lg:hidden">
                    <div className="px-3 py-2 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/70 type-mono-s text-[var(--color-text-muted)]">
                      Layer {stage.number} of 06 · {stage.title}
                    </div>
                  </div>

                  <dl className="space-y-3 type-body-s">
                    <div>
                      <dt className="type-eyebrow text-[var(--color-text-muted)]">What happens</dt>
                      <dd className="type-body-m text-[var(--color-text-primary)] mt-0.5">
                        {stage.whatHappens}
                      </dd>
                    </div>
                    <div>
                      <dt className="type-eyebrow text-[var(--color-text-muted)]">What the user sees</dt>
                      <dd className="text-[var(--color-text-secondary)] mt-0.5">
                        {stage.whatUserSees}
                      </dd>
                    </div>
                  </dl>

                  <div className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-editorial)]/70 border border-[var(--color-border-strong)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="type-body-s text-[var(--color-text-primary)]">
                      <strong>Stated limitation:</strong> {stage.limitation}
                    </p>
                    <Link
                      to={stage.to}
                      className="inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline underline-offset-4 shrink-0"
                    >
                      {stage.linkLabel} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Complete 10-step Operational Workflow Breakdown */}
        <section aria-labelledby="ten-step-heading" className="space-y-5 pt-4 border-t border-[var(--color-border-subtle)]">
          <div className="space-y-1">
            <span className="type-eyebrow text-[var(--color-text-accent)]">Detailed breakdown</span>
            <h2 id="ten-step-heading" className="type-display-s text-[var(--color-text-primary)]">
              End-to-end 10-step environmental data-to-action sequence
            </h2>
            <p className="type-body-m text-[var(--color-text-secondary)] max-w-[66ch]">
              Each step preserves provenance boundaries and keeps community review distinct from
              scientific certification.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {TEN_STEP_WORKFLOW.map((item) => (
              <div
                key={item.step}
                className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex items-start gap-3.5"
              >
                <span className="type-mono-s font-semibold text-[var(--color-text-accent)] pt-0.5 shrink-0">
                  {item.step}
                </span>
                <div className="space-y-1">
                  <h3 className="type-heading-s text-[var(--color-text-primary)]">{item.name}</h3>
                  <p className="type-body-s text-[var(--color-text-secondary)]">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <Panel
          eyebrow="Try it locally"
          title="Explore the prototype workspace"
          variant="editorial"
          actions={
            <div className="flex flex-wrap gap-2.5">
              <Link to="/sign-up">
                <Button variant="primary">Create account</Button>
              </Link>
              <Link to="/impact">
                <Button variant="secondary" leadingIcon={<CheckCircle2 className="h-4 w-4" />}>
                  Inspect Impact Tracker
                </Button>
              </Link>
            </div>
          }
        >
          <p className="type-body-s text-[var(--color-text-secondary)] max-w-[68ch]">
            You can inspect public map layers, the Environmental Impact summary, or the Research
            Hub immediately—or switch between all five demonstration roles via Sign in.
          </p>
        </Panel>
      </div>
    </PublicShell>
  );
};
