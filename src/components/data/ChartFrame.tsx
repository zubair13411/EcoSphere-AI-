import React, { useId, useMemo, useState } from 'react';
import { BarChart3, Download, RefreshCw, RotateCcw, Table2 } from 'lucide-react';
import { Button, EmptyState, ErrorState, SegmentedControl, Skeleton } from '../ui';
import { cn } from '../../utils/ui';
import {
  buildChartTextSummary,
  formatMeasurementValue,
  formatOriginLabel,
  formatQualityLabel,
  formatTimestampPair,
} from '../../data/provenance';
import type { DataProvenanceContext, Origin, Quality } from '../../data/types';
import { DataProvenanceLabel } from './DataProvenanceLabel';

/* ==========================================================================
   Chart Types & Series Style Palette (§4.4, §15.1, §15.2)
   Uses ONLY CSS design tokens (--series-1..6, --color-inferred).
   Never relies on colour alone: each series pairs stroke pattern + marker shape.
   ========================================================================== */

export interface ChartDataPoint {
  timestamp: string;
  label: string;
  value: number | null;
  lowerBand?: number | null;
  upperBand?: number | null;
  quality?: Quality;
}

export interface ChartSeries {
  id: string;
  label: string;
  origin: Origin;
  isInferred?: boolean;
  isSimulated?: boolean;
  strokeKind?: 'solid' | 'dashed' | 'dotted';
  points: ChartDataPoint[];
}

interface SeriesVisualStyle {
  colorVar: string;
  dashArray?: string;
  marker: 'circle' | 'square' | 'triangle' | 'diamond' | 'cross' | 'plus';
}

const SERIES_STYLES: SeriesVisualStyle[] = [
  { colorVar: 'var(--series-1)', marker: 'circle' },
  { colorVar: 'var(--series-2)', dashArray: '8 4', marker: 'square' },
  { colorVar: 'var(--series-3)', dashArray: '4 3', marker: 'triangle' },
  { colorVar: 'var(--series-4)', dashArray: '8 3 2 3', marker: 'diamond' },
  { colorVar: 'var(--series-5)', dashArray: '2 3', marker: 'cross' },
  { colorVar: 'var(--series-6)', dashArray: '6 3', marker: 'plus' },
];

function getSeriesStyle(series: ChartSeries, index: number): SeriesVisualStyle {
  const base = SERIES_STYLES[index % SERIES_STYLES.length];
  if (series.isInferred || series.origin === 'INFERRED') {
    return {
      colorVar: 'var(--color-inferred)',
      dashArray: '6 4',
      marker: base.marker,
    };
  }
  if (series.strokeKind === 'dashed') {
    return { ...base, dashArray: '6 4' };
  }
  if (series.strokeKind === 'dotted') {
    return { ...base, dashArray: '2 3' };
  }
  return base;
}

const SeriesMarkerShape: React.FC<{
  marker: SeriesVisualStyle['marker'];
  cx: number;
  cy: number;
  color: string;
  r?: number;
}> = ({ marker, cx, cy, color, r = 4 }) => {
  switch (marker) {
    case 'square':
      return (
        <rect
          x={cx - r}
          y={cy - r}
          width={r * 2}
          height={r * 2}
          fill={color}
          stroke="var(--color-bg-surface)"
          strokeWidth={1.2}
        />
      );
    case 'triangle':
      return (
        <polygon
          points={`${cx},${cy - r - 1} ${cx + r + 0.5},${cy + r} ${cx - r - 0.5},${cy + r}`}
          fill={color}
          stroke="var(--color-bg-surface)"
          strokeWidth={1.2}
        />
      );
    case 'diamond':
      return (
        <polygon
          points={`${cx},${cy - r - 1} ${cx + r + 1},${cy} ${cx},${cy + r + 1} ${cx - r - 1},${cy}`}
          fill="var(--color-bg-surface)"
          stroke={color}
          strokeWidth={1.8}
        />
      );
    case 'cross':
      return (
        <g stroke={color} strokeWidth={1.8} strokeLinecap="round">
          <line x1={cx - r + 0.5} y1={cy - r + 0.5} x2={cx + r - 0.5} y2={cy + r - 0.5} />
          <line x1={cx + r - 0.5} y1={cy - r + 0.5} x2={cx - r + 0.5} y2={cy + r - 0.5} />
        </g>
      );
    case 'plus':
      return (
        <g stroke={color} strokeWidth={1.8} strokeLinecap="round">
          <line x1={cx} y1={cy - r} x2={cx} y2={cy + r} />
          <line x1={cx - r} y1={cy} x2={cx + r} y2={cy} />
        </g>
      );
    case 'circle':
    default:
      return (
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={color}
          stroke="var(--color-bg-surface)"
          strokeWidth={1.2}
        />
      );
  }
};

