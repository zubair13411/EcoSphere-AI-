import React from 'react';
import { Link } from 'react-router-dom';
import { PlusCircle, RotateCcw } from 'lucide-react';
import { ROLE_LABELS, type Role } from '../../app/roles';
import {
  Badge,
  Button,
  SegmentedControl,
  Select,
  Toggle,
} from '../../components/ui';
import {
  DASHBOARD_AREA_OPTIONS,
  DASHBOARD_CATEGORY_OPTIONS,
  DASHBOARD_TIME_RANGE_OPTIONS,
  type DashboardDataSourceMode,
  type DashboardFilterState,
  type DashboardTimeRange,
  countActiveDashboardFilters,
  resolveGreeting,
} from './dashboardLogic';
import { formatTimestampPair } from '../../data/provenance';
import type { EnvironmentalCategory } from '../../data/types';

export interface DashboardHeaderControlsProps {
  displayName: string;
  roles: readonly Role[];
  filters: DashboardFilterState;
  dataMode: DashboardDataSourceMode;
  anchorTimestampUtc?: string;
  onUpdateFilters: (patch: Partial<DashboardFilterState>) => void;
  onResetFilters: () => void;
}

export const DashboardHeaderControls: React.FC<DashboardHeaderControlsProps> = ({
  displayName,
  roles,
  filters,
  dataMode,
  anchorTimestampUtc,
  onUpdateFilters,
  onResetFilters,
}) => {
  const greeting = resolveGreeting(displayName);
  const activeFilterCount = countActiveDashboardFilters(filters);
  const anchorText = anchorTimestampUtc ? formatTimestampPair(anchorTimestampUtc).utc : null;

  const modeBadge =
    dataMode === 'REAL'
      ? { text: 'LIVE DATA', tone: 'success' as const }
      : dataMode === 'UNAVAILABLE'
        ? { text: 'CONNECTING FEED', tone: 'neutral' as const }
        : dataMode === 'INSUFFICIENT_DATA'
          ? { text: 'INSUFFICIENT DATA', tone: 'risk-unknown' as const }
          : { text: 'SAMPLE DATA', tone: 'simulated' as const };

  return (
    <section
      aria-label="Dashboard greeting and workspace filters"
      className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 md:p-6 space-y-5"
    >
      {/* Greeting & Primary CTA Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge text={modeBadge.text} tone={modeBadge.tone} size="sm" />
            {roles.map((role) => (
              <Badge key={role} text={ROLE_LABELS[role]} tone="neutral" size="sm" />
            ))}
            {anchorText && (
              <span className="type-mono-s text-[var(--color-text-muted)]">
                Window anchor: {anchorText}
              </span>
            )}
          </div>
          <h2 className="type-display-s text-[var(--color-text-primary)]">{greeting}</h2>
          <p className="type-body-s text-[var(--color-text-secondary)] max-w-[70ch]">
            {dataMode === 'DEMO'
              ? 'Viewing deterministic sample records across monitoring zones. Every count, gap, and simulated feed keeps explicit provenance.'
              : 'Viewing recorded environmental observations, station coverage, and community assessments.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {activeFilterCount > 0 && (
            <Button
              variant="secondary"
              size="md"
              leadingIcon={<RotateCcw className="h-4 w-4" />}
              onClick={onResetFilters}
            >
              Clear all ({activeFilterCount})
            </Button>
          )}
          <Link to="/app/reports/new">
            <Button variant="primary" size="md" leadingIcon={<PlusCircle className="h-4 w-4" />}>
              Report observation
            </Button>
          </Link>
        </div>
      </div>

      {/* Filter Toolbar (§12.0 URL-reflected controls) */}
      <div className="pt-4 border-t border-[var(--color-border-subtle)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
        <div className="lg:col-span-4 min-w-0">
          <Select
            label="Geographic area"
            value={filters.areaCode}
            onChange={(e) => onUpdateFilters({ areaCode: e.target.value })}
            options={DASHBOARD_AREA_OPTIONS.map((a) => ({
              value: a.code,
              label: a.label,
            }))}
          />
        </div>

        <div className="lg:col-span-3 min-w-0">
          <Select
            label="Environmental category"
            value={filters.category}
            onChange={(e) =>
              onUpdateFilters({
                category: e.target.value as 'all' | EnvironmentalCategory,
              })
            }
            options={DASHBOARD_CATEGORY_OPTIONS.map((c) => ({
              value: c.value,
              label: c.label,
            }))}
          />
        </div>

        <div className="lg:col-span-3 min-w-0 space-y-1.5">
          <span className="block type-label text-[var(--color-text-primary)]">Time window</span>
          <SegmentedControl
            ariaLabel="Filter dashboard by time window"
            value={filters.timeRange}
            onChange={(val) => onUpdateFilters({ timeRange: val as DashboardTimeRange })}
            options={DASHBOARD_TIME_RANGE_OPTIONS.map((opt) => ({
              value: opt.value,
              label: opt.label,
            }))}
            className="w-full justify-between"
          />
        </div>

        <div className="lg:col-span-2 min-w-0 flex items-center lg:justify-end">
          <Toggle
            label="Include simulated"
            isOn={filters.includeSimulated}
            onChange={(next) => onUpdateFilters({ includeSimulated: next })}
          />
        </div>
      </div>
    </section>
  );
};
