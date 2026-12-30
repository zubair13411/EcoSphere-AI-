import React, { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, MapPin, ShieldCheck } from 'lucide-react';
import { EnvironmentalMap } from '../../components/map/EnvironmentalMap';
import { Badge, Button, EmptyState, ErrorState, Panel, Skeleton } from '../../components/ui';
import {
  type DashboardFilterState,
  buildSearchFromDashboardFilters,
} from './dashboardLogic';
import type { GeographicPanelPayload, PanelAsyncState } from './dashboardService';

export interface GeographicSummaryPanelProps {
  state: PanelAsyncState<GeographicPanelPayload>;
  filters: DashboardFilterState;
  onSelectAreaFilter: (areaCode: string) => void;
  onRetry: () => void;
}

export const GeographicSummaryPanel: React.FC<GeographicSummaryPanelProps> = ({
  state,
  filters,
  onSelectAreaFilter,
  onRetry,
}) => {
  const navigate = useNavigate();

  const openMapQuery = useMemo(() => {
    const base = buildSearchFromDashboardFilters(filters);
    return `/app/map${base}`;
  }, [filters]);

  return (
    <Panel
      eyebrow="Geographic summary"
      title="Spatial Coverage & Area Breakdown"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {state.data?.precisionApplied && (
            <Badge
              text={state.data.precisionApplied}
              tone="neutral"
              size="sm"
              icon={<ShieldCheck className="h-3 w-3" />}
            />
          )}
          <Link to={openMapQuery}>
            <Button
              variant="secondary"
              size="sm"
              trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
            >
              Open map workspace
            </Button>
          </Link>
        </div>
      }
      footer={
        <span>
          Community report pins are always masked to your configured privacy grid or area centroid; street addresses are never exposed.
        </span>
      }
    >
      {state.status === 'loading' && (
        <Skeleton shape="chart" label="Loading geographic map preview and area counts" />
      )}

      {state.status === 'error' && (
        <ErrorState
          variant="panel"
          kind="network"
          message={state.errorMessage ?? 'Unable to load spatial layer preview.'}
          onRetry={onRetry}
        />
      )}

      {state.status === 'unavailable' && (
        <EmptyState
          variant="panel"
          icon="not-connected"
          title="Spatial provider not connected"
          reason={state.unavailableReason ?? 'Geographic preview unavailable.'}
          action={{ label: 'Retry', onClick: onRetry }}
        />
      )}

      {(state.status === 'ready' || state.status === 'empty') && state.data && (
        <div className="space-y-5">
          {/* Interactive Embedded EnvironmentalMap with privacy-masked coordinates */}
          <EnvironmentalMap
            title="Monitoring & Observation Zones"
            areaLabel={
              filters.areaCode === 'all'
                ? 'All Sample Areas (Approximate Privacy Mask Applied)'
                : `${filters.areaCode.toUpperCase()} Focused View`
            }
            markers={state.data.markers}
            status={state.data.markers.length === 0 ? 'empty' : 'ready'}
            mode="embedded"
            onOpenMarkerRecord={(marker) => navigate(marker.linkedRoute)}
          />

          {/* Area-Level Table Summary */}
          {state.data.areaSummaries.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="type-eyebrow text-[var(--color-text-accent)] inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  Records grouped by area (verified vs unverified vs rejected)
                </h3>
                {filters.areaCode !== 'all' && (
                  <button
                    type="button"
                    onClick={() => onSelectAreaFilter('all')}
                    className="type-body-s text-[var(--color-link)] hover:underline"
                  >
                    Show all areas
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {state.data.areaSummaries.map((area) => {
                  const isFocused = filters.areaCode === area.areaCode;
                  return (
                    <div
                      key={area.areaCode}
                      className={`rounded-[var(--radius-s)] border p-3.5 space-y-2 transition-colors ${
                        isFocused
                          ? 'border-[var(--color-action-primary)] bg-[var(--color-bg-selected)]/45'
                          : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="type-label text-[var(--color-text-primary)]">{area.areaLabel}</p>
                        <button
                          type="button"
                          onClick={() =>
                            onSelectAreaFilter(isFocused ? 'all' : area.areaCode)
                          }
                          className="type-body-s text-[var(--color-link)] hover:underline shrink-0"
                        >
                          {isFocused ? 'Clear' : 'Filter'}
                        </button>
                      </div>

                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 type-body-s">
                        <div className="flex justify-between">
                          <dt className="text-[var(--color-text-muted)]">Verified</dt>
                          <dd className="type-mono-s tabular-nums-lining text-[var(--color-success)]">
                            {area.verifiedCount}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-[var(--color-text-muted)]">Unverified</dt>
                          <dd className="type-mono-s tabular-nums-lining text-[var(--color-info)]">
                            {area.unverifiedCount}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-[var(--color-text-muted)]">Rejected/Poor</dt>
                          <dd className="type-mono-s tabular-nums-lining text-[var(--color-text-secondary)]">
                            {area.rejectedOrPoorCount}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-[var(--color-text-muted)]">Simulated</dt>
                          <dd className="type-mono-s tabular-nums-lining text-[var(--color-simulated)]">
                            {area.simulatedCount}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
};