/* ==========================================================================
   ChartLegend (§14.7, §15.4)
   Interactive toggle buttons with line style, marker shape, and origin.
   ========================================================================== */

export interface ChartLegendProps {
  series: ChartSeries[];
  hiddenSeriesIds: string[];
  onToggleSeries: (seriesId: string) => void;
  className?: string;
}

export const ChartLegend: React.FC<ChartLegendProps> = ({
  series,
  hiddenSeriesIds,
  onToggleSeries,
  className,
}) => {
  return (
    <div
      role="group"
      aria-label="Chart series legend"
      className={cn('flex flex-wrap items-center gap-2', className)}
    >
      {series.map((s, idx) => {
        const isHidden = hiddenSeriesIds.includes(s.id);
        const style = getSeriesStyle(s, idx);
        return (
          <button
            key={s.id}
            type="button"
            aria-pressed={!isHidden}
            onClick={() => onToggleSeries(s.id)}
            className={cn(
              'inline-flex flex-wrap max-w-full items-center gap-2 px-2.5 py-1.5 min-h-[36px] rounded-[var(--radius-s)] border text-left transition-colors',
              'type-body-s',
              isHidden
                ? 'border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)] opacity-65'
                : 'border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-sunken)]/60',
            )}
          >
            <svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true">
              <line
                x1="1"
                y1="7"
                x2="25"
                y2="7"
                stroke={style.colorVar}
                strokeWidth="2.2"
                strokeDasharray={style.dashArray}
              />
              <SeriesMarkerShape marker={style.marker} cx={13} cy={7} color={style.colorVar} r={3.5} />
            </svg>
            <span className="font-medium">{s.label}</span>
            <span className="type-mono-s text-[var(--color-text-muted)]">
              ({formatOriginLabel(s.origin)})
            </span>
          </button>
        );
      })}
    </div>
  );
};

/* ==========================================================================
   ChartFrame (§14.7, §15.1, §15.2, §16)
   ========================================================================== */

export interface ChartFrameProps {
  title: string;
  description?: string;
  metric: string;
  unit: string;
  locationLabel: string;
  timeRangeLabel: string;
  timezoneLabel?: string;
  lastUpdatedAt: string;
  provenance: DataProvenanceContext;
  series: ChartSeries[];
  chartType?: 'line' | 'bar';
  referenceBand?: { min: number; max: number; label: string };
  status?: 'ready' | 'loading' | 'empty' | 'error' | 'unavailable';
  emptyTitle?: string;
  emptyReason?: string;
  errorMessage?: string;
  unavailableReason?: string;
  onRetry?: () => void;
  onExport?: () => void;
  surface?: 'light' | 'dark';
  textSummaryOverride?: string;
  className?: string;
}

