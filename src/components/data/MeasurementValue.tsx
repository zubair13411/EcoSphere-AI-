import React from 'react';
import { cn } from '../../utils/ui';
import {
  buildMeasurementAriaLabel,
  formatMeasurementValue,
  formatTimestampPair,
} from '../../data/provenance';
import type { DataProvenanceContext } from '../../data/types';
import { DataProvenanceLabel } from './DataProvenanceLabel';

export interface MeasurementValueProps {
  parameter?: string;
  value: number | null | undefined;
  unit: string;
  provenance: DataProvenanceContext;
  variant?: 'inline' | 'block' | 'card';
  isStale?: boolean;
  staleAgeLabel?: string;
  className?: string;
}

/**
 * Displays a single environmental value with its unit, timestamp, source, and provenance.
 * Strictly renders "—" + "Unavailable" (never 0) when missing or unavailable (§15.3, §15.4, §20.6).
 */
export const MeasurementValue: React.FC<MeasurementValueProps> = ({
  parameter,
  value,
  unit,
  provenance,
  variant = 'block',
  isStale = false,
  staleAgeLabel,
  className,
}) => {
  const formatted = formatMeasurementValue(
    value,
    unit,
    provenance.origin,
    provenance.quality,
  );
  const time = formatTimestampPair(provenance.observedAt);
  const srSummary = buildMeasurementAriaLabel({
    value,
    unit,
    parameter,
    context: provenance,
  });

  if (variant === 'inline') {
    return (
      <span
        className={cn(
          'inline-flex flex-wrap items-baseline gap-2',
          isStale && 'opacity-75',
          className,
        )}
        aria-label={srSummary}
      >
        <span className="sr-only">{srSummary}</span>
        <span
          aria-hidden="true"
          className={cn(
            'type-metric-m tabular-nums-lining',
            formatted.isAvailable
              ? 'text-[var(--color-text-primary)]'
              : 'text-[var(--color-text-muted)]',
          )}
        >
          {formatted.formattedNumber}
          {formatted.isAvailable && unit && (
            <span className="ml-1 type-body-s text-[var(--color-text-secondary)] font-normal">
              {unit}
            </span>
          )}
        </span>
        {!formatted.isAvailable && (
          <span aria-hidden="true" className="type-body-s text-[var(--color-text-muted)]">
            Unavailable
          </span>
        )}
        <DataProvenanceLabel provenance={provenance} variant="chip" size="sm" />
      </span>
    );
  }

  return (
    <div
      className={cn(
        'flex flex-col gap-2',
        variant === 'card' &&
          'p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]',
        provenance.origin === 'INFERRED' &&
          variant === 'card' &&
          'border-dashed border-[var(--color-inferred)]/70',
        isStale && 'opacity-80',
        className,
      )}
    >
      <span className="sr-only">{srSummary}</span>

      {parameter && (
        <div className="flex items-center justify-between gap-2">
          <span className="type-eyebrow text-[var(--color-text-muted)]">{parameter}</span>
          {isStale && staleAgeLabel && (
            <span className="type-mono-s text-[var(--color-warning)]">
              Last reading {staleAgeLabel} ago
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
        <div className="flex items-baseline gap-1.5" aria-hidden="true">
          <span
            className={cn(
              'type-metric-l tabular-nums-lining',
              formatted.isAvailable
                ? 'text-[var(--color-text-primary)]'
                : 'text-[var(--color-text-muted)]',
            )}
          >
            {formatted.formattedNumber}
          </span>
          {formatted.isAvailable ? (
            unit && (
              <span className="type-body-m text-[var(--color-text-secondary)]">{unit}</span>
            )
          ) : (
            <span className="type-body-s font-medium text-[var(--color-text-muted)]">
              Unavailable
            </span>
          )}
        </div>

        <DataProvenanceLabel provenance={provenance} size="sm" />
      </div>

      <div className="type-body-s text-[var(--color-text-muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="font-medium text-[var(--color-text-secondary)]">
          {provenance.sourceName ?? 'No source connected'}
        </span>
        <span aria-hidden="true">·</span>
        <span className="type-mono-s" title={`Local viewer time: ${time.local}`}>
          {time.utc}
        </span>
      </div>

      {!formatted.isAvailable && provenance.unavailableReason && (
        <p className="type-body-s text-[var(--color-text-muted)]">
          {provenance.unavailableReason}
        </p>
      )}
    </div>
  );
};
