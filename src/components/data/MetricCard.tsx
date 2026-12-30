import React from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '../../utils/ui';
import { formatMeasurementValue, formatTimestampPair } from '../../data/provenance';
import type { DataProvenanceContext } from '../../data/types';
import { Skeleton } from '../ui';
import { DataProvenanceLabel } from './DataProvenanceLabel';

export interface MetricTrend {
  direction: 'up' | 'down' | 'flat';
  label: string;
  isPositive?: boolean;
}

export interface MetricCardProps {
  eyebrow: string;
  value: number | null | undefined;
  unit: string;
  provenance: DataProvenanceContext;
  trend?: MetricTrend;
  footnote?: string;
  variant?: 'default' | 'compact';
  isLoading?: boolean;
  isStale?: boolean;
  className?: string;
}

/**
 * Summary metric container (§14.5, §9.4).
 * Never coerces null or UNAVAILABLE metrics to zero.
 */
export const MetricCard: React.FC<MetricCardProps> = ({
  eyebrow,
  value,
  unit,
  provenance,
  trend,
  footnote,
  variant = 'default',
  isLoading = false,
  isStale = false,
  className,
}) => {
  if (isLoading) {
    return <Skeleton shape="panel" label={`Loading ${eyebrow}`} className={className} />;
  }

  const formatted = formatMeasurementValue(
    value,
    unit,
    provenance.origin,
    provenance.quality,
  );
  const time = formatTimestampPair(provenance.observedAt);

  return (
    <article
      className={cn(
        'rounded-[var(--radius-m)] border bg-[var(--color-bg-surface)] flex flex-col justify-between gap-3 min-w-0',
        provenance.origin === 'INFERRED'
          ? 'border-dashed border-[var(--color-inferred)]/70'
          : 'border-[var(--color-border-subtle)]',
        variant === 'compact' ? 'p-3.5' : 'p-4 md:p-5',
        isStale && 'opacity-80',
        className,
      )}
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="type-eyebrow text-[var(--color-text-accent)]">{eyebrow}</span>
          {trend && (
            <span
              className={cn(
                'inline-flex items-center gap-1 type-body-s font-medium',
                trend.isPositive === true
                  ? 'text-[var(--color-success)]'
                  : trend.isPositive === false
                    ? 'text-[var(--color-warning)]'
                    : 'text-[var(--color-text-secondary)]',
              )}
            >
              {trend.direction === 'up' && <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />}
              {trend.direction === 'down' && <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
              {trend.direction === 'flat' && <Minus className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{trend.label}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-baseline gap-1.5">
          <span
            className={cn(
              variant === 'compact' ? 'type-metric-m' : 'type-metric-l',
              'tabular-nums-lining',
              formatted.isAvailable
                ? 'text-[var(--color-text-primary)]'
                : 'text-[var(--color-text-muted)]',
            )}
          >
            {formatted.formattedNumber}
          </span>
          {formatted.isAvailable ? (
            unit && <span className="type-body-s text-[var(--color-text-secondary)]">{unit}</span>
          ) : (
            <span className="type-body-s font-medium text-[var(--color-text-muted)]">
              Unavailable
            </span>
          )}
        </div>

        {footnote && (
          <p className="type-body-s text-[var(--color-text-secondary)]">{footnote}</p>
        )}
      </div>

      <div className="space-y-1.5 pt-2 border-t border-[var(--color-border-subtle)]">
        <DataProvenanceLabel
          provenance={provenance}
          size="sm"
          showQuality={false}
          showConfidence={provenance.origin === 'INFERRED'}
        />
        <p className="type-mono-s text-[var(--color-text-muted)] truncate" title={time.local}>
          {provenance.sourceName ?? 'Source unavailable'} · {time.utc}
        </p>
      </div>
    </article>
  );
};
