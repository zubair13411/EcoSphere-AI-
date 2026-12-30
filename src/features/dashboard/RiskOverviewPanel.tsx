import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Info } from 'lucide-react';
import { DataProvenanceLabel } from '../../components/data';
import { Accordion, Badge, EmptyState, ErrorState, Panel, Skeleton } from '../../components/ui';
import {
  formatConfidenceLabel,
  formatMeasurementValue,
  formatRiskLevelLabel,
  formatTimestampPair,
} from '../../data/provenance';
import type { RiskAssessmentRecord } from '../../data/types';
import { getRiskBadgeTone } from './dashboardLogic';
import type { PanelAsyncState } from './dashboardService';

export interface RiskOverviewPanelProps {
  state: PanelAsyncState<RiskAssessmentRecord[]>;
  onRetry: () => void;
}

export const RiskOverviewPanel: React.FC<RiskOverviewPanelProps> = ({ state, onRetry }) => {
  return (
    <Panel
      eyebrow="Environmental risk"
      title="Category Risk Indications & Evidence Gaps"
      actions={
        <Link
          to="/app/intelligence/risk"
          className="inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline"
        >
          <span>Full risk workspace</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
      footer={
        <span>
          Risk scores are analytical indications combining recorded observations and documented limits — never certified medical or emergency advisories.
        </span>
      }
    >
      {state.status === 'loading' && <Skeleton shape="panel" label="Loading risk assessments" />}

      {state.status === 'error' && (
        <ErrorState
          variant="panel"
          kind="network"
          message={state.errorMessage ?? 'Unable to load risk assessments.'}
          onRetry={onRetry}
        />
      )}

      {state.status === 'unavailable' && (
        <EmptyState
          variant="panel"
          icon="not-connected"
          title="Risk analyzer unavailable"
          reason={state.unavailableReason ?? 'Risk engine is not connected.'}
          action={{ label: 'Retry', onClick: onRetry }}
        />
      )}

      {state.status === 'empty' && (
        <EmptyState
          variant="panel"
          icon="contour"
          title="No risk assessments match this filter"
          reason="Adjust area or category filters to view environmental risk analyses."
        />
      )}

      {state.status === 'ready' && state.data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {state.data.map((risk) => {
            const generatedUtc = formatTimestampPair(risk.generatedAt).utc;
            const isInsufficient = risk.level === 'INSUFFICIENT_DATA';

            return (
              <article
                key={risk.id}
                className={`rounded-[var(--radius-m)] border p-4 space-y-3 flex flex-col justify-between ${
                  isInsufficient
                    ? 'border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-sunken)]/45'
                    : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <span className="type-eyebrow text-[var(--color-text-accent)]">
                        {risk.category} · {risk.location?.label ?? 'Area unspecified'}
                      </span>
                      <h3 className="type-heading-s text-[var(--color-text-primary)]">
                        {risk.title}
                      </h3>
                    </div>
                    <Badge
                      text={formatRiskLevelLabel(risk.level)}
                      tone={getRiskBadgeTone(risk.level)}
                      size="md"
                    />
                  </div>

                  <DataProvenanceLabel
                    provenance={{
                      origin: risk.origin,
                      sourceName: risk.sourceName,
                      observedAt: risk.observedAt,
                      isDemo: risk.isDemo,
                      isSimulated: risk.isSimulated,
                      quality: risk.quality,
                      confidence: risk.confidence,
                      confidenceReason: risk.confidenceReason,
                    }}
                    size="sm"
                    showQuality={false}
                  />

                  <div className="rounded-[var(--radius-s)] bg-[var(--color-bg-editorial)]/60 border border-[var(--color-border-subtle)] p-3 space-y-1 type-body-s">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-[var(--color-text-primary)]">
                        {formatConfidenceLabel(risk.confidence)}
                      </span>
                      <span className="type-mono-s text-[var(--color-text-muted)]">
                        Generated: {generatedUtc}
                      </span>
                    </div>
                    <p className="text-[var(--color-text-secondary)]">{risk.confidenceReason}</p>
                    <p className="text-[var(--color-text-muted)] inline-flex items-start gap-1.5 pt-1">
                      <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{risk.limitations}</span>
                    </p>
                  </div>

                  {isInsufficient ? (
                    <div className="space-y-1.5 type-body-s">
                      <p className="font-medium text-[var(--color-text-primary)]">
                        {risk.unavailableReason ?? 'There is not enough recent evidence to indicate a risk level.'}
                      </p>
                      <p className="text-[var(--color-text-muted)]">
                        Missing inputs: {risk.inputsUnavailable.join(' · ')}
                      </p>
                    </div>
                  ) : (
                    risk.indicators.length > 0 && (
                      <Accordion
                        items={[
                          {
                            id: `ind-${risk.id}`,
                            title: `Contributing indicators (${risk.indicators.length})`,
                            summary: `${risk.inputsAvailable.length} available · ${risk.inputsUnavailable.length} missing`,
                            content: (
                              <div className="space-y-2.5 pt-1">
                                <ul className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
                                  {risk.indicators.map((ind) => {
                                    const fmt = formatMeasurementValue(
                                      ind.latestValue,
                                      ind.unit,
                                      ind.origin,
                                      ind.quality,
                                    );
                                    return (
                                      <li
                                        key={ind.parameter}
                                        className="px-3 py-2 flex items-center justify-between gap-2 type-body-s"
                                      >
                                        <div>
                                          <span className="font-medium text-[var(--color-text-primary)]">
                                            {ind.parameter}
                                          </span>
                                          <span className="block text-[var(--color-text-muted)]">
                                            {ind.referenceRange ?? 'No range set'} · {ind.contribution.toLowerCase()}
                                          </span>
                                        </div>
                                        <span className="type-mono-s tabular-nums-lining font-medium text-[var(--color-text-primary)]">
                                          {fmt.displayText}
                                        </span>
                                      </li>
                                    );
                                  })}
                                </ul>
                                {risk.inputsUnavailable.length > 0 && (
                                  <p className="type-body-s text-[var(--color-text-muted)]">
                                    Unavailable inputs: {risk.inputsUnavailable.join(' · ')}
                                  </p>
                                )}
                              </div>
                            ),
                          },
                        ]}
                      />
                    )
                  )}
                </div>

                <div className="pt-2 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-2 type-body-s">
                  <span className="text-[var(--color-text-muted)]">
                    Source: {risk.sourceName ?? 'Unavailable'}
                  </span>
                  <Link
                    to={`/app/intelligence/risk/${risk.id}`}
                    className="inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline"
                  >
                    <span>Inspect details</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </Panel>
  );
};
