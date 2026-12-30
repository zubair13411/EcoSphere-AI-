import React from 'react';
import { ChartFrame } from '../../components/data';
import { EmptyState, ErrorState, Panel, SegmentedControl, Select, Skeleton, useToast } from '../../components/ui';
import {
  DASHBOARD_DATASET_OPTIONS,
  type DashboardDatasetKey,
  type DashboardFilterState,
  type TrendsChartBundle,
} from './dashboardLogic';
import { buildTrendsCsvContent, downloadTextFile, type PanelAsyncState } from './dashboardService';

export interface EnvironmentalTrendsPanelProps {
  state: PanelAsyncState<TrendsChartBundle>;
  filters: DashboardFilterState;
  surfaceTheme: 'light' | 'dark';
  onUpdateFilters: (patch: Partial<DashboardFilterState>) => void;
  onRetry: () => void;
}

export const EnvironmentalTrendsPanel: React.FC<EnvironmentalTrendsPanelProps> = ({
  state,
  filters,
  surfaceTheme,
  onUpdateFilters,
  onRetry,
}) => {
  const { pushToast } = useToast();

  const handleExport = () => {
    if (!state.data || state.data.series.length === 0) return;
    const csv = buildTrendsCsvContent(state.data);
    const filename = `ecosphere-${state.data.datasetKey}-${filters.areaCode}.csv`;
    downloadTextFile(filename, csv, 'text/csv;charset=utf-8');
    pushToast({
      tone: 'success',
      message: `Exported ${filename} (${state.data.provenance.isDemo ? 'sample dataset' : 'dataset'}).`,
    });
  };

  return (
    <section aria-label="Environmental trend analysis" className="space-y-3">
      {/* Dataset & Chart Mode Selector Strip */}
      <Panel
        eyebrow="Trends & forecasts"
        title="Historical Observations & Analytical Series"
        actions={
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[230px]">
              <Select
                label="Dataset"
                value={filters.dataset}
                onChange={(e) =>
                  onUpdateFilters({ dataset: e.target.value as DashboardDatasetKey })
                }
                options={DASHBOARD_DATASET_OPTIONS.map((opt) => ({
                  value: opt.value,
                  label: opt.label,
                }))}
              />
            </div>

            <div className="space-y-1.5">
              <span className="block type-label text-[var(--color-text-primary)]">Chart geometry</span>
              <SegmentedControl
                ariaLabel="Chart line or bar display"
                value={filters.chartType}
                onChange={(val) => onUpdateFilters({ chartType: val as 'line' | 'bar' })}
                options={[
                  { value: 'line', label: 'Line' },
                  { value: 'bar', label: 'Bar' },
                ]}
              />
            </div>
          </div>
        }
        footer={
          state.data ? (
            <span>
              Comparison summary: <strong className="font-medium text-[var(--color-text-secondary)]">{state.data.comparisonNote}</strong>
            </span>
          ) : undefined
        }
      >
        {state.status === 'loading' && (
          <Skeleton shape="chart" label="Loading environmental trends chart" />
        )}

        {state.status === 'error' && (
          <ErrorState
            variant="panel"
            kind="network"
            message={state.errorMessage ?? 'Unable to load trend series. Filters remain active.'}
            onRetry={onRetry}
          />
        )}

        {state.status === 'unavailable' && (
          <EmptyState
            variant="panel"
            icon="not-connected"
            title="Trend provider unavailable"
            reason={state.unavailableReason ?? 'Environmental time-series source is not connected.'}
            action={{ label: 'Retry', onClick: onRetry }}
          />
        )}

        {(state.status === 'ready' || state.status === 'empty') && state.data && (
          <ChartFrame
            title={state.data.title}
            description={state.data.description}
            metric={state.data.metric}
            unit={state.data.unit}
            locationLabel={state.data.locationLabel}
            timeRangeLabel={state.data.timeRangeLabel}
            lastUpdatedAt={state.data.lastUpdatedAt}
            provenance={state.data.provenance}
            series={state.data.series}
            chartType={filters.chartType}
            referenceBand={state.data.referenceBand}
            status={state.data.status}
            emptyTitle={state.data.emptyTitle}
            emptyReason={state.data.emptyReason}
            onRetry={onRetry}
            onExport={state.data.series.length > 0 ? handleExport : undefined}
            surface={surfaceTheme}
          />
        )}
      </Panel>
    </section>
  );
};