export const ChartFrame: React.FC<ChartFrameProps> = ({
  title,
  description,
  metric,
  unit,
  locationLabel,
  timeRangeLabel,
  timezoneLabel = 'UTC',
  lastUpdatedAt,
  provenance,
  series,
  chartType = 'line',
  referenceBand,
  status = 'ready',
  emptyTitle = 'No readings in this period',
  emptyReason = 'No observations matched the selected station and time window.',
  errorMessage = 'We could not load chart data. Your selections are preserved.',
  unavailableReason = 'The data source for this chart is not connected.',
  onRetry,
  onExport,
  surface = 'light',
  textSummaryOverride,
  className,
}) => {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [hiddenSeriesIds, setHiddenSeriesIds] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const summaryId = useId();
  const titleId = useId();

  const cappedSeries = useMemo(() => series.slice(0, 6), [series]);
  const visibleSeries = useMemo(
    () => cappedSeries.filter((s) => !hiddenSeriesIds.includes(s.id)),
    [cappedSeries, hiddenSeriesIds],
  );

  const allValues = useMemo(
    () => visibleSeries.flatMap((s) => s.points.map((p) => p.value)),
    [visibleSeries],
  );

  const primaryPoints = cappedSeries[0]?.points ?? [];
  const fromLabel = primaryPoints[0]?.label ?? timeRangeLabel;
  const toLabel = primaryPoints[primaryPoints.length - 1]?.label ?? timeRangeLabel;

  const summaryValues = useMemo(() => {
    if (visibleSeries.length === 0 || primaryPoints.length === 0) return [];
    const aligned: Array<number | null> = [];
    for (let i = 0; i < primaryPoints.length; i += 1) {
      const numsAtTimestamp = visibleSeries
        .map((s) => s.points[i]?.value)
        .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
      if (numsAtTimestamp.length === 0) {
        aligned.push(null);
      } else {
        aligned.push(...numsAtTimestamp);
      }
    }
    return aligned;
  }, [visibleSeries, primaryPoints]);

  const computedSummary = useMemo(
    () =>
      textSummaryOverride ??
      buildChartTextSummary({
        metric,
        location: locationLabel,
        from: fromLabel,
        to: toLabel,
        values: summaryValues,
        unit,
        source: provenance.sourceName ?? 'Unavailable',
      }),
    [
      textSummaryOverride,
      metric,
      locationLabel,
      fromLabel,
      toLabel,
      summaryValues,
      unit,
      provenance.sourceName,
    ],
  );

  const isSimulatedChart =
    provenance.isSimulated || cappedSeries.some((s) => s.isSimulated);

  const updatedTime = formatTimestampPair(lastUpdatedAt);

  const toggleSeries = (seriesId: string) => {
    setHiddenSeriesIds((prev) =>
      prev.includes(seriesId) ? prev.filter((id) => id !== seriesId) : [...prev, seriesId],
    );
  };

  // Determine numeric domain across visible series + optional bands/reference range
  const { yMin, yMax } = useMemo(() => {
    const nums: number[] = [];
    for (const s of visibleSeries) {
      for (const p of s.points) {
        if (typeof p.value === 'number' && !Number.isNaN(p.value)) nums.push(p.value);
        if (typeof p.lowerBand === 'number') nums.push(p.lowerBand);
        if (typeof p.upperBand === 'number') nums.push(p.upperBand);
      }
    }
    if (referenceBand) {
      nums.push(referenceBand.min, referenceBand.max);
    }
    if (nums.length === 0) return { yMin: 0, yMax: 10 };
    const rawMin = chartType === 'bar' ? Math.min(0, ...nums) : Math.min(...nums);
    const rawMax = Math.max(...nums);
    if (rawMin === rawMax) {
      return { yMin: rawMin === 0 ? 0 : rawMin - 1, yMax: rawMax + 1 };
    }
    const pad = (rawMax - rawMin) * 0.12;
    return {
      yMin: chartType === 'bar' ? Math.min(0, rawMin) : Math.max(0, Number((rawMin - pad).toFixed(2))),
      yMax: Number((rawMax + pad).toFixed(2)),
    };
  }, [visibleSeries, referenceBand, chartType]);

  // SVG plot geometry
  const svgWidth = 680;
  const svgHeight = 280;
  const margin = { top: 20, right: 20, bottom: 38, left: 54 };
  const plotW = svgWidth - margin.left - margin.right;
  const plotH = svgHeight - margin.top - margin.bottom;

  const xCount = Math.max(primaryPoints.length, 2);
  const toX = (idx: number) =>
    margin.left + (xCount <= 1 ? plotW / 2 : (idx / (xCount - 1)) * plotW);
  const toY = (val: number) => {
    const ratio = (val - yMin) / Math.max(yMax - yMin, 0.0001);
    return margin.top + plotH - ratio * plotH;
  };

  const yTicks = useMemo(() => {
    const steps = 4;
    return Array.from({ length: steps + 1 }, (_, i) => {
      const v = yMin + ((yMax - yMin) * i) / steps;
      return Number(v.toFixed(1));
    });
  }, [yMin, yMax]);

  const xTickIndices = useMemo(() => {
    if (primaryPoints.length === 0) return [];
    if (primaryPoints.length <= 4) return primaryPoints.map((_, i) => i);
    const step = Math.max(1, Math.floor((primaryPoints.length - 1) / 3));
    const set = new Set<number>([0]);
    for (let i = step; i < primaryPoints.length - 1; i += step) {
      if (set.size < 3) set.add(i);
    }
    set.add(primaryPoints.length - 1);
    return Array.from(set).sort((a, b) => a - b);
  }, [primaryPoints]);

  const focusedIdx =
    activeIndex !== null && activeIndex >= 0 && activeIndex < primaryPoints.length
      ? activeIndex
      : null;

  const hasAnyNumericData = allValues.some((v) => typeof v === 'number' && !Number.isNaN(v));

  return (
    <section
      aria-labelledby={titleId}
      aria-describedby={summaryId}
      className={cn(
        surface === 'dark' && 'surface-dark',
        'rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] overflow-hidden min-w-0',
        className,
      )}
    >
      {/* Header */}
      <header className="px-4 py-4 md:px-6 border-b border-[var(--color-border-subtle)] flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="type-eyebrow text-[var(--color-text-accent)]">
                {metric} · {unit || 'unitless'}
              </span>
              <span className="type-mono-s text-[var(--color-text-muted)]">
                {timeRangeLabel} ({timezoneLabel})
              </span>
            </div>
            <h3 id={titleId} className="type-heading-m text-[var(--color-text-primary)]">
              {title}
            </h3>
            {description && (
              <p className="type-body-s text-[var(--color-text-secondary)] max-w-[70ch]">
                {description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            <SegmentedControl
              ariaLabel={`View mode for ${title}`}
              value={viewMode}
              onChange={(v) => setViewMode(v as 'chart' | 'table')}
              options={[
                {
                  value: 'chart',
                  label: 'Chart',
                  icon: <BarChart3 className="h-3.5 w-3.5" />,
                },
                {
                  value: 'table',
                  label: 'View as table',
                  icon: <Table2 className="h-3.5 w-3.5" />,
                },
              ]}
            />
            {onExport && (
              <Button
                variant="secondary"
                size="sm"
                onClick={onExport}
                leadingIcon={<Download className="h-3.5 w-3.5" />}
              >
                Export
              </Button>
            )}
          </div>
        </div>

        {/* Provenance row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <DataProvenanceLabel provenance={provenance} size="sm" />
          {focusedIdx !== null && (
            <button
              type="button"
              onClick={() => setActiveIndex(null)}
              className="inline-flex items-center gap-1 type-body-s text-[var(--color-link)] hover:underline"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear selection</span>
            </button>
          )}
        </div>
      </header>

      {/* Body */}
      <div className="p-4 md:p-6 space-y-4">
        {status === 'loading' && <Skeleton shape="chart" label={`Loading ${title}`} />}

        {status === 'error' && (
          <ErrorState
            variant="panel"
            kind="network"
            message={errorMessage}
            onRetry={onRetry}
          />
        )}

        {status === 'unavailable' && (
          <EmptyState
            variant="panel"
            icon="not-connected"
            title="Chart data unavailable"
            reason={unavailableReason}
            action={
              onRetry
                ? {
                    label: 'Check connection',
                    onClick: onRetry,
                  }
                : undefined
            }
          />
        )}

        {(status === 'empty' ||
          (status === 'ready' && cappedSeries.length === 0) ||
          (status === 'ready' && primaryPoints.length === 0)) && (
          <EmptyState
            variant="panel"
            icon="contour"
            title={emptyTitle}
            reason={emptyReason}
          />
        )}

        {status === 'ready' && cappedSeries.length > 0 && primaryPoints.length > 0 && (
          <>
            {/* Legend on top for lg+ (§16), accessible anywhere */}
            <div className="hidden lg:block">
              <ChartLegend
                series={cappedSeries}
                hiddenSeriesIds={hiddenSeriesIds}
                onToggleSeries={toggleSeries}
              />
            </div>

            {viewMode === 'chart' ? (
              <div className="space-y-3">
                <div
                  className={cn(
                    'relative w-full rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)]/55 p-2',
                    'h-[240px] sm:h-[280px] md:h-[320px] lg:h-[360px] xl:h-[400px]',
                  )}
                >
                  {isSimulatedChart && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-2 right-2 z-10 px-2 py-0.5 rounded-[var(--radius-xs)] border border-[var(--color-simulated)]/45 bg-[var(--color-bg-simulated)] pattern-hatch-simulated type-eyebrow text-[var(--color-simulated)]"
                    >
                      SIMULATED
                    </div>
                  )}

                  {!hasAnyNumericData ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4">
                      <p className="type-heading-s text-[var(--color-text-primary)]">
                        All visible series hidden or unavailable
                      </p>
                      <p className="type-body-s text-[var(--color-text-muted)] mt-1">
                        Toggle a series in the legend or switch to Table view to inspect gaps.
                      </p>
                      {hiddenSeriesIds.length > 0 && (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="mt-3"
                          leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                          onClick={() => setHiddenSeriesIds([])}
                        >
                          Show all series
                        </Button>
                      )}
                    </div>
                  ) : (
                    <svg
                      viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                      preserveAspectRatio="none"
                      role="img"
                      aria-label={`${title}. ${computedSummary}`}
                      className="w-full h-full overflow-hidden"
                    >
                      {/* Y grid lines & axis ticks */}
                      {yTicks.map((tickVal) => {
                        const y = toY(tickVal);
                        return (
                          <g key={tickVal}>
                            <line
                              x1={margin.left}
                              y1={y}
                              x2={svgWidth - margin.right}
                              y2={y}
                              stroke="var(--color-border-subtle)"
                              strokeWidth="1"
                            />
                            <text
                              x={margin.left - 8}
                              y={y + 4}
                              textAnchor="end"
                              fill="var(--color-text-muted)"
                              fontSize="11"
                              fontFamily="var(--font-mono)"
                            >
                              {tickVal}
                            </text>
                          </g>
                        );
                      })}

                      {/* Y-axis unit label (§15.1) */}
                      <text
                        x={margin.left}
                        y={12}
                        textAnchor="start"
                        fill="var(--color-text-secondary)"
                        fontSize="11"
                        fontFamily="var(--font-sans)"
                      >
                        {unit}
                      </text>

                      {/* Optional reference band */}
                      {referenceBand && (
                        <g>
                          <rect
                            x={margin.left}
                            y={toY(referenceBand.max)}
                            width={plotW}
                            height={Math.max(
                              2,
                              toY(referenceBand.min) - toY(referenceBand.max),
                            )}
                            fill="var(--color-success)"
                            fillOpacity={0.09}
                          />
                          <text
                            x={svgWidth - margin.right - 4}
                            y={toY(referenceBand.max) + 12}
                            textAnchor="end"
                            fill="var(--color-text-muted)"
                            fontSize="10"
                          >
                            {referenceBand.label}
                          </text>
                        </g>
                      )}

                      {/* Uncertainty bands (max 20% opacity per §15.2) */}
                      {visibleSeries.map((s, sIdx) => {
                        const style = getSeriesStyle(s, sIdx);
                        const bandPoints = s.points
                          .map((p, i) => ({ ...p, idx: i }))
                          .filter(
                            (p) =>
                              typeof p.lowerBand === 'number' && typeof p.upperBand === 'number',
                          );
                        if (bandPoints.length < 2) return null;
                        const upperPath = bandPoints
                          .map((p) => `${toX(p.idx)},${toY(p.upperBand as number)}`)
                          .join(' L ');
                        const lowerPath = [...bandPoints]
                          .reverse()
                          .map((p) => `${toX(p.idx)},${toY(p.lowerBand as number)}`)
                          .join(' L ');
                        return (
                          <path
                            key={`${s.id}-band`}
                            d={`M ${upperPath} L ${lowerPath} Z`}
                            fill={style.colorVar}
                            fillOpacity={0.14}
                          />
                        );
                      })}

                      {/* Data series: line segments break cleanly across null gaps */}
                      {chartType === 'bar'
                        ? visibleSeries.map((s, sIdx) => {
                            const style = getSeriesStyle(s, sIdx);
                            const groupW = plotW / Math.max(s.points.length, 1);
                            const barW = Math.max(
                              8,
                              Math.min(28, (groupW * 0.72) / Math.max(visibleSeries.length, 1)),
                            );
                            const zeroY = toY(Math.max(0, yMin));

                            return s.points.map((p, i) => {
                              if (p.value === null || Number.isNaN(p.value)) return null;
                              const cx = toX(i) + (sIdx - (visibleSeries.length - 1) / 2) * barW;
                              const topY = toY(p.value);
                              const h = Math.max(2, zeroY - topY);
                              return (
                                <rect
                                  key={`${s.id}-bar-${i}`}
                                  x={cx - barW / 2}
                                  y={topY}
                                  width={barW}
                                  height={h}
                                  rx={2}
                                  fill={style.colorVar}
                                  fillOpacity={s.isInferred ? 0.65 : 0.9}
                                  stroke={s.isInferred ? style.colorVar : 'none'}
                                  strokeDasharray={s.isInferred ? '3 2' : undefined}
                                />
                              );
                            });
                          })
                        : visibleSeries.map((s, sIdx) => {
                            const style = getSeriesStyle(s, sIdx);
                            // Build contiguous line segments separated at null gaps (§15.2)
                            const segments: string[] = [];
                            let currentSegment: string[] = [];

                            s.points.forEach((p, idx) => {
                              if (typeof p.value === 'number' && !Number.isNaN(p.value)) {
                                const cmd = currentSegment.length === 0 ? 'M' : 'L';
                                currentSegment.push(`${cmd} ${toX(idx)} ${toY(p.value)}`);
                              } else if (currentSegment.length > 0) {
                                segments.push(currentSegment.join(' '));
                                currentSegment = [];
                              }
                            });
                            if (currentSegment.length > 0) {
                              segments.push(currentSegment.join(' '));
                            }

                            const showMarkers = s.points.length < 30;

                            return (
                              <g key={s.id}>
                                {segments.map((d, segIdx) => (
                                  <path
                                    key={`${s.id}-seg-${segIdx}`}
                                    d={d}
                                    fill="none"
                                    stroke={style.colorVar}
                                    strokeWidth="2.2"
                                    strokeDasharray={style.dashArray}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                ))}

                                {showMarkers &&
                                  s.points.map((p, idx) => {
                                    if (p.value === null || Number.isNaN(p.value)) return null;
                                    const cx = toX(idx);
                                    const cy = toY(p.value);
                                    const isHighlighted = focusedIdx === idx;
                                    return (
                                      <g key={`${s.id}-pt-${idx}`}>
                                        {isHighlighted && (
                                          <circle
                                            cx={cx}
                                            cy={cy}
                                            r={8}
                                            fill="none"
                                            stroke="var(--color-focus)"
                                            strokeWidth={2}
                                          />
                                        )}
                                        <SeriesMarkerShape
                                          marker={style.marker}
                                          cx={cx}
                                          cy={cy}
                                          color={style.colorVar}
                                          r={isHighlighted ? 5 : 3.8}
                                        />
                                      </g>
                                    );
                                  })}
                              </g>
                            );
                          })}

                      {/* Interactive hover/focus vertical slots */}
                      {primaryPoints.map((pt, idx) => {
                        const slotW = plotW / Math.max(primaryPoints.length, 1);
                        const x = Math.max(margin.left, toX(idx) - slotW / 2);
                        return (
                          <rect
                            key={`hit-${pt.timestamp}-${idx}`}
                            x={x}
                            y={margin.top}
                            width={Math.max(12, slotW)}
                            height={plotH}
                            fill="transparent"
                            tabIndex={0}
                            role="button"
                            aria-label={`Inspect ${pt.label}`}
                            onMouseEnter={() => setActiveIndex(idx)}
                            onFocus={() => setActiveIndex(idx)}
                            onClick={() => setActiveIndex(idx)}
                            onKeyDown={(e) => {
                              if (e.key === 'ArrowRight') {
                                e.preventDefault();
                                setActiveIndex(Math.min(primaryPoints.length - 1, idx + 1));
                              } else if (e.key === 'ArrowLeft') {
                                e.preventDefault();
                                setActiveIndex(Math.max(0, idx - 1));
                              } else if (e.key === 'Escape') {
                                setActiveIndex(null);
                              }
                            }}
                            className="cursor-crosshair focus:outline-none"
                          />
                        );
                      })}

                      {/* X ticks (up to 4 ticks per §16) */}
                      {xTickIndices.map((idx) => (
                        <text
                          key={`xtick-${idx}`}
                          x={toX(idx)}
                          y={svgHeight - 10}
                          textAnchor={
                            idx === 0
                              ? 'start'
                              : idx === primaryPoints.length - 1
                                ? 'end'
                                : 'middle'
                          }
                          fill="var(--color-text-muted)"
                          fontSize="11"
                          fontFamily="var(--font-mono)"
                        >
                          {primaryPoints[idx]?.label}
                        </text>
                      ))}
                    </svg>
                  )}
                </div>

                {/* Keyboard/hover point readout bar (§15.2: timestamp, value, unit, provenance, quality) */}
                <div
                  aria-live="polite"
                  className="px-3.5 py-2.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/70 border border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-2 type-body-s"
                >
                  {focusedIdx !== null ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="type-mono-s font-medium text-[var(--color-text-primary)]">
                        {formatTimestampPair(primaryPoints[focusedIdx].timestamp).utc}
                      </span>
                      {visibleSeries.map((s) => {
                        const pt = s.points[focusedIdx];
                        if (!pt) return null;
                        const fmt = formatMeasurementValue(pt.value, unit, s.origin, pt.quality);
                        return (
                          <span key={s.id} className="inline-flex items-center gap-1.5">
                            <span className="font-medium text-[var(--color-text-secondary)]">
                              {s.label}:
                            </span>
                            <span className="type-mono-s text-[var(--color-text-primary)]">
                              {fmt.displayText}
                            </span>
                            <span className="text-[var(--color-text-muted)]">
                              ({formatOriginLabel(s.origin)}
                              {pt.quality ? `, ${formatQualityLabel(pt.quality)}` : ''})
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <span className="text-[var(--color-text-muted)]">
                      Hover or focus a point on the chart to inspect timestamp, value, unit,
                      provenance, and quality.
                    </span>
                  )}
                </div>

                {/* Mobile & tablet legend below chart (§16) */}
                <div className="lg:hidden">
                  <ChartLegend
                    series={cappedSeries}
                    hiddenSeriesIds={hiddenSeriesIds}
                    onToggleSeries={toggleSeries}
                  />
                </div>
              </div>
            ) : (
              /* Accessible Table Alternative (§15.1, §17) */
              <div className="overflow-x-auto rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <table className="w-full text-left border-collapse type-body-s">
                  <thead className="bg-[var(--color-bg-sunken)] border-b border-[var(--color-border-subtle)]">
                    <tr>
                      <th scope="col" className="px-3.5 py-2.5 font-semibold text-[var(--color-text-primary)]">
                        Timestamp ({timezoneLabel})
                      </th>
                      {cappedSeries.map((s) => (
                        <th
                          key={s.id}
                          scope="col"
                          className="px-3.5 py-2.5 font-semibold text-[var(--color-text-primary)] text-right"
                        >
                          {s.label} ({unit || 'unitless'})
                          <span className="block type-mono-s font-normal text-[var(--color-text-muted)]">
                            {formatOriginLabel(s.origin)}
                            {s.isSimulated ? ' · SIMULATED' : ''}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {primaryPoints.map((pt, rowIdx) => (
                      <tr key={`${pt.timestamp}-${rowIdx}`} className="hover:bg-[var(--color-bg-sunken)]/40">
                        <td className="px-3.5 py-2.5 type-mono-s text-[var(--color-text-primary)] whitespace-nowrap">
                          {formatTimestampPair(pt.timestamp).utc}
                        </td>
                        {cappedSeries.map((s) => {
                          const cell = s.points[rowIdx];
                          const fmt = formatMeasurementValue(
                            cell?.value,
                            unit,
                            s.origin,
                            cell?.quality,
                          );
                          return (
                            <td
                              key={`${s.id}-cell-${rowIdx}`}
                              className="px-3.5 py-2.5 text-right tabular-nums-lining"
                            >
                              <span
                                className={cn(
                                  'type-mono-s font-medium',
                                  fmt.isAvailable
                                    ? 'text-[var(--color-text-primary)]'
                                    : 'text-[var(--color-text-muted)]',
                                )}
                              >
                                {fmt.isAvailable ? fmt.formattedNumber : '— (Unavailable)'}
                              </span>
                              {cell?.quality && (
                                <span className="block text-[11px] text-[var(--color-text-muted)]">
                                  {formatQualityLabel(cell.quality)}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {/* Required Accessible Text Summary (§15.1) */}
        <p id={summaryId} className="type-body-s text-[var(--color-text-secondary)]">
          {computedSummary}
        </p>
      </div>

      {/* Footer Metadata */}
      <footer className="px-4 py-3 md:px-6 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/45 flex flex-wrap items-center justify-between gap-2 type-body-s text-[var(--color-text-muted)]">
        <span>
          Source: <strong className="font-medium text-[var(--color-text-secondary)]">{provenance.sourceName ?? 'Unavailable'}</strong>
        </span>
        <span className="type-mono-s">Last updated: {updatedTime.utc}</span>
      </footer>
    </section>
  );
};
