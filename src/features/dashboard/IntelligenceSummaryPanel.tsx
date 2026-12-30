import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { DataProvenanceLabel, MetricCard } from '../../components/data';
import { Badge, EmptyState, Panel } from '../../components/ui';
import type { DashboardOverviewSummary } from './dashboardLogic';
import type { PanelAsyncState } from './dashboardService';

export interface IntelligenceSummaryPanelProps {
  state: PanelAsyncState<DashboardOverviewSummary>;
  onRetry: () => void;
  onResetFilters: () => void;
}

export const IntelligenceSummaryPanel: React.FC<IntelligenceSummaryPanelProps> = ({
  state,
  onRetry,
  onResetFilters,
}) => {
  if (state.status === 'loading') {
    return <Panel title="Environmental Overview" isLoading>{null}</Panel>;
  }

  if (state.status === 'error') {
    return (
      <Panel
        eyebrow="Overview"
        title="Environmental Overview"
        error={state.errorMessage ?? 'Unable to load overview summary.'}
        onRetry={onRetry}
      >
        {null}
      </Panel>
    );
  }

  if (state.status === 'unavailable' || !state.data) {
    return (
      <Panel eyebrow="Overview" title="Environmental Overview">
        <EmptyState
          variant="panel"
          icon="not-connected"
          title="Overview source not connected"
          reason={state.unavailableReason ?? 'No data adapter returned environmental records.'}
          action={{ label: 'Retry loading', onClick: onRetry }}
        />
      </Panel>
    );
  }

  const data = state.data;

  return (
    <section aria-label="Environmental overview and key metrics" className="space-y-5">
      {/* 4 Primary Grounded Metrics (§11.1, §14.5: null values stay Unavailable, never 0) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          eyebrow="Physical observations"
          value={data.observationsAndMeasurementsCount}
          unit="records"
          provenance={data.provenanceContext}
          footnote={
            data.simulatedReadingsCount > 0
              ? `${data.simulatedReadingsCount} simulated air records tracked separately`
              : data.missingValuesCount > 0
                ? `${data.missingValuesCount} missing slot omitted (never 0)`
                : 'Physical + community field observations in window'
          }
        />

        <MetricCard
          eyebrow="Stations reporting"
          value={data.activeStationsReportingCount}
          unit={data.totalPhysicalStationsCount > 0 ? `of ${data.totalPhysicalStationsCount} physical` : 'stations'}
          provenance={{
            ...data.provenanceContext,
            origin: data.activeStationsReportingCount === null ? 'UNAVAILABLE' : 'MEASURED',
          }}
          footnote={
            data.simulatedStationsCount > 0
              ? `+ ${data.simulatedStationsCount} simulated air node (never counted as Online)`
              : 'Physical monitoring stations active in period'
          }
        />

        <MetricCard
          eyebrow="Open community reports"
          value={data.openReportsCount}
          unit="open"
          provenance={{
            ...data.provenanceContext,
            origin: data.openReportsCount === null ? 'UNAVAILABLE' : 'COMMUNITY_REPORTED',
          }}
          footnote={
            data.reportsTotalCount === 0
              ? 'No community reports in filter'
              : `${data.reportsVerifiedCount} verified · ${data.openReportsCount} open (of ${data.reportsTotalCount} ${data.reportsTotalCount === 1 ? 'report' : 'reports'})`
          }
        />

        <MetricCard
          eyebrow="Active interventions"
          value={data.activeInterventionsCount}
          unit="active"
          provenance={{
            ...data.provenanceContext,
            origin: data.activeInterventionsCount === null ? 'UNAVAILABLE' : 'COMMUNITY_REPORTED',
          }}
          footnote={data.milestoneProgressLabel}
        />
      </div>

      {/* Plain-Language Environmental Summary + Verification/Category Split */}
      <Panel
        eyebrow="Environmental Overview"
        title="Grounded Summary & Evidence Links"
        variant="editorial"
        provenanceSummary={
          <DataProvenanceLabel provenance={data.provenanceContext} variant="inline" />
        }
        actions={
          <Badge
            text={data.provenanceAvailabilityBadge}
            tone="neutral"
            size="sm"
          />
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <p className="type-mono-s text-[var(--color-text-secondary)]">
                Origin breakdown: {data.provenanceSummaryText}
              </p>
              <p>
                Summaries combine recorded counts strictly by origin; simulated stations never inflate physical totals.
              </p>
            </div>
            {data.physicalObservationsCount === 0 && (
              <button
                type="button"
                onClick={onResetFilters}
                className="type-label text-[var(--color-link)] hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Plain-language templated sentences with direct evidence links */}
          <div className="lg:col-span-7 space-y-3">
            {data.sentences.map((sentence) => (
              <div
                key={sentence.id}
                className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <p className="type-body-m text-[var(--color-text-primary)]">{sentence.text}</p>
                <Link
                  to={sentence.linkTo}
                  className="shrink-0 inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline underline-offset-4 whitespace-nowrap"
                >
                  <span>{sentence.linkLabel}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>

          {/* Verified vs Unverified + Issues by Category */}
          <div className="lg:col-span-5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 space-y-4">
            <div>
              <h3 className="type-eyebrow text-[var(--color-text-accent)] mb-2">
                Verification status split
              </h3>
              <dl className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 rounded-[var(--radius-xs)] bg-[var(--color-bg-success)] border border-[var(--color-success)]/25">
                  <dt className="type-body-s text-[var(--color-text-secondary)] inline-flex items-center gap-1 justify-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-success)]" aria-hidden="true" />
                    Verified
                  </dt>
                  <dd className="type-metric-m tabular-nums-lining text-[var(--color-text-primary)] mt-0.5">
                    {data.verifiedReportsAndObsCount}
                  </dd>
                </div>
                <div className="p-2 rounded-[var(--radius-xs)] bg-[var(--color-bg-info)] border border-[var(--color-info)]/25">
                  <dt className="type-body-s text-[var(--color-text-secondary)] inline-flex items-center gap-1 justify-center">
                    <Clock className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
                    Pending
                  </dt>
                  <dd className="type-metric-m tabular-nums-lining text-[var(--color-text-primary)] mt-0.5">
                    {data.unverifiedReportsAndObsCount}
                  </dd>
                </div>
                <div className="p-2 rounded-[var(--radius-xs)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]">
                  <dt className="type-body-s text-[var(--color-text-secondary)] inline-flex items-center gap-1 justify-center">
                    <XCircle className="h-3.5 w-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
                    Rejected/Poor
                  </dt>
                  <dd className="type-metric-m tabular-nums-lining text-[var(--color-text-primary)] mt-0.5">
                    {data.rejectedReportsAndObsCount}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="border-t border-[var(--color-border-subtle)] pt-3">
              <h3 className="type-eyebrow text-[var(--color-text-accent)] mb-2">
                Issues by environmental category
              </h3>
              {data.issuesByCategory.length === 0 ? (
                <p className="type-body-s text-[var(--color-text-muted)]">
                  No category observations match active filters.
                </p>
              ) : (
                <ul className="space-y-1.5 type-body-s">
                  {data.issuesByCategory.map((cat) => (
                    <li
                      key={cat.category}
                      className="flex items-center justify-between gap-2 py-1 border-b last:border-b-0 border-[var(--color-border-subtle)]"
                    >
                      <span className="text-[var(--color-text-primary)] font-medium">
                        {cat.label}
                      </span>
                      <span className="type-mono-s tabular-nums-lining text-[var(--color-text-secondary)]">
                        {cat.count} total ({cat.verifiedCount} verified)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </Panel>
    </section>
  );
};
