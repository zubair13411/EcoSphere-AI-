import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckSquare,
  ClipboardEdit,
  EyeOff,
  ShieldAlert,
  Trees,
  Users,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { PublicShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Panel,
  Skeleton,
} from '../../components/ui';
import { DataProvenanceLabel, VerificationBadge } from '../../components/data';
import { defaultDemoRepository } from '../../data/demo/demoRepository';
import { apiRequest } from '../../services/apiClient';
import { formatTimestampPair } from '../../data/provenance';
import type {
  CommunityReportRecord,
  InterventionRecord,
  ObservationRecord,
} from '../../data/types';
import { CommunityFieldPlate } from './PublicIllustrations';

interface ContributionPath {
  number: string;
  title: string;
  summary: string;
  privacyRule: string;
  toWhenSignedIn: string;
  ctaLabel: string;
  icon: React.ReactNode;
}

const FOUR_WAYS_TO_CONTRIBUTE: ContributionPath[] = [
  {
    number: '01',
    title: 'Report an observation',
    summary:
      'Log visible changes in local water, air, soil, trees, or dumped waste using a guided six-step form designed for one-handed phone use.',
    privacyRule: 'Drafts save offline locally; public pins mask to ±250 m or ±500 m.',
    toWhenSignedIn: '/app/reports/new',
    ctaLabel: 'Start a report',
    icon: <ClipboardEdit className="h-4 w-4 text-[var(--color-action-primary)]" aria-hidden="true" />,
  },
  {
    number: '02',
    title: 'Give feedback on observations',
    summary:
      'Volunteer reviewers assess whether location plausibility, descriptions, and corroborating evidence meet the transparent TS-1 completeness rubric.',
    privacyRule: 'Community verification checks evidence completeness—never scientific certification.',
    toWhenSignedIn: '/app/verification',
    ctaLabel: 'Open verification workspace',
    icon: <CheckSquare className="h-4 w-4 text-[var(--color-action-primary)]" aria-hidden="true" />,
  },
  {
    number: '03',
    title: 'Track trees',
    summary:
      'Record planting dates, survival checks, mulching or watering notes, and mark unknown species honestly instead of guessing taxonomic names.',
    privacyRule: 'Allows "Unknown" species certainty and stores observation methods alongside dates.',
    toWhenSignedIn: '/app/trees',
    ctaLabel: 'Open tree registry',
    icon: <Trees className="h-4 w-4 text-[var(--color-action-primary)]" aria-hidden="true" />,
  },
  {
    number: '04',
    title: 'Join an intervention',
    summary:
      'Connect reviewed observations to time-bound community cleanups or restoration plans with clear safety checks, baseline metrics, and honest follow-ups.',
    privacyRule: 'Participation is voluntary; workflow completion stays separate from verified outcome.',
    toWhenSignedIn: '/app/interventions',
    ctaLabel: 'View interventions',
    icon: <Users className="h-4 w-4 text-[var(--color-action-primary)]" aria-hidden="true" />,
  },
];

export const CommunityPage: React.FC = () => {
  const { isAuthenticated, isDemoMode } = useAuth();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reports, setReports] = useState<CommunityReportRecord[]>([]);
  const [observations, setObservations] = useState<ObservationRecord[]>([]);
  const [interventions, setInterventions] = useState<InterventionRecord[]>([]);

  const reportHref = isAuthenticated
    ? '/app/reports/new'
    : '/sign-in?returnTo=%2Fapp%2Freports%2Fnew';

  const loadCommunityData = useCallback(async () => {
    setStatus('loading');
    try {
      if (isDemoMode) {
        const [rep, obs, inv] = await Promise.all([
          defaultDemoRepository.getCommunityReports(),
          defaultDemoRepository.getObservations(),
          defaultDemoRepository.getInterventions(),
        ]);
        setReports(rep);
        setObservations(obs);
        setInterventions(inv);
      } else {
        const response = await apiRequest<{ ok: boolean; reports: CommunityReportRecord[] }>('/reports');
        if (!response.ok || !response.data) {
          throw new Error(response.error?.message || 'Live community reports are temporarily unavailable.');
        }
        setReports(response.data.reports.filter((report) => !report.isDemo));
        // The public API currently exposes citizen reports, but not a combined
        // public station-observation/intervention feed. Never substitute demo fixtures here.
        setObservations([]);
        setInterventions([]);
      }
      setStatus('ready');
    } catch {
      setReports([]);
      setObservations([]);
      setInterventions([]);
      setStatus('error');
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadCommunityData();
  }, [loadCommunityData]);

  return (
    <PublicShell>
      <div className="space-y-12 md:space-y-16 pb-16 sm:pb-0">
        {/* Hero & Participation Overview (§9.6) */}
        <header className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center border-b border-[var(--color-border-subtle)] pb-10">
          <div className="lg:col-span-7 space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="type-eyebrow text-[var(--color-text-accent)]">
                Community participation · Modules 05 &amp; 07
              </span>
              <Badge
                text={isDemoMode ? 'DEMO SAMPLE DATA' : 'LIVE PUBLIC REPORTS'}
                tone={isDemoMode ? 'simulated' : 'success'}
                size="sm"
              />
            </div>
            <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] outline-none">
              Shared local observations, reviewed openly and respectfully
            </h1>
            <p className="type-body-l text-[var(--color-text-secondary)] max-w-[60ch]">
              Residents, stewards, and reviewers work alongside fixed monitoring networks to document
              local environmental changes without compromising contributor privacy or safety.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link to={reportHref}>
                <Button variant="primary" size="lg" trailingIcon={<ArrowRight className="h-4 w-4" />}>
                  Report an observation
                </Button>
              </Link>
              <Link to="/community/guidelines">
                <Button variant="secondary" size="lg">
                  Read guidelines
                </Button>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <CommunityFieldPlate />
          </div>
        </header>

        {/* Four Ways to Contribute — Indexed List (§9.6) */}
        <section aria-labelledby="four-ways-heading" className="space-y-6">
          <div className="space-y-2 max-w-[64ch]">
            <span className="type-eyebrow text-[var(--color-text-accent)]">Participation index</span>
            <h2 id="four-ways-heading" className="type-display-s text-[var(--color-text-primary)]">
              Four ways to contribute
            </h2>
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Visitor actions that write to the workspace open sign-in with a return link back to the
              exact task you picked.
            </p>
          </div>

          <ol className="divide-y divide-[var(--color-border-subtle)] border-y border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] rounded-[var(--radius-m)]">
            {FOUR_WAYS_TO_CONTRIBUTE.map((item) => {
              const target = isAuthenticated
                ? item.toWhenSignedIn
                : `/sign-in?returnTo=${encodeURIComponent(item.toWhenSignedIn)}`;
              return (
                <li
                  key={item.number}
                  className="p-5 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center"
                >
                  <div className="lg:col-span-1 flex items-center gap-2">
                    <span className="type-mono-m font-semibold text-[var(--color-text-accent)]">
                      {item.number}
                    </span>
                    {item.icon}
                  </div>
                  <div className="lg:col-span-7 space-y-1">
                    <h3 className="type-heading-m text-[var(--color-text-primary)]">{item.title}</h3>
                    <p className="type-body-s text-[var(--color-text-secondary)]">{item.summary}</p>
                    <p className="type-body-s text-[var(--color-text-muted)]">{item.privacyRule}</p>
                  </div>
                  <div className="lg:col-span-4 flex lg:justify-end">
                    <Link to={target}>
                      <Button
                        variant="secondary"
                        size="sm"
                        trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
                      >
                        {item.ctaLabel}
                      </Button>
                    </Link>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Privacy Attribution & Anti-Leaderboard Notice (§9.6) */}
        <section aria-labelledby="contribution-rules-heading" className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Panel
            eyebrow="Identity & consent"
            title="How contributor attribution works"
            actions={<EyeOff className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />}
          >
            <div className="space-y-3 type-body-s text-[var(--color-text-secondary)]">
              <p>
                Contributor identity is displayed only according to each participant’s explicit
                privacy setting. By default, public views attribute entries as{' '}
                <strong className="text-[var(--color-text-primary)]">“Community member”</strong>.
              </p>
              <p>
                Exact coordinates and camera EXIF locations are masked to approximate ±250 m or ±500 m
                halos on all public routes; exact spots are restricted to authorised reviewers.
              </p>
            </div>
          </Panel>

          <Panel
            eyebrow="Design decision"
            title="Why there are no public leaderboards"
            variant="editorial"
          >
            <div className="space-y-3 type-body-s text-[var(--color-text-secondary)]">
              <p id="contribution-rules-heading">
                No leaderboards in version 1, to avoid incentivising low-quality reports, duplicate
                uploads, or unsafe rush visits.
              </p>
              <p>
                Instead of point rankings, community contribution feedback highlights evidence
                completeness and corroboration notes inside individual review histories.
              </p>
            </div>
          </Panel>
        </section>

        {/* Recent Public Community Reports & Verified Observations */}
        {status === 'loading' ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Skeleton shape="panel" />
            <Skeleton shape="panel" />
          </div>
        ) : status === 'error' ? (
          <ErrorState
            variant="panel"
            kind="network"
            message="Could not load community reports."
            onRetry={() => void loadCommunityData()}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <Panel
              className="lg:col-span-7"
              eyebrow="Public fields only"
              title="Recent community reports"
            >
              {reports.length === 0 ? (
                <EmptyState
                  variant="panel"
                  icon="contour"
                  title="No public community reports yet."
                  reason="Submitted reports appear here after basic privacy masking checks."
                />
              ) : (
                <ul className="divide-y divide-[var(--color-border-subtle)]">
                  {reports.map((rep) => {
                    const detailRoute = isAuthenticated
                      ? `/app/reports/${rep.id}`
                      : `/sign-in?returnTo=${encodeURIComponent(`/app/reports/${rep.id}`)}`;
                    return (
                      <li key={rep.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <span className="type-eyebrow text-[var(--color-text-accent)]">
                              {rep.category} · ±{rep.publicPrecisionM} m public mask
                            </span>
                            <h3 className="type-heading-s text-[var(--color-text-primary)]">
                              <Link to={detailRoute} className="hover:underline underline-offset-4">
                                {rep.title}
                              </Link>
                            </h3>
                          </div>
                          <VerificationBadge reviewState={rep.reviewState ?? rep.status} size="sm" />
                        </div>

                        <p className="type-body-s text-[var(--color-text-secondary)]">{rep.description}</p>

                        <div className="flex flex-wrap items-center justify-between gap-2 type-body-s text-[var(--color-text-muted)]">
                          <span>
                            Attribution: <strong className="text-[var(--color-text-secondary)]">Community member</strong> (privacy default · {rep.location?.label ?? 'Approximate area'})
                          </span>
                          <span className="type-mono-s">{formatTimestampPair(rep.observedAt).shortDate}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <div className="lg:col-span-5 space-y-6">
              <Panel eyebrow="Verified & active" title="Verified observations">
                <ul className="divide-y divide-[var(--color-border-subtle)]">
                  {observations.map((obs) => (
                    <li key={obs.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <p className="type-heading-s text-[var(--color-text-primary)]">{obs.title}</p>
                      <DataProvenanceLabel
                        provenance={{
                          origin: obs.origin,
                          sourceName: 'Community member (default public label)',
                          observedAt: obs.observedAt,
                          isDemo: obs.isDemo,
                          isSimulated: obs.isSimulated,
                          reviewState: obs.reviewState,
                          quality: obs.quality,
                        }}
                        size="sm"
                      />
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel eyebrow="Ongoing initiatives" title="Linked community interventions">
                {interventions.map((inv) => {
                  const invHref = isAuthenticated
                    ? `/app/interventions/${inv.id}`
                    : `/sign-in?returnTo=${encodeURIComponent(`/app/interventions/${inv.id}`)}`;
                  return (
                    <div key={inv.id} className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="type-heading-s text-[var(--color-text-primary)]">{inv.title}</h3>
                        <Badge text={inv.stage.replace('_', ' ')} tone="info" size="sm" />
                      </div>
                      <p className="type-body-s text-[var(--color-text-secondary)]">{inv.action}</p>
                      <Link
                        to={invHref}
                        className="inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline underline-offset-4"
                      >
                        Inspect intervention plan <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  );
                })}
              </Panel>
            </div>
          </div>
        )}

        {/* Guidelines Summary (§9.6) */}
        <section
          aria-labelledby="guidelines-summary-heading"
          className="rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-editorial)] p-6 md:p-8 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="type-eyebrow text-[var(--color-text-accent)]">Safety &amp; conduct</span>
              <h2 id="guidelines-summary-heading" className="type-heading-m text-[var(--color-text-primary)]">
                Community guidelines at a glance
              </h2>
            </div>
            <Link to="/community/guidelines">
              <Button variant="secondary" size="sm" trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                Read full guidelines
              </Button>
            </Link>
          </div>

          <ul className="grid grid-cols-1 md:grid-cols-3 gap-4 type-body-s text-[var(--color-text-secondary)]">
            <li className="p-4 rounded-[var(--radius-s)] bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] space-y-1">
              <strong className="text-[var(--color-text-primary)] block">Observe safely</strong>
              Report only what you personally observed from safe public ground. Never trespass or touch hazardous drums, runoff, or waste.
            </li>
            <li className="p-4 rounded-[var(--radius-s)] bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] space-y-1">
              <strong className="text-[var(--color-text-primary)] block">Protect people &amp; property</strong>
              Do not photograph private faces, vehicle plates, or private yards without consent; never name or accuse private individuals.
            </li>
            <li className="p-4 rounded-[var(--radius-s)] bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] space-y-1">
              <strong className="text-[var(--color-text-primary)] block">Emergencies go elsewhere</strong>
              Urgent chemical spills, fires, or acute health risks must be reported to local emergency services—not EcoSphere AI.
            </li>
          </ul>

          <Alert
            tone="warning"
            title="Not an emergency service"
            message="Community reports are reviewed asynchronously by volunteer moderators and are never monitored 24/7 for active hazards."
          />
        </section>
      </div>

      {/* Mobile sticky "Report an observation" button after hero (< sm per §9.6) */}
      <div className="sm:hidden fixed bottom-3 inset-x-4 z-[var(--z-sticky)]">
        <Link to={reportHref} className="block shadow-[var(--shadow-3)] rounded-[var(--radius-s)]">
          <Button
            variant="primary"
            size="lg"
            fullWidth
            leadingIcon={<ShieldAlert className="h-4 w-4" />}
          >
            Report an observation
          </Button>
        </Link>
      </div>
    </PublicShell>
  );
};
